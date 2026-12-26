// Moving SOURCE drawing entities (lines, texts, circles…) in the
// reader without ever touching the original file bytes.
//
// Model: a per-file overlay of translations, keyed by
// `${space}:${index}` (parse order is deterministic for the same
// file) and guarded by a geometry fingerprint, so a move saved for
// one file can never land on a different entity that merely shares
// the file name. Rendering/hit-testing/snapping all consume the
// translated entities; export writes them back as a fresh DXF.

import { entityBbox, type DxfEntity, type EntityBbox } from "../dxf";

export interface EntityMove {
  de: number;
  dn: number;
  /** Fingerprint of the un-moved entity this translation belongs to. */
  fp: string;
}
export type EntityMoveMap = Record<string, EntityMove>;

export const entityMoveKey = (space: string, index: number) => `${space}:${index}`;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Stable identity of an entity's original geometry (mm precision). */
export function entityFingerprint(entity: DxfEntity): string {
  const head = `${entity.kind}|${entity.layer}|`;
  switch (entity.kind) {
    case "point":
      return `${head}${r3(entity.e)},${r3(entity.n)}`;
    case "circle":
      return `${head}${r3(entity.e)},${r3(entity.n)},${r3(entity.r)}`;
    case "arc":
      return `${head}${r3(entity.e)},${r3(entity.n)},${r3(entity.r)},${r3(entity.start)},${r3(entity.end)}`;
    case "text":
      return `${head}${r3(entity.e)},${r3(entity.n)},${entity.text}`;
    case "polyline":
    case "image": {
      const first = entity.pts[0];
      const last = entity.pts[entity.pts.length - 1];
      return `${head}${entity.pts.length}`
        + `|${first ? `${r3(first.e)},${r3(first.n)}` : "-"}`
        + `|${last ? `${r3(last.e)},${r3(last.n)}` : "-"}`;
    }
  }
}

export function translateEntity(entity: DxfEntity, de: number, dn: number): DxfEntity {
  if (de === 0 && dn === 0) return entity;
  switch (entity.kind) {
    case "polyline":
    case "image":
      return { ...entity, pts: entity.pts.map((p) => ({ ...p, e: p.e + de, n: p.n + dn })) };
    default:
      return { ...entity, e: entity.e + de, n: entity.n + dn };
  }
}

/** Entities with the saved overlay applied (fingerprint-checked). */
export function applyEntityMoves(
  entities: DxfEntity[], moves: EntityMoveMap, space: string,
): DxfEntity[] {
  if (Object.keys(moves).length === 0) return entities;
  return entities.map((entity, index) => {
    const move = moves[entityMoveKey(space, index)];
    if (!move || move.fp !== entityFingerprint(entity)) return entity;
    return translateEntity(entity, move.de, move.dn);
  });
}

/** Validate an untrusted persisted overlay (localStorage). */
export function parseEntityMoves(value: unknown): EntityMoveMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: EntityMoveMap = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Partial<EntityMove>;
    if (typeof m.de !== "number" || !Number.isFinite(m.de)) continue;
    if (typeof m.dn !== "number" || !Number.isFinite(m.dn)) continue;
    if (typeof m.fp !== "string" || m.fp.length > 500) continue;
    if (m.de === 0 && m.dn === 0) continue;
    out[key] = { de: m.de, dn: m.dn, fp: m.fp };
    if (Object.keys(out).length >= 5000) break;
  }
  return out;
}

// ----- Hit testing (touch tolerance, nearest entity wins) -----

export interface PlanPoint { e: number; n: number }

function segmentDistance(pt: PlanPoint, a: PlanPoint, b: PlanPoint): number {
  const dx = b.e - a.e;
  const dy = b.n - a.n;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(pt.e - a.e, pt.n - a.n);
  const t = Math.min(1, Math.max(0, ((pt.e - a.e) * dx + (pt.n - a.n) * dy) / len2));
  return Math.hypot(a.e + t * dx - pt.e, a.n + t * dy - pt.n);
}

