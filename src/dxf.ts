// ASCII DXF reader + writer for «مسّاحي».
// Parses group-code pairs from AutoCAD / Covadis exports: POINT, LINE,
// LWPOLYLINE/POLYLINE (with bulge arcs), CIRCLE, ARC, ELLIPSE, SPLINE,
// TEXT/MTEXT/ATTRIB/ATTDEF, INSERT with BLOCK expansion (insertion point,
// scale, rotation, nesting, MINSERT arrays), DIMENSION (anonymous block or
// text), LEADER, HATCH boundary paths, SOLID/3DFACE and IMAGE placeholders.
// True colour (420), layer colours and linetype names are carried through.
// Binary DXF is detected and rejected with a clear error. Unsupported
// entity types are counted honestly by name. Expansion is capped so a huge
// or malformed file cannot freeze the page.

export interface DxfVertex {
  e: number;
  n: number;
  z: number | null;
}

interface Base {
  layer: string;
  /** Layout name from group 410 when present (Model / layout name). */
  layout?: string;
  color: number | null;
  trueColor: string | null;
  linetype: string | null;
}

export type DxfEntity =
  | (Base & { kind: "point"; e: number; n: number; z: number | null })
  | (Base & { kind: "polyline"; pts: DxfVertex[]; closed: boolean; filled?: boolean })
  | (Base & { kind: "circle"; e: number; n: number; r: number })
  | (Base & { kind: "arc"; e: number; n: number; r: number; start: number; end: number })
  | (Base & { kind: "text"; e: number; n: number; text: string; height: number; rotation: number; halign: number })
  | (Base & { kind: "image"; pts: DxfVertex[] });

export interface DxfLayer {
  name: string;
  color: number | null;
  trueColor: string | null;
  linetype: string | null;
  /** Entities of this layer actually rendered (after the safety cap). */
  count: number;
  /** Entities of this layer in the whole file, cap or not. */
  totalCount: number;
}

/** A POINT collected from the whole file, rendered or not. */
export interface CollectedPoint {
  /** Internal: paper-space point, dropped when model space exists. */
  paper?: boolean;
  e: number;
  n: number;
  z: number | null;
  layer: string;
  color: number | null;
  trueColor: string | null;
  linetype: string | null;
}

export interface DxfDrawing {
  entities: DxfEntity[];
  layers: DxfLayer[];
  bounds: { minE: number; minN: number; maxE: number; maxN: number } | null;
  /** $INSUNITS header value (6 = meters), null when absent. */
  units: number | null;
  unsupported: number;
  /** Unsupported entity type names with counts, e.g. { "3DSOLID": 4 }. */
  unsupportedTypes: Record<string, number>;
  /** Top-level entity counts by DXF type, e.g. { LINE: 120, INSERT: 8 }. */
  typeCounts: Record<string, number>;
  /** Entities dropped by the safety cap (0 normally). */
  truncated: number;
  /** Top-level entities in the whole file (entities.length when uncapped). */
  totalEntities: number;
  /**
   * Every POINT in the file (plus points from block expansion), even
   * when rendering was capped — extraction never loses points that sit
   * past the render cap. Capped at MAX_COLLECTED_POINTS.
   */
  collectedPoints: CollectedPoint[];
  /** Points beyond MAX_COLLECTED_POINTS that were not collected. */
  pointsTruncated: number;
  /** Entities in paper space (group 67 = 1): title blocks, viewports. */
  paperSpaceEntities: number;
  /** True when the file has no model-space entities at all. */
  paperSpaceOnly: boolean;
  /** Layout (paper-space) names found in the file, Model excluded. */
  layouts?: string[];
  /** Paper-space entities retained (capped) for Model/Layout toggle. */
  paperEntities?: DxfEntity[];
  paperBounds?: { minE: number; minN: number; maxE: number; maxN: number } | null;
  /** Parsed with the huge streaming parser (worker, capped render). */
  hugeMode?: boolean;
  /** POINT entities in the whole file (collected may be capped). */
  totalPoints?: number;
  /** Huge-mode degradation flags: render-cap, points-cap, blocks-cap,
   * hatch-skipped, vertex-decimation, text-cap… (shown to the user). */
  degraded?: string[];
}

export class DxfError extends Error {
  code: "binary" | "invalid";
  constructor(code: "binary" | "invalid") {
    super(code);
    this.code = code;
  }
}

/** Rendered-entity safety cap: SVG stays usable on a phone. Points and
 * the layer summary are collected from the whole file regardless. */
export const DXF_RENDER_CAP = 30000;
const MAX_ENTITIES = DXF_RENDER_CAP;
/** Points rendered first so they survive the cap (rest still extract). */
const MAX_RENDERED_POINTS = 5000;
export const MAX_COLLECTED_POINTS = 200000;
const MAX_BLOCK_DEPTH = 6;

interface Pair {
  code: number;
  value: string;
}

// Streaming pair reader over the raw bytes. A converted Covadis DWG can
// produce a DXF of 100+ MB; decoding it into one giant string and then
// splitting it into a lines array + a pairs array + a raw-entity array
// (the old approach) multiplied that several times over and got the tab
// killed on a phone — the file simply never opened. Here lines are
// decoded one at a time straight from the bytes, pairs are yielded, and
// entities are processed as they complete, so peak memory stays close
// to the input bytes plus the capped render set.
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

function decodeLine(bytes: Uint8Array, start: number, end: number): string {
  // Fast path: DXF group codes and numbers are pure ASCII.
  let ascii = true;
  for (let i = start; i < end; i++) {
    if ((bytes[i] ?? 0) > 127) { ascii = false; break; }
  }
  if (!ascii) return utf8Decoder.decode(bytes.subarray(start, end));
  let out = "";
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

class PairStream {
  private pos = 0;
  private lineBuf: (string | null)[] = [];
  private pairBuf: Pair[] = [];
  private exhausted = false;
  pairCount = 0;

  constructor(private bytes: Uint8Array) {}

  private readLine(): string | null {
    if (this.pos >= this.bytes.length) return null;
    const start = this.pos;
    let i = start;
    while (i < this.bytes.length) {
      const b = this.bytes[i] ?? 0;
      if (b === 10 || b === 13) break;
      i += 1;
    }
    const line = decodeLine(this.bytes, start, i);
    // Skip the terminator (\n, \r, or \r\n).
    if (i < this.bytes.length) {
      const b = this.bytes[i] ?? 0;
      this.pos = b === 13 && this.bytes[i + 1] === 10 ? i + 2 : i + 1;
    } else {
      this.pos = i;
    }
    return line;
  }

  private nextPair(): Pair | null {
    // Mirrors the old split-and-pair resync: a line that is not a group
    // code is dropped and pairing shifts by one line.
    for (;;) {
      while (this.lineBuf.length < 2) {
        const line = this.readLine();
        if (line === null) break;
        this.lineBuf.push(line);
      }
      if (this.lineBuf.length < 2) return null;
      const code = Number.parseInt((this.lineBuf[0] ?? "").trim(), 10);
      if (Number.isNaN(code)) {
        this.lineBuf.shift();
        continue;
      }
      const value = (this.lineBuf[1] ?? "").replace(/\s+$/, "");
      this.lineBuf = [];
      this.pairCount += 1;
      return { code, value };
    }
  }

  next(): Pair | null {
    const buffered = this.pairBuf.shift();
    if (buffered) return buffered;
    if (this.exhausted) return null;
    const pair = this.nextPair();
    if (!pair) this.exhausted = true;
    return pair;
  }

  /** Look ahead without consuming (SECTION/LAYER/BLOCK records). */
  peek(offset: number): Pair | null {
    while (this.pairBuf.length <= offset && !this.exhausted) {
      const pair = this.nextPair();
      if (!pair) { this.exhausted = true; break; }
      this.pairBuf.push(pair);
    }
    return this.pairBuf[offset] ?? null;
  }
}

interface RawEntity {
  type: string;
  pairs: Pair[];
  vertices: RawEntity[];
}

function num(raw: RawEntity, code: number): number | null {
  const p = raw.pairs.find((x) => x.code === code);
  if (!p) return null;
  const v = Number.parseFloat(p.value);
  return Number.isFinite(v) ? v : null;
}

function str(raw: RawEntity, code: number): string | null {
  const p = raw.pairs.find((x) => x.code === code);
  return p ? p.value.trim() : null;
}

function trueColorOf(raw: RawEntity): string | null {
  const v = num(raw, 420);
  if (v === null) return null;
  const rgb = Math.trunc(v) & 0xffffff;
  return `#${rgb.toString(16).padStart(6, "0")}`;
}

function baseOf(raw: RawEntity): Base {
  return {
    layer: str(raw, 8) || "0",
    color: num(raw, 62),
    trueColor: trueColorOf(raw),
    linetype: str(raw, 6),
    layout: str(raw, 410) ?? undefined,
  };
}

function cleanMText(s: string): string {
  return s
    .replace(/\\P/g, " ")
    .replace(/\{\\[^;]*;/g, "")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/%%d/gi, "°")
    .replace(/%%c/gi, "Ø")
    .replace(/%%p/gi, "±")
    .trim();
}

// ---------- Geometry helpers ----------

interface Mat { a: number; b: number; c: number; d: number; tx: number; ty: number }
function applyMat(m: Mat, e: number, n: number): { e: number; n: number } {
  return { e: m.a * e + m.c * n + m.tx, n: m.b * e + m.d * n + m.ty };
}

function isIdentity(m: Mat): boolean {
  return m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.tx === 0 && m.ty === 0;
}

/** Sample the arc implied by a polyline bulge between p1 and p2 (exclusive of p1, inclusive of p2). */
export function bulgeArcPoints(p1: DxfVertex, p2: DxfVertex, bulge: number): DxfVertex[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9) return [p2];
  const de = p2.e - p1.e;
  const dn = p2.n - p1.n;
  const chord = Math.hypot(de, dn);
  if (chord === 0) return [p2];
  const sweep = 4 * Math.atan(bulge); // signed included angle, + = CCW
  const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  const dist = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge));
  const ce = (p1.e + p2.e) / 2 + (-dn / chord) * dist;
  const cn = (p1.n + p2.n) / 2 + (de / chord) * dist;
  const start = Math.atan2(p1.n - cn, p1.e - ce);
  const steps = Math.max(4, Math.min(48, Math.ceil(Math.abs(sweep) / (Math.PI / 16))));
  const out: DxfVertex[] = [];
  for (let i = 1; i <= steps; i++) {
    const ang = start + (sweep * i) / steps;
    out.push({
      e: ce + radius * Math.cos(ang),
      n: cn + radius * Math.sin(ang),
      z: p1.z !== null && p2.z !== null ? p1.z + ((p2.z - p1.z) * i) / steps : p2.z,
    });
  }
  return out;
}

