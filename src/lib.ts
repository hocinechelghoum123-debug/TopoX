// Shared formatting + survey math for TOPOX (مسّاحي).
// Bearings (gisement) are measured clockwise from North, in degrees 0–360.

import type { ApiResponse } from "./api";
import type { api } from "./api";
import type { Lang } from "./i18n-data";

export type { Lang };

export type State = ApiResponse<typeof api, "getState">;
export type Project = State["projects"][number];
export type Client = State["clients"][number];
export type Attachment = State["attachments"][number];
export type ProjectEvent = State["projectEvents"][number];
export type SurveyPoint = State["points"][number];
export type Note = State["notes"][number];
export type Task = State["tasks"][number];
export type Calculation = State["calculations"][number];
export type Job = State["jobs"][number];
export type QuantityItem = State["quantityItems"][number];
export type Equipment = State["equipment"][number];
export type LibraryItem = State["library"][number];
export type Sketch = State["sketches"][number];
export type Benchmark = State["benchmarks"][number];
export type SiteNote = State["siteNotes"][number];
export type AngleUnit = State["settings"]["angleUnit"];
export type Subscription = State["settings"]["subscription"];

// ---------- UI preferences (settings screen) ----------

export type SnapKind = "END" | "MID" | "CEN" | "INT" | "PER" | "TAN" | "NEA" | "QUA" | "NOD";

export interface Prefs {
  coordOrder: "EN" | "NE";
  lengthUnit: "m" | "cm" | "mm";
  areaUnit: "m2" | "are" | "ha";
  theme: "auto" | "day" | "night" | "sun";
  pointSymbol: "cross" | "circle" | "triangle" | "square";
  pointSize: "S" | "M" | "L";
  cursorSize: "S" | "M" | "L";
  floatingEnabled: boolean;
  floatingSize: "S" | "M" | "L";
  floatingOpacity: number; // percent 20–100
  snaps: Record<SnapKind, boolean>;
  magnifier: boolean;
  magnifierZoom: number; // 2–5
  copyTemplate: string;
  digits: "western" | "arabic";
  hints: boolean;
  autosaveLibrary: boolean;
  reminder: "off" | "evening7" | "daily";
  hideExamples: boolean;
  // Smart Print template (company name/logo live in settings).
  printPaper: "A4" | "A3" | "Letter";
  printOrientation: "auto" | "portrait" | "landscape";
  printMonochrome: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  coordOrder: "EN",
  lengthUnit: "m",
  areaUnit: "m2",
  theme: "auto",
  pointSymbol: "cross",
  pointSize: "M",
  cursorSize: "M",
  floatingEnabled: true,
  floatingSize: "M",
  floatingOpacity: 92,
  snaps: { END: true, MID: true, CEN: true, INT: true, PER: true, TAN: true, NEA: true, QUA: true, NOD: true },
  magnifier: true,
  magnifierZoom: 3,
  copyTemplate: "{name} E={E} N={N} Z={Z}",
  digits: "western",
  hints: true,
  autosaveLibrary: false,
  reminder: "off",
  hideExamples: false,
  printPaper: "A4",
  printOrientation: "auto",
  printMonochrome: false,
};

/** Merge the stored JSON over defaults, ignoring wrong-typed values. */
export function mergePrefs(raw: unknown): Prefs {
  const out: Prefs = { ...DEFAULT_PREFS, snaps: { ...DEFAULT_PREFS.snaps } };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  const pick = <K extends keyof Prefs>(key: K, allowed: readonly Prefs[K][]) => {
    if (allowed.includes(r[key] as Prefs[K])) out[key] = r[key] as Prefs[K];
  };
  pick("coordOrder", ["EN", "NE"]);
  pick("lengthUnit", ["m", "cm", "mm"]);
  pick("areaUnit", ["m2", "are", "ha"]);
  pick("theme", ["auto", "day", "night", "sun"]);
  pick("printPaper", ["A4", "A3", "Letter"]);
  pick("printOrientation", ["auto", "portrait", "landscape"]);
  pick("pointSymbol", ["cross", "circle", "triangle", "square"]);
  pick("pointSize", ["S", "M", "L"]);
  pick("cursorSize", ["S", "M", "L"]);
  pick("floatingSize", ["S", "M", "L"]);
  pick("digits", ["western", "arabic"]);
  pick("reminder", ["off", "evening7", "daily"]);
  for (const key of ["floatingEnabled", "magnifier", "hints", "autosaveLibrary", "hideExamples", "printMonochrome"] as const) {
    if (typeof r[key] === "boolean") out[key] = r[key] as boolean;
  }
  if (typeof r.floatingOpacity === "number") {
    out.floatingOpacity = Math.min(100, Math.max(20, Math.round(r.floatingOpacity)));
  }
  if (typeof r.magnifierZoom === "number") {
    out.magnifierZoom = Math.min(5, Math.max(2, Math.round(r.magnifierZoom)));
  }
  if (typeof r.copyTemplate === "string" && r.copyTemplate.trim()) {
    out.copyTemplate = r.copyTemplate.slice(0, 200);
  }
  if (r.snaps && typeof r.snaps === "object") {
    const snaps = r.snaps as Record<string, unknown>;
    for (const kind of Object.keys(out.snaps) as SnapKind[]) {
      if (typeof snaps[kind] === "boolean") out.snaps[kind] = snaps[kind] as boolean;
    }
  }
  return out;
}

