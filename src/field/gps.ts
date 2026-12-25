// Pure field-surveying logic: real GPS fix handling, accuracy/signal
// classification, fix averaging, the offline collection outbox queue,
// and schematic-map projection math. No DOM/React here, so every rule
// is unit-testable with bun test. Coordinates only ever come from the
// device geolocation API (see FieldSurvey.tsx) — nothing here invents
// a position.

import { latLonToUtm, utmZoneForLongitude, type UtmPoint } from "../lib";

/** One real position report from navigator.geolocation. */
export interface GpsFix {
  lat: number;
  lon: number;
  /** Horizontal accuracy radius in metres (68% confidence), as reported. */
  accuracy: number;
  /** Ellipsoidal/approximate altitude in metres, when the device reports it. */
  altitude: number | null;
  altitudeAccuracy: number | null;
  /** Ground speed m/s and heading degrees, when moving. */
  speed: number | null;
  heading: number | null;
  /** Epoch milliseconds of the fix (device clock). */
  timestamp: number;
}

export function isValidFix(fix: GpsFix | null | undefined): fix is GpsFix {
  return !!fix
    && Number.isFinite(fix.lat) && fix.lat >= -90 && fix.lat <= 90
    && Number.isFinite(fix.lon) && fix.lon >= -180 && fix.lon <= 180
    && Number.isFinite(fix.accuracy) && fix.accuracy > 0
    && Number.isFinite(fix.timestamp);
}

export type SignalQuality = "excellent" | "good" | "fair" | "poor" | "very-poor" | "unknown";

/**
 * Phone-GNSS signal quality from the reported accuracy radius.
 * Thresholds are honest for a phone (not RTK): ≤5 m is a strong fix,
 * >50 m is barely usable for surveying notes.
 */
export function signalQuality(accuracy: number | null | undefined): SignalQuality {
  if (accuracy === null || accuracy === undefined || !Number.isFinite(accuracy) || accuracy <= 0) {
    return "unknown";
  }
  if (accuracy <= 5) return "excellent";
  if (accuracy <= 10) return "good";
  if (accuracy <= 25) return "fair";
  if (accuracy <= 50) return "poor";
  return "very-poor";
}

/** 0–4 signal bars for the quality, for a compact indicator. */
export function signalBars(quality: SignalQuality): number {
  switch (quality) {
    case "excellent": return 4;
    case "good": return 3;
    case "fair": return 2;
    case "poor": return 1;
    default: return 0;
  }
}

export function fixAgeSeconds(fix: GpsFix, now: number): number {
  return Math.max(0, (now - fix.timestamp) / 1000);
}

/** A fix older than this is labelled stale in the UI. */
export const STALE_FIX_SECONDS = 15;

export function isStaleFix(fix: GpsFix, now: number): boolean {
  return fixAgeSeconds(fix, now) > STALE_FIX_SECONDS;
}

/** Great-circle distance in metres (mean Earth radius). */
export function haversineM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371008.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface AveragedFix extends GpsFix {
  /** Number of device fixes combined. */
  samples: number;
  /** Farthest sample from the averaged position, metres (scatter). */
  spreadM: number;
}

/**
 * Accuracy-weighted average of a burst of fixes taken standing still
 * (weight 1/accuracy², the standard inverse-variance weighting).
 * Returns null for no valid fixes. The averaged accuracy is the
 * formal inverse-variance estimate, never better than the best
 * single fix by more than the sample count justifies — and the
 * scatter (spreadM) is reported alongside so the surveyor can judge.
 */
export function averageFixes(fixes: GpsFix[]): AveragedFix | null {
  const valid = fixes.filter(isValidFix);
  if (valid.length === 0) return null;
  let wSum = 0;
  let lat = 0;
  let lon = 0;
  let altW = 0;
  let alt = 0;
  for (const fix of valid) {
    const w = 1 / Math.max(1, fix.accuracy) ** 2;
    wSum += w;
    lat += fix.lat * w;
    lon += fix.lon * w;
    if (fix.altitude !== null && Number.isFinite(fix.altitude)) {
      altW += w;
      alt += fix.altitude * w;
    }
  }
  lat /= wSum;
  lon /= wSum;
  const spreadM = valid.reduce(
    (max, fix) => Math.max(max, haversineM({ lat, lon }, fix)),
    0,
  );
  const last = valid[valid.length - 1] as GpsFix;
  return {
    lat,
    lon,
    accuracy: Math.sqrt(1 / wSum),
    altitude: altW > 0 ? alt / altW : null,
    altitudeAccuracy: last.altitudeAccuracy,
    speed: null,
    heading: null,
    timestamp: last.timestamp,
    samples: valid.length,
    spreadM,
  };
}

