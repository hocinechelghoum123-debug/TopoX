// Survey Center + Insert + bubble-minimize pure logic for the CAD
// reader. Original TOPOX implementation: calculations reuse the
// audited formulas in ../lib (distance/bearing, polygon area,
// point-from, stakeout); insert elements are markup geometry derived
// from an anchor + size vector, persisted with the other markup and
// flattened to DXF entities on export. No DOM here except types, so
// everything is unit-testable and memory-light.

import {
  distanceBearing, pointFrom, polygonArea, stakeout,
} from "../lib";
import type { DxfEntity } from "../dxf";
import type { MarkupShape } from "./readerStore";

export interface PlanPt { e: number; n: number }

// ----- Survey Center -------------------------------------------------

export type SurveyTool = "dist" | "area" | "intersect" | "pointFrom" | "stakeout";

/** Minimum picked points before a result exists. Stakeout keeps
 * accepting targets after station + backsight + first target. */
export const SURVEY_MIN_POINTS: Record<SurveyTool, number> = {
  dist: 2, area: 3, intersect: 4, pointFrom: 1, stakeout: 3,
};

export type SurveyResult =
  | { tool: "dist"; distance: number; bearingDeg: number; dE: number; dN: number }
  | { tool: "area"; area: number; perimeter: number; hectares: number }
  | {
      tool: "intersect"; point: PlanPt; angleDeg: number;
      distFromA: number; distFromC: number;
    }
  | { tool: "pointFrom"; point: PlanPt; distance: number; bearingDeg: number }
  | {
      tool: "stakeout"; backsightBearing: number; backsightDistance: number;
      rows: { name: string; distance: number; bearingDeg: number; angleFromBacksight: number }[];
    };

/** Intersection of the line through a–b with the line through c–d.
 * Null when (near-)parallel. Angle is the acute crossing angle. */
export function intersectLines(
  a: PlanPt, b: PlanPt, c: PlanPt, d: PlanPt,
): { point: PlanPt; angleDeg: number; distFromA: number; distFromC: number } | null {
  const d1 = { e: b.e - a.e, n: b.n - a.n };
  const d2 = { e: d.e - c.e, n: d.n - c.n };
  const l1 = Math.hypot(d1.e, d1.n);
  const l2 = Math.hypot(d2.e, d2.n);
  if (l1 === 0 || l2 === 0) return null;
  const cross = d1.e * d2.n - d1.n * d2.e;
  // Relative parallel test: sin of the crossing angle.
  if (Math.abs(cross) / (l1 * l2) < 1e-9) return null;
  const t = ((c.e - a.e) * d2.n - (c.n - a.n) * d2.e) / cross;
  const point = { e: a.e + t * d1.e, n: a.n + t * d1.n };
  const cos = Math.min(1, Math.abs((d1.e * d2.e + d1.n * d2.n) / (l1 * l2)));
  return {
    point,
    angleDeg: (Math.acos(cos) * 180) / Math.PI,
    distFromA: Math.hypot(point.e - a.e, point.n - a.n),
    distFromC: Math.hypot(point.e - c.e, point.n - c.n),
  };
}

export function computeSurvey(
  tool: SurveyTool,
  pts: PlanPt[],
  opts: { distance?: number; bearingDeg?: number } = {},
): SurveyResult | null {
  if (pts.length < SURVEY_MIN_POINTS[tool]) return null;
  switch (tool) {
    case "dist": {
      const r = distanceBearing(pts[0]!.e, pts[0]!.n, pts[1]!.e, pts[1]!.n);
      return { tool, distance: r.distance, bearingDeg: r.bearingDeg, dE: r.dE, dN: r.dN };
    }
    case "area": {
      const r = polygonArea(pts);
      return { tool, area: r.area, perimeter: r.perimeter, hectares: r.area / 10000 };
    }
    case "intersect": {
      const hit = intersectLines(pts[0]!, pts[1]!, pts[2]!, pts[3]!);
      return hit ? { tool, ...hit } : null;
    }
    case "pointFrom": {
      const distance = opts.distance ?? NaN;
      const bearingDeg = opts.bearingDeg ?? NaN;
      if (!Number.isFinite(distance) || !Number.isFinite(bearingDeg)) return null;
      return {
        tool, distance, bearingDeg,
        point: pointFrom(pts[0]!.e, pts[0]!.n, distance, bearingDeg),
      };
    }
    case "stakeout": {
      const targets = pts.slice(2).map((p, i) => ({ name: `T${i + 1}`, e: p.e, n: p.n }));
      const r = stakeout(pts[0]!, pts[1]!, targets);
      return {
        tool,
        backsightBearing: r.backsightBearing,
        backsightDistance: r.backsightDistance,
        rows: r.rows.map((row) => ({
          name: row.name, distance: row.distance,
          bearingDeg: row.bearingDeg, angleFromBacksight: row.angleFromBacksight,
        })),
      };
    }
  }
}

