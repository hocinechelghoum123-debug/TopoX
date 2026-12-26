// Huge-DXF streaming parser (the BENCHMARKS MRU fix).
//
// A 26 MB DWG can convert to a 221 MB ASCII DXF. Parsing that on the
// main thread — even with the streaming reader in dxf.ts, which keeps
// every block definition and makes two full passes — got the iOS
// webview killed for memory: the page reloaded mid-parse with no
// message (user diagnostic log, 2026-12-24: «بدء تحليل DXF 221 MB»
// then the screen reopened and the engine preloaded again).
//
// This parser is built for that case:
//  - ONE pass over the raw bytes; numeric group values are parsed
//    straight from bytes, strings are decoded only for the handful of
//    string codes (type / layer / name / text). The DXF text is never
//    materialised as a JS string, on any thread.
//  - Hard memory caps everywhere: rendered geometry, rendered texts,
//    rendered/collected points, total rendered vertices, vertices per
//    polyline, pairs per entity, stored block definitions. Counts,
//    per-layer totals, bounds and the total point count still cover
//    the WHOLE file; whatever was capped is reported via `degraded`
//    flags so the UI can say so instead of failing silently.
//  - It runs inside the conversion worker (dwg.ts serialises
//    parseDxfHugeCore into the worker source), so a converted 221 MB
//    DXF never crosses to the main thread at all — only the capped
//    drawing summary does. Progress is reported as it scans; on the
//    main thread (worker unavailable) it yields periodically so the
//    progress UI paints and Cancel works.
//
// parseDxfHugeCore stays self-contained (no imports, no closure over
// module scope) so the worker bundle and the main-thread fallback run
// exactly the same code.

import type {
  CollectedPoint, DxfDrawing, DxfEntity, DxfLayer, DxfVertex,
} from "../dxf";

/** Above this size a DXF is parsed with the huge streaming parser in
 * the worker instead of the full-fidelity parser on the main thread. */
export const HUGE_DXF_BYTES = 24 * 1024 * 1024;

export interface HugeParseHooks {
  /** Memory caps (see memoryProfile.ts); defaults are full fidelity. */
  caps?: import("./memoryProfile").HugeParseCaps;
  /** Called as the scan advances (throttled to ~every 4 MB). */
  onProgress?: (pct: number, scannedBytes: number) => void;
  /** Main-thread fallback: yield so progress paints / cancel lands. */
  yieldNow?: () => Promise<void>;
  isCancelled?: () => boolean;
}

export class HugeParseError extends Error {
  code: "binary" | "invalid" | "cancelled";
  constructor(code: "binary" | "invalid" | "cancelled") {
    super(code);
    this.code = code;
  }
}