// Digit style (Western 123 / Arabic-Indic ١٢٣), set once from prefs so
// every fmt() call follows the setting.
let digitMode: "western" | "arabic" = "western";
export function setDigitMode(mode: "western" | "arabic"): void {
  digitMode = mode;
}
export function localizeDigits(text: string): string {
  if (digitMode !== "arabic") return text;
  return text.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)] ?? d);
}
/** A plain count/number rendered in the chosen digit style. */
export function num(n: number): string {
  return localizeDigits(String(n));
}

export function convertLength(meters: number, unit: Prefs["lengthUnit"]): number {
  return unit === "cm" ? meters * 100 : unit === "mm" ? meters * 1000 : meters;
}
export function convertArea(m2: number, unit: Prefs["areaUnit"]): number {
  return unit === "are" ? m2 / 100 : unit === "ha" ? m2 / 10000 : m2;
}
export const AREA_UNIT_LABEL: Record<Prefs["areaUnit"], string> = {
  m2: "m²", are: "آر", ha: "هكتار",
};

/**
 * Pro features (DXF, report export, unlimited projects, backup) are locked
 * only in preview mode with a free/expired status. Owner mode (preview
 * off, the default) always has full access — the owner is never locked
 * out of his own app, and downgrade simulation never deletes data.
 */
export function proFeaturesLocked(sub: Subscription): boolean {
  return sub.previewMode && sub.status !== "trial" && sub.status !== "pro";
}

export const STATUS_LABELS: Record<Project["status"], string> = {
  active: "جارٍ",
  done: "منتهٍ",
  paused: "متوقف مؤقتاً",
};

export const CATEGORY_LABELS: Record<Equipment["category"], string> = {
  "total-station": "محطة شاملة — Station totale",
  gps: "GPS / GNSS",
  level: "ميزان — Niveau",
  prism: "عاكس — Prisme",
  tripod: "حامل ثلاثي — Trépied",
  accessories: "ملحقات — Accessoires",
};

export const FOLDER_LABELS: Record<LibraryItem["folder"], string> = {
  pdf: "PDF",
  images: "الصور",
  reports: "التقارير",
  points: "نصوص ونقاط",
  examples: "أمثلة",
};

export const CALC_LABELS: Record<string, string> = {
  "distance-bearing": "المسافة والاتجاه",
  "point-from": "نقطة من نقطة",
  area: "المساحة بالإحداثيات",
  slope: "الميل بين منسوبين",
  "level-hi": "الميزانية — HI",
  angle: "تحويل الزوايا",
  "intersect-bb": "تقاطع اتجاه × اتجاه",
  "intersect-dd": "تقاطع مسافة × مسافة",
  "free-station": "محطة حرة — Station libre",
  traverse: "تسوية المضلع المساحي",
  "traverse-polygon": "تسوية المضلع المساحي",
  stakeout: "التوقيع — Implantation",
  curve: "عناصر منحنى دائري",
  earthwork: "حجوم الحفر والردم",
  utm: "تحويل UTM ↔ Lat/Lon",
  "setup-check": "فحص تمركز المحطة",
  "area-report": "تقرير قياس مساحة",
  "dxf-measure": "قياس على المخطط",
  "survey-report": "تقرير رفع",
  "quantities-report": "تقرير كميات",
  benchmarks: "البنش ماركات ونقاط التحكم",
  "site-notes": "ملاحظات الموقع",
  "equipment-receipt": "وصل تسليم أجهزة",
  "level-book": "دفتر الميزانية",
  "two-peg": "فحص الليفل Two-Peg",
  "grid-leveling": "الميزانية الشبكية",
  "profile-grade": "المقطع الطولي وخط التصميم",
  "link-traverse": "الترافيرس الرابط",
  "two-face": "الزوايا بالوجهين",
  "building-height": "ارتفاع مبنى أو برج",
  "vertical-curve": "المنحنى الرأسي",
  subdivide: "تقسيم الأراضي",
  contours: "خطوط الكنتور",
  stockpile: "حجم الستاكات",
  "units-scale": "الوحدات ومقياس الرسم",
  "tape-corrections": "تصحيحات الشريط",
  "curvature-refraction": "الكروية والانكسار",
  stadia: "التاكيومتري Stadia",
  compass: "البوصلة والانحراف",
  "pipe-invert": "الأنابيب — مناسيب القعر",
  "road-section": "المقطع العرضي للطريق",
  chainage: "التسلسل والإزاحة Chainage",
};

