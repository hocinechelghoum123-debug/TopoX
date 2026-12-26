// Pure field-data helpers: point text (TXT/CSV) import/export, KML/KMZ
// parsing, OCR text cleanup, coordinate readout and plan annotations.
// No DOM/React here except DecompressionStream for KMZ (ZIP) entries,
// so every parser is unit-testable with bun test.

import { latLonToUtm, utmToLatLon, utmZoneForLongitude } from "../lib";
import { inflateRawCapped } from "../shared/inflate";

// Untrusted-file bounds: a crafted KML/KMZ/TXT must not exhaust
// phone memory (zip bombs, million-coordinate placemarks).
export const MAX_KML_TEXT_CHARS = 24 * 1024 * 1024;
export const MAX_KMZ_BYTES = 25 * 1024 * 1024;
export const MAX_KML_FEATURES = 10_000;
export const MAX_KML_COORDS = 200_000;
export const MAX_IMPORTED_POINTS = 50_000;

export interface ImportedPoint {
  name: string;
  e: number;
  n: number;
  z: number | null;
  code: string | null;
  description?: string | null;
}

export type PointOrder = "auto" | "PENZ" | "PNEZ" | "ENZ" | "NEZ";

/** Arabic-Indic digits and Arabic decimal separator → Western form. */
export function normalizeDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/٬/g, "");
}

function parseTokenNumber(token: string): number {
  const t = token.trim().replace(/^[ENZ]=/i, "");
  if (/^[+-]?\d+,\d+$/.test(t)) return Number(t.replace(",", "."));
  return Number(t);
}

function isNumberToken(token: string): boolean {
  return Number.isFinite(parseTokenNumber(token))
    && /^[+-]?[\d.,]+$/.test(token.trim().replace(/^[ENZ]=/i, ""));
}

function splitLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t").map((s) => s.trim()).filter(Boolean);
  if (line.includes(";")) return line.split(";").map((s) => s.trim()).filter(Boolean);
  if (line.includes(",")) {
    // Decimal commas with space separation: "P1 512340,125 4056789,440"
    // has spaces and no comma+space pattern; comma-delimited files use
    // dot decimals. Prefer spaces when every comma sits inside a number.
    const spaceParts = line.split(/\s+/).filter(Boolean);
    if (spaceParts.length >= 3 && spaceParts.every((p) => !p.endsWith(","))) {
      return spaceParts;
    }
    return line.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return line.split(/\s+/).filter(Boolean);
}

const HEADER_ALIASES: Record<string, "name" | "e" | "n" | "z" | "code" | "description"> = {
  name: "name", point: "name", pt: "name", id: "name", nom: "name",
  "الاسم": "name", "النقطة": "name",
  e: "e", x: "e", easting: "e", east: "e", "شرق": "e",
  n: "n", y: "n", northing: "n", north: "n", "شمال": "n",
  z: "z", h: "z", elev: "z", elevation: "z", altitude: "z", rl: "z",
  "المنسوب": "z",
  code: "code", layer: "code",
  desc: "description", description: "description", note: "description",
  "الرمز": "code", "الوصف": "description",
};

function headerMap(tokens: string[]): Map<number, "name" | "e" | "n" | "z" | "code" | "description"> | null {
  const map = new Map<number, "name" | "e" | "n" | "z" | "code" | "description">();
  tokens.forEach((token, i) => {
    const key = token.trim().toLowerCase().replace(/[()]/g, "").split(/\s+/)[0] ?? "";
    const field = HEADER_ALIASES[key];
    if (field) map.set(i, field);
  });
  const fields = new Set(map.values());
  return fields.has("e") && fields.has("n") ? map : null;
}

/**
 * Parse survey points from TXT/CSV text.
 * Variants: `P E N Z [code]`, `P N E Z`, `E N Z`, `N E Z`, header rows
 * (name,E,N,Z / Point,Y,X,H…), space/comma/semicolon/tab delimiters,
 * dot or comma decimals. "auto" uses UTM magnitudes (N ≈ millions)
 * to tell E-first from N-first when no header/order is given.
 */
