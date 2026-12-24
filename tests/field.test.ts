// Golden tests for the field gaps: TXT point variants, KML/KMZ,
// OCR cleanup, coordinate readout and plan annotation persistence.
import { describe, expect, test } from "bun:test";
import {
  coordinateReadout, extractKmzKml, formatPointText, parseKmlFeatures,
  parseOcrPointText, parsePlanAnnotations, parsePointText,
  pointsFromKmlFeatures, pointsToKml, serializePlanAnnotations,
} from "../src/field/fieldTools";

describe("TXT/CSV point variants", () => {
  test("P E N Z space separated with code", () => {
    const pts = parsePointText("P1 512340.125 4056789.440 912.350 BM\nP2 512385.600 4056789.440 913.100");
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ name: "P1", e: 512340.125, n: 4056789.44, z: 912.35, code: "BM" });
    expect(pts[1]?.z).toBe(913.1);
  });
  test("P N E Z auto-detected from UTM magnitudes", () => {
    const pts = parsePointText("BM1,4056789.440,512340.125,912.350");
    expect(pts[0]?.e).toBe(512340.125);
    expect(pts[0]?.n).toBe(4056789.44);
  });
  test("header row name,N,E,Z and semicolon decimal commas", () => {
    const pts = parsePointText("name;N;E;Z\nA1;4056789,440;512340,125;912,350");
    expect(pts[0]).toEqual({ name: "A1", e: 512340.125, n: 4056789.44, z: 912.35, code: null });
  });
  test("E N Z without names, explicit NEZ order", () => {
    expect(parsePointText("512340.125 4056789.440 912.35")[0]?.name).toBe("P1");
    const pts = parsePointText("4056789.440 512340.125", "NEZ");
    expect(pts[0]?.e).toBe(512340.125);
    expect(pts[0]?.z).toBeNull();
  });
  test("format round-trips P N E Z", () => {
    const text = formatPointText(
      [{ name: "P1", e: 512340.125, n: 4056789.44, z: 912.35, code: "BM" }],
      "PNEZ",
    );
    expect(text).toBe("P1 4056789.440 512340.125 912.350 BM\n");
    expect(parsePointText(text, "PNEZ")[0]?.e).toBe(512340.125);
  });
});

describe("KML/KMZ", () => {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>BM1</name><description>Iron nail</description>
<Point><coordinates>2.75300000,36.26400000,912.35</coordinates></Point></Placemark>
<Placemark><name>Boundary</name><LineString><coordinates>
2.753,36.264,0 2.754,36.264,0 2.754,36.265,0
</coordinates></LineString></Placemark>
<Placemark><name>Parcel</name><Polygon><outerBoundaryIs><LinearRing><coordinates>
2.753,36.264,0 2.754,36.264,0 2.754,36.265,0 2.753,36.264,0
</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;

  test("point/line/polygon features projected to UTM 31N", () => {
    const { features, zone } = parseKmlFeatures(kml);
    expect(zone).toBe(31);
    expect(features.map((f) => f.kind)).toEqual(["point", "line", "polygon"]);
    // Médéa golden from the UTM calculator tests.
    expect(Math.abs((features[0]?.utm[0]?.e ?? 0) - 477812.89)).toBeLessThan(0.01);
    expect(Math.abs((features[0]?.utm[0]?.n ?? 0) - 4013258.847)).toBeLessThan(0.01);
    expect(features[0]?.utm[0]?.z).toBe(912.35);
    expect(pointsFromKmlFeatures(features, false)).toHaveLength(1);
    expect(pointsFromKmlFeatures(features, true)).toHaveLength(1 + 3 + 4);
  });

  test("pointsToKml round-trips through the parser", () => {
    const out = pointsToKml([{ name: "P1", e: 477812.89, n: 4013258.847, z: 912.35 }], 31);
    const { features } = parseKmlFeatures(out);
    expect(Math.abs((features[0]?.coords[0]?.lat ?? 0) - 36.264)).toBeLessThan(1e-6);
    expect(Math.abs((features[0]?.coords[0]?.lon ?? 0) - 2.753)).toBeLessThan(1e-6);
  });

  test("KMZ (stored zip entry) extracts doc.kml", async () => {
    const name = new TextEncoder().encode("doc.kml");
    const data = new TextEncoder().encode(kml);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const centralOffset = 30 + name.length + data.length;
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, 1, true);
    eocd.setUint16(10, 1, true);
    eocd.setUint32(12, 46 + name.length, true);
    eocd.setUint32(16, centralOffset, true);
    const zip = new Uint8Array([
      ...new Uint8Array(local.buffer), ...name, ...data,
      ...new Uint8Array(central.buffer), ...name,
      ...new Uint8Array(eocd.buffer),
    ]);
    expect(await extractKmzKml(zip)).toBe(kml);
  });
});

describe("OCR cleanup + coordinate readout + annotations", () => {
  test("OCR rows: index dropped, O→0 inside numbers", () => {
    const pts = parseOcrPointText(
      "1 P1 51234O.125 4056789.44O 912.350\n2 P2 512385.600 4056789.440 913.100",
    );
    expect(pts).toHaveLength(2);
    expect(pts[0]?.e).toBe(512340.125);
    expect(pts[1]?.name).toBe("P2");
  });
  test("readout gives UTM + lat/lon + Google Maps link", () => {
    const r = coordinateReadout(477812.89, 4013258.847, 31);
    expect(r).not.toBeNull();
    expect(Math.abs((r?.lat ?? 0) - 36.264)).toBeLessThan(1e-6);
    expect(r?.mapsUrl).toContain("google.com/maps");
    expect(r?.copyText).toContain("UTM 31N");
    expect(coordinateReadout(10, 20, 31)).toBeNull(); // local grid
  });
  test("legacy bare-array pins and new object format both parse", () => {
    const legacy = parsePlanAnnotations(
      JSON.stringify([{ e: 1, n: 2, text: "old", at: "" }]),
    );
    expect(legacy.notes[0]?.text).toBe("old");
    const round = parsePlanAnnotations(serializePlanAnnotations({
      notes: [{ id: "a", e: 1, n: 2, text: "n", at: "" }],
      measurements: [{
        id: "m", mode: "distance",
        points: [{ e: 0, n: 0 }, { e: 3, n: 4 }],
        label: "5.000 m", at: "",
      }],
      pdfPins: [{ id: "p", page: 2, x: 0.5, y: 0.25, text: "check", at: "" }],
    }));
    expect(round.measurements[0]?.label).toBe("5.000 m");
    expect(round.pdfPins[0]?.page).toBe(2);
  });
});