/** Which tool a report type belongs to (Reports filter). */
export const REPORT_TOOLS: Record<string, string> = {
  "quantities-report": "quantities",
  benchmarks: "benchmarks",
  "site-notes": "site-notes",
  "equipment-receipt": "equipment",
  "survey-report": "survey",
};
export function reportTool(type: string): string {
  return REPORT_TOOLS[type] ?? "calculators";
}
export const REPORT_SOURCE_LABELS: Record<string, string> = {
  calculators: "حقيبة المساح",
  quantities: "الكميات والمواد",
  benchmarks: "البنش مارك",
  "site-notes": "الملاحظات",
  equipment: "الأجهزة والمعدات",
  survey: "تقرير رفع",
};

/** Parse a user-typed number; accepts comma decimal separator. NaN if empty/invalid. */
export function parseNum(s: string): number {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  // Strict decimal (optional exponent): rejects hex, "12abc", "1.2.3", "".
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
  return Number(t);
}

export function fmt(n: number, decimals = 3): string {
  if (!Number.isFinite(n)) return "—";
  return localizeDigits(n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }));
}

/** Currency in Algerian dinars, grouped per interface locale. */
export function fmtDA(n: number, lang: Lang = "ar"): string {
  const locale = lang === "fr" ? "fr-DZ" : lang === "en" ? "en-GB" : "en-US";
  const amount = n.toLocaleString(locale, { maximumFractionDigits: 2 });
  return `${localizeDigits(amount)} ${lang === "ar" ? "دج" : "DA"}`;
}

function dateLocale(lang: Lang): string {
  if (lang === "fr") return "fr-DZ";
  if (lang === "en") return "en-GB";
  return digitMode === "arabic" ? "ar-DZ-u-nu-arab" : "ar-DZ-u-nu-latn";
}

export function todayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Whole days from today until a YYYY-MM-DD date (negative = past). */
export function daysUntil(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function formatDate(lang: Lang, iso: string): string {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(dateLocale(lang), {
    day: "numeric", month: "long", year: "numeric",
  }).format(d);
}

export function formatDateTime(lang: Lang, iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(dateLocale(lang), {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  }).format(d);
}

// ---------- Survey math ----------

export interface DistanceBearing {
  distance: number;
  bearingDeg: number; // 0–360, clockwise from North
  dE: number;
  dN: number;
}

export function distanceBearing(e1: number, n1: number, e2: number, n2: number): DistanceBearing {
  const dE = e2 - e1;
  const dN = n2 - n1;
  const distance = Math.hypot(dE, dN);
  // Bearing of coincident points is undefined — never report a false 0° (north).
  let bearingDeg = distance === 0 ? NaN : (Math.atan2(dE, dN) * 180) / Math.PI;
  if (bearingDeg < 0) bearingDeg += 360;
  return { distance, bearingDeg, dE, dN };
}

export function pointFrom(e: number, n: number, distance: number, bearingDeg: number): { e: number; n: number } {
  const rad = (bearingDeg * Math.PI) / 180;
  return { e: e + distance * Math.sin(rad), n: n + distance * Math.cos(rad) };
}

/** Shoelace area (absolute) + perimeter for a closed polygon of E/N points. */
export function polygonArea(pts: { e: number; n: number }[]):
  { area: number; perimeter: number; signedArea: number; twiceArea: number } {
  let twice = 0;
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!a || !b) continue;
    twice += a.e * b.n - b.e * a.n;
    perimeter += Math.hypot(b.e - a.e, b.n - a.n);
  }
  // signedArea > 0 for CCW (E/N axes), < 0 for CW; twiceArea is the raw
  // shoelace sum Σ(Ei·Ni+1 − Ei+1·Ni), exposed for step-by-step display.
  return { area: Math.abs(twice) / 2, perimeter, signedArea: twice / 2, twiceArea: twice };
}

