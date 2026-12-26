import { describe, expect, test } from "bun:test";
import {
  chooseBubbleMode, clampBubblePos, computeSurvey, insertGeometry,
  insertSize, intersectLines, markupToEntities, parseTableText,
} from "../src/dxf/surveyTools";
import { generateEntitiesDxf } from "../src/dxf/entityEdit";
import { parseDxfBytes } from "../src/dxf";
import type { MarkupShape } from "../src/dxf/readerStore";

describe("Survey Center calculations", () => {
  test("distance/bearing 3-4-5", () => {
    const r = computeSurvey("dist", [{ e: 0, n: 0 }, { e: 3, n: 4 }]);
    expect(r?.tool).toBe("dist");
    if (r?.tool === "dist") {
      expect(r.distance).toBeCloseTo(5, 9);
      expect(r.bearingDeg).toBeCloseTo(36.86989765, 6);
      expect(r.dE).toBe(3);
      expect(r.dN).toBe(4);
    }
  });

  test("area 10x10 square", () => {
    const r = computeSurvey("area", [
      { e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 },
    ]);
    if (r?.tool === "area") {
      expect(r.area).toBeCloseTo(100, 9);
      expect(r.perimeter).toBeCloseTo(40, 9);
      expect(r.hectares).toBeCloseTo(0.01, 9);
    } else throw new Error("no area result");
  });

  test("line intersection crossing at (5,5), parallel is null", () => {
    const hit = intersectLines(
      { e: 0, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 }, { e: 10, n: 0 },
    );
    expect(hit?.point.e).toBeCloseTo(5, 9);
    expect(hit?.point.n).toBeCloseTo(5, 9);
    expect(hit?.angleDeg).toBeCloseTo(90, 6);
    expect(intersectLines(
      { e: 0, n: 0 }, { e: 10, n: 0 }, { e: 0, n: 5 }, { e: 10, n: 5 },
    )).toBeNull();
    const r = computeSurvey("intersect", [
      { e: 0, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 }, { e: 10, n: 0 },
    ]);
    expect(r?.tool).toBe("intersect");
  });

  test("point from point east 10 m", () => {
    const r = computeSurvey("pointFrom", [{ e: 100, n: 200 }],
      { distance: 10, bearingDeg: 90 });
    if (r?.tool === "pointFrom") {
      expect(r.point.e).toBeCloseTo(110, 9);
      expect(r.point.n).toBeCloseTo(200, 9);
    } else throw new Error("no pointFrom result");
    expect(computeSurvey("pointFrom", [{ e: 0, n: 0 }], {})).toBeNull();
  });

  test("stakeout station/backsight/targets", () => {
    const r = computeSurvey("stakeout", [
      { e: 0, n: 0 }, { e: 0, n: 100 }, { e: 100, n: 0 }, { e: 0, n: -50 },
    ]);
    if (r?.tool === "stakeout") {
      expect(r.backsightBearing).toBeCloseTo(0, 9);
      expect(r.rows).toHaveLength(2);
      expect(r.rows[0]?.distance).toBeCloseTo(100, 9);
      expect(r.rows[0]?.angleFromBacksight).toBeCloseTo(90, 9);
      expect(r.rows[1]?.angleFromBacksight).toBeCloseTo(180, 9);
    } else throw new Error("no stakeout result");
  });

  test("not enough points yields null", () => {
    expect(computeSurvey("dist", [{ e: 0, n: 0 }])).toBeNull();
    expect(computeSurvey("stakeout", [{ e: 0, n: 0 }, { e: 0, n: 1 }])).toBeNull();
  });
});

