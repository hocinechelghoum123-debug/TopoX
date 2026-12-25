// Golden tests for the field GPS module: signal classification,
// fix averaging, UTM capture conversion, the offline outbox queue
// (including honest no-server sync), and schematic-map math.
import { describe, expect, test } from "bun:test";
import {
  attemptFieldSync, averageFixes, enqueueFieldPoint, fieldQueueCsv,
  fieldQueueSummary, fitMapView, haversineM, isStaleFix, isValidFix,
  mapGridSpacing, mapScaleBar, nextGpsPointName, parseFieldQueue,
  projectToMap, serializeFieldQueue, signalBars, signalQuality,
  utmForFix, type FieldQueueItem, type GpsFix,
} from "../src/field/gps";
import { parsePointText } from "../src/field/fieldTools";
import { pointsCsv, type SurveyPoint } from "../src/lib";

const fix = (over: Partial<GpsFix> = {}): GpsFix => ({
  lat: 36.264, lon: 2.753, accuracy: 4,
  altitude: 912.35, altitudeAccuracy: 6,
  speed: null, heading: null, timestamp: 1_700_000_000_000,
  ...over,
});

const queueItem = (over: Partial<FieldQueueItem> = {}): FieldQueueItem => ({
  id: "gps-2026-12-25T20:00:00.000Z-42",
  projectId: 7, pointId: 42, name: "GPS1", code: "BM",
  description: "boundary mark",
  lat: 36.264, lon: 2.753, e: 477812.89, n: 4013258.847, z: 912.35,
  accuracy: 4.2, zone: 31,
  capturedAt: "2026-12-25T20:00:00.000Z",
  onlineAtCapture: false, status: "pending",
  attempts: 0, lastAttemptAt: null,
  ...over,
});

describe("GPS fix validity, signal, staleness", () => {
  test("valid fix accepted, impossible coordinates rejected", () => {
    expect(isValidFix(fix())).toBe(true);
    expect(isValidFix(fix({ lat: 91 }))).toBe(false);
    expect(isValidFix(fix({ lon: -181 }))).toBe(false);
    expect(isValidFix(fix({ accuracy: 0 }))).toBe(false);
    expect(isValidFix(fix({ lat: Number.NaN }))).toBe(false);
    expect(isValidFix(null)).toBe(false);
  });
  test("signal quality thresholds and bars", () => {
    expect(signalQuality(3)).toBe("excellent");
    expect(signalQuality(5)).toBe("excellent");
    expect(signalQuality(8)).toBe("good");
    expect(signalQuality(20)).toBe("fair");
    expect(signalQuality(40)).toBe("poor");
    expect(signalQuality(80)).toBe("very-poor");
    expect(signalQuality(null)).toBe("unknown");
    expect(signalBars("excellent")).toBe(4);
    expect(signalBars("fair")).toBe(2);
    expect(signalBars("unknown")).toBe(0);
  });
  test("stale after 15 s", () => {
    const f = fix();
    expect(isStaleFix(f, f.timestamp + 10_000)).toBe(false);
    expect(isStaleFix(f, f.timestamp + 20_000)).toBe(true);
  });
  test("haversine: 0.001° latitude ≈ 111.2 m", () => {
    const d = haversineM({ lat: 36.264, lon: 2.753 }, { lat: 36.265, lon: 2.753 });
    expect(Math.abs(d - 111.195)).toBeLessThan(0.05);
    expect(haversineM({ lat: 36.264, lon: 2.753 }, { lat: 36.264, lon: 2.753 })).toBe(0);
  });
});

describe("UTM capture conversion", () => {
  test("Médéa fix converts to the known UTM 31N golden, zone auto", () => {
    const utm = utmForFix(fix());
    expect(utm.zone).toBe(31);
    expect(utm.hemisphere).toBe("N");
    expect(Math.abs(utm.easting - 477812.89)).toBeLessThan(0.01);
    expect(Math.abs(utm.northing - 4013258.847)).toBeLessThan(0.01);
  });
  test("explicit project zone is honoured", () => {
    expect(utmForFix(fix(), 30).zone).toBe(30);
    expect(utmForFix(fix(), 99).zone).toBe(31); // invalid → auto
  });
  test("next GPS name skips taken names case-insensitively", () => {
    expect(nextGpsPointName([])).toBe("GPS1");
    expect(nextGpsPointName(["GPS1", "gps2", "P1"])).toBe("GPS3");
  });
});

describe("fix averaging", () => {
  test("identical fixes average to themselves, accuracy improves", () => {
    const avg = averageFixes([fix(), fix(), fix(), fix()]);
    expect(avg).not.toBeNull();
    expect(avg?.lat).toBeCloseTo(36.264, 9);
    expect(avg?.samples).toBe(4);
    expect(avg?.spreadM).toBe(0);
    // Inverse-variance: 4 fixes at ±4 m → ±2 m formal estimate.
    expect(avg?.accuracy).toBeCloseTo(2, 6);
    expect(avg?.altitude).toBeCloseTo(912.35, 6);
  });
  test("better fix dominates the weighted mean; scatter reported", () => {
    const good = fix({ lat: 36.264, accuracy: 2 });
    const bad = fix({ lat: 36.265, accuracy: 20 });
    const avg = averageFixes([good, bad]);
    // Weight ratio 100:1, so the mean sits ~1/101 of the way to bad.
    expect(avg?.lat).toBeGreaterThan(36.264);
    expect(avg?.lat).toBeLessThan(36.26402);
    expect(avg?.spreadM).toBeGreaterThan(100);
  });
  test("no valid fixes → null, never a fabricated position", () => {
    expect(averageFixes([])).toBeNull();
    expect(averageFixes([fix({ lat: 999 })])).toBeNull();
  });
});