export function parsePointText(text: string, order: PointOrder = "auto"): ImportedPoint[] {
  const lines = normalizeDigits(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));
  const out: ImportedPoint[] = [];
  let header: Map<number, "name" | "e" | "n" | "z" | "code" | "description"> | null = null;

  lines.forEach((line, lineIndex) => {
    if (out.length >= MAX_IMPORTED_POINTS) return;
    const tokens = splitLine(line);
    if (tokens.length === 0) return;
    if (!header && out.length === 0) {
      const found = headerMap(tokens);
      if (found) {
        header = found;
        return;
      }
    }
    if (header) {
      const map = header;
      const get = (field: string) => {
        for (const [i, f] of map) if (f === field) return tokens[i];
        return undefined;
      };
      const e = parseTokenNumber(get("e") ?? "");
      const n = parseTokenNumber(get("n") ?? "");
      if (!Number.isFinite(e) || !Number.isFinite(n)) return;
      const zRaw = get("z");
      const z = zRaw !== undefined && isNumberToken(zRaw) ? parseTokenNumber(zRaw) : null;
      const description = get("description")?.slice(0, 500) || null;
      out.push({
        name: (get("name") || `P${out.length + 1}`).slice(0, 40),
        e, n, z,
        code: get("code")?.slice(0, 40) || null,
        ...(description ? { description } : {}),
      });
      return;
    }

    const firstIsName = !isNumberToken(tokens[0] ?? "");
    const name = firstIsName ? (tokens[0] ?? `P${lineIndex + 1}`) : `P${out.length + 1}`;
    const rest = firstIsName ? tokens.slice(1) : tokens;
    const nums: number[] = [];
    let code: string | null = null;
    for (const token of rest) {
      if (isNumberToken(token)) nums.push(parseTokenNumber(token));
      else if (!code) code = token.slice(0, 40);
    }
    if (nums.length < 2) return;
    const a = nums[0] ?? 0;
    const b = nums[1] ?? 0;
    const z = nums.length >= 3 ? (nums[2] ?? null) : null;
    let e = a;
    let n = b;
    const swap = order === "PNEZ" || order === "NEZ"
      || (order === "auto" && Math.abs(a) > 1_000_000 && Math.abs(b) < 1_000_000);
    if (swap) {
      e = b;
      n = a;
    }
    out.push({ name: name.slice(0, 40), e, n, z, code });
  });
  return out;
}

/** Serialise points as TXT in the chosen column order. */
export function formatPointText(
  points: { name: string; e: number; n: number; z: number | null; code?: string | null }[],
  order: PointOrder = "PENZ",
  decimals = 3,
  delimiter: " " | "," = " ",
): string {
  const f = (v: number) => v.toFixed(decimals);
  return points.map((p) => {
    const z = p.z !== null && p.z !== undefined ? f(p.z) : null;
    const parts: string[] =
      order === "PNEZ" ? [p.name, f(p.n), f(p.e)]
      : order === "ENZ" ? [f(p.e), f(p.n)]
      : order === "NEZ" ? [f(p.n), f(p.e)]
      : [p.name, f(p.e), f(p.n)]; // PENZ and auto
    if (z !== null) parts.push(z);
    if (p.code) parts.push(p.code);
    return parts.join(delimiter);
  }).join("\n") + (points.length ? "\n" : "");
}

/**
 * Clean OCR output of a photographed point table into points.
 * Fixes common OCR digit confusions inside numbers, drops leading row
 * indexes and E=/N=/Z= labels, then reuses the TXT parser. The result
 * is always shown in an editable review table before import.
 */
export function parseOcrPointText(text: string): ImportedPoint[] {
  const cleaned = normalizeDigits(text)
    .split(/\r?\n/)
    .map((raw) => {
      let line = raw.replace(/[|]/g, " ").replace(/\s+/g, " ").trim();
      // Digit confusions only inside numeric-looking tokens.
      line = line.split(" ").map((token) => {
        if (!/\d/.test(token)) return token;
        return token
          .replace(/[Oo]/g, "0")
          .replace(/[lI]/g, "1")
          .replace(/S(?=\d)/g, "5");
      }).join(" ");
      const tokens = line.split(" ").filter(Boolean);
      // Drop a leading row index: "1 P1 512340 4056789" / "1 512340 …"
      if (tokens.length >= 4 && /^\d{1,3}$/.test(tokens[0] ?? "")
        && (!isNumberToken(tokens[1] ?? "")
          || Math.abs(parseTokenNumber(tokens[1] ?? "")) < 10000)) {
        tokens.shift();
      }
      return tokens.join(" ");
    })
    .filter(Boolean)
    .join("\n");
  return parsePointText(cleaned, "auto");
}

// ---------------- KML / KMZ ----------------