/** Approximate rendered text width (canvas uses a bold sans). */
export function textWidth(entity: Extract<DxfEntity, { kind: "text" }>): number {
  return Math.max(entity.height, entity.height * entity.text.length * 0.62);
}

function textDistance(
  entity: Extract<DxfEntity, { kind: "text" }>, pt: PlanPoint,
): number {
  // Rotate the tap into the text frame, then distance to its box.
  const a = (-entity.rotation * Math.PI) / 180;
  const dx = pt.e - entity.e;
  const dy = pt.n - entity.n;
  const x = dx * Math.cos(a) - dy * Math.sin(a);
  const y = dx * Math.sin(a) + dy * Math.cos(a);
  const w = textWidth(entity);
  const x0 = entity.halign === 1 ? -w / 2 : entity.halign === 2 ? -w : 0;
  const y0 = -entity.height * 0.25;
  const cx = Math.min(x0 + w, Math.max(x0, x));
  const cy = Math.min(y0 + entity.height, Math.max(y0, y));
  return Math.hypot(x - cx, y - cy);
}

function arcDistance(
  entity: Extract<DxfEntity, { kind: "arc" }>, pt: PlanPoint,
): number {
  const startPt = {
    e: entity.e + entity.r * Math.cos((entity.start * Math.PI) / 180),
    n: entity.n + entity.r * Math.sin((entity.start * Math.PI) / 180),
  };
  const endPt = {
    e: entity.e + entity.r * Math.cos((entity.end * Math.PI) / 180),
    n: entity.n + entity.r * Math.sin((entity.end * Math.PI) / 180),
  };
  let ang = (Math.atan2(pt.n - entity.n, pt.e - entity.e) * 180) / Math.PI;
  if (ang < 0) ang += 360;
  let sweep = (entity.end - entity.start) % 360;
  if (sweep < 0) sweep += 360;
  let rel = (ang - entity.start) % 360;
  if (rel < 0) rel += 360;
  if (rel <= sweep) {
    return Math.abs(Math.hypot(pt.e - entity.e, pt.n - entity.n) - entity.r);
  }
  return Math.min(
    Math.hypot(pt.e - startPt.e, pt.n - startPt.n),
    Math.hypot(pt.e - endPt.e, pt.n - endPt.n),
  );
}

/** Distance from a tap to one entity's drawn geometry. */
export function entityDistance(entity: DxfEntity, pt: PlanPoint): number {
  switch (entity.kind) {
    case "point":
      return Math.hypot(pt.e - entity.e, pt.n - entity.n);
    case "circle":
      return Math.abs(Math.hypot(pt.e - entity.e, pt.n - entity.n) - entity.r);
    case "arc":
      return arcDistance(entity, pt);
    case "text":
      return textDistance(entity, pt);
    case "polyline":
    case "image": {
      const pts = entity.pts;
      if (pts.length === 0) return Infinity;
      if (pts.length === 1) return Math.hypot(pt.e - pts[0]!.e, pt.n - pts[0]!.n);
      let best = Infinity;
      const segCount = entity.kind === "image" || entity.closed
        ? pts.length : pts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const d = segmentDistance(pt, pts[i]!, pts[(i + 1) % pts.length]!);
        if (d < best) best = d;
      }
      return best;
    }
  }
}

/** Bbox used only to pre-filter hit tests (text body included). */
export function entityHitBbox(entity: DxfEntity): EntityBbox {
  const box = entityBbox(entity);
  if (entity.kind !== "text") return box;
  const reach = textWidth(entity) + entity.height;
  return {
    minE: box.minE - reach, maxE: box.maxE + reach,
    minN: box.minN - reach, maxN: box.maxN + reach,
  };
}

export interface EntityHit { index: number; entity: DxfEntity; distance: number }

/**
 * Nearest visible entity within `tolerance` world units of the tap.
 * Bboxes (of the already-moved entities) pre-filter the 30k-entity
 * case; exact geometry decides among the survivors.
 */