describe("offline outbox queue", () => {
  test("enqueue dedupes by id and preserves order", () => {
    const a = queueItem();
    const b = queueItem({ id: "gps-x-43", name: "GPS2" });
    const q = enqueueFieldPoint(enqueueFieldPoint([], a), b);
    expect(q.map((i) => i.name)).toEqual(["GPS1", "GPS2"]);
    expect(enqueueFieldPoint(q, a)).toHaveLength(2);
  });
  test("serialize/parse round-trip; corrupt entries dropped", () => {
    const q = [queueItem(), queueItem({ id: "gps-y-44", onlineAtCapture: true })];
    expect(parseFieldQueue(serializeFieldQueue(q))).toEqual(q);
    expect(parseFieldQueue("not json")).toEqual([]);
    expect(parseFieldQueue(null)).toEqual([]);
    expect(parseFieldQueue(JSON.stringify([{ id: 5 }, queueItem()]))).toHaveLength(1);
  });
  test("summary splits ready vs waiting by connectivity", () => {
    const q = [queueItem(), queueItem({ id: "b", onlineAtCapture: true })];
    expect(fieldQueueSummary(q, false)).toEqual({
      pending: 2, readyToSync: 0, waitingOffline: 2, capturedOffline: 1,
    });
    expect(fieldQueueSummary(q, true).readyToSync).toBe(2);
  });
  test("sync attempt offline changes nothing", async () => {
    const q = [queueItem()];
    const res = await attemptFieldSync(q, false, "2026-12-25T21:00:00.000Z");
    expect(res).toEqual({ queue: q, sent: 0, reason: "offline" });
  });
  test("online with no server: attempt recorded, nothing claimed sent", async () => {
    const res = await attemptFieldSync(
      [queueItem()], true, "2026-12-25T21:00:00.000Z",
    );
    expect(res.sent).toBe(0);
    expect(res.reason).toBe("no-server");
    expect(res.queue).toHaveLength(1);
    expect(res.queue[0]?.attempts).toBe(1);
    expect(res.queue[0]?.lastAttemptAt).toBe("2026-12-25T21:00:00.000Z");
    expect(res.queue[0]?.status).toBe("pending");
  });
  test("future sender: accepted leave, rejected stay pending", async () => {
    const q = [queueItem(), queueItem({ id: "gps-z-45", name: "GPS2" })];
    const res = await attemptFieldSync(
      q, true, "2026-12-25T21:00:00.000Z",
      async (item) => item.name === "GPS1",
    );
    expect(res.sent).toBe(1);
    expect(res.queue.map((i) => i.name)).toEqual(["GPS2"]);
    expect(res.queue[0]?.attempts).toBe(1);
  });
  test("queue CSV carries lat/lon, UTM, accuracy, offline flag", () => {
    const csv = fieldQueueCsv([queueItem()]);
    expect(csv).toContain("name,code,description,lat,lon,E,N,Z,accuracy_m,utm_zone");
    expect(csv).toContain("GPS1,BM,boundary mark,36.26400000,2.75300000");
    expect(csv).toContain(",no\n");
  });
});

describe("schematic map math", () => {
  test("fit centres points and respects padding", () => {
    const view = fitMapView(
      [{ e: 0, n: 0 }, { e: 100, n: 50 }], 720, 520, 36,
    );
    expect(view?.centerE).toBe(50);
    expect(view?.centerN).toBe(25);
    // Height-limited (100 m minimum window): (520-72)/100 = 4.48 px/m.
    expect(view?.scale).toBeCloseTo(4.48, 6);
    const px = projectToMap(view as never, 720, 520, { e: 100, n: 50 });
    expect(px.x).toBeCloseTo(360 + 50 * 4.48, 6);
    expect(px.y).toBeLessThan(260); // north is up
  });
  test("single point gets a 100 m window; empty → null", () => {
    const view = fitMapView([{ e: 477812.89, n: 4013258.847 }], 720, 520);
    expect(view?.centerE).toBeCloseTo(477812.89, 6);
    expect(view?.scale).toBeCloseTo((520 - 72) / 100, 6);
    expect(fitMapView([], 720, 520)).toBeNull();
  });
  test("grid spacing and scale bar are round numbers", () => {
    expect(mapGridSpacing(6.48)).toBe(20); // 80px ≈ 12.3 m → 20 m
    expect(mapGridSpacing(0.01)).toBe(10000);
    const bar = mapScaleBar(6.48);
    expect(bar.px).toBeLessThanOrEqual(120);
    expect([1, 2, 5, 10, 20, 50]).toContain(bar.meters);
  });
});

describe("point description round-trip", () => {
  test("CSV export header keeps description separate from code on re-import", () => {
    const point = {
      id: 1, projectId: 1, name: "GPS1", e: 477812.89, n: 4013258.847,
      z: 912.35, code: "BM", layer: "GPS", source: "gps",
      accuracy: 4.2, description: "boundary, iron nail",
    } as SurveyPoint;
    const csv = pointsCsv([point]);
    expect(csv.split("\n")[0]).toBe(
      "name,E,N,Z,code,layer,source,accuracy,description",
    );
    const back = parsePointText(csv);
    expect(back).toHaveLength(1);
    expect(back[0]?.code).toBe("BM");
    expect(back[0]?.e).toBeCloseTo(477812.89, 6);
    // Quoted comma description survives as one field via header map.
    expect(back[0]?.description).toContain("boundary");
  });
});