/** Extra overlay geometry for a result (result point + guide lines),
 * drawn over the drawing; picked points are drawn by the caller. */
export function surveyOverlay(
  result: SurveyResult | null,
  pts: PlanPt[],
): { point: PlanPt | null; lines: PlanPt[][] } {
  if (!result) return { point: null, lines: [] };
  if (result.tool === "intersect") {
    return {
      point: result.point,
      lines: [
        [pts[0]!, result.point], [pts[1]!, result.point],
        [pts[2]!, result.point], [pts[3]!, result.point],
      ],
    };
  }
  if (result.tool === "pointFrom") {
    return { point: result.point, lines: [[pts[0]!, result.point]] };
  }
  if (result.tool === "stakeout") {
    return {
      point: null,
      lines: [[pts[0]!, pts[1]!], ...pts.slice(2).map((p) => [pts[0]!, p])],
    };
  }
  return { point: null, lines: [] };
}

// ----- Insert ready elements -----------------------------------------

export type InsertKind =
  | "insertNorth" | "insertScale" | "insertBenchmark"
  | "insertMarker" | "insertLabel" | "insertTable";

export const INSERT_KINDS: InsertKind[] = [
  "insertNorth", "insertScale", "insertBenchmark",
  "insertMarker", "insertLabel", "insertTable",
];

export const isInsertKind = (kind: string): kind is InsertKind =>
  (INSERT_KINDS as string[]).includes(kind);

export interface InsertGeometry {
  polylines: { pts: PlanPt[]; closed: boolean; filled?: boolean }[];
  circles: { e: number; n: number; r: number }[];
  texts: { e: number; n: number; text: string; height: number; halign: number }[];
  points: PlanPt[];
}

const trimNum = (v: number) =>
  String(Math.round(v * 1000) / 1000);

/** Table text: rows separated by ";" (or newlines), cells by ",".
 * Capped so a pasted blob cannot create thousands of entities. */
export function parseTableText(raw: string | undefined): string[][] {
  const rows = (raw ?? "")
    .split(/[;\n]/)
    .map((row) => row.split(",").map((cell) => cell.trim()).slice(0, 6))
    .filter((row) => row.some((cell) => cell.length > 0))
    .slice(0, 12);
  return rows.length ? rows : [["", "", ""], ["", "", ""], ["", "", ""]];
}

/**
 * Geometry of an inserted element. `anchor` is the tapped point
 * (centre for north/benchmark/marker, left end for scale bar,
 * top-left for table, baseline start for label); `size` is the
 * characteristic plan-unit length stored as the shape's second
 * point, so the element keeps its size across zoom, drag and the
 * existing scale/rotate edit ops. North always points to +N.
 */