export interface Slope {
  rise: number; // z2 - z1
  percent: number; // rise / horizontal distance × 100
  degrees: number;
  ratioText: string; // 1 : x
}

export function slope(z1: number, z2: number, horizontalDistance: number): Slope {
  const rise = z2 - z1;
  const percent = (rise / horizontalDistance) * 100;
  const degrees = (Math.atan2(rise, horizontalDistance) * 180) / Math.PI;
  const ratioText = rise === 0 ? "مستوٍ تماماً" : `1 : ${fmt(Math.abs(horizontalDistance / rise), 2)}`;
  return { rise, percent, degrees, ratioText };
}

/** Height of instrument: HI = benchmark RL + backsight; RL = HI − foresight. */
export function levelHI(benchmarkRL: number, backsight: number, foresights: number[]): { hi: number; levels: number[] } {
  const hi = benchmarkRL + backsight;
  return { hi, levels: foresights.map((fs) => hi - fs) };
}

export function dmsToDecimal(deg: number, min: number, sec: number): number {
  const sign = deg < 0 ? -1 : 1;
  return sign * (Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sec) / 3600);
}

/** Professional DMS entry: minutes/seconds must be in [0, 60). */
export function isValidDMS(deg: number, min: number, sec: number): boolean {
  return [deg, min, sec].every(Number.isFinite)
    && min >= 0 && min < 60 && sec >= 0 && sec < 60;
}

export function decimalToDMS(decimal: number): { deg: number; min: number; sec: number } {
  const sign = decimal < 0 ? -1 : 1;
  const abs = Math.abs(decimal);
  let deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  let min = Math.floor(minFloat);
  let sec = (minFloat - min) * 60;
  // Carry rounding so we never print 60″ or 60′.
  sec = Math.round(sec * 100) / 100;
  if (sec >= 60) { sec = 0; min += 1; }
  if (min >= 60) { min = 0; deg += 1; }
  return { deg: sign * deg, min, sec };
}

export function formatDMS(decimal: number): string {
  if (!Number.isFinite(decimal)) return "—";
  const { deg, min, sec } = decimalToDMS(decimal);
  const secText = sec.toFixed(2).padStart(5, "0");
  return localizeDigits(`${deg}°${String(min).padStart(2, "0")}′${secText}″`);
}

export function formatAngle(decimalDeg: number, unit: AngleUnit): string {
  if (!Number.isFinite(decimalDeg)) return "—";
  if (unit === "dms") return formatDMS(decimalDeg);
  if (unit === "grad") return `${fmt((decimalDeg * 200) / 180, 4)} gon`;
  return `${fmt(decimalDeg, 6)}°`;
}

// ---------- COGO: intersections, free station, traverse, stakeout ----------

export interface EN { e: number; n: number }

export function norm360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed smallest difference a − b in degrees, in (−180, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = norm360(a - b);
  return d > 180 ? d - 360 : d;
}

function bearingUnit(bearingDeg: number): EN {
  const rad = (bearingDeg * Math.PI) / 180;
  return { e: Math.sin(rad), n: Math.cos(rad) };
}

/** Intersection of two bearing rays. Null when (near-)parallel. */
export function intersectBearingBearing(
  a: EN, bearingA: number, b: EN, bearingB: number,
): { point: EN; distA: number; distB: number; intersectionAngleDeg: number } | null {
  const u = bearingUnit(bearingA);
  const v = bearingUnit(bearingB);
  const cross = u.e * v.n - u.n * v.e;
  if (Math.abs(cross) < 1e-12) return null;
  const de = b.e - a.e;
  const dn = b.n - a.n;
  const t = (de * v.n - dn * v.e) / cross;
  const s = (de * u.n - dn * u.e) / cross;
  // Angle at which the rays cross (0–180°); near 0/180 the fix is weak.
  const intersectionAngleDeg = Math.abs(angleDiff(bearingB, bearingA));
  return { point: { e: a.e + t * u.e, n: a.n + t * u.n }, distA: t, distB: s, intersectionAngleDeg };
}

/**
 * Intersection of two distance circles. `side` picks the solution left or
 * right of the directed line A→B. Null when circles do not meet.
 */