function expandBulges(verts: { v: DxfVertex; bulge: number }[], closed: boolean): DxfVertex[] {
  if (verts.length === 0) return [];
  const out: DxfVertex[] = [verts[0]?.v as DxfVertex];
  const segments = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < segments; i++) {
    const cur = verts[i];
    const next = verts[(i + 1) % verts.length];
    if (!cur || !next) continue;
    out.push(...bulgeArcPoints(cur.v, next.v, cur.bulge));
  }
  if (closed && out.length > 1) out.pop(); // last point repeats the first
  return out;
}

function sampleArc(e: number, n: number, r: number, startDeg: number, endDeg: number, ccw = true): DxfVertex[] {
  let sweep = endDeg - startDeg;
  if (ccw) { while (sweep < 0) sweep += 360; if (sweep === 0) sweep = 360; }
  else { while (sweep > 0) sweep -= 360; if (sweep === 0) sweep = -360; }
  const steps = Math.max(8, Math.min(96, Math.ceil(Math.abs(sweep) / 5)));
  const out: DxfVertex[] = [];
  for (let i = 0; i <= steps; i++) {
    const ang = ((startDeg + (sweep * i) / steps) * Math.PI) / 180;
    out.push({ e: e + r * Math.cos(ang), n: n + r * Math.sin(ang), z: null });
  }
  return out;
}

/** B-spline (optionally rational) sampled with de Boor's algorithm. */
function sampleSpline(degree: number, knots: number[], ctrl: DxfVertex[], weights: number[]): DxfVertex[] | null {
  const n = ctrl.length - 1;
  if (degree < 1 || n < degree || knots.length < n + degree + 2) return null;
  const w = ctrl.map((_, i) => weights[i] ?? 1);
  const t0 = knots[degree] ?? 0;
  const t1 = knots[n + 1] ?? 1;
  if (!(t1 > t0)) return null;
  const steps = 72;
  const out: DxfVertex[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = t0 + ((t1 - t0) * s) / steps;
    // find knot span
    let k = degree;
    while (k < n && t >= (knots[k + 1] ?? Infinity)) k += 1;
    if (t >= t1) k = n;
    // homogeneous control points
    const d: { x: number; y: number; z: number; w: number }[] = [];
    for (let j = 0; j <= degree; j++) {
      const idx = k - degree + j;
      const p = ctrl[idx];
      const pw = w[idx] ?? 1;
      if (!p) return null;
      d.push({ x: p.e * pw, y: p.n * pw, z: (p.z ?? 0) * pw, w: pw });
    }
    for (let r = 1; r <= degree; r++) {
      for (let j = degree; j >= r; j--) {
        const i = k - degree + j;
        const denom = (knots[i + degree - r + 1] ?? 0) - (knots[i] ?? 0);
        const alpha = denom === 0 ? 0 : (t - (knots[i] ?? 0)) / denom;
        const a = d[j - 1];
        const b = d[j];
        if (!a || !b) return null;
        d[j] = {
          x: (1 - alpha) * a.x + alpha * b.x,
          y: (1 - alpha) * a.y + alpha * b.y,
          z: (1 - alpha) * a.z + alpha * b.z,
          w: (1 - alpha) * a.w + alpha * b.w,
        };
      }
    }
    const p = d[degree];
    if (!p || p.w === 0) return null;
    out.push({ e: p.x / p.w, n: p.y / p.w, z: p.z / p.w });
  }
  return out;
}

/** HATCH boundary loops as sampled closed polylines. */
function hatchBoundaries(raw: RawEntity): DxfVertex[][] {
  const pairs = raw.pairs;
  const loops: DxfVertex[][] = [];
  let i = 0;
  const val = (idx: number): number => Number.parseFloat(pairs[idx]?.value ?? "NaN");
  // find boundary path count (91)
  while (i < pairs.length && pairs[i]?.code !== 91) i += 1;
  if (i >= pairs.length) return loops;
  const pathCount = Math.trunc(val(i));
  i += 1;
  for (let path = 0; path < pathCount && i < pairs.length; path++) {
    // 92 path type flags
    while (i < pairs.length && pairs[i]?.code !== 92) i += 1;
    if (i >= pairs.length) break;
    const flags = Math.trunc(val(i));
    i += 1;
    const pts: DxfVertex[] = [];
    if ((flags & 2) !== 0) {
      // polyline boundary: 72 hasBulge, 73 closed, 93 vertex count, then 10/20[/42]
      let closed = true;
      let count = 0;
      while (i < pairs.length && pairs[i]?.code !== 10) {
        if (pairs[i]?.code === 73) closed = Math.trunc(val(i)) !== 0;
        if (pairs[i]?.code === 93) count = Math.trunc(val(i));
        i += 1;
      }
      const verts: { v: DxfVertex; bulge: number }[] = [];
      for (let vIdx = 0; vIdx < count && i < pairs.length; vIdx++) {
        let e = NaN; let n = NaN; let bulge = 0;
        while (i < pairs.length && (pairs[i]?.code === 10 || pairs[i]?.code === 20 || pairs[i]?.code === 42)) {
          if (pairs[i]?.code === 10) e = val(i);
          else if (pairs[i]?.code === 20) n = val(i);
          else bulge = val(i);
          i += 1;
          if (Number.isFinite(e) && Number.isFinite(n) && pairs[i]?.code !== 42) break;
        }
        if (Number.isFinite(e) && Number.isFinite(n)) verts.push({ v: { e, n, z: null }, bulge });
      }
      pts.push(...expandBulges(verts, closed));
    } else {
      // edge boundary: 93 edge count, each edge starts with 72 type
      let edgeCount = 0;
      while (i < pairs.length && pairs[i]?.code !== 72) {
        if (pairs[i]?.code === 93) edgeCount = Math.trunc(val(i));
        i += 1;
      }
      for (let edge = 0; edge < edgeCount && i < pairs.length; edge++) {
        if (pairs[i]?.code !== 72) break;
        const edgeType = Math.trunc(val(i));
        i += 1;
        const fields = new Map<number, number[]>();
        while (i < pairs.length && pairs[i]?.code !== 72 && pairs[i]?.code !== 92 && pairs[i]?.code !== 97) {
          const code = pairs[i]?.code ?? -1;
          const arr = fields.get(code) ?? [];
          arr.push(val(i));
          fields.set(code, arr);
          i += 1;
          // spline edges contain nested 72/73 counts — bail out of the loop guard below
          if (edgeType === 4 && code === 40 && (fields.get(40)?.length ?? 0) > 200) break;
        }
        const g = (code: number, idx = 0): number => fields.get(code)?.[idx] ?? NaN;
        if (edgeType === 1) {
          if (pts.length === 0) pts.push({ e: g(10), n: g(20), z: null });
          pts.push({ e: g(11), n: g(21), z: null });
        } else if (edgeType === 2) {
          const ccw = (g(73) || 1) !== 0;
          const sampled = sampleArc(g(10), g(20), g(40), g(50), g(51), ccw);
          pts.push(...(pts.length ? sampled.slice(1) : sampled));
        } else if (edgeType === 3) {
          const ce = g(10); const cn = g(20);
          const me = g(11); const mn = g(21);
          const ratio = g(40);
          const start = g(50); const end = g(51);
          const ccw = (g(73) || 1) !== 0;
          let sweep = end - start;
          if (ccw) { while (sweep < 0) sweep += 360; } else { while (sweep > 0) sweep -= 360; }
          const steps = 48;
          for (let s = pts.length ? 1 : 0; s <= steps; s++) {
            const t = ((start + (sweep * s) / steps) * Math.PI) / 180;
            pts.push({
              e: ce + Math.cos(t) * me - Math.sin(t) * mn * ratio,
              n: cn + Math.sin(t) * me + Math.cos(t) * mn * ratio,
              z: null,
            });
          }
        }
        // spline edges (4) are skipped: boundary still renders from other edges
      }
    }
    const clean = pts.filter((p) => Number.isFinite(p.e) && Number.isFinite(p.n));
    if (clean.length >= 2) loops.push(clean);
  }
  return loops;
}