export function insertGeometry(
  kind: InsertKind,
  anchor: PlanPt,
  size: number,
  text?: string,
): InsertGeometry {
  const s = Math.max(Math.abs(size), 1e-6);
  const { e, n } = anchor;
  const geo: InsertGeometry = { polylines: [], circles: [], texts: [], points: [] };
  switch (kind) {
    case "insertNorth": {
      const r = s / 2;
      geo.circles.push({ e, n, r });
      // Arrow: filled kite from south tail to north tip.
      geo.polylines.push({
        closed: true, filled: true,
        pts: [
          { e, n: n + r * 0.92 },
          { e: e + r * 0.34, n: n - r * 0.55 },
          { e, n: n - r * 0.18 },
          { e: e - r * 0.34, n: n - r * 0.55 },
        ],
      });
      geo.texts.push({ e, n: n + r * 1.12, text: "N", height: s * 0.42, halign: 1 });
      break;
    }
    case "insertScale": {
      // Four alternating segments; labels are real plan lengths.
      const h = s / 28;
      for (let i = 0; i < 4; i++) {
        const x0 = e + (s * i) / 4;
        const x1 = e + (s * (i + 1)) / 4;
        geo.polylines.push({
          closed: true, filled: i % 2 === 0,
          pts: [
            { e: x0, n }, { e: x1, n },
            { e: x1, n: n + h }, { e: x0, n: n + h },
          ],
        });
        geo.texts.push({
          e: x0, n: n - h * 2.6, text: trimNum((s * i) / 4),
          height: s / 16, halign: 1,
        });
      }
      geo.texts.push({
        e: e + s, n: n - h * 2.6, text: `${trimNum(s)} m`,
        height: s / 16, halign: 1,
      });
      break;
    }
    case "insertBenchmark": {
      const r = s / 2;
      geo.polylines.push({
        closed: true,
        pts: [
          { e, n: n + r }, { e: e + r * 0.9, n: n - r * 0.7 },
          { e: e - r * 0.9, n: n - r * 0.7 },
        ],
      });
      geo.circles.push({ e, n, r: r * 0.22 });
      geo.points.push({ e, n });
      geo.texts.push({
        e, n: n - r * 1.55, text: text?.trim() || "BM",
        height: s * 0.34, halign: 1,
      });
      break;
    }
    case "insertMarker": {
      const r = s / 2;
      geo.circles.push({ e, n, r });
      geo.polylines.push({ closed: false, pts: [{ e: e - r * 1.5, n }, { e: e + r * 1.5, n }] });
      geo.polylines.push({ closed: false, pts: [{ e, n: n - r * 1.5 }, { e, n: n + r * 1.5 }] });
      geo.points.push({ e, n });
      if (text?.trim()) {
        geo.texts.push({
          e: e + r * 1.8, n: n - s * 0.14, text: text.trim(),
          height: s * 0.4, halign: 0,
        });
      }
      break;
    }
    case "insertLabel": {
      geo.texts.push({
        e, n, text: text?.trim() || "—", height: s, halign: 0,
      });
      break;
    }
    case "insertTable": {
      const rows = parseTableText(text);
      const cols = Math.max(...rows.map((r) => r.length));
      const colW = s / cols;
      const rowH = s / 9;
      const w = colW * cols;
      const h = rowH * rows.length;
      // Anchor is the top-left corner; rows go downwards (-N).
      for (let i = 0; i <= rows.length; i++) {
        geo.polylines.push({
          closed: false,
          pts: [{ e, n: n - rowH * i }, { e: e + w, n: n - rowH * i }],
        });
      }
      for (let j = 0; j <= cols; j++) {
        geo.polylines.push({
          closed: false,
          pts: [{ e: e + colW * j, n }, { e: e + colW * j, n: n - h }],
        });
      }
      rows.forEach((row, i) => {
        row.forEach((cell, j) => {
          if (!cell) return;
          geo.texts.push({
            e: e + colW * j + colW * 0.06,
            n: n - rowH * (i + 1) + rowH * 0.28,
            text: cell, height: rowH * 0.52, halign: 0,
          });
        });
      });
      break;
    }
  }
  return geo;
}

/** Characteristic size stored in a shape's second point. */
export function insertSize(shape: MarkupShape): number {
  const [a, b] = shape.points;
  if (!a) return 1;
  if (!b) return 1;
  const d = Math.hypot(b.e - a.e, b.n - a.n);
  return d > 0 ? d : 1;
}

// ----- Markup -> DXF entities (export) -------------------------------

/** Flatten markup shapes (drawn + inserted) to DXF entities so the
 * edited-DXF export carries them. Image/recording pins have no DXF
 * geometry and are skipped honestly. */