export function intersectDistanceDistance(
  a: EN, distA: number, b: EN, distB: number, side: "left" | "right",
): { point: EN; other: EN; baseDistance: number; height: number } | null {
  const de = b.e - a.e;
  const dn = b.n - a.n;
  const d = Math.hypot(de, dn);
  if (d === 0 || distA < 0 || distB < 0) return null;
  if (d > distA + distB || d < Math.abs(distA - distB)) return null;
  const x = (distA * distA - distB * distB + d * d) / (2 * d);
  const h2 = distA * distA - x * x;
  if (h2 < -1e-9) return null;
  const h = Math.sqrt(Math.max(0, h2));
  const ux = de / d;
  const un = dn / d;
  // Left of A→B in plan (E east, N north) is the CCW perpendicular.
  const px = -un;
  const pn = ux;
  const base = { e: a.e + x * ux, n: a.n + x * un };
  const sign = side === "left" ? 1 : -1;
  return {
    point: { e: base.e + sign * h * px, n: base.n + sign * h * pn },
    other: { e: base.e - sign * h * px, n: base.n - sign * h * pn },
    baseDistance: d,
    height: h,
  };
}

export interface FreeStation {
  station: EN;
  /** Add to an observed direction to get its bearing (gisement). */
  orientationCorrection: number;
  bearingToA: number;
  bearingToB: number;
  /** Observed direction to B minus the direction predicted from A, degrees. */
  residualB: number;
  angleASB: number;
}

/**
 * Two-point free station (station libre): unknown station S observed with
 * distances to two known points A and B plus horizontal directions to both.
 * Position by distance–distance intersection; orientation from A; the
 * direction to B gives an independent angular residual (control).
 */
export function freeStation(
  a: EN, b: EN, distSA: number, distSB: number,
  dirToA: number, dirToB: number, side: "left" | "right",
): FreeStation | null {
  const hit = intersectDistanceDistance(a, distSA, b, distSB, side);
  if (!hit) return null;
  const s = hit.point;
  const bearingToA = distanceBearing(s.e, s.n, a.e, a.n).bearingDeg;
  const bearingToB = distanceBearing(s.e, s.n, b.e, b.n).bearingDeg;
  const correction = angleDiff(bearingToA, dirToA);
  const predictedDirB = norm360(bearingToB - correction);
  return {
    station: s,
    orientationCorrection: norm360(correction),
    bearingToA,
    bearingToB,
    residualB: angleDiff(dirToB, predictedDirB),
    angleASB: Math.abs(angleDiff(bearingToB, bearingToA)),
  };
}

export interface TraverseLeg { bearingDeg: number; distance: number }

export interface TraverseResult {
  /** Unadjusted closing point reached from start through all legs. */
  computedEnd: EN;
  misclosureE: number;
  misclosureN: number;
  linearMisclosure: number;
  totalLength: number;
  /** Denominator X of relative precision 1:X; Infinity when perfect. */
  precisionDenominator: number;
  /** Bowditch-adjusted station coordinates, start first, known end last. */
  adjusted: EN[];
  unadjusted: EN[];
}

/**
 * Traverse closure + Bowditch (compass rule) adjustment: the misclosure is
 * distributed in proportion to leg length along the traverse.
 */
export function traverseBowditch(start: EN, knownEnd: EN, legs: TraverseLeg[]): TraverseResult {
  const unadjusted: EN[] = [start];
  let cur = start;
  let totalLength = 0;
  for (const leg of legs) {
    cur = pointFrom(cur.e, cur.n, leg.distance, leg.bearingDeg);
    unadjusted.push(cur);
    totalLength += leg.distance;
  }
  const misclosureE = cur.e - knownEnd.e;
  const misclosureN = cur.n - knownEnd.n;
  const linearMisclosure = Math.hypot(misclosureE, misclosureN);
  const adjusted: EN[] = [];
  let travelled = 0;
  for (let i = 0; i < unadjusted.length; i++) {
    if (i > 0) travelled += legs[i - 1]?.distance ?? 0;
    const ratio = totalLength > 0 ? travelled / totalLength : 0;
    const p = unadjusted[i] ?? start;
    adjusted.push({ e: p.e - misclosureE * ratio, n: p.n - misclosureN * ratio });
  }
  return {
    computedEnd: cur,
    misclosureE,
    misclosureN,
    linearMisclosure,
    totalLength,
    precisionDenominator: linearMisclosure > 0 ? totalLength / linearMisclosure : Infinity,
    adjusted,
    unadjusted,
  };
}


export interface PolygonTraverseStation {
  name: string;
  observedAngleDeg: number;
  distanceToNext: number;
}

export interface PolygonTraverseRow extends PolygonTraverseStation {
  correctedAngleDeg: number;
  bearingDeg: number;
  dN: number;
  dE: number;
  corrN: number;
  corrE: number;
  adjustedDN: number;
  adjustedDE: number;
  /** Adjusted coordinates of this station (start of its outgoing leg). */
  n: number;
  e: number;
  /** Unadjusted coordinates of this station. */
  rawN: number;
  rawE: number;
}