export function hitTestEntity(
  entities: DxfEntity[],
  bboxes: EntityBbox[],
  pt: PlanPoint,
  tolerance: number,
  hidden: Set<string>,
): EntityHit | null {
  let best: EntityHit | null = null;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    if (!entity || hidden.has(entity.layer)) continue;
    const box = entity.kind === "text" ? entityHitBbox(entity) : bboxes[i];
    if (!box
      || pt.e < box.minE - tolerance || pt.e > box.maxE + tolerance
      || pt.n < box.minN - tolerance || pt.n > box.maxN + tolerance) continue;
    const distance = entityDistance(entity, pt);
    if (distance <= tolerance && (!best || distance < best.distance)) {
      best = { index: i, entity, distance };
    }
  }
  return best;
}

// ----- Export: write the (moved) entities back as a fresh DXF -----

const num = (v: number) => Math.round(v * 1000) / 1000;

/**
 * ASCII DXF of the current space with overlay moves applied.
 * Rendered-entity fidelity: blocks/dimensions/hatches were expanded
 * to primitives at parse time, so the export carries the same
 * geometry the user sees and moved — not the original file structure.
 */
export function generateEntitiesDxf(entities: DxfEntity[], units: number | null): string {
  const rows: [number, string | number][] = [];
  const add = (code: number, value: string | number) => rows.push([code, value]);
  const layerNames = [...new Set(["0", ...entities.filter((e) => e.layer !== DELETED_LAYER).map((e) => e.layer)])];

  add(0, "SECTION"); add(2, "HEADER");
  add(9, "$ACADVER"); add(1, "AC1015");
  if (units !== null) { add(9, "$INSUNITS"); add(70, units); }
  add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "TABLES");
  add(0, "TABLE"); add(2, "LAYER"); add(70, layerNames.length);
  for (const name of layerNames) {
    add(0, "LAYER"); add(2, name); add(70, 0); add(62, 7); add(6, "Continuous");
  }
  add(0, "ENDTAB"); add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "ENTITIES");

  const common = (entity: DxfEntity) => {
    add(8, entity.layer);
    if (entity.color !== null && entity.color !== 256) add(62, entity.color);
    if (entity.trueColor) {
      const v = Number.parseInt(entity.trueColor.replace("#", ""), 16);
      if (Number.isFinite(v)) add(420, v);
    }
    if (entity.linetype && entity.linetype.toUpperCase() !== "BYLAYER") {
      add(6, entity.linetype);
    }
  };

  for (const entity of entities) {
    if (entity.layer === DELETED_LAYER) continue;
    switch (entity.kind) {
      case "point":
        add(0, "POINT"); common(entity);
        add(10, num(entity.e)); add(20, num(entity.n)); add(30, num(entity.z ?? 0));
        break;
      case "circle":
        add(0, "CIRCLE"); common(entity);
        add(10, num(entity.e)); add(20, num(entity.n)); add(30, 0);
        add(40, num(entity.r));
        break;
      case "arc":
        add(0, "ARC"); common(entity);
        add(10, num(entity.e)); add(20, num(entity.n)); add(30, 0);
        add(40, num(entity.r)); add(50, num(entity.start)); add(51, num(entity.end));
        break;
      case "text":
        add(0, "TEXT"); common(entity);
        add(10, num(entity.e)); add(20, num(entity.n)); add(30, 0);
        add(40, num(entity.height));
        add(1, entity.text.replace(/[\r\n]/g, " "));
        add(50, num(entity.rotation));
        if (entity.halign) {
          add(72, entity.halign);
          add(11, num(entity.e)); add(21, num(entity.n)); add(31, 0);
        }
        break;
      case "polyline":
      case "image": {
        if (entity.pts.length === 0) break;
        add(0, "LWPOLYLINE"); common(entity);
        add(90, entity.pts.length);
        add(70, entity.kind === "image" || entity.closed ? 1 : 0);
        for (const p of entity.pts) { add(10, num(p.e)); add(20, num(p.n)); }
        break;
      }
    }
  }
  add(0, "ENDSEC"); add(0, "EOF");
  return rows.map(([c, v]) => `${c}\n${v}`).join("\n") + "\n";
}