// ---------- Entity conversion ----------

interface BlockDef {
  baseE: number;
  baseN: number;
  entities: RawEntity[];
}

interface ConvertCtx {
  blocks: Map<string, BlockDef>;
  depth: number;
  budget: { remaining: number; truncated: number };
}

function transformEntity(entity: DxfEntity, m: Mat): DxfEntity {
  if (isIdentity(m)) return entity;
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  const rotDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
  switch (entity.kind) {
    case "point": {
      const p = applyMat(m, entity.e, entity.n);
      return { ...entity, e: p.e, n: p.n };
    }
    case "polyline":
    case "image":
      return { ...entity, pts: entity.pts.map((p) => ({ ...applyMat(m, p.e, p.n), z: p.z })) };
    case "circle": {
      const c = applyMat(m, entity.e, entity.n);
      if (Math.abs(sx - sy) < 1e-9) return { ...entity, e: c.e, n: c.n, r: entity.r * sx };
      const pts = sampleArc(entity.e, entity.n, entity.r, 0, 360)
        .map((p) => ({ ...applyMat(m, p.e, p.n), z: null }));
      const { kind: _k, e: _e, n: _n, r: _r, ...base } = entity;
      return { ...base, kind: "polyline", pts, closed: true };
    }
    case "arc": {
      const pts = sampleArc(entity.e, entity.n, entity.r, entity.start, entity.end)
        .map((p) => ({ ...applyMat(m, p.e, p.n), z: null }));
      const { kind: _k, e: _e, n: _n, r: _r, start: _s, end: _en, ...base } = entity;
      return { ...base, kind: "polyline", pts, closed: false };
    }
    case "text": {
      const p = applyMat(m, entity.e, entity.n);
      return { ...entity, e: p.e, n: p.n, height: entity.height * sy, rotation: entity.rotation + rotDeg };
    }
  }
}