export interface PolygonTraverseResult {
  rows: PolygonTraverseRow[];
  stationCount: number;
  observedAngleSumDeg: number;
  theoreticalAngleSumDeg: number;
  angularMisclosureDeg: number;
  angularMisclosureArcsec: number;
  correctionPerAngleDeg: number;
  correctionPerAngleArcsec: number;
  correctedAngleSumDeg: number;
  totalDistance: number;
  sumDN: number;
  sumDE: number;
  sumCorrN: number;
  sumCorrE: number;
  sumAdjustedDN: number;
  sumAdjustedDE: number;
  linearMisclosure: number;
  precisionDenominator: number;
  /** Unadjusted closing point after the last leg. */
  rawClosing: EN;
  /** Adjusted closing point; returns to the start (within float error). */
  adjustedClosing: EN;
}

/**
 * Closed polygon adjustment exactly as the Enhanced Traverse Adjustment
 * sheet: equal angular correction, bearing propagation
 * MOD(prev ± corrected + 180, 360), then Bowditch corrections
 * Corr = −(ΣΔ · leg / Σlegs). `side: "left"` is the sheet formula
 * (interior angles on the left / counter-clockwise traverse);
 * `"right"` mirrors it for a clockwise traverse.
 */
export function adjustPolygonTraverse(
  start: EN,
  initialBearingDeg: number,
  stations: PolygonTraverseStation[],
  side: "left" | "right" = "left",
): PolygonTraverseResult {
  const n = stations.length;
  const observedAngleSumDeg = stations.reduce((sum, s) => sum + s.observedAngleDeg, 0);
  const theoreticalAngleSumDeg = (n - 2) * 180;
  const angularMisclosureDeg = observedAngleSumDeg - theoreticalAngleSumDeg;
  const correctionPerAngleDeg = n > 0 ? -angularMisclosureDeg / n : 0;
  const sign = side === "left" ? 1 : -1;

  const bearings: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      bearings.push(norm360(initialBearingDeg));
    } else {
      const corrected = (stations[i]?.observedAngleDeg ?? 0) + correctionPerAngleDeg;
      bearings.push(norm360((bearings[i - 1] ?? 0) + sign * corrected + 180));
    }
  }

  const legs = stations.map((s, i) => {
    const rad = ((bearings[i] ?? 0) * Math.PI) / 180;
    return {
      dN: s.distanceToNext * Math.cos(rad),
      dE: s.distanceToNext * Math.sin(rad),
    };
  });
  const totalDistance = stations.reduce((sum, s) => sum + s.distanceToNext, 0);
  const sumDN = legs.reduce((sum, l) => sum + l.dN, 0);
  const sumDE = legs.reduce((sum, l) => sum + l.dE, 0);

  const rows: PolygonTraverseRow[] = [];
  let adjN = start.n;
  let adjE = start.e;
  let rawN = start.n;
  let rawE = start.e;
  stations.forEach((s, i) => {
    const leg = legs[i] ?? { dN: 0, dE: 0 };
    const corrN = totalDistance > 0 ? -(sumDN * s.distanceToNext) / totalDistance : 0;
    const corrE = totalDistance > 0 ? -(sumDE * s.distanceToNext) / totalDistance : 0;
    const adjustedDN = leg.dN + corrN;
    const adjustedDE = leg.dE + corrE;
    rows.push({
      ...s,
      correctedAngleDeg: s.observedAngleDeg + correctionPerAngleDeg,
      bearingDeg: bearings[i] ?? 0,
      dN: leg.dN,
      dE: leg.dE,
      corrN,
      corrE,
      adjustedDN,
      adjustedDE,
      n: adjN,
      e: adjE,
      rawN,
      rawE,
    });
    adjN += adjustedDN;
    adjE += adjustedDE;
    rawN += leg.dN;
    rawE += leg.dE;
  });

  const linearMisclosure = Math.hypot(sumDN, sumDE);
  return {
    rows,
    stationCount: n,
    observedAngleSumDeg,
    theoreticalAngleSumDeg,
    angularMisclosureDeg,
    angularMisclosureArcsec: angularMisclosureDeg * 3600,
    correctionPerAngleDeg,
    correctionPerAngleArcsec: correctionPerAngleDeg * 3600,
    correctedAngleSumDeg: rows.reduce((sum, r) => sum + r.correctedAngleDeg, 0),
    totalDistance,
    sumDN,
    sumDE,
    sumCorrN: rows.reduce((sum, r) => sum + r.corrN, 0),
    sumCorrE: rows.reduce((sum, r) => sum + r.corrE, 0),
    sumAdjustedDN: rows.reduce((sum, r) => sum + r.adjustedDN, 0),
    sumAdjustedDE: rows.reduce((sum, r) => sum + r.adjustedDE, 0),
    linearMisclosure,
    precisionDenominator: linearMisclosure > 1e-9 ? totalDistance / linearMisclosure : Infinity,
    rawClosing: { e: rawE, n: rawN },
    adjustedClosing: { e: adjE, n: adjN },
  };
}