describe("Insert geometry", () => {
  test("north arrow points +N with N label", () => {
    const geo = insertGeometry("insertNorth", { e: 50, n: 60 }, 20);
    expect(geo.circles[0]).toEqual({ e: 50, n: 60, r: 10 });
    const tip = geo.polylines[0]?.pts[0];
    expect(tip?.e).toBe(50);
    expect(tip?.n).toBeGreaterThan(60);
    expect(geo.texts[0]?.text).toBe("N");
  });

  test("scale bar segments carry real lengths", () => {
    const geo = insertGeometry("insertScale", { e: 0, n: 0 }, 20);
    expect(geo.polylines).toHaveLength(4);
    expect(geo.texts.map((t) => t.text)).toEqual(["0", "5", "10", "15", "20 m"]);
  });

  test("benchmark, marker, label", () => {
    const bm = insertGeometry("insertBenchmark", { e: 1, n: 2 }, 10, "BM-7");
    expect(bm.texts[0]?.text).toBe("BM-7");
    expect(bm.points).toEqual([{ e: 1, n: 2 }]);
    const mk = insertGeometry("insertMarker", { e: 3, n: 4 }, 8, "P12");
    expect(mk.texts[0]?.text).toBe("P12");
    const lb = insertGeometry("insertLabel", { e: 5, n: 6 }, 2, "Lot 9");
    expect(lb.texts[0]).toMatchObject({ e: 5, n: 6, text: "Lot 9", height: 2 });
  });

  test("table parses rows/cells and caps size", () => {
    expect(parseTableText("A,B;C,D")).toEqual([["A", "B"], ["C", "D"]]);
    const geo = insertGeometry("insertTable", { e: 0, n: 100 }, 90, "Pt,E,N;P1,10,20");
    // 3 horizontal + 4 vertical grid lines, 6 cell texts.
    expect(geo.polylines).toHaveLength(7);
    expect(geo.texts.map((t) => t.text)).toEqual(["Pt", "E", "N", "P1", "10", "20"]);
    expect(parseTableText("x".repeat(50)).length).toBeLessThanOrEqual(12);
  });

  test("insert size from second point", () => {
    const shape: MarkupShape = {
      id: "1", kind: "insertNorth",
      points: [{ e: 0, n: 0 }, { e: 6, n: 8 }],
    };
    expect(insertSize(shape)).toBeCloseTo(10, 9);
  });
});

describe("Markup DXF export", () => {
  test("inserted elements export and re-parse", () => {
    const shapes: MarkupShape[] = [
      { id: "n", kind: "insertNorth", points: [{ e: 50, n: 60 }, { e: 70, n: 60 }], layer: "TOPOX" },
      { id: "s", kind: "insertScale", points: [{ e: 0, n: 0 }, { e: 20, n: 0 }], layer: "TOPOX" },
      { id: "t", kind: "insertTable", points: [{ e: 0, n: 100 }, { e: 90, n: 100 }], text: "A,B;1,2", layer: "TOPOX" },
      { id: "l", kind: "line", points: [{ e: 0, n: 0 }, { e: 5, n: 5 }], color: "#ff0000" },
      { id: "i", kind: "image", points: [{ e: 0, n: 0 }], image: "data:," },
    ];
    const entities = markupToEntities(shapes);
    expect(entities.some((e) => e.kind === "text" && e.text === "N")).toBe(true);
    expect(entities.some((e) => e.kind === "text" && e.text === "20 m")).toBe(true);
    const dxf = generateEntitiesDxf(entities, 6);
    const parsed = parseDxfBytes(new TextEncoder().encode(dxf));
    expect(parsed.entities.length).toBeGreaterThan(10);
    expect(parsed.entities.some(
      (e) => e.kind === "text" && e.text === "N",
    )).toBe(true);
  });
});

describe("Bubble minimize", () => {
  test("PiP only with captureStream + PiP, else in-app bubble", () => {
    expect(chooseBubbleMode({ captureStream: true, videoPiP: true, webkitPiP: false })).toBe("pip");
    expect(chooseBubbleMode({ captureStream: true, videoPiP: false, webkitPiP: true })).toBe("pip");
    // iOS Safari reality: no reliable canvas stream -> bubble.
    expect(chooseBubbleMode({ captureStream: false, videoPiP: false, webkitPiP: true })).toBe("bubble");
    expect(chooseBubbleMode({ captureStream: false, videoPiP: false, webkitPiP: false })).toBe("bubble");
  });

  test("bubble position clamps on screen", () => {
    expect(clampBubblePos(-50, 9999, 160, 140, 390, 844)).toEqual({ x: 0, y: 704 });
    expect(clampBubblePos(100, 100, 160, 140, 390, 844)).toEqual({ x: 100, y: 100 });
  });
});