function convert(raw: RawEntity, ctx: ConvertCtx): DxfEntity[] {
  if (ctx.budget.remaining <= 0) {
    ctx.budget.truncated += 1;
    return [];
  }
  const base = baseOf(raw);
  const e = num(raw, 10);
  const n = num(raw, 20);
  const one = (entity: DxfEntity | null): DxfEntity[] => {
    if (!entity) return [];
    ctx.budget.remaining -= 1;
    return [entity];
  };
  switch (raw.type) {
    case "POINT":
      if (e === null || n === null) return [];
      return one({ ...base, kind: "point", e, n, z: num(raw, 30) });
    case "LINE": {
      const e2 = num(raw, 11);
      const n2 = num(raw, 21);
      if (e === null || n === null || e2 === null || n2 === null) return [];
      return one({
        ...base, kind: "polyline", closed: false,
        pts: [{ e, n, z: num(raw, 30) }, { e: e2, n: n2, z: num(raw, 31) }],
      });
    }
    case "LWPOLYLINE": {
      const verts: { v: DxfVertex; bulge: number }[] = [];
      let curE: number | null = null;
      let cur: { v: DxfVertex; bulge: number } | null = null;
      for (const p of raw.pairs) {
        if (p.code === 10) curE = Number.parseFloat(p.value);
        else if (p.code === 20 && curE !== null) {
          const v = Number.parseFloat(p.value);
          if (Number.isFinite(curE) && Number.isFinite(v)) {
            cur = { v: { e: curE, n: v, z: num(raw, 38) }, bulge: 0 };
            verts.push(cur);
          }
          curE = null;
        } else if (p.code === 42 && cur) {
          cur.bulge = Number.parseFloat(p.value) || 0;
        }
      }
      if (verts.length < 2) return [];
      const closed = ((num(raw, 70) ?? 0) & 1) !== 0;
      return one({ ...base, kind: "polyline", pts: expandBulges(verts, closed), closed });
    }
    case "POLYLINE": {
      const verts = raw.vertices.flatMap((v) => {
        const ve = num(v, 10);
        const vn = num(v, 20);
        return ve !== null && vn !== null
          ? [{ v: { e: ve, n: vn, z: num(v, 30) }, bulge: num(v, 42) ?? 0 }]
          : [];
      });
      if (verts.length < 2) return [];
      const closed = ((num(raw, 70) ?? 0) & 1) !== 0;
      return one({ ...base, kind: "polyline", pts: expandBulges(verts, closed), closed });
    }
    case "SOLID":
    case "3DFACE": {
      const pts: DxfVertex[] = [];
      for (const [ce, cn, cz] of [[10, 20, 30], [11, 21, 31], [12, 22, 32], [13, 23, 33]] as const) {
        const pe = num(raw, ce);
        const pn = num(raw, cn);
        if (pe !== null && pn !== null) pts.push({ e: pe, n: pn, z: num(raw, cz) });
      }
      if (pts.length < 3) return [];
      // SOLID corner order is 1,2,4,3 for a proper quad outline
      const ordered = raw.type === "SOLID" && pts.length === 4
        ? [pts[0], pts[1], pts[3], pts[2]].filter((p): p is DxfVertex => !!p)
        : pts;
      return one({ ...base, kind: "polyline", pts: ordered, closed: true, filled: true });
    }
    case "CIRCLE": {
      const r = num(raw, 40);
      if (e === null || n === null || r === null) return [];
      return one({ ...base, kind: "circle", e, n, r });
    }
    case "ARC": {
      const r = num(raw, 40);
      if (e === null || n === null || r === null) return [];
      return one({ ...base, kind: "arc", e, n, r, start: num(raw, 50) ?? 0, end: num(raw, 51) ?? 360 });
    }
    case "ELLIPSE": {
      const me = num(raw, 11);
      const mn = num(raw, 21);
      const ratio = num(raw, 40);
      if (e === null || n === null || me === null || mn === null || ratio === null) return [];
      const start = num(raw, 41) ?? 0;
      const end = num(raw, 42) ?? Math.PI * 2;
      let sweep = end - start;
      while (sweep < 0) sweep += Math.PI * 2;
      if (sweep === 0) sweep = Math.PI * 2;
      const steps = 72;
      const pts: DxfVertex[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = start + (sweep * i) / steps;
        pts.push({
          e: e + Math.cos(t) * me - Math.sin(t) * mn * ratio,
          n: n + Math.sin(t) * me + Math.cos(t) * mn * ratio,
          z: num(raw, 30),
        });
      }
      return one({ ...base, kind: "polyline", pts, closed: Math.abs(sweep - Math.PI * 2) < 1e-6 });
    }
    case "SPLINE": {
      const degree = Math.trunc(num(raw, 71) ?? 3);
      const knots = raw.pairs.filter((p) => p.code === 40).map((p) => Number.parseFloat(p.value));
      const weights = raw.pairs.filter((p) => p.code === 41).map((p) => Number.parseFloat(p.value));
      const ctrl: DxfVertex[] = [];
      let curE: number | null = null;
      let curN: number | null = null;
      for (const p of raw.pairs) {
        if (p.code === 10) curE = Number.parseFloat(p.value);
        else if (p.code === 20) curN = Number.parseFloat(p.value);
        else if (p.code === 30 && curE !== null && curN !== null) {
          ctrl.push({ e: curE, n: curN, z: Number.parseFloat(p.value) });
          curE = null; curN = null;
        }
      }
      if (curE !== null && curN !== null) ctrl.push({ e: curE, n: curN, z: null });
      const sampled = sampleSpline(degree, knots, ctrl, weights);
      const pts = sampled ?? ctrl;
      if (pts.length < 2) return [];
      const closed = ((num(raw, 70) ?? 0) & 1) !== 0;
      return one({ ...base, kind: "polyline", pts, closed });
    }
    case "TEXT":
    case "ATTRIB":
    case "ATTDEF": {
      const rawText = str(raw, 1);
      const text = raw.type === "ATTDEF" ? (rawText || str(raw, 2) || "") : (rawText ?? "");
      if (!text) return [];
      const halign = Math.trunc(num(raw, 72) ?? 0);
      const useAlign = halign !== 0 && num(raw, 11) !== null && num(raw, 21) !== null;
      const te = useAlign ? (num(raw, 11) as number) : e;
      const tn = useAlign ? (num(raw, 21) as number) : n;
      if (te === null || tn === null) return [];
      return one({
        ...base, kind: "text", e: te, n: tn, text: cleanMText(text),
        height: num(raw, 40) ?? 0, rotation: num(raw, 50) ?? 0, halign,
      });
    }
    case "MTEXT": {
      const chunks = raw.pairs.filter((p) => p.code === 3).map((p) => p.value);
      const last = str(raw, 1) ?? "";
      const text = cleanMText([...chunks, last].join(""));
      if (e === null || n === null || !text) return [];
      const attach = Math.trunc(num(raw, 71) ?? 1);
      const halign = attach % 3 === 2 ? 1 : attach % 3 === 0 ? 2 : 0;
      return one({
        ...base, kind: "text", e, n, text,
        height: num(raw, 40) ?? 0, rotation: num(raw, 50) ?? 0, halign,
      });
    }
    case "LEADER": {
      const pts: DxfVertex[] = [];
      let curE: number | null = null;
      for (const p of raw.pairs) {
        if (p.code === 10) curE = Number.parseFloat(p.value);
        else if (p.code === 20 && curE !== null) {
          const v = Number.parseFloat(p.value);
          if (Number.isFinite(curE) && Number.isFinite(v)) pts.push({ e: curE, n: v, z: null });
          curE = null;
        }
      }
      if (pts.length < 2) return [];
      return one({ ...base, kind: "polyline", pts, closed: false });
    }
    case "HATCH": {
      const loops = hatchBoundaries(raw);
      const out: DxfEntity[] = [];
      for (const pts of loops) {
        if (ctx.budget.remaining <= 0) { ctx.budget.truncated += 1; break; }
        ctx.budget.remaining -= 1;
        out.push({ ...base, kind: "polyline", pts, closed: true, filled: true });
      }
      return out;
    }
    case "IMAGE": {
      const ue = num(raw, 11); const un = num(raw, 21);
      const ve = num(raw, 12); const vn = num(raw, 22);
      const sizeE = num(raw, 13) ?? 0;
      const sizeN = num(raw, 23) ?? 0;
      if (e === null || n === null || ue === null || un === null || ve === null || vn === null) return [];
      const corner = (a: number, b: number): DxfVertex => ({
        e: e + ue * a + ve * b, n: n + un * a + vn * b, z: null,
      });
      return one({
        ...base, kind: "image",
        pts: [corner(0, 0), corner(sizeE, 0), corner(sizeE, sizeN), corner(0, sizeN)],
      });
    }
    case "INSERT": {
      const name = str(raw, 2) ?? "";
      const block = ctx.blocks.get(name);
      if (!block || ctx.depth >= MAX_BLOCK_DEPTH || e === null || n === null) return [];
      const sx = num(raw, 41) ?? 1;
      const sy = num(raw, 42) ?? 1;
      const rot = ((num(raw, 50) ?? 0) * Math.PI) / 180;
      const cols = Math.max(1, Math.trunc(num(raw, 70) ?? 1));
      const rows = Math.max(1, Math.trunc(num(raw, 71) ?? 1));
      const colSpace = num(raw, 44) ?? 0;
      const rowSpace = num(raw, 45) ?? 0;
      const out: DxfEntity[] = [];
      for (let col = 0; col < cols; col++) {
        for (let row = 0; row < rows; row++) {
          const local: Mat = {
            a: Math.cos(rot) * sx, b: Math.sin(rot) * sx,
            c: -Math.sin(rot) * sy, d: Math.cos(rot) * sy,
            tx: 0, ty: 0,
          };
          // translate so block base point lands on the insertion point
          const baseShifted = applyMat(local, -block.baseE, -block.baseN);
          const offsetE = col * colSpace * Math.cos(rot) - row * rowSpace * Math.sin(rot);
          const offsetN = col * colSpace * Math.sin(rot) + row * rowSpace * Math.cos(rot);
          const m: Mat = { ...local, tx: e + offsetE + baseShifted.e, ty: n + offsetN + baseShifted.n };
          for (const childRaw of block.entities) {
            const children = convert(childRaw, { ...ctx, depth: ctx.depth + 1 });
            for (const child of children) {
              const placed = transformEntity(child, m);
              // Layer "0" / BYBLOCK colour inherit from the INSERT
              out.push({
                ...placed,
                layer: placed.layer === "0" ? base.layer : placed.layer,
                color: placed.color === 0 || placed.color === null ? (base.color ?? placed.color) : placed.color,
                trueColor: placed.trueColor ?? base.trueColor,
              });
            }
          }
        }
      }
      return out;
    }
    case "DIMENSION": {
      const blockName = str(raw, 2) ?? "";
      const block = ctx.blocks.get(blockName);
      const out: DxfEntity[] = [];
      if (block && ctx.depth < MAX_BLOCK_DEPTH) {
        // Anonymous dimension blocks are drawn in world coordinates.
        for (const childRaw of block.entities) {
          const children = convert(childRaw, { ...ctx, depth: ctx.depth + 1 });
          for (const child of children) {
            out.push(child.layer === "0" ? { ...child, layer: base.layer } : child);
          }
        }
      }
      if (out.length === 0) {
        const text = str(raw, 1);
        const te = num(raw, 11) ?? e;
        const tn = num(raw, 21) ?? n;
        if (text && text !== "<>" && te !== null && tn !== null) {
          return one({
            ...base, kind: "text", e: te, n: tn, text: cleanMText(text),
            height: 0, rotation: num(raw, 53) ?? 0, halign: 1,
          });
        }
        const measured = num(raw, 42);
        if (measured !== null && te !== null && tn !== null) {
          return one({
            ...base, kind: "text", e: te, n: tn,
            text: measured.toFixed(2), height: 0, rotation: num(raw, 53) ?? 0, halign: 1,
          });
        }
      }
      return out;
    }
    default:
      return [];
  }
}

const SUPPORTED = new Set([
  "POINT", "LINE", "LWPOLYLINE", "POLYLINE", "SOLID", "3DFACE",
  "CIRCLE", "ARC", "ELLIPSE", "SPLINE", "TEXT", "MTEXT", "ATTRIB", "ATTDEF",
  "LEADER", "HATCH", "IMAGE", "INSERT", "DIMENSION",
]);