export interface StakeoutRow {
  name: string;
  distance: number;
  bearingDeg: number;
  /** Clockwise angle to turn from the backsight direction. */
  angleFromBacksight: number;
  dE: number;
  dN: number;
}

export function stakeout(station: EN, backsight: EN, targets: { name: string; e: number; n: number }[]): {
  backsightBearing: number;
  backsightDistance: number;
  rows: StakeoutRow[];
} {
  const bs = distanceBearing(station.e, station.n, backsight.e, backsight.n);
  const rows = targets.map((t) => {
    const r = distanceBearing(station.e, station.n, t.e, t.n);
    return {
      name: t.name,
      distance: r.distance,
      bearingDeg: r.bearingDeg,
      angleFromBacksight: norm360(r.bearingDeg - bs.bearingDeg),
      dE: r.dE,
      dN: r.dN,
    };
  });
  return { backsightBearing: bs.bearingDeg, backsightDistance: bs.distance, rows };
}

// ---------- Circular curve ----------

export interface CurveElements {
  radius: number;
  deflectionDeg: number;
  tangent: number;
  chord: number;
  arcLength: number;
  external: number;
  midOrdinate: number;
  /** Degree of curve for a 20 m arc (metric), degrees. */
  degreeOfCurve20m: number;
}

export function circularCurve(radius: number, deflectionDeg: number): CurveElements {
  const half = (deflectionDeg * Math.PI) / 360;
  const delta = (deflectionDeg * Math.PI) / 180;
  return {
    radius,
    deflectionDeg,
    tangent: radius * Math.tan(half),
    chord: 2 * radius * Math.sin(half),
    arcLength: radius * delta,
    external: radius * (1 / Math.cos(half) - 1),
    midOrdinate: radius * (1 - Math.cos(half)),
    degreeOfCurve20m: (20 / radius) * (180 / Math.PI),
  };
}

// ---------- Earthwork: average end area ----------

export interface EarthworkSection { chainage: number; /** + cut, − fill (m²) */ area: number }

export interface EarthworkResult {
  cutVolume: number;
  fillVolume: number;
  netVolume: number; // cut − fill
  segments: { from: number; to: number; cut: number; fill: number }[];
}

/**
 * Average-end-area volumes. Signed areas: positive = cut (déblai),
 * negative = fill (remblai). Where the sign changes between sections the
 * zero crossing is interpolated and each part is computed separately.
 */
export function earthworkVolumes(sections: EarthworkSection[]): EarthworkResult {
  let cutVolume = 0;
  let fillVolume = 0;
  const segments: EarthworkResult["segments"] = [];
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i];
    const b = sections[i + 1];
    if (!a || !b) continue;
    const length = b.chainage - a.chainage;
    let cut = 0;
    let fill = 0;
    if (a.area >= 0 && b.area >= 0) {
      cut = ((a.area + b.area) / 2) * length;
    } else if (a.area <= 0 && b.area <= 0) {
      fill = ((Math.abs(a.area) + Math.abs(b.area)) / 2) * length;
    } else {
      const frac = Math.abs(a.area) / (Math.abs(a.area) + Math.abs(b.area));
      const cutArea = a.area > 0 ? a.area : b.area;
      const fillArea = a.area < 0 ? Math.abs(a.area) : Math.abs(b.area);
      const cutLength = a.area > 0 ? length * frac : length * (1 - frac);
      const fillLength = length - cutLength;
      cut = (cutArea / 2) * cutLength;
      fill = (fillArea / 2) * fillLength;
    }
    cutVolume += cut;
    fillVolume += fill;
    segments.push({ from: a.chainage, to: b.chainage, cut, fill });
  }
  return { cutVolume, fillVolume, netVolume: cutVolume - fillVolume, segments };
}

// ---------- UTM ↔ geographic (WGS84) ----------

