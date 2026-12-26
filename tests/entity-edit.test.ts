// Source-entity moving: overlay transforms, touch hit-testing and
// edited-DXF export. The original file bytes are never modified.
import { describe, expect, test } from "bun:test";
import { entityBbox, parseDxf, type DxfEntity } from "../src/dxf";
import {
  applyEntityMoves, entityDistance, entityFingerprint, entityMoveKey,
  generateEntitiesDxf, hitTestEntity, parseEntityMoves, translateEntity,
  type EntityMoveMap,
} from "../src/dxf/entityEdit";

const base = { layer: "L1", color: null, trueColor: null, linetype: null };
const line: DxfEntity = {
  ...base, kind: "polyline", closed: false,
  pts: [{ e: 0, n: 0, z: null }, { e: 10, n: 0, z: null }],
};
const text: DxfEntity = {
  ...base, layer: "TEXTES", kind: "text", e: 20, n: 5,
  text: "Lot 12", height: 2, rotation: 0, halign: 0,
};
const circle: DxfEntity = { ...base, kind: "circle", e: 40, n: 0, r: 5 };
const arc: DxfEntity = {
  ...base, kind: "arc", e: 60, n: 0, r: 5, start: 0, end: 90,
};
const point: DxfEntity = { ...base, kind: "point", e: 80, n: 3, z: 1.5 };
const entities = [line, text, circle, arc, point];
const bboxes = entities.map(entityBbox);
const none = new Set<string>();

describe("translate + overlay", () => {
  test("every kind translates, original untouched", () => {
    expect(translateEntity(line, 3, -2)).toMatchObject({
      pts: [{ e: 3, n: -2 }, { e: 13, n: -2 }],
    });
    expect(translateEntity(text, 1, 1)).toMatchObject({ e: 21, n: 6 });
    expect(translateEntity(circle, -5, 5)).toMatchObject({ e: 35, n: 5, r: 5 });
    expect(line.kind === "polyline" && line.pts[0]).toEqual({ e: 0, n: 0, z: null });
  });

  test("overlay applies only with matching fingerprint + space", () => {
    const moves: EntityMoveMap = {
      [entityMoveKey("model", 0)]: { de: 100, dn: 50, fp: entityFingerprint(line) },
      [entityMoveKey("model", 1)]: { de: 9, dn: 9, fp: "text|OTHER|0,0,X" },
      [entityMoveKey("Layout1", 2)]: { de: 7, dn: 7, fp: entityFingerprint(circle) },
    };
    const moved = applyEntityMoves(entities, moves, "model");
    expect(moved[0]).toMatchObject({ pts: [{ e: 100, n: 50 }, { e: 110, n: 50 }] });
    expect(moved[1]).toBe(text); // wrong fingerprint: ignored
    expect(moved[2]).toBe(circle); // other space: ignored
    const layout = applyEntityMoves(entities, moves, "Layout1");
    expect(layout[2]).toMatchObject({ e: 47, n: 7 });
    expect(applyEntityMoves(entities, {}, "model")).toBe(entities);
  });

  test("persisted overlay validation drops junk", () => {
    expect(parseEntityMoves(null)).toEqual({});
    expect(parseEntityMoves([1, 2])).toEqual({});
    expect(parseEntityMoves({
      "model:0": { de: 1, dn: 2, fp: "x" },
      "model:1": { de: Number.NaN, dn: 0, fp: "x" },
      "model:2": { de: 0, dn: 0, fp: "x" },
      "model:3": { de: 1, dn: 1 },
      "model:4": "nope",
    })).toEqual({ "model:0": { de: 1, dn: 2, fp: "x" } });
  });
});