interface ScanResult {
  units: number | null;
  tableLayers: Map<string, Omit<DxfLayer, "count" | "totalCount">>;
  blocks: Map<string, BlockDef>;
  pairCount: number;
  layouts: string[];
}

/**
 * One streaming pass over the DXF bytes. Entities are handed to
 * `onEntity` as they complete and then dropped — nothing retains the
 * whole file. Block definitions are kept only when `collectBlocks`
 * (they are needed to expand INSERTs in the second pass).
 */
function scanDxf(
  bytes: Uint8Array,
  collectBlocks: boolean,
  onEntity: (raw: RawEntity) => void,
): ScanResult {
  const stream = new PairStream(bytes);
  let section = "";
  let units: number | null = null;
  const tableLayers = new Map<string, Omit<DxfLayer, "count" | "totalCount">>();
  const blocks = new Map<string, BlockDef>();
  const layoutNames: string[] = [];
  const paperBlockNames: string[] = [];
  let current: RawEntity | null = null;
  let pendingPolyline: RawEntity | null = null;
  let currentBlock: { name: string; baseE: number; baseN: number; entities: RawEntity[] } | null = null;

  const flush = () => {
    if (!current) return;
    if (current.type === "VERTEX" && pendingPolyline) {
      pendingPolyline.vertices.push(current);
    } else if (current.type === "SEQEND") {
      pendingPolyline = null;
    } else if (section === "BLOCKS" && currentBlock && current.type !== "BLOCK") {
      if (collectBlocks) currentBlock.entities.push(current);
      if (current.type === "POLYLINE") pendingPolyline = current;
      else pendingPolyline = null;
    } else if (section === "ENTITIES") {
      onEntity(current);
      if (current.type === "POLYLINE") pendingPolyline = current;
      else pendingPolyline = null;
    }
    current = null;
  };

  // Look at the pairs of the record that follows without consuming
  // them (the main loop then walks over them as before).
  const recordPairs = (): Pair[] => {
    const out: Pair[] = [];
    for (let k = 0; k < 512; k++) {
      const q = stream.peek(k);
      if (!q || q.code === 0) break;
      out.push(q);
    }
    return out;
  };

  for (;;) {
    const pair = stream.next();
    if (!pair) break;
    const marker = pair.code === 0 ? pair.value.trim() : "";
    if (marker === "SECTION") {
      flush();
      const next = stream.peek(0);
      section = next && next.code === 2 ? next.value.trim() : "";
      if (next && next.code === 2) stream.next();
      continue;
    }
    if (marker === "ENDSEC") {
      flush();
      section = "";
      currentBlock = null;
      continue;
    }
    if (section === "HEADER" && pair.code === 9 && pair.value.trim() === "$INSUNITS") {
      const next = stream.peek(0);
      if (next) {
        const v = Number.parseInt(next.value, 10);
        units = Number.isNaN(v) ? null : v;
      }
      continue;
    }
    if (section === "TABLES" && marker === "LAYER") {
      let name = "";
      let color: number | null = null;
      let trueColor: string | null = null;
      let linetype: string | null = null;
      for (const q of recordPairs()) {
        if (q.code === 2 && !name) name = q.value.trim();
        if (q.code === 62) {
          const v = Number.parseInt(q.value, 10);
          color = Number.isNaN(v) ? null : Math.abs(v);
        }
        if (q.code === 420) {
          const v = Number.parseInt(q.value, 10);
          if (!Number.isNaN(v)) trueColor = `#${(v & 0xffffff).toString(16).padStart(6, "0")}`;
        }
        if (q.code === 6) linetype = q.value.trim();
      }
      if (name) tableLayers.set(name, { name, color, trueColor, linetype });
      continue;
    }
    if (section === "TABLES" && marker === "BLOCK_RECORD") {
      for (const q of recordPairs()) {
        if (q.code === 2 && q.value.trim().startsWith("*Paper_Space")) {
          paperBlockNames.push(q.value.trim());
        }
      }
      continue;
    }
    if (section === "OBJECTS" && marker === "LAYOUT") {
      for (const q of recordPairs()) {
        if (q.code === 1 && q.value.trim() && q.value.trim() !== "Model") {
          layoutNames.push(q.value.trim());
          break;
        }
      }
      continue;
    }
    if (section === "BLOCKS" && marker === "BLOCK") {
      flush();
      // read name (2) and base point (10/20) from the BLOCK record
      let name = "";
      let baseE = 0;
      let baseN = 0;
      for (const q of recordPairs()) {
        if (q.code === 2 && !name) name = q.value.trim();
        if (q.code === 10) baseE = Number.parseFloat(q.value) || 0;
        if (q.code === 20) baseN = Number.parseFloat(q.value) || 0;
      }
      currentBlock = { name, baseE, baseN, entities: [] };
      current = { type: "BLOCK", pairs: [], vertices: [] };
      continue;
    }
    if (section === "BLOCKS" && marker === "ENDBLK") {
      flush();
      if (collectBlocks && currentBlock && currentBlock.name) {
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
    if (pair.code === 0) {
      flush();
      current = { type: marker, pairs: [], vertices: [] };
    } else if (current) {
      current.pairs.push(pair);
    }
  }
  flush();
  const layouts = [...new Set(layoutNames.length > 0
    ? layoutNames
    : paperBlockNames.map((_n, i) => (i === 0 ? "Layout1" : `Layout${i + 1}`)))];
  return { units, tableLayers, blocks, pairCount: stream.pairCount, layouts };
}

const BINARY_DXF_MAGIC = "AutoCAD Binary DXF";

/** NaN/Infinity coordinates poison the SVG viewBox and blank the whole
 * preview silently; such entities are dropped, never rendered. */
function entityIsFinite(entity: DxfEntity): boolean {
  if (entity.kind === "polyline" || entity.kind === "image") {
    return entity.pts.length > 0
      && entity.pts.every((pt) => Number.isFinite(pt.e) && Number.isFinite(pt.n));
  }
  if (entity.kind === "circle" || entity.kind === "arc") {
    return Number.isFinite(entity.e) && Number.isFinite(entity.n)
      && Number.isFinite(entity.r) && entity.r > 0;
  }
  return Number.isFinite(entity.e) && Number.isFinite(entity.n);
}

export interface FitBounds {
  bounds: { minE: number; minN: number; maxE: number; maxN: number };
  /** True when far-away outlier entities were ignored for the fit. */
  outliersTrimmed: boolean;
}

/**
 * Bounds to frame the preview on. One stray entity at the origin (or at
 * 1e9) in a UTM plan otherwise makes fit-to-screen zoom out so far the
 * drawing is an invisible speck with no error shown. When the full
 * bounds dwarf the central 99% of coordinates, frame on those.
 */
export function robustFitBounds(entities: DxfEntity[]): FitBounds | null {
  const es: number[] = [];
  const ns: number[] = [];
  const push = (e: number, n: number) => {
    if (Number.isFinite(e) && Number.isFinite(n)) { es.push(e); ns.push(n); }
  };
  for (const entity of entities) {
    if (entity.kind === "polyline" || entity.kind === "image") {
      const pts = entity.pts;
      const stride = Math.max(1, Math.floor(pts.length / 64));
      for (let i = 0; i < pts.length; i += stride) {
        const pt = pts[i];
        if (pt) push(pt.e, pt.n);
      }
      const last = pts[pts.length - 1];
      if (last) push(last.e, last.n);
    } else if (entity.kind === "circle" || entity.kind === "arc") {
      push(entity.e - entity.r, entity.n - entity.r);
      push(entity.e + entity.r, entity.n + entity.r);
    } else {
      push(entity.e, entity.n);
    }
    if (es.length > 60000) break;
  }
  if (es.length === 0) return null;
  const sortedE = [...es].sort((a, b) => a - b);
  const sortedN = [...ns].sort((a, b) => a - b);
  const at = (arr: number[], q: number) =>
    arr[Math.min(arr.length - 1, Math.max(0, Math.floor(q * arr.length)))] ?? 0;
  const full = {
    minE: sortedE[0] ?? 0, maxE: sortedE[sortedE.length - 1] ?? 0,
    minN: sortedN[0] ?? 0, maxN: sortedN[sortedN.length - 1] ?? 0,
  };
  if (es.length < 40) return { bounds: full, outliersTrimmed: false };
  const core = {
    minE: at(sortedE, 0.005), maxE: at(sortedE, 0.995),
    minN: at(sortedN, 0.005), maxN: at(sortedN, 0.995),
  };
  const fullW = full.maxE - full.minE;
  const fullH = full.maxN - full.minN;
  const coreW = core.maxE - core.minE;
  const coreH = core.maxN - core.minN;
  const dwarfed = (fullSpan: number, coreSpan: number) =>
    coreSpan > 0 && fullSpan > coreSpan * 20;
  if (dwarfed(fullW, coreW) || dwarfed(fullH, coreH)) {
    // Keep the non-dwarfed axis at full extent.
    return {
      bounds: {
        minE: dwarfed(fullW, coreW) ? core.minE : full.minE,
        maxE: dwarfed(fullW, coreW) ? core.maxE : full.maxE,
        minN: dwarfed(fullH, coreH) ? core.minN : full.minN,
        maxN: dwarfed(fullH, coreH) ? core.maxN : full.maxN,
      },
      outliersTrimmed: true,
    };
  }
  return { bounds: full, outliersTrimmed: false };
}

export interface EntityBbox { minE: number; minN: number; maxE: number; maxN: number }

/** World-space bounding box of one rendered entity (text = its anchor). */
export function entityBbox(entity: DxfEntity): EntityBbox {
  if (entity.kind === "polyline" || entity.kind === "image") {
    let minE = Infinity; let minN = Infinity;
    let maxE = -Infinity; let maxN = -Infinity;
    for (const p of entity.pts) {
      if (p.e < minE) minE = p.e;
      if (p.e > maxE) maxE = p.e;
      if (p.n < minN) minN = p.n;
      if (p.n > maxN) maxN = p.n;
    }
    return Number.isFinite(minE)
      ? { minE, minN, maxE, maxN }
      : { minE: 0, minN: 0, maxE: 0, maxN: 0 };
  }
  if (entity.kind === "circle" || entity.kind === "arc") {
    return {
      minE: entity.e - entity.r, minN: entity.n - entity.r,
      maxE: entity.e + entity.r, maxN: entity.n + entity.r,
    };
  }
  return { minE: entity.e, minN: entity.n, maxE: entity.e, maxN: entity.n };
}

/**
 * How many entities intersect a world-space rectangle (the preview
 * viewport). The blank-preview auto-diagnosis uses this: a fitted view
 * containing zero entities is a fit/bounds bug, not an empty file, and
 * triggers fit-all + show-all-layers recovery instead of silence.
 */
export function countEntitiesInRect(
  entities: DxfEntity[],
  bboxes: EntityBbox[],
  rect: EntityBbox,
  hidden?: Set<string>,
): number {
  let count = 0;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    const box = bboxes[i];
    if (!entity || !box) continue;
    if (hidden?.has(entity.layer)) continue;
    if (box.maxE < rect.minE || box.minE > rect.maxE
      || box.maxN < rect.minN || box.minN > rect.maxN) continue;
    count += 1;
  }
  return count;
}

/** Rendered-entity counts by kind, e.g. { polyline: 120, point: 40 }. */
export function entityKindCounts(entities: DxfEntity[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entity of entities) {
    counts[entity.kind] = (counts[entity.kind] ?? 0) + 1;
  }
  return counts;
}

export function parseDxfBytes(bytes: Uint8Array): DxfDrawing {
  const head = decodeLine(bytes, 0, Math.min(bytes.length, BINARY_DXF_MAGIC.length));
  if (head === BINARY_DXF_MAGIC || bytes.includes(0)) {
    throw new DxfError("binary");
  }

  // Pass 1 — whole-file summary: type counts, per-layer totals, raw
  // bounds and every POINT are collected even when the render cap
  // below drops most entities — a 60 MB Covadis plan must still give
  // up all its points and an honest layer summary.
  const typeCounts: Record<string, number> = {};
  const rawLayerCounts = new Map<string, number>();
  let collectedPoints: CollectedPoint[] = [];
  let pointsTruncated = 0;
  const pushCollected = (p: CollectedPoint) => {
    if (collectedPoints.length < MAX_COLLECTED_POINTS) collectedPoints.push(p);
    else pointsTruncated += 1;
  };
  // Raw-coordinate bounds (insertion/definition points included): only
  // used when rendering was capped, so uncapped files keep the exact
  // entity bounds they always had.
  const rawBoundsBox: { value: DxfDrawing["bounds"] } = { value: null };
  const growRaw = (e: number, n: number) => {
    if (!Number.isFinite(e) || !Number.isFinite(n)) return;
    const b = rawBoundsBox.value;
    if (!b) rawBoundsBox.value = { minE: e, minN: n, maxE: e, maxN: n };
    else {
      b.minE = Math.min(b.minE, e);
      b.minN = Math.min(b.minN, n);
      b.maxE = Math.max(b.maxE, e);
      b.maxN = Math.max(b.maxN, n);
    }
  };
  let totalEntities = 0;
  let paperSpaceEntities = 0;
  const first = scanDxf(bytes, true, (raw) => {
    totalEntities += 1;
    const paper = num(raw, 67) === 1;
    if (paper) paperSpaceEntities += 1;
    typeCounts[raw.type] = (typeCounts[raw.type] ?? 0) + 1;
    const layerName = str(raw, 8) || "0";
    rawLayerCounts.set(layerName, (rawLayerCounts.get(layerName) ?? 0) + 1);
    const e = num(raw, 10);
    const n = num(raw, 20);
    if (e !== null && n !== null) growRaw(e, n);
    const e2 = num(raw, 11);
    const n2 = num(raw, 21);
    if (e2 !== null && n2 !== null) growRaw(e2, n2);
    if (raw.type === "POINT" && e !== null && n !== null) {
      pushCollected({ ...baseOf(raw), e, n, z: num(raw, 30), paper });
    }
  });
  if (first.pairCount < 4) throw new DxfError("invalid");
  // Paper-space entities (title block at millimetre coordinates) mixed
  // into a model-space drawing wreck the fit bounds and make the real
  // plan shrink to an invisible dot — the classic silent blank preview.
  // When model space exists, paper space is set aside (and counted for
  // the diagnostic); a paper-only file still renders what it has.
  const hasModelSpace = totalEntities - paperSpaceEntities > 0;
  if (hasModelSpace && paperSpaceEntities > 0) {
    collectedPoints = collectedPoints.filter((pt) => !pt.paper);
  }

  const entities: DxfEntity[] = [];
  const unsupportedTypes: Record<string, number> = {};
  let unsupported = 0;
  const budget = { remaining: MAX_ENTITIES, truncated: 0 };

  // Render points first so they are visible even when the drawing
  // geometry alone would exhaust the render cap. The 5k reserve only
  // applies when the file actually exceeds the cap — a points-only
  // file under the cap renders every point.
  const pointRenderCap = totalEntities > MAX_ENTITIES
    ? MAX_RENDERED_POINTS
    : MAX_ENTITIES;
  let renderedPoints = 0;
  for (const p of collectedPoints) {
    if (renderedPoints >= pointRenderCap || budget.remaining <= 0) break;
    entities.push({
      kind: "point", layer: p.layer, color: p.color,
      trueColor: p.trueColor, linetype: p.linetype, e: p.e, n: p.n, z: p.z,
    });
    budget.remaining -= 1;
    renderedPoints += 1;
  }
  if (collectedPoints.length > renderedPoints) {
    budget.truncated += collectedPoints.length - renderedPoints;
  }

  // Pass 2 — convert the geometry (blocks already collected).
  // Paper-space entities are retained separately (capped) so the
  // reader can toggle Model / Layout like a CAD viewer, without
  // letting the title block wreck the model fit.
  const paperEntities: DxfEntity[] = [];
  const paperBudget = { remaining: 5000, truncated: 0 };
  scanDxf(bytes, false, (raw) => {
    if (raw.type === "POINT") {
      if (hasModelSpace && num(raw, 67) === 1 && paperBudget.remaining > 0) {
        const e = num(raw, 10); const n = num(raw, 20);
        if (e !== null && n !== null) {
          paperEntities.push({ ...baseOf(raw), kind: "point", e, n, z: num(raw, 30) });
          paperBudget.remaining -= 1;
        }
      }
      return; // model points handled above
    }
    if (hasModelSpace && num(raw, 67) === 1) {
      if (SUPPORTED.has(raw.type) && paperBudget.remaining > 0) {
        const convertedPaper = convert(raw, { blocks: first.blocks, depth: 0, budget: paperBudget })
          .filter((entity) => entityIsFinite(entity));
        paperEntities.push(...convertedPaper);
      }
      return;
    }
    if (!SUPPORTED.has(raw.type)) {
      unsupported += 1;
      unsupportedTypes[raw.type] = (unsupportedTypes[raw.type] ?? 0) + 1;
      return;
    }
    const converted = convert(raw, { blocks: first.blocks, depth: 0, budget })
      .filter((entity) => entityIsFinite(entity));
    if (converted.length === 0 && budget.remaining > 0) {
      unsupported += 1;
      unsupportedTypes[raw.type] = (unsupportedTypes[raw.type] ?? 0) + 1;
    }
    for (const entity of converted) {
      // Points that only exist inside block/dimension expansion.
      if (entity.kind === "point") {
        pushCollected({
          layer: entity.layer, color: entity.color,
          trueColor: entity.trueColor, linetype: entity.linetype,
          e: entity.e, n: entity.n, z: entity.z,
        });
      }
    }
    entities.push(...converted);
  });
  if (entities.length === 0) throw new DxfError("invalid");

  const layerMap = new Map<string, DxfLayer>();
  for (const layer of first.tableLayers.values()) {
    layerMap.set(layer.name, {
      ...layer, count: 0, totalCount: rawLayerCounts.get(layer.name) ?? 0,
    });
  }
  for (const [name, totalCount] of rawLayerCounts) {
    if (!layerMap.has(name)) {
      layerMap.set(name, {
        name, color: null, trueColor: null, linetype: null, count: 0, totalCount,
      });
    }
  }
  const boundsBox: { value: DxfDrawing["bounds"] } = { value: null };
  const grow = (e: number, n: number) => {
    if (!Number.isFinite(e) || !Number.isFinite(n)) return;
    const b = boundsBox.value;
    if (!b) boundsBox.value = { minE: e, minN: n, maxE: e, maxN: n };
    else {
      b.minE = Math.min(b.minE, e);
      b.minN = Math.min(b.minN, n);
      b.maxE = Math.max(b.maxE, e);
      b.maxN = Math.max(b.maxN, n);
    }
  };
  for (const entity of entities) {
    const layer = layerMap.get(entity.layer)
      ?? {
        name: entity.layer, color: null, trueColor: null, linetype: null,
        count: 0, totalCount: 0,
      };
    layer.count += 1;
    layerMap.set(entity.layer, layer);
    if (entity.kind === "polyline" || entity.kind === "image") entity.pts.forEach((p) => grow(p.e, p.n));
    else if (entity.kind === "circle" || entity.kind === "arc") {
      grow(entity.e - entity.r, entity.n - entity.r);
      grow(entity.e + entity.r, entity.n + entity.r);
    } else grow(entity.e, entity.n);
  }
  const layers = [...layerMap.values()]
    .filter((l) => l.count > 0 || l.totalCount > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const rb = rawBoundsBox.value;
  const eb = boundsBox.value;
  const finalBounds: DxfDrawing["bounds"] =
    budget.truncated > 0 && rb && eb
      ? {
          minE: Math.min(rb.minE, eb.minE),
          minN: Math.min(rb.minN, eb.minN),
          maxE: Math.max(rb.maxE, eb.maxE),
          maxN: Math.max(rb.maxN, eb.maxN),
        }
      : eb ?? rb;
  const paperBox: { value: DxfDrawing["bounds"] } = { value: null };
  for (const entity of paperEntities) {
    const growPaper = (e: number, n: number) => {
      if (!Number.isFinite(e) || !Number.isFinite(n)) return;
      const b = paperBox.value;
      if (!b) paperBox.value = { minE: e, minN: n, maxE: e, maxN: n };
      else {
        b.minE = Math.min(b.minE, e); b.minN = Math.min(b.minN, n);
        b.maxE = Math.max(b.maxE, e); b.maxN = Math.max(b.maxN, n);
      }
    };
    if (entity.kind === "polyline" || entity.kind === "image") entity.pts.forEach((pt) => growPaper(pt.e, pt.n));
    else if (entity.kind === "circle" || entity.kind === "arc") {
      growPaper(entity.e - entity.r, entity.n - entity.r);
      growPaper(entity.e + entity.r, entity.n + entity.r);
    } else growPaper(entity.e, entity.n);
  }
  return {
    entities, layers, bounds: finalBounds, units: first.units,
    layouts: first.layouts,
    paperEntities: hasModelSpace ? paperEntities : [],
    paperBounds: paperBox.value,
    unsupported, unsupportedTypes,
    typeCounts, truncated: budget.truncated, totalEntities,
    collectedPoints, pointsTruncated,
    paperSpaceEntities,
    paperSpaceOnly: totalEntities > 0 && !hasModelSpace,
  };
}

export function parseDxf(text: string): DxfDrawing {
  if (text.startsWith(BINARY_DXF_MAGIC) || text.includes("\0")) {
    throw new DxfError("binary");
  }
  return parseDxfBytes(new TextEncoder().encode(text));
}

export interface ExtractedPoint {
  name: string;
  e: number;
  n: number;
  z: number | null;
  source: "point" | "vertex";
  layer: string;
}

/**
 * POINT entities always — from the whole file (collectedPoints), not
 * just the rendered subset — plus polyline/line vertices from the
 * rendered entities when includeVertices.
 */
export function extractPoints(drawing: DxfDrawing, includeVertices: boolean): ExtractedPoint[] {
  const out: ExtractedPoint[] = [];
  const push = (e: number, n: number, z: number | null, source: "point" | "vertex", layer: string) => {
    out.push({ name: `P${out.length + 1}`, e, n, z, source, layer });
  };
  if (drawing.collectedPoints.length > 0) {
    for (const p of drawing.collectedPoints) push(p.e, p.n, p.z, "point", p.layer);
  } else {
    for (const entity of drawing.entities) {
      if (entity.kind === "point") push(entity.e, entity.n, entity.z, "point", entity.layer);
    }
  }
  if (includeVertices) {
    for (const entity of drawing.entities) {
      if (entity.kind !== "polyline") continue;
      const pts = entity.closed && entity.pts.length > 1 &&
        entity.pts[0]?.e === entity.pts[entity.pts.length - 1]?.e &&
        entity.pts[0]?.n === entity.pts[entity.pts.length - 1]?.n
        ? entity.pts.slice(0, -1)
        : entity.pts;
      for (const p of pts) push(p.e, p.n, p.z, "vertex", entity.layer);
    }
  }
  return out;
}

/** Arabic source label for $INSUNITS (translate with t() at display). */
export function insunitsLabel(code: number | null): string | null {
  switch (code) {
    case 0: return "بدون وحدة";
    case 1: return "بوصة";
    case 2: return "قدم";
    case 4: return "مليمتر";
    case 5: return "سنتيمتر";
    case 6: return "متر";
    case 7: return "كيلومتر";
    default: return null;
  }
}

/** Approximate SVG dash pattern (in drawing units) for a DXF linetype name. */
export function dashForLinetype(name: string | null, unit: number): string | undefined {
  if (!name) return undefined;
  const upper = name.toUpperCase();
  if (upper.includes("PHANTOM")) return `${unit * 6} ${unit} ${unit} ${unit} ${unit} ${unit}`;
  if (upper.includes("CENTER") || upper.includes("CENTRE")) return `${unit * 5} ${unit} ${unit} ${unit}`;
  if (upper.includes("DASHDOT") || upper.includes("DIVIDE")) return `${unit * 4} ${unit} ${unit * 0.4} ${unit}`;
  if (upper.includes("DOT")) return `${unit * 0.4} ${unit * 1.2}`;
  if (upper.includes("HIDDEN") || upper.includes("DASH")) return `${unit * 3} ${unit * 1.5}`;
  return undefined;
}

// ---------- DXF writer: project points → ASCII DXF ----------

export interface DxfWritePoint { name: string; e: number; n: number; z: number | null }

/**
 * Writes an ASCII DXF (R2000, meters) with POINT entities on layer POINTS,
 * name labels on layer TEXT and, optionally, a closed LWPOLYLINE through
 * the points in order on layer BOUNDARY. Opens in AutoCAD / Covadis.
 */
export function generatePointsDxf(points: DxfWritePoint[], opts: { closedBoundary: boolean }): string {
  const rows: [number, string | number][] = [];
  const add = (code: number, value: string | number) => rows.push([code, value]);
  const num3 = (v: number) => Math.round(v * 1000) / 1000;
  // label height scaled to the point spread so labels stay readable
  let span = 10;
  if (points.length > 1) {
    const es = points.map((p) => p.e);
    const ns = points.map((p) => p.n);
    span = Math.max(Math.max(...es) - Math.min(...es), Math.max(...ns) - Math.min(...ns), 1);
  }
  const labelHeight = Math.min(5, Math.max(0.3, span / 40));

  add(0, "SECTION"); add(2, "HEADER");
  add(9, "$ACADVER"); add(1, "AC1015");
  add(9, "$INSUNITS"); add(70, 6);
  add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "TABLES");
  add(0, "TABLE"); add(2, "LAYER"); add(70, 3);
  for (const [name, color] of [["POINTS", 1], ["TEXT", 7], ["BOUNDARY", 3]] as [string, number][]) {
    add(0, "LAYER"); add(2, name); add(70, 0); add(62, color); add(6, "Continuous");
  }
  add(0, "ENDTAB"); add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "ENTITIES");
  if (opts.closedBoundary && points.length >= 3) {
    add(0, "LWPOLYLINE"); add(8, "BOUNDARY"); add(90, points.length); add(70, 1);
    for (const p of points) { add(10, num3(p.e)); add(20, num3(p.n)); }
  }
  for (const p of points) {
    add(0, "POINT"); add(8, "POINTS");
    add(10, num3(p.e)); add(20, num3(p.n)); add(30, num3(p.z ?? 0));
    add(0, "TEXT"); add(8, "TEXT");
    add(10, num3(p.e + labelHeight * 0.6)); add(20, num3(p.n + labelHeight * 0.6)); add(30, 0);
    add(40, num3(labelHeight));
    add(1, p.name.replace(/[\r\n]/g, " "));
    add(50, 0);
  }
  add(0, "ENDSEC"); add(0, "EOF");
  return rows.map(([c, v]) => `${c}\n${v}`).join("\n") + "\n";
}