/** Wrapper mapping the core's plain errors to HugeParseError. */
export async function parseDxfHuge(
  bytes: Uint8Array,
  hooks: HugeParseHooks = {},
): Promise<DxfDrawing> {
  try {
    return await parseDxfHugeCore(bytes, hooks);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "dxf-binary") throw new HugeParseError("binary");
    if (msg === "dxf-invalid") throw new HugeParseError("invalid");
    if (msg === "dxf-cancelled") throw new HugeParseError("cancelled");
    throw e;
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function parseDxfHugeCore(
  bytes: Uint8Array,
  hooks?: {
    caps?: {
      geo: number; text: number; pointRender: number; collected: number;
      vertexTotal: number; ptsPerPoly: number; blockEntities: number;
      blockPairs: number; paper: number;
    };
    onProgress?: (pct: number, scannedBytes: number) => void;
    yieldNow?: () => Promise<void>;
    isCancelled?: () => boolean;
  },
): Promise<DxfDrawing> {
  // ---- caps (memory contract) ----
  // Caps come from the caller's memory profile (constrained iOS /
  // safe-after-crash are far lower); defaults = full fidelity.
  const caps = hooks?.caps;
  const GEO_CAP = caps?.geo ?? 24000;
  const TEXT_CAP = caps?.text ?? 3000;
  const POINT_RENDER_CAP = caps?.pointRender ?? 5000;
  const COLLECTED_CAP = caps?.collected ?? 50000;
  const VERTEX_TOTAL_CAP = caps?.vertexTotal ?? 200000;
  const PTS_PER_POLY_CAP = caps?.ptsPerPoly ?? 1024;
  const PAIRS_PER_ENTITY_CAP = 60000;
  const BLOCK_ENTITY_CAP = caps?.blockEntities ?? 30000;
  const BLOCK_PAIR_CAP = caps?.blockPairs ?? 600000;
  const PAPER_RENDER_CAP = caps?.paper ?? 3000;
  const MAX_DEPTH = 6;

  const degraded = new Set<string>();
  const decoder = new TextDecoder("utf-8", { fatal: false });

  // Binary DXF check on the head only (never scan 221 MB for a NUL).
  const headLen = Math.min(bytes.length, 8192);
  let head = "";
  for (let i = 0; i < 22 && i < bytes.length; i++) {
    head += String.fromCharCode(bytes[i] ?? 0);
  }
  if (head.startsWith("AutoCAD Binary DXF")) throw new Error("dxf-binary");
  for (let i = 0; i < headLen; i++) {
    if (bytes[i] === 0) throw new Error("dxf-binary");
  }

  type Val = number | string;
  interface Raw {
    type: string;
    pairs: [number, Val][];
    vertices: Raw[];
    overflow: boolean;
  }
  interface BlockDef { baseE: number; baseN: number; entities: Raw[] }

  const isStringCode = (code: number): boolean =>
    code < 10
    || (code >= 100 && code <= 109)
    || (code >= 300 && code <= 399)
    || (code >= 410 && code <= 419)
    || (code >= 430 && code <= 439)
    || (code >= 470 && code <= 481)
    || code === 999
    || code >= 1000;

  // ---- byte-level pair reader ----
  let pos = 0;
  const len = bytes.length;
  let pairCount = 0;
  // Returns [start, end) of the next line, or null at EOF.
  const readLineRange = (): [number, number] | null => {
    if (pos >= len) return null;
    const start = pos;
    let i = start;
    while (i < len) {
      const b = bytes[i] ?? 0;
      if (b === 10 || b === 13) break;
      i += 1;
    }
    if (i < len) {
      const b = bytes[i] ?? 0;
      pos = b === 13 && bytes[i + 1] === 10 ? i + 2 : i + 1;
    } else {
      pos = i;
    }
    return [start, i];
  };
  const parseCode = (s: number, e: number): number => {
    let i = s;
    while (i < e && (bytes[i] === 32 || bytes[i] === 9)) i += 1;
    let sign = 1;
    if (bytes[i] === 45) { sign = -1; i += 1; }
    let v = 0;
    let any = false;
    while (i < e) {
      const b = bytes[i] ?? 0;
      if (b < 48 || b > 57) break;
      v = v * 10 + (b - 48);
      any = true;
      i += 1;
    }
    return any ? sign * v : NaN;
  };
  const parseNumber = (s: number, e: number): number => {
    // Manual float parse (sign, digits, fraction, exponent) — avoids
    // allocating a string per numeric pair (millions of them).
    let i = s;
    while (i < e && (bytes[i] === 32 || bytes[i] === 9)) i += 1;
    let sign = 1;
    if (bytes[i] === 45) { sign = -1; i += 1; }
    else if (bytes[i] === 43) i += 1;
    let v = 0;
    let any = false;
    while (i < e) {
      const b = bytes[i] ?? 0;
      if (b < 48 || b > 57) break;
      v = v * 10 + (b - 48);
      any = true;
      i += 1;
    }
    if (bytes[i] === 46) {
      i += 1;
      let scale = 0.1;
      while (i < e) {
        const b = bytes[i] ?? 0;
        if (b < 48 || b > 57) break;
        v += (b - 48) * scale;
        scale /= 10;
        any = true;
        i += 1;
      }
    }
    if (!any) return NaN;
    const eb = bytes[i] ?? 0;
    if (eb === 101 || eb === 69) {
      i += 1;
      let esign = 1;
      if (bytes[i] === 45) { esign = -1; i += 1; }
      else if (bytes[i] === 43) i += 1;
      let exp = 0;
      let eany = false;
      while (i < e) {
        const b = bytes[i] ?? 0;
        if (b < 48 || b > 57) break;
        exp = exp * 10 + (b - 48);
        eany = true;
        i += 1;
      }
      if (eany) v *= Math.pow(10, esign * exp);
    }
    return sign * v;
  };
  const decodeStr = (s: number, e: number): string => {
    let a = s;
    let b = e;
    while (a < b && (bytes[a] === 32 || bytes[a] === 9)) a += 1;
    while (b > a && (bytes[b - 1] === 32 || bytes[b - 1] === 9)) b -= 1;
    if (a >= b) return "";
    let ascii = true;
    for (let i = a; i < b; i++) {
      if ((bytes[i] ?? 0) > 127) { ascii = false; break; }
    }
    if (!ascii) return decoder.decode(bytes.subarray(a, b));
    let out = "";
    for (let i = a; i < b; i++) out += String.fromCharCode(bytes[i] ?? 0);
    return out;
  };

  // Pair lookahead (SECTION name, $INSUNITS value, LAYER/BLOCK records).
  const pairBuf: [number, Val][] = [];
  let exhausted = false;
  const nextPairRaw = (): [number, Val] | null => {
    for (;;) {
      const codeLine = readLineRange();
      if (!codeLine) return null;
      const code = parseCode(codeLine[0], codeLine[1]);
      if (Number.isNaN(code)) continue; // resync: drop non-code line
      const valueLine = readLineRange();
      if (!valueLine) return null;
      pairCount += 1;
      const value: Val = isStringCode(code)
        ? decodeStr(valueLine[0], valueLine[1])
        : parseNumber(valueLine[0], valueLine[1]);
      return [code, value];
    }
  };
  const nextPair = (): [number, Val] | null => {
    const buffered = pairBuf.shift();
    if (buffered) return buffered;
    if (exhausted) return null;
    const pair = nextPairRaw();
    if (!pair) exhausted = true;
    return pair;
  };
  const peekPair = (offset: number): [number, Val] | null => {
    while (pairBuf.length <= offset && !exhausted) {
      const pair = nextPairRaw();
      if (!pair) { exhausted = true; break; }
      pairBuf.push(pair);
    }
    return pairBuf[offset] ?? null;
  };

  // ---- raw entity accessors ----
  const num = (raw: Raw, code: number): number | null => {
    for (const p of raw.pairs) {
      if (p[0] === code) return typeof p[1] === "number" && Number.isFinite(p[1]) ? p[1] : null;
    }
    return null;
  };
  const str = (raw: Raw, code: number): string | null => {
    for (const p of raw.pairs) {
      if (p[0] === code) return typeof p[1] === "string" ? p[1] : null;
    }
    return null;
  };
  const baseOf = (raw: Raw) => {
    const tc = num(raw, 420);
    return {
      layer: str(raw, 8) || "0",
      color: num(raw, 62),
      trueColor: tc === null
        ? null
        : `#${(Math.trunc(tc) & 0xffffff).toString(16).padStart(6, "0")}`,
      linetype: str(raw, 6),
      layout: str(raw, 410) ?? undefined,
    };
  };
  const cleanText = (s: string): string => s
    .replace(/\\P/g, " ")
    .replace(/\{\\[^;]*;/g, "")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/%%d/gi, "°")
    .replace(/%%c/gi, "Ø")
    .replace(/%%p/gi, "±")
    .trim();

  // ---- geometry helpers ----
  interface Mat { a: number; b: number; c: number; d: number; tx: number; ty: number }
  const applyMat = (m: Mat, e: number, n: number) => ({
    e: m.a * e + m.c * n + m.tx,
    n: m.b * e + m.d * n + m.ty,
  });
  const sampleArc = (
    e: number, n: number, r: number, startDeg: number, endDeg: number,
  ): DxfVertex[] => {
    let sweep = endDeg - startDeg;
    while (sweep < 0) sweep += 360;
    if (sweep === 0) sweep = 360;
    const steps = Math.max(8, Math.min(64, Math.ceil(Math.abs(sweep) / 6)));
    const out: DxfVertex[] = [];
    for (let i = 0; i <= steps; i++) {
      const ang = ((startDeg + (sweep * i) / steps) * Math.PI) / 180;
      out.push({ e: e + r * Math.cos(ang), n: n + r * Math.sin(ang), z: null });
    }
    return out;
  };
  const bulgePts = (p1: DxfVertex, p2: DxfVertex, bulge: number): DxfVertex[] => {
    if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9) return [p2];
    const de = p2.e - p1.e;
    const dn = p2.n - p1.n;
    const chord = Math.hypot(de, dn);
    if (chord === 0) return [p2];
    const sweep = 4 * Math.atan(bulge);
    const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
    const dist = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge));
    const ce = (p1.e + p2.e) / 2 + (-dn / chord) * dist;
    const cn = (p1.n + p2.n) / 2 + (de / chord) * dist;
    const start = Math.atan2(p1.n - cn, p1.e - ce);
    const steps = Math.max(4, Math.min(32, Math.ceil(Math.abs(sweep) / (Math.PI / 12))));
    const out: DxfVertex[] = [];
    for (let i = 1; i <= steps; i++) {
      const ang = start + (sweep * i) / steps;
      out.push({
        e: ce + radius * Math.cos(ang),
        n: cn + radius * Math.sin(ang),
        z: p2.z,
      });
    }
    return out;
  };
  const expandBulges = (
    verts: { v: DxfVertex; bulge: number }[], closed: boolean,
  ): DxfVertex[] => {
    if (verts.length === 0) return [];
    const first = verts[0];
    if (!first) return [];
    const out: DxfVertex[] = [first.v];
    const segments = closed ? verts.length : verts.length - 1;
    for (let i = 0; i < segments; i++) {
      const cur = verts[i];
      const next = verts[(i + 1) % verts.length];
      if (!cur || !next) continue;
      const pts = bulgePts(cur.v, next.v, cur.bulge);
      for (const p of pts) out.push(p);
    }
    if (closed && out.length > 1) out.pop();
    return out;
  };
  const decimate = (pts: DxfVertex[], cap: number): DxfVertex[] => {
    if (pts.length <= cap) return pts;
    degraded.add("vertex-decimation");
    const stride = Math.ceil(pts.length / cap);
    const out: DxfVertex[] = [];
    for (let i = 0; i < pts.length; i += stride) {
      const p = pts[i];
      if (p) out.push(p);
    }
    const last = pts[pts.length - 1];
    if (last && out[out.length - 1] !== last) out.push(last);
    return out;
  };

  // ---- whole-file summary state ----
  let units: number | null = null;
  const tableLayers = new Map<string, Omit<DxfLayer, "count" | "totalCount">>();
  const layoutNames: string[] = [];
  const paperBlockNames: string[] = [];
  const blocks = new Map<string, BlockDef>();
  let storedBlockEntities = 0;
  let storedBlockPairs = 0;
  const typeCounts: Record<string, number> = {};
  const rawLayerCounts = new Map<string, number>();
  const unsupportedTypes: Record<string, number> = {};
  let unsupported = 0;
  let totalEntities = 0;
  let paperSpaceEntities = 0;
  let totalPoints = 0;
  let pointsTruncated = 0;
  let truncated = 0;
  const collected: CollectedPoint[] = [];
  const paperCollected: CollectedPoint[] = [];
  const renderGeo: DxfEntity[] = [];
  const renderText: DxfEntity[] = [];
  const paperRender: DxfEntity[] = [];
  let vertexTotal = 0;
  type Bounds = { minE: number; minN: number; maxE: number; maxN: number };
  let modelRawBounds: Bounds | null = null;
  let paperRawBounds: Bounds | null = null;
  const grow = (box: Bounds | null, e: number, n: number): Bounds | null => {
    if (!Number.isFinite(e) || !Number.isFinite(n)) return box;
    if (!box) return { minE: e, minN: n, maxE: e, maxN: n };
    if (e < box.minE) box.minE = e;
    if (e > box.maxE) box.maxE = e;
    if (n < box.minN) box.minN = n;
    if (n > box.maxN) box.maxN = n;
    return box;
  };

  const collectPoint = (p: CollectedPoint, paper: boolean) => {
    totalPoints += 1;
    const list = paper ? paperCollected : collected;
    if (list.length < COLLECTED_CAP) list.push(p);
    else {
      pointsTruncated += 1;
      degraded.add("points-cap");
    }
  };

  // Add a converted entity to the render set under the caps. Points
  // are collected for extraction and rendered from the collected list
  // at the end (so they survive even when geometry exhausts its cap).
  // When set (block-child conversion), entities collect into this
  // scratch list for placement instead of rendering directly.
  let collectTarget: DxfEntity[] | null = null;
  const addRender = (entity: DxfEntity, paper: boolean) => {
    if (collectTarget) {
      collectTarget.push(entity);
      return;
    }
    if (entity.kind === "point") {
      collectPoint({
        layer: entity.layer, color: entity.color,
        trueColor: entity.trueColor, linetype: entity.linetype,
        e: entity.e, n: entity.n, z: entity.z,
      }, paper);
      return;
    }
    if (paper) {
      if (paperRender.length < PAPER_RENDER_CAP) paperRender.push(entity);
      return;
    }
    if (entity.kind === "text") {
      if (renderText.length < TEXT_CAP) renderText.push(entity);
      else {
        truncated += 1;
        degraded.add("text-cap");
      }
      return;
    }
    if (renderGeo.length >= GEO_CAP) {
      truncated += 1;
      degraded.add("render-cap");
      return;
    }
    if (entity.kind === "polyline" || entity.kind === "image") {
      const remaining = VERTEX_TOTAL_CAP - vertexTotal;
      if (remaining < 2) {
        truncated += 1;
        degraded.add("vertex-cap");
        return;
      }
      const pts = decimate(entity.pts, Math.min(PTS_PER_POLY_CAP, remaining));
      vertexTotal += pts.length;
      renderGeo.push({ ...entity, pts });
      return;
    }
    renderGeo.push(entity);
  };

  const transform = (entity: DxfEntity, m: Mat): DxfEntity => {
    if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.tx === 0 && m.ty === 0) {
      return entity;
    }
    const sx = Math.hypot(m.a, m.b);
    const sy = Math.hypot(m.c, m.d);
    const rotDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    if (entity.kind === "point") {
      const p = applyMat(m, entity.e, entity.n);
      return { ...entity, e: p.e, n: p.n };
    }
    if (entity.kind === "polyline" || entity.kind === "image") {
      return {
        ...entity,
        pts: entity.pts.map((p) => ({ ...applyMat(m, p.e, p.n), z: p.z })),
      };
    }
    if (entity.kind === "circle") {
      const c = applyMat(m, entity.e, entity.n);
      if (Math.abs(sx - sy) < 1e-9) return { ...entity, e: c.e, n: c.n, r: entity.r * sx };
      const pts = sampleArc(entity.e, entity.n, entity.r, 0, 360)
        .map((p) => ({ ...applyMat(m, p.e, p.n), z: null }));
      return {
        layer: entity.layer, color: entity.color,
        trueColor: entity.trueColor, linetype: entity.linetype,
        kind: "polyline", pts, closed: true,
      };
    }
    if (entity.kind === "arc") {
      const pts = sampleArc(entity.e, entity.n, entity.r, entity.start, entity.end)
        .map((p) => ({ ...applyMat(m, p.e, p.n), z: null }));
      return {
        layer: entity.layer, color: entity.color,
        trueColor: entity.trueColor, linetype: entity.linetype,
        kind: "polyline", pts, closed: false,
      };
    }
    const p = applyMat(m, entity.e, entity.n);
    return {
      ...entity, e: p.e, n: p.n,
      height: entity.height * sy, rotation: entity.rotation + rotDeg,
    };
  };

  const SUPPORTED = new Set([
    "POINT", "LINE", "LWPOLYLINE", "POLYLINE", "SOLID", "3DFACE",
    "CIRCLE", "ARC", "ELLIPSE", "SPLINE", "TEXT", "MTEXT", "ATTRIB",
    "ATTDEF", "LEADER", "IMAGE", "INSERT", "DIMENSION",
  ]);

  // Convert one raw entity, pushing results through addRender.
  // Returns how many renderable entities it produced (0 = unsupported
  // or empty), so the caller can count honestly.
  const convert = (raw: Raw, depth: number, paper: boolean): number => {
    const base = baseOf(raw);
    const e = num(raw, 10);
    const n = num(raw, 20);
    let produced = 0;
    const emit = (entity: DxfEntity | null) => {
      if (!entity) return;
      // NaN/Infinity coordinates blank the whole preview silently.
      if (entity.kind === "polyline" || entity.kind === "image") {
        if (entity.pts.length === 0) return;
        for (const p of entity.pts) {
          if (!Number.isFinite(p.e) || !Number.isFinite(p.n)) return;
        }
      } else if (!Number.isFinite(entity.e) || !Number.isFinite(entity.n)) {
        return;
      }
      produced += 1;
      addRender(entity, paper);
    };
    switch (raw.type) {
      case "POINT":
        if (e !== null && n !== null) {
          emit({ ...base, kind: "point", e, n, z: num(raw, 30) });
        }
        break;
      case "LINE": {
        const e2 = num(raw, 11);
        const n2 = num(raw, 21);
        if (e !== null && n !== null && e2 !== null && n2 !== null) {
          emit({
            ...base, kind: "polyline", closed: false,
            pts: [{ e, n, z: num(raw, 30) }, { e: e2, n: n2, z: num(raw, 31) }],
          });
        }
        break;
      }
      case "LWPOLYLINE": {
        const verts: { v: DxfVertex; bulge: number }[] = [];
        let curE: number | null = null;
        let cur: { v: DxfVertex; bulge: number } | null = null;
        const z = num(raw, 38);
        for (const p of raw.pairs) {
          if (p[0] === 10 && typeof p[1] === "number") curE = p[1];
          else if (p[0] === 20 && typeof p[1] === "number" && curE !== null) {
            if (Number.isFinite(curE) && Number.isFinite(p[1])) {
              cur = { v: { e: curE, n: p[1], z }, bulge: 0 };
              verts.push(cur);
            }
            curE = null;
          } else if (p[0] === 42 && typeof p[1] === "number" && cur) {
            cur.bulge = p[1] || 0;
          }
        }
        if (verts.length >= 2) {
          const closed = ((num(raw, 70) ?? 0) & 1) !== 0;
          emit({
            ...base, kind: "polyline",
            pts: expandBulges(decimateVerts(verts), closed), closed,
          });
        }
        break;
      }
      case "POLYLINE": {
        const verts: { v: DxfVertex; bulge: number }[] = [];
        for (const v of raw.vertices) {
          const ve = num(v, 10);
          const vn = num(v, 20);
          if (ve !== null && vn !== null) {
            verts.push({ v: { e: ve, n: vn, z: num(v, 30) }, bulge: num(v, 42) ?? 0 });
          }
        }
        if (verts.length >= 2) {
          const closed = ((num(raw, 70) ?? 0) & 1) !== 0;
          emit({
            ...base, kind: "polyline",
            pts: expandBulges(decimateVerts(verts), closed), closed,
          });
        }
        break;
      }
      case "SOLID":
      case "3DFACE": {
        const pts: DxfVertex[] = [];
        const corners: [number, number, number][] = [
          [10, 20, 30], [11, 21, 31], [12, 22, 32], [13, 23, 33],
        ];
        for (const c of corners) {
          const pe = num(raw, c[0]);
          const pn = num(raw, c[1]);
          if (pe !== null && pn !== null) pts.push({ e: pe, n: pn, z: num(raw, c[2]) });
        }
        if (pts.length >= 3) {
          const ordered = raw.type === "SOLID" && pts.length === 4
            ? [pts[0], pts[1], pts[3], pts[2]].filter(
              (p): p is DxfVertex => !!p,
            )
            : pts;
          emit({ ...base, kind: "polyline", pts: ordered, closed: true, filled: true });
        }
        break;
      }
      case "CIRCLE": {
        const r = num(raw, 40);
        if (e !== null && n !== null && r !== null && r > 0) {
          emit({ ...base, kind: "circle", e, n, r });
        }
        break;
      }
      case "ARC": {
        const r = num(raw, 40);
        if (e !== null && n !== null && r !== null && r > 0) {
          emit({
            ...base, kind: "arc", e, n, r,
            start: num(raw, 50) ?? 0, end: num(raw, 51) ?? 360,
          });
        }
        break;
      }
      case "ELLIPSE": {
        const me = num(raw, 11);
        const mn = num(raw, 21);
        const ratio = num(raw, 40);
        if (e !== null && n !== null && me !== null && mn !== null && ratio !== null) {
          const start = num(raw, 41) ?? 0;
          const end = num(raw, 42) ?? Math.PI * 2;
          let sweep = end - start;
          while (sweep < 0) sweep += Math.PI * 2;
          if (sweep === 0) sweep = Math.PI * 2;
          const steps = 48;
          const pts: DxfVertex[] = [];
          for (let i = 0; i <= steps; i++) {
            const t = start + (sweep * i) / steps;
            pts.push({
              e: e + Math.cos(t) * me - Math.sin(t) * mn * ratio,
              n: n + Math.sin(t) * me + Math.cos(t) * mn * ratio,
              z: num(raw, 30),
            });
          }
          emit({
            ...base, kind: "polyline", pts,
            closed: Math.abs(sweep - Math.PI * 2) < 1e-6,
          });
        }
        break;
      }
      case "SPLINE": {
        // Huge mode: control polygon instead of B-spline sampling.
        const ctrl: DxfVertex[] = [];
        let curE: number | null = null;
        let curN: number | null = null;
        for (const p of raw.pairs) {
          if (p[0] === 10 && typeof p[1] === "number") curE = p[1];
          else if (p[0] === 20 && typeof p[1] === "number") curN = p[1];
          else if (p[0] === 30 && typeof p[1] === "number"
            && curE !== null && curN !== null) {
            ctrl.push({ e: curE, n: curN, z: p[1] });
            curE = null;
            curN = null;
          }
        }
        if (curE !== null && curN !== null) ctrl.push({ e: curE, n: curN, z: null });
        if (ctrl.length >= 2) {
          degraded.add("spline-approx");
          emit({
            ...base, kind: "polyline", pts: decimate(ctrl, PTS_PER_POLY_CAP),
            closed: ((num(raw, 70) ?? 0) & 1) !== 0,
          });
        }
        break;
      }
      case "TEXT":
      case "ATTRIB":
      case "ATTDEF": {
        const rawText = str(raw, 1);
        const text = raw.type === "ATTDEF"
          ? (rawText || str(raw, 2) || "")
          : (rawText ?? "");
        if (text) {
          const halign = Math.trunc(num(raw, 72) ?? 0);
          const useAlign = halign !== 0 && num(raw, 11) !== null && num(raw, 21) !== null;
          const te = useAlign ? num(raw, 11) : e;
          const tn = useAlign ? num(raw, 21) : n;
          if (te !== null && tn !== null) {
            emit({
              ...base, kind: "text", e: te, n: tn, text: cleanText(text),
              height: num(raw, 40) ?? 0, rotation: num(raw, 50) ?? 0, halign,
            });
          }
        }
        break;
      }
      case "MTEXT": {
        let joined = "";
        for (const p of raw.pairs) {
          if (p[0] === 3 && typeof p[1] === "string") joined += p[1];
        }
        joined += str(raw, 1) ?? "";
        const text = cleanText(joined);
        if (e !== null && n !== null && text) {
          const attach = Math.trunc(num(raw, 71) ?? 1);
          const halign = attach % 3 === 2 ? 1 : attach % 3 === 0 ? 2 : 0;
          emit({
            ...base, kind: "text", e, n, text,
            height: num(raw, 40) ?? 0, rotation: num(raw, 50) ?? 0, halign,
          });
        }
        break;
      }
      case "LEADER": {
        const pts: DxfVertex[] = [];
        let curE: number | null = null;
        for (const p of raw.pairs) {
          if (p[0] === 10 && typeof p[1] === "number") curE = p[1];
          else if (p[0] === 20 && typeof p[1] === "number" && curE !== null) {
            if (Number.isFinite(curE) && Number.isFinite(p[1])) {
              pts.push({ e: curE, n: p[1], z: null });
            }
            curE = null;
          }
        }
        if (pts.length >= 2) emit({ ...base, kind: "polyline", pts, closed: false });
        break;
      }
      case "IMAGE": {
        const ue = num(raw, 11);
        const un = num(raw, 21);
        const ve = num(raw, 12);
        const vn = num(raw, 22);
        const sizeE = num(raw, 13) ?? 0;
        const sizeN = num(raw, 23) ?? 0;
        if (e !== null && n !== null && ue !== null && un !== null
          && ve !== null && vn !== null) {
          const corner = (a: number, b: number): DxfVertex => ({
            e: e + ue * a + ve * b, n: n + un * a + vn * b, z: null,
          });
          emit({
            ...base, kind: "image",
            pts: [corner(0, 0), corner(sizeE, 0), corner(sizeE, sizeN), corner(0, sizeN)],
          });
        }
        break;
      }
      case "INSERT": {
        const name = str(raw, 2) ?? "";
        const block = blocks.get(name);
        if (!block || depth >= MAX_DEPTH || e === null || n === null) {
          if (!block) degraded.add("blocks-cap");
          break;
        }
        const sx = num(raw, 41) ?? 1;
        const sy = num(raw, 42) ?? 1;
        const rot = ((num(raw, 50) ?? 0) * Math.PI) / 180;
        const cols = Math.min(100, Math.max(1, Math.trunc(num(raw, 70) ?? 1)));
        const rows = Math.min(100, Math.max(1, Math.trunc(num(raw, 71) ?? 1)));
        const colSpace = num(raw, 44) ?? 0;
        const rowSpace = num(raw, 45) ?? 0;
        for (let col = 0; col < cols; col++) {
          for (let row = 0; row < rows; row++) {
            const local: Mat = {
              a: Math.cos(rot) * sx, b: Math.sin(rot) * sx,
              c: -Math.sin(rot) * sy, d: Math.cos(rot) * sy, tx: 0, ty: 0,
            };
            const shifted = applyMat(local, -block.baseE, -block.baseN);
            const offE = col * colSpace * Math.cos(rot) - row * rowSpace * Math.sin(rot);
            const offN = col * colSpace * Math.sin(rot) + row * rowSpace * Math.cos(rot);
            const m: Mat = {
              ...local, tx: e + offE + shifted.e, ty: n + offN + shifted.n,
            };
            for (const childRaw of block.entities) {
              produced += convertPlaced(childRaw, depth + 1, paper, m, base);
            }
          }
        }
        break;
      }
      case "DIMENSION": {
        const blockName = str(raw, 2) ?? "";
        const block = blocks.get(blockName);
        if (block && depth < MAX_DEPTH) {
          const identity: Mat = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
          for (const childRaw of block.entities) {
            produced += convertPlaced(childRaw, depth + 1, paper, identity, base);
          }
        }
        if (produced === 0) {
          const text = str(raw, 1);
          const te = num(raw, 11) ?? e;
          const tn = num(raw, 21) ?? n;
          if (text && text !== "<>" && te !== null && tn !== null) {
            emit({
              ...base, kind: "text", e: te, n: tn, text: cleanText(text),
              height: 0, rotation: num(raw, 53) ?? 0, halign: 1,
            });
          } else {
            const measured = num(raw, 42);
            if (measured !== null && te !== null && tn !== null) {
              emit({
                ...base, kind: "text", e: te, n: tn,
                text: measured.toFixed(2), height: 0,
                rotation: num(raw, 53) ?? 0, halign: 1,
              });
            }
          }
        }
        break;
      }
      default:
        break;
    }
    return produced;
  };

  // Decimate polyline vertices BEFORE bulge expansion so a contour
  // with 100k vertices never materialises its arc sampling either.
  function decimateVerts(
    verts: { v: DxfVertex; bulge: number }[],
  ): { v: DxfVertex; bulge: number }[] {
    if (verts.length <= PTS_PER_POLY_CAP) return verts;
    degraded.add("vertex-decimation");
    const stride = Math.ceil(verts.length / PTS_PER_POLY_CAP);
    const out: { v: DxfVertex; bulge: number }[] = [];
    for (let i = 0; i < verts.length; i += stride) {
      const v = verts[i];
      if (v) out.push(v);
    }
    const last = verts[verts.length - 1];
    if (last && out[out.length - 1] !== last) out.push(last);
    return out;
  }

  // Convert a block child and place it with the INSERT matrix. The
  // child conversion writes through addRender, so placement is done
  // by intercepting: convert into a scratch via a temporary swap of
  // the render lists is complex; instead convert() is re-run through
  // a collecting shim — see convertCollect below.
  const convertPlaced = (
    raw: Raw, depth: number, paper: boolean, m: Mat,
    parentBase: ReturnType<typeof baseOf>,
  ): number => {
    const scratch: DxfEntity[] = [];
    const produced = convertCollect(raw, depth, scratch);
    for (const child of scratch) {
      const placed = transform(child, m);
      addRender({
        ...placed,
        layer: placed.layer === "0" ? parentBase.layer : placed.layer,
        color: placed.color === 0 || placed.color === null
          ? (parentBase.color ?? placed.color)
          : placed.color,
        trueColor: placed.trueColor ?? parentBase.trueColor,
      }, paper);
    }
    return produced;
  };

  // Like convert(), but collects entities instead of rendering them.
  // Implemented by temporarily redirecting addRender's targets: the
  // caps are still honoured by addRender when the placed entities are
  // finally added, and the scratch itself is bounded by the block
  // definition caps. Points inside blocks are collected on placement.
  const convertCollect = (raw: Raw, depth: number, scratch: DxfEntity[]): number => {
    const prev = collectTarget;
    collectTarget = scratch;
    try {
      return convert(raw, depth, false);
    } finally {
      collectTarget = prev;
    }
  };
  // ---- main scan ----
  let section = "";
  let current: Raw | null = null;
  let pendingPolyline: Raw | null = null;
  let currentBlock: { name: string; baseE: number; baseN: number; entities: Raw[] } | null = null;
  let lastProgressAt = 0;

  const processEntity = (raw: Raw) => {
    totalEntities += 1;
    const paper = num(raw, 67) === 1;
    if (paper) paperSpaceEntities += 1;
    typeCounts[raw.type] = (typeCounts[raw.type] ?? 0) + 1;
    const layerName = str(raw, 8) || "0";
    rawLayerCounts.set(layerName, (rawLayerCounts.get(layerName) ?? 0) + 1);
    // Raw bounds only from codes that are absolute coordinates for
    // that type: HATCH 10/20 is 0,0, ELLIPSE 11/21 is a relative
    // axis vector, POLYLINE 10/20 is a dummy — including those would
    // wreck the fit (the silent-blank bug all over again).
    const absFirst = [
      "POINT", "LINE", "CIRCLE", "ARC", "TEXT", "MTEXT", "ATTRIB",
      "ATTDEF", "INSERT", "LWPOLYLINE", "SPLINE", "LEADER", "SOLID",
      "3DFACE", "IMAGE", "ELLIPSE",
    ].includes(raw.type);
    const absSecond = ["LINE", "SOLID", "3DFACE"].includes(raw.type);
    const e = absFirst ? num(raw, 10) : null;
    const n = absFirst ? num(raw, 20) : null;
    const e2 = absSecond ? num(raw, 11) : null;
    const n2 = absSecond ? num(raw, 21) : null;
    if (paper) {
      if (e !== null && n !== null) paperRawBounds = grow(paperRawBounds, e, n);
      if (e2 !== null && n2 !== null) paperRawBounds = grow(paperRawBounds, e2, n2);
    } else {
      if (e !== null && n !== null) modelRawBounds = grow(modelRawBounds, e, n);
      if (e2 !== null && n2 !== null) modelRawBounds = grow(modelRawBounds, e2, n2);
    }
    if (raw.type === "HATCH") {
      // Boundary paths are the heaviest records in the file; huge
      // mode counts them honestly instead of materialising loops.
      unsupported += 1;
      unsupportedTypes.HATCH = (unsupportedTypes.HATCH ?? 0) + 1;
      degraded.add("hatch-skipped");
      return;
    }
    if (!SUPPORTED.has(raw.type)) {
      unsupported += 1;
      unsupportedTypes[raw.type] = (unsupportedTypes[raw.type] ?? 0) + 1;
      return;
    }
    const produced = convert(raw, 0, paper);
    if (produced === 0) {
      unsupported += 1;
      unsupportedTypes[raw.type] = (unsupportedTypes[raw.type] ?? 0) + 1;
    }
  };

  const flush = () => {
    if (!current) return;
    const done = current;
    current = null;
    if (done.type === "VERTEX" && pendingPolyline) {
      if (pendingPolyline.vertices.length < PAIRS_PER_ENTITY_CAP) {
        pendingPolyline.vertices.push(done);
      } else {
        degraded.add("entity-overflow");
      }
      return;
    }
    if (done.type === "SEQEND") {
      pendingPolyline = null;
      return;
    }
    if (section === "BLOCKS" && currentBlock && done.type !== "BLOCK") {
      if (SUPPORTED.has(done.type) || done.type === "VERTEX") {
        if (storedBlockEntities < BLOCK_ENTITY_CAP
          && storedBlockPairs + done.pairs.length <= BLOCK_PAIR_CAP) {
          currentBlock.entities.push(done);
          storedBlockEntities += 1;
          storedBlockPairs += done.pairs.length;
        } else {
          degraded.add("blocks-cap");
        }
      }
      pendingPolyline = done.type === "POLYLINE" ? done : null;
      return;
    }
    if (section === "ENTITIES") {
      processEntity(done);
      pendingPolyline = done.type === "POLYLINE" ? done : null;
    }
  };

  const recordPairs = (): [number, Val][] => {
    const out: [number, Val][] = [];
    for (let k = 0; k < 512; k++) {
      const q = peekPair(k);
      if (!q || q[0] === 0) break;
      out.push(q);
    }
    return out;
  };

  for (;;) {
    const pair = nextPair();
    if (!pair) break;
    if (pos - lastProgressAt >= 4 * 1024 * 1024) {
      lastProgressAt = pos;
      if (hooks?.isCancelled?.()) throw new Error("dxf-cancelled");
      hooks?.onProgress?.(Math.min(99, Math.floor((pos / len) * 100)), pos);
      if (hooks?.yieldNow) await hooks.yieldNow();
      if (hooks?.isCancelled?.()) throw new Error("dxf-cancelled");
    }
    const marker = pair[0] === 0 && typeof pair[1] === "string" ? pair[1] : "";
    if (marker === "SECTION") {
      flush();
      const next = peekPair(0);
      section = next && next[0] === 2 && typeof next[1] === "string" ? next[1] : "";
      if (next && next[0] === 2) nextPair();
      continue;
    }
    if (marker === "ENDSEC") {
      flush();
      section = "";
      currentBlock = null;
      continue;
    }
    if (section === "HEADER" && pair[0] === 9 && pair[1] === "$INSUNITS") {
      const next = peekPair(0);
      if (next && typeof next[1] === "number") units = Math.trunc(next[1]);
      continue;
    }
    if (section === "TABLES" && marker === "LAYER") {
      let name = "";
      let color: number | null = null;
      let trueColor: string | null = null;
      let linetype: string | null = null;
      for (const q of recordPairs()) {
        if (q[0] === 2 && !name && typeof q[1] === "string") name = q[1];
        if (q[0] === 62 && typeof q[1] === "number") color = Math.abs(Math.trunc(q[1]));
        if (q[0] === 420 && typeof q[1] === "number") {
          trueColor = `#${(Math.trunc(q[1]) & 0xffffff).toString(16).padStart(6, "0")}`;
        }
        if (q[0] === 6 && typeof q[1] === "string") linetype = q[1];
      }
      if (name) tableLayers.set(name, { name, color, trueColor, linetype });
      continue;
    }
    if (section === "TABLES" && marker === "BLOCK_RECORD") {
      for (const q of recordPairs()) {
        if (q[0] === 2 && typeof q[1] === "string" && q[1].startsWith("*Paper_Space")) {
          paperBlockNames.push(q[1]);
        }
      }
      continue;
    }
    if (section === "OBJECTS" && marker === "LAYOUT") {
      for (const q of recordPairs()) {
        if (q[0] === 1 && typeof q[1] === "string" && q[1] && q[1] !== "Model") {
          layoutNames.push(q[1]);
          break;
        }
      }
      continue;
    }
    if (section === "BLOCKS" && marker === "BLOCK") {
      flush();
      let name = "";
      let baseE = 0;
      let baseN = 0;
      for (const q of recordPairs()) {
        if (q[0] === 2 && !name && typeof q[1] === "string") name = q[1];
        if (q[0] === 10 && typeof q[1] === "number") baseE = q[1];
        if (q[0] === 20 && typeof q[1] === "number") baseN = q[1];
      }
      currentBlock = { name, baseE, baseN, entities: [] };
      current = { type: "BLOCK", pairs: [], vertices: [], overflow: false };
      continue;
    }
    if (section === "BLOCKS" && marker === "ENDBLK") {
      flush();
      if (currentBlock && currentBlock.name) {
        blocks.set(currentBlock.name, {
          baseE: currentBlock.baseE, baseN: currentBlock.baseN,
          entities: currentBlock.entities,
        });
      }
      currentBlock = null;
      current = null;
      continue;
    }
    if (section !== "ENTITIES" && section !== "BLOCKS") continue;
    if (pair[0] === 0) {
      flush();
      // HATCH records can carry megabytes of boundary pairs; keep
      // only the header pairs (layer) and drop the rest as they come.
      current = {
        type: marker, pairs: [], vertices: [],
        overflow: marker === "HATCH",
      };
    } else if (current) {
      if (current.overflow) {
        if (pair[0] === 8 && current.pairs.length === 0) current.pairs.push(pair);
      } else if (current.pairs.length < PAIRS_PER_ENTITY_CAP) {
        current.pairs.push(pair);
      } else {
        degraded.add("entity-overflow");
      }
    }
  }
  flush();
  hooks?.onProgress?.(100, len);
  if (pairCount < 4) throw new Error("dxf-invalid");

  const hasModelSpace = totalEntities - paperSpaceEntities > 0;
  const paperSpaceOnly = totalEntities > 0 && !hasModelSpace;
  const finalCollected = paperSpaceOnly ? paperCollected : collected;
  const entities: DxfEntity[] = [];
  if (paperSpaceOnly) {
    for (const entity of paperRender) entities.push(entity);
  } else {
    for (const entity of renderGeo) entities.push(entity);
    for (const entity of renderText) entities.push(entity);
  }
  // Points render from the collected list (capped), geometry or not:
  // a points+layers+bounds result is the graceful degradation floor.
  let renderedPoints = 0;
  for (const p of finalCollected) {
    if (renderedPoints >= POINT_RENDER_CAP) break;
    entities.push({
      kind: "point", layer: p.layer, color: p.color,
      trueColor: p.trueColor, linetype: p.linetype, e: p.e, n: p.n, z: p.z,
    });
    renderedPoints += 1;
  }
  if (entities.length === 0) throw new Error("dxf-invalid");

  const layerMap = new Map<string, DxfLayer>();
  for (const layer of tableLayers.values()) {
    layerMap.set(layer.name, {
      ...layer, count: 0, totalCount: rawLayerCounts.get(layer.name) ?? 0,
    });
  }
  for (const entry of rawLayerCounts) {
    if (!layerMap.has(entry[0])) {
      layerMap.set(entry[0], {
        name: entry[0], color: null, trueColor: null, linetype: null,
        count: 0, totalCount: entry[1],
      });
    }
  }
  const entityBoundsBox: { value: Bounds | null } = { value: null };
  for (const entity of entities) {
    const existing = layerMap.get(entity.layer);
    const layer = existing ?? {
      name: entity.layer, color: null, trueColor: null, linetype: null,
      count: 0, totalCount: 0,
    };
    layer.count += 1;
    if (!existing) layerMap.set(entity.layer, layer);
    if (entity.kind === "polyline" || entity.kind === "image") {
      for (const p of entity.pts) entityBoundsBox.value = grow(entityBoundsBox.value, p.e, p.n);
    } else if (entity.kind === "circle" || entity.kind === "arc") {
      entityBoundsBox.value = grow(entityBoundsBox.value, entity.e - entity.r, entity.n - entity.r);
      entityBoundsBox.value = grow(entityBoundsBox.value, entity.e + entity.r, entity.n + entity.r);
    } else {
      entityBoundsBox.value = grow(entityBoundsBox.value, entity.e, entity.n);
    }
  }
  const layers = [...layerMap.values()]
    .filter((l) => l.count > 0 || l.totalCount > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  // grow() with NaN returns the box unchanged; it also widens the
  // closure-assigned bounds past TS control-flow narrowing.
  const rawBounds: Bounds | null = grow(
    paperSpaceOnly ? paperRawBounds : modelRawBounds, NaN, NaN,
  );
  let bounds: Bounds | null = entityBoundsBox.value;
  if (rawBounds && bounds) {
    bounds = {
      minE: Math.min(rawBounds.minE, bounds.minE),
      minN: Math.min(rawBounds.minN, bounds.minN),
      maxE: Math.max(rawBounds.maxE, bounds.maxE),
      maxN: Math.max(rawBounds.maxN, bounds.maxN),
    };
  } else if (!bounds) {
    bounds = rawBounds;
  }

  return {
    entities,
    layers,
    bounds,
    units,
    unsupported,
    unsupportedTypes,
    typeCounts,
    truncated,
    totalEntities,
    collectedPoints: finalCollected,
    pointsTruncated,
    paperSpaceEntities,
    paperSpaceOnly,
    layouts: [...new Set(layoutNames.length > 0
      ? layoutNames
      : paperBlockNames.map((_n, i) => (i === 0 ? "Layout1" : `Layout${i + 1}`)))],
    paperEntities: paperSpaceOnly ? [] : paperRender,
    paperBounds: paperRawBounds,
    hugeMode: true,
    totalPoints,
    degraded: [...degraded],
  };
}