export function markupToEntities(shapes: MarkupShape[]): DxfEntity[] {
  const out: DxfEntity[] = [];
  const base = (sh: MarkupShape) => ({
    layer: sh.layer || "TOPOX-MARKUP",
    color: null,
    trueColor: sh.color && /^#[0-9a-f]{6}$/i.test(sh.color) ? sh.color : null,
    linetype: null,
  });
  const pushGeo = (sh: MarkupShape, geo: InsertGeometry) => {
    for (const line of geo.polylines) {
      out.push({
        ...base(sh), kind: "polyline", closed: line.closed,
        filled: line.filled,
        pts: line.pts.map((p) => ({ e: p.e, n: p.n, z: null })),
      });
    }
    for (const c of geo.circles) {
      out.push({ ...base(sh), kind: "circle", e: c.e, n: c.n, r: c.r });
    }
    for (const t of geo.texts) {
      out.push({
        ...base(sh), kind: "text", e: t.e, n: t.n, text: t.text,
        height: t.height, rotation: 0, halign: t.halign,
      });
    }
    for (const p of geo.points) {
      out.push({ ...base(sh), kind: "point", e: p.e, n: p.n, z: null });
    }
  };
  for (const sh of shapes) {
    const pts = sh.points;
    if (!pts.length) continue;
    if (isInsertKind(sh.kind)) {
      pushGeo(sh, insertGeometry(sh.kind, pts[0]!, insertSize(sh), sh.text));
    } else if (sh.kind === "point") {
      out.push({ ...base(sh), kind: "point", e: pts[0]!.e, n: pts[0]!.n, z: null });
    } else if (sh.kind === "text") {
      if (sh.text) {
        out.push({
          ...base(sh), kind: "text", e: pts[0]!.e, n: pts[0]!.n,
          text: sh.text, height: 1, rotation: 0, halign: 0,
        });
      }
    } else if (sh.kind === "circle" && pts.length >= 2) {
      out.push({
        ...base(sh), kind: "circle", e: pts[0]!.e, n: pts[0]!.n,
        r: Math.hypot(pts[1]!.e - pts[0]!.e, pts[1]!.n - pts[0]!.n),
      });
    } else if (sh.kind === "ellipse" && pts.length >= 2) {
      // DXF export is primitive-only; an ellipse exports as its
      // bounding rectangle outline rather than vanishing.
      const [a, b] = [pts[0]!, pts[1]!];
      out.push({
        ...base(sh), kind: "polyline", closed: true,
        pts: [
          { e: a.e, n: a.n, z: null }, { e: b.e, n: a.n, z: null },
          { e: b.e, n: b.n, z: null }, { e: a.e, n: b.n, z: null },
        ],
      });
    } else if (sh.kind === "rect" && pts.length >= 2) {
      const [a, b] = [pts[0]!, pts[1]!];
      out.push({
        ...base(sh), kind: "polyline", closed: true,
        pts: [
          { e: a.e, n: a.n, z: null }, { e: b.e, n: a.n, z: null },
          { e: b.e, n: b.n, z: null }, { e: a.e, n: b.n, z: null },
        ],
      });
    } else if (pts.length >= 2 && sh.kind !== "image" && sh.kind !== "recording") {
      out.push({
        ...base(sh), kind: "polyline",
        closed: sh.kind === "polygon" || sh.kind === "revcloud",
        pts: pts.map((p) => ({ e: p.e, n: p.n, z: null })),
      });
      if (sh.text) {
        out.push({
          ...base(sh), kind: "text",
          e: pts[0]!.e, n: pts[0]!.n, text: sh.text,
          height: 1, rotation: 0, halign: 0,
        });
      }
    }
  }
  return out;
}

// ----- Bubble minimize ------------------------------------------------

export interface BubbleSupport {
  /** HTMLCanvasElement.captureStream exists. */
  captureStream: boolean;
  /** video.requestPictureInPicture exists (Chrome/Android/desktop). */
  videoPiP: boolean;
  /** iOS Safari webkitSetPresentationMode on video. */
  webkitPiP: boolean;
}

/** PiP only when the canvas can actually stream into a PiP video;
 * otherwise the honest in-app draggable bubble. iOS Safari has no
 * Document PiP and canvas captureStream is unreliable there, so it
 * lands on the bubble in practice. */
export function chooseBubbleMode(support: BubbleSupport): "pip" | "bubble" {
  return support.captureStream && (support.videoPiP || support.webkitPiP)
    ? "pip"
    : "bubble";
}

/** Keep the bubble fully on screen while dragging. */
export function clampBubblePos(
  x: number, y: number, bubbleW: number, bubbleH: number,
  viewportW: number, viewportH: number,
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(0, x), Math.max(0, viewportW - bubbleW)),
    y: Math.min(Math.max(0, y), Math.max(0, viewportH - bubbleH)),
  };
}