/** UTM (WGS84) for a fix; zone defaults to the fix's own zone. */
export function utmForFix(fix: GpsFix, zone?: number): UtmPoint {
  const useZone = zone && zone >= 1 && zone <= 60
    ? Math.round(zone)
    : utmZoneForLongitude(fix.lon);
  return latLonToUtm(fix.lat, fix.lon, useZone);
}

/** Next free GPS point name (GPS1, GPS2, …) given existing names. */
export function nextGpsPointName(existing: Iterable<string>): string {
  const taken = new Set([...existing].map((n) => n.trim().toUpperCase()));
  for (let i = 1; ; i++) {
    const name = `GPS${i}`;
    if (!taken.has(name)) return name;
  }
}

// ---------------- Offline collection outbox ----------------
//
// Captured points are saved to the project on-device immediately
// (reliable local storage, works with no coverage). The outbox is the
// queue of captures awaiting a future account/server sync: TOPOX has
// no server sync yet, so entries honestly stay "pending" — going
// online only makes them ready to sync, it does not upload anything.
// Export (CSV/TXT/DXF) is the manual transfer path until then.

export interface FieldQueueItem {
  /** Stable id, e.g. `gps-<capturedAt>-<pointId>`; dedupes re-enqueue. */
  id: string;
  projectId: number;
  pointId: number | null;
  name: string;
  code: string | null;
  description: string | null;
  lat: number;
  lon: number;
  e: number;
  n: number;
  z: number | null;
  accuracy: number;
  zone: number;
  capturedAt: string;
  /** Was the device online when the point was captured? */
  onlineAtCapture: boolean;
  status: "pending";
  attempts: number;
  lastAttemptAt: string | null;
}

export const FIELD_QUEUE_KEY = "topox-field-queue-v1";
export const FIELD_QUEUE_EVENT = "topox:field-queue-changed";

function isQueueItem(v: unknown): v is FieldQueueItem {
  if (!v || typeof v !== "object") return false;
  const item = v as Partial<FieldQueueItem>;
  return typeof item.id === "string" && item.id.length > 0
    && typeof item.projectId === "number"
    && typeof item.name === "string"
    && Number.isFinite(item.lat) && Number.isFinite(item.lon)
    && Number.isFinite(item.e) && Number.isFinite(item.n)
    && typeof item.capturedAt === "string";
}

/** Parse the stored outbox; corrupt/foreign entries are dropped. */
export function parseFieldQueue(raw: string | null | undefined): FieldQueueItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isQueueItem).map((item) => ({
      ...item,
      pointId: typeof item.pointId === "number" ? item.pointId : null,
      code: typeof item.code === "string" ? item.code : null,
      description: typeof item.description === "string" ? item.description : null,
      z: typeof item.z === "number" && Number.isFinite(item.z) ? item.z : null,
      accuracy: Number.isFinite(item.accuracy) ? item.accuracy : 0,
      zone: Number.isFinite(item.zone) ? item.zone : utmZoneForLongitude(item.lon),
      onlineAtCapture: item.onlineAtCapture === true,
      status: "pending" as const,
      attempts: Number.isFinite(item.attempts) ? Math.max(0, Math.round(item.attempts)) : 0,
      lastAttemptAt: typeof item.lastAttemptAt === "string" ? item.lastAttemptAt : null,
    }));
  } catch {
    return [];
  }
}

export function serializeFieldQueue(queue: FieldQueueItem[]): string {
  return JSON.stringify(queue);
}

/** Append a capture to the outbox; same id twice is a no-op. */
export function enqueueFieldPoint(
  queue: FieldQueueItem[],
  item: FieldQueueItem,
): FieldQueueItem[] {
  if (queue.some((q) => q.id === item.id)) return queue;
  return [...queue, item];
}

export interface FieldQueueSummary {
  pending: number;
  /** Pending and currently online: ready the moment sync exists. */
  readyToSync: number;
  /** Pending and currently offline: waiting for coverage. */
  waitingOffline: number;
  capturedOffline: number;
}

export function fieldQueueSummary(
  queue: FieldQueueItem[],
  online: boolean,
): FieldQueueSummary {
  const pending = queue.length;
  return {
    pending,
    readyToSync: online ? pending : 0,
    waitingOffline: online ? 0 : pending,
    capturedOffline: queue.filter((q) => !q.onlineAtCapture).length,
  };
}

export interface FieldSyncResult {
  queue: FieldQueueItem[];
  sent: number;
  /** Why nothing was sent, when sent is 0. */
  reason: "offline" | "no-server" | "empty" | null;
}