export interface GeoCoord { lon: number; lat: number; z: number | null }
export interface GeoFeature {
  id: string;
  name: string;
  kind: "point" | "line" | "polygon";
  description: string;
  coords: GeoCoord[];
  utm: { e: number; n: number; z: number | null }[];
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseCoordinates(raw: string): GeoCoord[] {
  return raw.trim().split(/\s+/).filter(Boolean).flatMap((tuple) => {
    const [lon, lat, z] = tuple.split(",").map(Number);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [];
    return [{ lon: lon ?? 0, lat: lat ?? 0, z: Number.isFinite(z) ? (z ?? null) : null }];
  });
}

/**
 * Parse KML placemarks (Point / LineString / Polygon, including
 * MultiGeometry) and project them to UTM. Zone defaults to the zone
 * of the first coordinate; pass an explicit zone to force one.
 */
export function parseKmlFeatures(
  text: string,
  zone?: number,
): { features: GeoFeature[]; zone: number } {
  if (text.length > MAX_KML_TEXT_CHARS) throw new Error("kml-too-large");
  const placemarks = [...text.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi)];
  const blocks = (placemarks.length > 0
    ? placemarks.map((m) => m[1] ?? "")
    : [text]).slice(0, MAX_KML_FEATURES);
  interface Raw { name: string; description: string; kind: GeoFeature["kind"]; coords: GeoCoord[] }
  const raw: Raw[] = [];
  blocks.forEach((block, bi) => {
    const name = decodeXml(block.match(/<name>([\s\S]*?)<\/name>/i)?.[1] ?? "").slice(0, 200)
      || `Feature ${bi + 1}`;
    const description = decodeXml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? "",
    ).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const geometries: { kind: GeoFeature["kind"]; body: string }[] = [];
    for (const m of block.matchAll(/<Point\b[^>]*>([\s\S]*?)<\/Point>/gi)) {
      geometries.push({ kind: "point", body: m[1] ?? "" });
    }
    for (const m of block.matchAll(/<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi)) {
      geometries.push({ kind: "line", body: m[1] ?? "" });
    }
    for (const m of block.matchAll(/<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/gi)) {
      const outer = (m[1] ?? "").match(
        /<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i,
      )?.[1];
      geometries.push({
        kind: "polygon",
        body: outer ? `<coordinates>${outer}</coordinates>` : (m[1] ?? ""),
      });
    }
    geometries.forEach((geo, gi) => {
      if (raw.length >= MAX_KML_FEATURES) return;
      const coordText = geo.body.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)?.[1] ?? "";
      const coords = parseCoordinates(coordText).slice(0, MAX_KML_COORDS);
      if (coords.length === 0) return;
      raw.push({
        name: geometries.length > 1 ? `${name} (${gi + 1})` : name,
        description,
        kind: geo.kind,
        coords: geo.kind === "point" ? coords.slice(0, 1) : coords,
      });
    });
  });
  let coordBudget = MAX_KML_COORDS;
  for (const f of raw) {
    f.coords = f.coords.slice(0, Math.max(0, coordBudget));
    coordBudget -= f.coords.length;
  }
  const firstLon = raw[0]?.coords[0]?.lon;
  const useZone = zone && zone >= 1 && zone <= 60
    ? zone
    : firstLon !== undefined ? utmZoneForLongitude(firstLon) : 31;
  const features = raw.map((f, i) => ({
    id: `kml-${i}`,
    name: f.name,
    kind: f.kind,
    description: f.description,
    coords: f.coords,
    utm: f.coords.map((c) => {
      const u = latLonToUtm(c.lat, c.lon, useZone);
      return { e: u.easting, n: u.northing, z: c.z };
    }),
  }));
  return { features, zone: useZone };
}

/** Points to import from KML features (placemark points + vertices). */
export function pointsFromKmlFeatures(
  features: GeoFeature[],
  includeVertices: boolean,
): ImportedPoint[] {
  const out: ImportedPoint[] = [];
  for (const feature of features) {
    if (feature.kind === "point") {
      const p = feature.utm[0];
      if (p) {
        out.push({
          name: feature.name.slice(0, 40), e: p.e, n: p.n, z: p.z,
          code: "KML",
        });
      }
    } else if (includeVertices) {
      feature.utm.forEach((p, i) => {
        out.push({
          name: `${feature.name}-${i + 1}`.slice(0, 40),
          e: p.e, n: p.n, z: p.z, code: feature.kind.toUpperCase(),
        });
      });
    }
  }
  return out;
}