// ----- Property / delete overlay (same honesty model as moves) -----
// Source entities can be deleted from the workspace view, moved to
// another layer, recoloured, or (text) reworded. All of it is an
// overlay keyed+fingerprinted like moves: original bytes untouched,
// undoable, persisted per file, and reflected in edited-DXF export.
export const DELETED_LAYER = "__topox_deleted__";
export interface EntityOverride {
  fp: string;
  deleted?: boolean;
  layer?: string;
  trueColor?: string;
  text?: string;
}
export type EntityOverrideMap = Record<string, EntityOverride>;

export function parseEntityOverrides(value: unknown): EntityOverrideMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: EntityOverrideMap = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Partial<EntityOverride>;
    if (typeof o.fp !== "string" || o.fp.length > 500) continue;
    const clean: EntityOverride = { fp: o.fp };
    if (o.deleted === true) clean.deleted = true;
    if (typeof o.layer === "string" && o.layer.length <= 255) clean.layer = o.layer;
    if (typeof o.trueColor === "string" && /^#[0-9a-fA-F]{6}$/.test(o.trueColor)) clean.trueColor = o.trueColor;
    if (typeof o.text === "string" && o.text.length <= 2000) clean.text = o.text;
    if (clean.deleted || clean.layer !== undefined || clean.trueColor || clean.text !== undefined) out[key] = clean;
    if (Object.keys(out).length >= 5000) break;
  }
  return out;
}

/** Apply overrides, preserving indices (deleted -> DELETED_LAYER). */
export function applyEntityOverrides(
  entities: DxfEntity[], overrides: EntityOverrideMap, space: string,
  rawEntities?: DxfEntity[],
): DxfEntity[] {
  if (Object.keys(overrides).length === 0) return entities;
  return entities.map((entity, index) => {
    const o = overrides[entityMoveKey(space, index)];
    const raw = rawEntities?.[index] ?? entity;
    if (!o || o.fp !== entityFingerprint(raw)) return entity;
    if (o.deleted) return { ...entity, layer: DELETED_LAYER };
    let next: DxfEntity = entity;
    if (o.layer !== undefined || o.trueColor) {
      next = { ...next, layer: o.layer ?? next.layer, trueColor: o.trueColor ?? next.trueColor, color: o.trueColor ? null : next.color };
    }
    if (o.text !== undefined && next.kind === "text") next = { ...next, text: o.text };
    return next;
  });
}

export const isDeletedEntity = (entity: DxfEntity) => entity.layer === DELETED_LAYER;

/** Geometry summary for the properties panel (real dimensions). */
export function entityDimensions(entity: DxfEntity): { label: string; value: number }[] {
  switch (entity.kind) {
    case "circle": return [{ label: "R", value: entity.r }, { label: "⌀", value: entity.r * 2 }];
    case "arc": {
      let sweep = (entity.end - entity.start) % 360; if (sweep < 0) sweep += 360;
      return [{ label: "R", value: entity.r }, { label: "arc°", value: sweep }, { label: "arc", value: entity.r * sweep * Math.PI / 180 }];
    }
    case "text": return [{ label: "h", value: entity.height }, { label: "rot°", value: entity.rotation }];
    case "point": return entity.z !== null ? [{ label: "Z", value: entity.z }] : [];
    case "polyline":
    case "image": {
      let len = 0;
      const seg = entity.kind === "image" || entity.closed ? entity.pts.length : entity.pts.length - 1;
      for (let i = 0; i < seg; i++) {
        const a = entity.pts[i]!, b = entity.pts[(i + 1) % entity.pts.length]!;
        len += Math.hypot(b.e - a.e, b.n - a.n);
      }
      return [{ label: "L", value: len }, { label: "pts", value: entity.pts.length }];
    }
  }
}

export function entityAnchor(entity: DxfEntity): { e: number; n: number } {
  if (entity.kind === "polyline" || entity.kind === "image") {
    if (!entity.pts.length) return { e: 0, n: 0 };
    const s = entity.pts.reduce((a, p) => ({ e: a.e + p.e, n: a.n + p.n }), { e: 0, n: 0 });
    return { e: s.e / entity.pts.length, n: s.n / entity.pts.length };
  }
  return { e: entity.e, n: entity.n };
}