const WGS84_A = 6378137;
const WGS84_F = 1 / 298.257223563;
const UTM_K0 = 0.9996;

export function utmCentralMeridian(zone: number): number {
  return (zone - 1) * 6 - 180 + 3;
}

export function utmZoneForLongitude(lon: number): number {
  return Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
}

export interface UtmPoint { zone: number; hemisphere: "N" | "S"; easting: number; northing: number; convergenceDeg: number; scaleFactor: number }

/** WGS84 lat/lon (degrees) → UTM. Standard transverse-Mercator series. */
export function latLonToUtm(lat: number, lon: number, zone: number): UtmPoint {
  const e2 = WGS84_F * (2 - WGS84_F);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const lam = (lon * Math.PI) / 180;
  const lam0 = (utmCentralMeridian(zone) * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);
  const nRad = WGS84_A / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const t = tanPhi * tanPhi;
  const c = ep2 * cosPhi * cosPhi;
  const a = (lam - lam0) * cosPhi;
  const m = WGS84_A * (
    (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256) * phi
    - ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi)
    + ((15 * e2 * e2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi)
    - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi)
  );
  const easting = UTM_K0 * nRad * (
    a + ((1 - t + c) * a ** 3) / 6
    + ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * a ** 5) / 120
  ) + 500000;
  let northing = UTM_K0 * (m + nRad * tanPhi * (
    (a * a) / 2
    + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24
    + ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * a ** 6) / 720
  ));
  const hemisphere: "N" | "S" = lat < 0 ? "S" : "N";
  if (hemisphere === "S") northing += 10000000;
  // Meridian convergence, standard series in Δλ (radians → degrees).
  const dl = lam - lam0;
  const convergenceDeg = ((dl * sinPhi
    + (dl ** 3 / 3) * sinPhi * cosPhi * cosPhi * (1 + 3 * c + 2 * c * c)
    + (dl ** 5 / 15) * sinPhi * cosPhi ** 4 * (2 - t)) * 180) / Math.PI;
  const scaleFactor = UTM_K0 * (1 + ((1 + c) * a * a) / 2
    + ((5 - 4 * t + 42 * c + 13 * c * c - 28 * ep2) * a ** 4) / 24);
  return { zone, hemisphere, easting, northing, convergenceDeg, scaleFactor };
}

/** UTM → WGS84 lat/lon (degrees). Inverse transverse-Mercator series. */
export function utmToLatLon(zone: number, hemisphere: "N" | "S", easting: number, northing: number): { lat: number; lon: number } {
  const e2 = WGS84_F * (2 - WGS84_F);
  const ep2 = e2 / (1 - e2);
  const x = easting - 500000;
  const y = hemisphere === "S" ? northing - 10000000 : northing;
  const m = y / UTM_K0;
  const mu = m / (WGS84_A * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu
    + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu)
    + ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu)
    + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const c1 = ep2 * cos1 * cos1;
  const t1 = tan1 * tan1;
  const n1 = WGS84_A / Math.sqrt(1 - e2 * sin1 * sin1);
  const r1 = (WGS84_A * (1 - e2)) / (1 - e2 * sin1 * sin1) ** 1.5;
  const d = x / (n1 * UTM_K0);
  const latRad = phi1 - ((n1 * tan1) / r1) * (
    (d * d) / 2
    - ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24
    + ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) / 720
  );
  const lonRad = (utmCentralMeridian(zone) * Math.PI) / 180 + (
    d - ((1 + 2 * t1 + c1) * d ** 3) / 6
    + ((5 - 2 * c1 + 28 * t1 - 8 * ep2 + 8 * c1 + 24 * t1 * t1 + 4 * ep2 + 6 * c1) * d ** 5) / 120
  ) / cos1;
  return { lat: (latRad * 180) / Math.PI, lon: (lonRad * 180) / Math.PI };
}

// ---------- Downloads ----------

export function downloadText(filename: string, content: string, type = "text/plain;charset=utf-8"): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** CSV cell: quote separators and neutralise spreadsheet formula
 *  injection (a point named "=cmd…" must stay text in Excel). */
export function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function pointsCsv(points: SurveyPoint[]): string {
  const esc = csvCell;
  const rows = ["name,E,N,Z,code,layer,source,accuracy,description"];
  for (const p of points) {
    rows.push(
      `${esc(p.name)},${p.e},${p.n},${p.z ?? ""},${esc(p.code ?? "")},${esc(p.layer ?? "")},${esc(p.source ?? "")},${p.accuracy ?? ""},${esc(p.description ?? "")}`,
    );
  }
  return rows.join("\n");
}