/** Export points as KML placemarks (WGS84 lon/lat from UTM). */
export function pointsToKml(
  points: { name: string; e: number; n: number; z: number | null }[],
  zone = 31,
  documentName = "TOPOX points",
): string {
  const marks = points.map((p) => {
    const ll = utmToLatLon(zone, "N", p.e, p.n);
    return `  <Placemark><name>${escapeXml(p.name)}</name>`
      + `<Point><coordinates>${ll.lon.toFixed(8)},${ll.lat.toFixed(8)},${p.z ?? 0}</coordinates></Point></Placemark>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>`
    + `<name>${escapeXml(documentName)}</name>\n${marks}\n</Document></kml>\n`;
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory record (search from the end).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not-zip");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  if (count > 10_000) throw new Error("not-zip");
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length) break;
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return inflateRawCapped(data, MAX_KML_TEXT_CHARS);
}

/** Extract the KML document text from a KMZ (zipped KML) file. */
export async function extractKmzKml(bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_KMZ_BYTES) throw new Error("kmz-too-large");
  const entries = zipEntries(bytes);
  const kml = entries.find((e) => /(^|\/)doc\.kml$/i.test(e.name))
    ?? entries.find((e) => /\.kml$/i.test(e.name));
  if (!kml) throw new Error("no-kml-in-kmz");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = kml.localOffset;
  if (view.getUint32(local, true) !== 0x04034b50) throw new Error("bad-zip-entry");
  const nameLen = view.getUint16(local + 26, true);
  const extraLen = view.getUint16(local + 28, true);
  const dataStart = local + 30 + nameLen + extraLen;
  const compressed = bytes.slice(dataStart, dataStart + kml.compressedSize);
  if (compressed.length > MAX_KMZ_BYTES) throw new Error("kmz-too-large");
  const plain = kml.method === 0 ? compressed
    : kml.method === 8 ? await inflateRaw(compressed)
    : null;
  if (!plain) throw new Error("unsupported-zip-method");
  return new TextDecoder().decode(plain);
}

// ---------------- Coordinate readout ----------------

export interface CoordinateReadout {
  zone: number;
  hemisphere: "N" | "S";
  e: number;
  n: number;
  lat: number;
  lon: number;
  mapsUrl: string;
  copyText: string;
}

/** UTM + Lat/Lon readout with a Google Maps link, or null if the
 *  coordinates cannot be UTM (local grid, paper space…). */
export function coordinateReadout(
  e: number, n: number, zone = 31, decimals = 3,
  hemisphere: "N" | "S" = "N",
): CoordinateReadout | null {
  if (!Number.isFinite(e) || !Number.isFinite(n)) return null;
  if (zone < 1 || zone > 60) return null;
  if (e < 100000 || e > 900000 || n < 0 || n > 10000000) return null;
  const { lat, lon } = utmToLatLon(zone, hemisphere, e, n);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -80 || lat > 84 || lon < -180 || lon > 180) return null;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(7)},${lon.toFixed(7)}`;
  const copyText = [
    `UTM ${zone}${hemisphere} E=${e.toFixed(decimals)} N=${n.toFixed(decimals)}`,
    `Lat/Lon ${lat.toFixed(7)}, ${lon.toFixed(7)}`,
    mapsUrl,
  ].join("\n");
  return { zone, hemisphere, e, n, lat, lon, mapsUrl, copyText };
}

// ---------------- Plan annotations (per file) ----------------

export interface PlanNotePin { id: string; e: number; n: number; text: string; at: string }
export interface MeasurementPin {
  id: string;
  mode: "distance" | "polygon" | "angle" | "coord";
  points: { e: number; n: number; snapKind?: string }[];
  label: string;
  at: string;
}
export interface PdfPin {
  id: string;
  page: number;
  /** Normalised position on the rendered page, 0–1. */
  x: number;
  y: number;
  text: string;
  at: string;
}
export interface PlanAnnotations {
  notes: PlanNotePin[];
  measurements: MeasurementPin[];
  pdfPins: PdfPin[];
}

export const EMPTY_ANNOTATIONS: PlanAnnotations = {
  notes: [], measurements: [], pdfPins: [],
};

/** Parse stored annotations; the legacy format was a bare notes array. */
export function parsePlanAnnotations(raw: string | null | undefined): PlanAnnotations {
  if (!raw) return { ...EMPTY_ANNOTATIONS };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return {
        notes: parsed.filter((p): p is PlanNotePin =>
          !!p && typeof p === "object"
          && typeof (p as PlanNotePin).text === "string"
          && Number.isFinite((p as PlanNotePin).e)
          && Number.isFinite((p as PlanNotePin).n))
          .map((p, i) => ({ ...p, id: p.id || `note-${i}`, at: p.at || "" })),
        measurements: [],
        pdfPins: [],
      };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Partial<PlanAnnotations>;
      return {
        notes: Array.isArray(obj.notes) ? obj.notes : [],
        measurements: Array.isArray(obj.measurements) ? obj.measurements : [],
        pdfPins: Array.isArray(obj.pdfPins) ? obj.pdfPins : [],
      };
    }
  } catch { /* fall through to empty */ }
  return { ...EMPTY_ANNOTATIONS };
}

export function serializePlanAnnotations(a: PlanAnnotations): string {
  return JSON.stringify(a);
}