// ---------- Built-in sample (parcel + points + block + hatch + dimension) ----------

function buildSampleDxf(): string {
  const rows: [number, string | number][] = [];
  const add = (code: number, value: string | number) => rows.push([code, value]);
  const layer = (name: string, color: number) => {
    add(0, "LAYER"); add(2, name); add(70, 0); add(62, color); add(6, "Continuous");
  };
  add(0, "SECTION"); add(2, "HEADER");
  add(9, "$INSUNITS"); add(70, 6);
  add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "TABLES");
  add(0, "TABLE"); add(2, "LAYER"); add(70, 6);
  layer("PARCELLE", 3); layer("POINTS", 1); layer("TEXTES", 7);
  layer("VOIRIE", 5); layer("OUVRAGES", 2); layer("BORNES", 6);
  add(0, "ENDTAB"); add(0, "ENDSEC");
  // Block definition: boundary marker (borne) = circle + cross, base at 0,0
  add(0, "SECTION"); add(2, "BLOCKS");
  add(0, "BLOCK"); add(8, "0"); add(2, "BORNE"); add(70, 0);
  add(10, 0); add(20, 0); add(30, 0); add(3, "BORNE"); add(1, "");
  add(0, "CIRCLE"); add(8, "0"); add(10, 0); add(20, 0); add(30, 0); add(40, 0.8);
  add(0, "LINE"); add(8, "0"); add(10, -1.2); add(20, 0); add(30, 0); add(11, 1.2); add(21, 0); add(31, 0);
  add(0, "LINE"); add(8, "0"); add(10, 0); add(20, -1.2); add(30, 0); add(11, 0); add(21, 1.2); add(31, 0);
  add(0, "ENDBLK"); add(8, "0");
  add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "ENTITIES");
  // Hatch inside the parcel (polyline boundary path)
  add(0, "HATCH"); add(8, "PARCELLE"); add(62, 3);
  add(10, 0); add(20, 0); add(30, 0);
  add(210, 0); add(220, 0); add(230, 1);
  add(2, "SOLID"); add(70, 1); add(71, 0);
  add(91, 1); add(92, 3); add(72, 0); add(73, 1); add(93, 4);
  for (const [e, n] of [[512340, 4056790], [512386, 4056790], [512386, 4056825], [512340, 4056825]] as [number, number][]) {
    add(10, e); add(20, n);
  }
  add(97, 0); add(75, 0); add(76, 1); add(98, 0);
  // Closed parcel
  add(0, "LWPOLYLINE"); add(8, "PARCELLE"); add(90, 4); add(70, 1);
  for (const [e, n] of [[512340, 4056790], [512386, 4056790], [512386, 4056825], [512340, 4056825]] as [number, number][]) {
    add(10, e); add(20, n);
  }
  // Road line (dashed linetype)
  add(0, "LINE"); add(8, "VOIRIE"); add(6, "DASHED");
  add(10, 512330); add(20, 4056780); add(30, 0);
  add(11, 512396); add(21, 4056780); add(31, 0);
  // Corner points with heights
  for (const [e, n, z] of [
    [512340, 4056790, 912.35], [512386, 4056790, 913.1],
    [512386, 4056825, 914.02], [512340, 4056825, 913.55],
  ] as [number, number, number][]) {
    add(0, "POINT"); add(8, "POINTS"); add(10, e); add(20, n); add(30, z);
  }
  // Boundary markers via INSERT (scaled + rotated) with ATTRIB labels
  for (const [e, n, label] of [[512340, 4056790, "B1"], [512386, 4056825, "B3"]] as [number, number, string][]) {
    add(0, "INSERT"); add(8, "BORNES"); add(66, 1); add(2, "BORNE");
    add(10, e); add(20, n); add(30, 0);
    add(41, 1.5); add(42, 1.5); add(50, 30);
    add(0, "ATTRIB"); add(8, "TEXTES");
    add(10, e + 2); add(20, n + 2); add(30, 0); add(40, 2);
    add(1, label); add(2, "NUM"); add(70, 0);
    add(0, "SEQEND"); add(8, "BORNES");
  }
  // Label
  add(0, "TEXT"); add(8, "TEXTES");
  add(10, 512350); add(20, 4056804); add(30, 0); add(40, 2.5);
  add(1, "Lot 12"); add(50, 0);
  // Dimension text (46 m south side)
  add(0, "DIMENSION"); add(8, "TEXTES");
  add(10, 512363); add(20, 4056786); add(30, 0);
  add(11, 512363); add(21, 4056786); add(31, 0);
  add(70, 0); add(1, "46.00"); add(42, 46);
  // Well (circle) + arc + ellipse + spline (water line)
  add(0, "CIRCLE"); add(8, "OUVRAGES"); add(10, 512363); add(20, 4056807); add(30, 0); add(40, 6);
  add(0, "ARC"); add(8, "OUVRAGES"); add(10, 512363); add(20, 4056807); add(30, 0);
  add(40, 10); add(50, 0); add(51, 90);
  add(0, "ELLIPSE"); add(8, "OUVRAGES");
  add(10, 512352); add(20, 4056816); add(30, 0);
  add(11, 5); add(21, 0); add(31, 0);
  add(40, 0.5); add(41, 0); add(42, 6.283185307);
  add(0, "SPLINE"); add(8, "VOIRIE");
  add(70, 0); add(71, 3); add(72, 8); add(73, 4); add(74, 0);
  for (const k of [0, 0, 0, 0, 1, 1, 1, 1]) add(40, k);
  for (const [e, n] of [[512332, 4056832], [512350, 4056838], [512372, 4056830], [512394, 4056836]] as [number, number][]) {
    add(10, e); add(20, n); add(30, 0);
  }
  add(0, "ENDSEC"); add(0, "EOF");
  return rows.map(([c, v]) => `${c}\n${v}`).join("\n") + "\n";
}

export const SAMPLE_DXF = buildSampleDxf();