/**
 * Attempt to flush the outbox. With no `sender` (TOPOX today: no
 * account/server sync) entries stay pending and only the attempt is
 * recorded — the UI must say so, never claim an upload. A future
 * server sync passes a sender; entries it accepts leave the queue,
 * entries it rejects stay pending for the next attempt.
 */
export async function attemptFieldSync(
  queue: FieldQueueItem[],
  online: boolean,
  now: string,
  sender?: (item: FieldQueueItem) => Promise<boolean>,
): Promise<FieldSyncResult> {
  if (queue.length === 0) return { queue, sent: 0, reason: "empty" };
  if (!online) return { queue, sent: 0, reason: "offline" };
  if (!sender) {
    return {
      queue: queue.map((item) => ({
        ...item,
        attempts: item.attempts + 1,
        lastAttemptAt: now,
      })),
      sent: 0,
      reason: "no-server",
    };
  }
  const remaining: FieldQueueItem[] = [];
  let sent = 0;
  for (const item of queue) {
    let accepted = false;
    try {
      accepted = await sender(item);
    } catch {
      accepted = false;
    }
    if (accepted) {
      sent += 1;
    } else {
      remaining.push({ ...item, attempts: item.attempts + 1, lastAttemptAt: now });
    }
  }
  return { queue: remaining, sent, reason: sent > 0 ? null : "no-server" };
}

/** Outbox as CSV for manual transfer (the sync path that exists today). */
export function fieldQueueCsv(queue: FieldQueueItem[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = ["name,code,description,lat,lon,E,N,Z,accuracy_m,utm_zone,captured_at,online_at_capture"];
  for (const q of queue) {
    rows.push([
      esc(q.name), esc(q.code ?? ""), esc(q.description ?? ""),
      q.lat.toFixed(8), q.lon.toFixed(8),
      q.e.toFixed(3), q.n.toFixed(3),
      q.z === null ? "" : q.z.toFixed(3),
      q.accuracy.toFixed(1), String(q.zone),
      q.capturedAt, q.onlineAtCapture ? "yes" : "no",
    ].join(","));
  }
  return rows.join("\n") + "\n";
}

// ---------------- Schematic map math ----------------
//
// The field map is an offline SVG plot in UTM metres (no tile
// server): north up, grid lines at a round spacing, scale bar.
// Map tiles would need internet and are deliberately not faked.

export interface MapView {
  centerE: number;
  centerN: number;
  /** Screen pixels per metre. */
  scale: number;
}

export interface MapPoint { e: number; n: number }

/** Fit all points (plus margin) into a width×height viewport. */
export function fitMapView(
  points: MapPoint[],
  width: number,
  height: number,
  paddingPx = 36,
): MapView | null {
  const valid = points.filter((p) => Number.isFinite(p.e) && Number.isFinite(p.n));
  if (valid.length === 0 || width <= 0 || height <= 0) return null;
  const es = valid.map((p) => p.e);
  const ns = valid.map((p) => p.n);
  const minE = Math.min(...es);
  const maxE = Math.max(...es);
  const minN = Math.min(...ns);
  const maxN = Math.max(...ns);
  // A single point (or identical points) gets a 100 m window so the
  // accuracy circle and grid stay meaningful.
  const spanE = Math.max(maxE - minE, 100);
  const spanN = Math.max(maxN - minN, 100);
  const scale = Math.min(
    (width - paddingPx * 2) / spanE,
    (height - paddingPx * 2) / spanN,
  );
  return {
    centerE: (minE + maxE) / 2,
    centerN: (minN + maxN) / 2,
    scale: Math.max(scale, 1e-6),
  };
}

export function projectToMap(
  view: MapView,
  width: number,
  height: number,
  p: MapPoint,
): { x: number; y: number } {
  return {
    x: width / 2 + (p.e - view.centerE) * view.scale,
    y: height / 2 - (p.n - view.centerN) * view.scale,
  };
}

/** Round grid spacing (1/2/5 × 10^k metres) near the target pixels. */
export function mapGridSpacing(scale: number, targetPx = 80): number {
  if (!Number.isFinite(scale) || scale <= 0) return 100;
  const raw = targetPx / scale;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const step of [1, 2, 5, 10]) {
    if (step * pow >= raw) return step * pow;
  }
  return 10 * pow;
}

/** Longest round scale-bar length that fits maxPx at this scale. */
export function mapScaleBar(
  scale: number,
  maxPx = 120,
): { meters: number; px: number } {
  const spacing = mapGridSpacing(scale, maxPx);
  const meters = spacing * scale <= maxPx ? spacing : spacing / 2;
  return { meters, px: meters * scale };
}
