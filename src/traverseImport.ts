// Import for the polygon traverse calculator: the uploaded
// Enhanced_Traverse_Adjustment.xlsx template (station / D / M / S /
// bearing / distance / start N,E) or a CSV with the same columns.
// XLSX is a ZIP of XML; this is a small read-only ZIP + sheet parser so
// no spreadsheet library has to be bundled. Files never leave the device.
import { inflateRawCapped } from "./shared/inflate";

export interface ImportedTraverseStation {
  name: string;
  d: string;
  m: string;
  s: string;
  decimal: string;
  distance: string;
}

export interface ImportedTraverse {
  stations: ImportedTraverseStation[];
  initialBearingDeg: number | null;
  startE: number | null;
  startN: number | null;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ENTRY_BYTES = 24 * 1024 * 1024;
const MAX_STATIONS = 50;

function numText(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim().replace(",", ".");
  if (!s) return "";
  const n = Number(s);
  return Number.isFinite(n) ? String(n) : "";
}

function toNum(v: unknown): number | null {
  const s = numText(v);
  return s === "" ? null : Number(s);
}

function isZeroRow(st: ImportedTraverseStation): boolean {
  const angle = [st.d, st.m, st.s, st.decimal].map((x) => Number(x) || 0);
  return angle.every((x) => x === 0) && (Number(st.distance) || 0) === 0;
}

function finish(stations: ImportedTraverseStation[]): ImportedTraverseStation[] {
  const rows = stations.filter((st) => !isZeroRow(st)).slice(0, MAX_STATIONS);
  if (rows.length < 3) {
    throw new Error("لم أجد 3 محطات صالحة على الأقل في الملف. تحقق من أعمدة المحطة وD/M/S والمسافة.");
  }
  return rows.map((st, i) => ({ ...st, name: st.name.trim() || `P${i + 1}` }));
}

// ---------- CSV ----------

function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? "";
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

function parseCsv(text: string): ImportedTraverse {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const first = lines[0] ?? "";
  const delim = [";", "\t", ","].sort(
    (a, b) => first.split(b).length - first.split(a).length,
  )[0] ?? ",";
  const grid = lines.map((l) => splitCsvLine(l, delim));
  const norm = (s: string) => s.toLowerCase().replace(/[\s_()-]/g, "");
  const head = (grid[0] ?? []).map(norm);
  const find = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const hasHeader = find("station", "name", "المحطة", "الاسم") >= 0 || find("d", "deg", "degrees") >= 0;
  const col = {
    station: hasHeader ? Math.max(0, find("station", "name", "المحطة", "الاسم")) : 0,
    d: hasHeader ? find("d", "deg", "degrees", "درجة") : 1,
    m: hasHeader ? find("m", "min", "minutes", "دقيقة") : 2,
    s: hasHeader ? find("s", "sec", "seconds", "ثانية") : 3,
    decimal: hasHeader ? find("angle", "decimal", "angledeg", "observed", "الزاوية", "الزاويةبالعشري") : -1,
    distance: hasHeader ? find("distance", "dist", "length", "المسافة") : 4,
    bearing: hasHeader ? find("bearing", "initialbearing", "azimuth", "الانحراف", "الانحرافالابتدائي") : 5,
    startE: hasHeader ? find("starte", "e0", "e", "الإحداثيe") : 6,
    startN: hasHeader ? find("startn", "n0", "n", "الإحداثيn") : 7,
  };
  if (col.distance < 0 || (col.d < 0 && col.decimal < 0)) {
    throw new Error("لم أتعرف على أعمدة CSV. استعمل: station,D,M,S,distance,bearing,startE,startN");
  }
  const body = hasHeader ? grid.slice(1) : grid;
  const stations = body.map((row, i) => ({
    name: row[col.station] ?? `P${i + 1}`,
    d: col.d >= 0 ? numText(row[col.d]) : "",
    m: col.m >= 0 ? numText(row[col.m]) : "",
    s: col.s >= 0 ? numText(row[col.s]) : "",
    decimal: col.decimal >= 0 ? numText(row[col.decimal]) : "",
    distance: numText(row[col.distance]),
  }));
  const firstRow = body[0] ?? [];
  return {
    stations: finish(stations),
    initialBearingDeg: col.bearing >= 0 ? toNum(firstRow[col.bearing]) : null,
    startE: col.startE >= 0 ? toNum(firstRow[col.startE]) : null,
    startN: col.startN >= 0 ? toNum(firstRow[col.startN]) : null,
  };
}

// ---------- XLSX (ZIP + XML) ----------

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function readZipDirectory(buf: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let eocd = -1;
  const start = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= start; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("الملف ليس XLSX صالحاً.");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  if (count > 10_000) throw new Error("الملف ليس XLSX صالحاً.");
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length) break;
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, compressedSize, size, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntry(buf: ArrayBuffer, entry: ZipEntry): Promise<string> {
  if (entry.size > MAX_ENTRY_BYTES) throw new Error("ورقة Excel كبيرة جداً للاستيراد.");
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const local = entry.localOffset;
  if (view.getUint32(local, true) !== 0x04034b50) throw new Error("ملف XLSX تالف.");
  const nameLen = view.getUint16(local + 26, true);
  const extraLen = view.getUint16(local + 28, true);
  const dataStart = local + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(compressed);
  if (entry.method !== 8) throw new Error("طريقة ضغط XLSX غير مدعومة.");
  const Decomp = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (!Decomp) {
    throw new Error("هذا المتصفح لا يدعم فك ضغط XLSX. احفظ الملف CSV ثم استورده.");
  }
  void Decomp;
  // Declared entry.size is attacker-controlled; cap actual output.
  const plain = await inflateRawCapped(compressed, MAX_ENTRY_BYTES);
  return new TextDecoder().decode(plain);
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function rowIndex(ref: string): number {
  return Number(/\d+$/.exec(ref)?.[0] ?? "0") - 1;
}

async function parseXlsx(buf: ArrayBuffer): Promise<ImportedTraverse> {
  const entries = readZipDirectory(buf);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const read = async (name: string): Promise<string | null> => {
    const entry = byName.get(name);
    return entry ? readZipEntry(buf, entry) : null;
  };

  // Resolve the first worksheet through workbook.xml + its rels.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbook = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  if (workbook && rels) {
    const wbDoc = new DOMParser().parseFromString(workbook, "application/xml");
    const firstSheet = wbDoc.getElementsByTagNameNS("*", "sheet")[0];
    const relId = firstSheet?.getAttributeNS(
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id",
    ) ?? firstSheet?.getAttribute("r:id");
    const relDoc = new DOMParser().parseFromString(rels, "application/xml");
    for (const rel of Array.from(relDoc.getElementsByTagNameNS("*", "Relationship"))) {
      if (rel.getAttribute("Id") === relId) {
        const target = rel.getAttribute("Target") ?? "";
        sheetPath = target.startsWith("/")
          ? target.slice(1)
          : target.startsWith("xl/") ? target : `xl/${target.replace(/^\.\//, "")}`;
      }
    }
  }

  const sharedXml = await read("xl/sharedStrings.xml");
  const shared: string[] = [];
  if (sharedXml) {
    const doc = new DOMParser().parseFromString(sharedXml, "application/xml");
    for (const si of Array.from(doc.getElementsByTagNameNS("*", "si")).slice(0, 100_000)) {
      shared.push((si.textContent ?? "").slice(0, 10_000));
    }
  }

  const sheetXml = await read(sheetPath);
  if (!sheetXml) throw new Error("لم أجد ورقة عمل داخل ملف XLSX.");
  const doc = new DOMParser().parseFromString(sheetXml, "application/xml");
  const grid = new Map<string, string>();
  let maxRow = 0;
  for (const cell of Array.from(doc.getElementsByTagNameNS("*", "c")).slice(0, 200_000)) {
    const ref = cell.getAttribute("r") ?? "";
    if (!ref) continue;
    const type = cell.getAttribute("t") ?? "";
    const v = cell.getElementsByTagNameNS("*", "v")[0]?.textContent ?? "";
    let value = v;
    if (type === "s") value = shared[Number(v)] ?? "";
    else if (type === "inlineStr") {
      value = cell.getElementsByTagNameNS("*", "t")[0]?.textContent ?? "";
    }
    grid.set(`${rowIndex(ref)}:${colIndex(ref)}`, value.trim());
    maxRow = Math.max(maxRow, rowIndex(ref));
  }
  const cellAt = (r: number, c: number) => grid.get(`${r}:${c}`) ?? "";

  // Locate the header row of the template (المحطة | D | M | S | …).
  let headerRow = -1;
  let stationCol = 0;
  for (let r = 0; r <= Math.min(maxRow, 30) && headerRow < 0; r++) {
    for (let c = 0; c < 20; c++) {
      const v = cellAt(r, c);
      if (v.includes("المحطة") || v.toLowerCase() === "station") {
        headerRow = r;
        stationCol = c;
        break;
      }
    }
  }
  if (headerRow < 0) {
    throw new Error("لم أجد سطر عناوين المحطات في ورقة Excel. استعمل قالب Enhanced Traverse Adjustment.");
  }
  const findCol = (pred: (v: string) => boolean, fallback: number) => {
    for (let c = 0; c < 24; c++) if (pred(cellAt(headerRow, c))) return c;
    return fallback;
  };
  const dCol = findCol((v) => v === "D", stationCol + 1);
  const mCol = findCol((v) => v === "M", stationCol + 2);
  const sCol = findCol((v) => v === "S", stationCol + 3);
  const decimalCol = findCol((v) => v.includes("بالعشري") || v.toLowerCase().includes("decimal"), -1);
  const bearingCol = findCol(
    (v) => v.includes("الانحراف") || v.toLowerCase().includes("bearing"), stationCol + 6,
  );
  const distanceCol = findCol(
    (v) => v.includes("المسافة") || v.toLowerCase().includes("distance"), stationCol + 7,
  );
  const coordNCol = findCol((v) => v.includes("الإحداثي N") || v === "N", stationCol + 14);
  const coordECol = findCol((v) => v.includes("الإحداثي E") || v === "E", stationCol + 15);

  const stations: ImportedTraverseStation[] = [];
  let initialBearingDeg: number | null = null;
  let startE: number | null = null;
  let startN: number | null = null;
  for (let r = headerRow + 1; r <= maxRow && stations.length < MAX_STATIONS + 10; r++) {
    const name = cellAt(r, stationCol);
    if (name.includes("المجاميع") || name.toLowerCase().startsWith("total")) break;
    const st: ImportedTraverseStation = {
      name,
      d: numText(cellAt(r, dCol)),
      m: numText(cellAt(r, mCol)),
      s: numText(cellAt(r, sCol)),
      decimal: decimalCol >= 0 ? numText(cellAt(r, decimalCol)) : "",
      distance: numText(cellAt(r, distanceCol)),
    };
    if (!name && isZeroRow(st)) continue;
    if (stations.length === 0) {
      initialBearingDeg = toNum(cellAt(r, bearingCol));
      startN = toNum(cellAt(r, coordNCol));
      startE = toNum(cellAt(r, coordECol));
    }
    stations.push(st);
  }
  return { stations: finish(stations), initialBearingDeg, startE, startN };
}

export async function parseTraverseFile(file: File): Promise<ImportedTraverse> {
  if (file.size > MAX_FILE_BYTES) throw new Error("الملف كبير جداً (الحد 10 MB).");
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsv(await file.text());
  }
  if (lower.endsWith(".xlsx")) {
    return parseXlsx(await file.arrayBuffer());
  }
  throw new Error("اختر ملف XLSX من قالب التسوية أو ملف CSV بنفس الأعمدة.");
}