describe("hit testing", () => {
  test("line, text body, circle rim, arc sweep, point", () => {
    expect(hitTestEntity(entities, bboxes, { e: 5, n: 0.4 }, 1, none)?.index).toBe(0);
    // Tap inside the text body, far from its anchor.
    expect(hitTestEntity(entities, bboxes, { e: 26, n: 5.8 }, 0.5, none)?.index).toBe(1);
    expect(hitTestEntity(entities, bboxes, { e: 45.3, n: 0 }, 1, none)?.index).toBe(2);
    // Inside the circle is not the rim.
    expect(hitTestEntity(entities, bboxes, { e: 40, n: 0 }, 1, none)).toBeNull();
    const onArc = { e: 60 + 5 * Math.SQRT1_2, n: 5 * Math.SQRT1_2 };
    expect(hitTestEntity(entities, bboxes, onArc, 0.5, none)?.index).toBe(3);
    // Same radius but outside the 0-90 sweep: nearest endpoint rules.
    expect(entityDistance(arc, { e: 55, n: 0 })).toBeCloseTo(Math.hypot(5, 5), 6);
    expect(hitTestEntity(entities, bboxes, { e: 80.4, n: 3 }, 1, none)?.index).toBe(4);
    expect(hitTestEntity(entities, bboxes, { e: 5, n: 30 }, 1, none)).toBeNull();
  });

  test("nearest wins and hidden layers are skipped", () => {
    const near: DxfEntity = {
      ...base, layer: "L2", kind: "polyline", closed: false,
      pts: [{ e: 0, n: 0.8, z: null }, { e: 10, n: 0.8, z: null }],
    };
    const all = [line, near];
    const boxes = all.map(entityBbox);
    expect(hitTestEntity(all, boxes, { e: 5, n: 0.7 }, 2, none)?.index).toBe(1);
    expect(hitTestEntity(all, boxes, { e: 5, n: 0.7 }, 2, new Set(["L2"]))?.index).toBe(0);
  });

  test("rotated text hit follows its frame", () => {
    const rotated: DxfEntity = { ...text, e: 0, n: 0, rotation: 90, text: "ABC" };
    // Text runs north from the anchor; a tap 3 units north is on it,
    // a tap 3 units east is not.
    expect(entityDistance(rotated, { e: 0, n: 3 })).toBeLessThan(0.6);
    expect(entityDistance(rotated, { e: 3, n: 0 })).toBeGreaterThan(1.5);
  });
});

describe("edited DXF export", () => {
  test("moved entities round-trip through the parser", () => {
    const moves: EntityMoveMap = {
      [entityMoveKey("model", 0)]: { de: 100, dn: 50, fp: entityFingerprint(line) },
      [entityMoveKey("model", 1)]: { de: -5, dn: 5, fp: entityFingerprint(text) },
    };
    const dxf = generateEntitiesDxf(applyEntityMoves(entities, moves, "model"), 6);
    const parsed = parseDxf(dxf);
    expect(parsed.units).toBe(6);
    const poly = parsed.entities.find((e) => e.kind === "polyline");
    expect(poly?.kind === "polyline" && poly.pts[0]).toMatchObject({ e: 100, n: 50 });
    const txt = parsed.entities.find((e) => e.kind === "text");
    expect(txt).toMatchObject({ e: 15, n: 10, text: "Lot 12" });
    expect(parsed.entities.some((e) => e.kind === "circle" && e.e === 40)).toBe(true);
    expect(parsed.entities.some((e) => e.kind === "arc")).toBe(true);
    expect(parsed.entities.some((e) => e.kind === "point" && e.e === 80)).toBe(true);
    expect(parsed.layers.map((l) => l.name)).toContain("TEXTES");
  });
});

import {
  DELETED_LAYER, applyEntityOverrides, entityAnchor, entityDimensions,
  parseEntityOverrides, type EntityOverrideMap,
} from "../src/dxf/entityEdit";

describe("property/delete overlay", () => {
  test("delete/layer/color/text apply, indices preserved, export excludes deleted", () => {
    const overrides: EntityOverrideMap = {
      "model:0": { fp: entityFingerprint(line), deleted: true },
      "model:1": { fp: entityFingerprint(text), layer: "NOTES", trueColor: "#ff0000", text: "Lot 13" },
      "model:2": { fp: "wrong", deleted: true },
    };
    const out = applyEntityOverrides(entities, overrides, "model", entities);
    expect(out).toHaveLength(entities.length);
    expect(out[0]!.layer).toBe(DELETED_LAYER);
    expect(out[1]).toMatchObject({ layer: "NOTES", trueColor: "#ff0000", text: "Lot 13" });
    expect(out[2]).toBe(circle);
    const parsed = parseDxf(generateEntitiesDxf(out, 6));
    expect(parsed.entities.some((e) => e.kind === "polyline")).toBe(false);
    expect(parsed.entities.find((e) => e.kind === "text")).toMatchObject({ text: "Lot 13", layer: "NOTES" });
    expect(parsed.layers.map((l) => l.name)).not.toContain(DELETED_LAYER);
  });
  test("persisted overrides validation + dimensions/anchor", () => {
    expect(parseEntityOverrides({
      "model:0": { fp: "x", deleted: true, trueColor: "red", layer: 3 },
      "model:1": { deleted: true },
      "model:2": { fp: "y" },
    })).toEqual({ "model:0": { fp: "x", deleted: true } });
    expect(entityDimensions(circle)).toEqual([{ label: "R", value: 5 }, { label: "⌀", value: 10 }]);
    expect(entityDimensions(line)[0]).toEqual({ label: "L", value: 10 });
    expect(entityAnchor(line)).toEqual({ e: 5, n: 0 });
  });
});
