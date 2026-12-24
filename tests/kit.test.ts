// Golden tests for the extended Surveyor's Kit + Mini CAD + converter.
import { describe, expect, test } from "bun:test";
import {
  buildingHeight, chainageOffset, compassBearing, contourCrossing,
  convertUnit, curvatureRefraction, formatChainage, gridVolume, levelBook,
  linkTraverse, pipeInvert, profileGrade, roadSection, scaleDistance,
  stadia, stockpile, subdivideTrapezoid, tapeCorrections, twoFace, twoPeg,
  verticalCurve,
} from "../src/kit/math";
import { entitiesToDxf } from "../src/minicad/MiniCad";
import { parseKmlPoints, parsePointsCsv, pointsToKml } from "../src/kit/Learn";

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe("levels", () => {
  test("level book HI chain + arithmetic check", () => {
    const r = levelBook(100, [
      { bs: 1.25, is: null, fs: null }, { bs: null, is: null, fs: 0.85 },
      { bs: 1.1, is: null, fs: null }, { bs: null, is: 1.4, fs: null },
      { bs: null, is: null, fs: 0.62 },
    ], 101.13);
    near(r.levels[1]!, 100.4); near(r.levels[3]!, 100.1); near(r.levels[4]!, 100.88);
    near(r.riseFallCheck, 0, 1e-9); near(r.misclose, -0.25, 1e-9);
  });
  test("two-peg collimation error", () => {
    const r = twoPeg(1.42, 1.185, 1.31, 1.08, 60);
    near(r.trueDiff, 0.23); near(r.errorAtB, 0.005); near(r.correctedB, 1.19);
  });
  test("grid volume flat above design = area × depth", () => {
    const r = gridVolume([[101, 101], [101, 101]], 10, 10, 100);
    near(r.cut, 100); near(r.fill, 0);
  });
  test("profile grade design levels", () => {
    const r = profileGrade([{ chainage: 40, ground: 101.3 }], 0, 100, 1.5);
    near(r[0]!.design, 100.6); near(r[0]!.depth, 0.7);
  });
  test("curvature & refraction at 1 km ≈ 68 mm", () => {
    const r = curvatureRefraction(1000);
    near(r.combined * 1000, 68.3, 0.5);
  });
});

describe("coordinates & angles", () => {
  test("link traverse closes exactly on known end", () => {
    const r = linkTraverse({ e: 0, n: 0 }, { e: 100, n: 100 },
      [{ bearingDeg: 0, distance: 100 }, { bearingDeg: 90, distance: 100 }]);
    near(r.misclose, 0, 1e-9);
    near(r.adjusted[2]!.e, 100); near(r.adjusted[2]!.n, 100);
  });
  test("two-face mean", () => {
    const r = twoFace(10, 85.5, 190.001, 265.502);
    near(r.mean, 75.5005, 1e-9); near(r.spreadArcsec, 3.6, 1e-6);
  });
  test("building height", () => {
    const r = buildingHeight(50, 45, 0, 1.5);
    near(r.height, 50, 1e-9);
  });
  test("compass declination", () => {
    const r = compassBearing(350, 15);
    near(r.trueBearing, 5); expect(r.cardinal).toBe("N");
  });
  test("chainage & offset on east alignment", () => {
    const r = chainageOffset({ e: 0, n: 0 }, { e: 1000, n: 0 }, { e: 250, n: 30 });
    near(r.chainage, 250); near(r.offset, -30); // left of A→B (north side)
    expect(formatChainage(1250.5)).toBe("1+250.50");
  });
});

describe("curves, areas, volumes", () => {
  test("vertical curve midpoint", () => {
    const r = verticalCurve(120, 2, -1.5, 100, 60);
    near(r.level, 100 + 1.2 - 0.525, 1e-9);
    near(r.evcLevel, 100.3, 1e-9);
  });
  test("subdivide rectangle parcel half area", () => {
    const r = subdivideTrapezoid(40, 40, 80, 1600);
    near(r.cutDistance, 40); near(r.totalArea, 3200);
  });
  test("subdivide trapezoid solves quadratic", () => {
    const r = subdivideTrapezoid(40, 60, 80, 1500);
    // area(x)=40x+0.125x²=1500 → x≈33.9
    near(r.cutDistance, 33.905, 0.01);
    near(40 * r.cutDistance + 0.125 * r.cutDistance ** 2, 1500, 1e-6);
  });
  test("contour crossing midpoint", () => {
    const r = contourCrossing({ e: 0, n: 0, z: 98 }, { e: 40, n: 30, z: 102 }, 100);
    near(r.fraction, 0.5); near(r.e, 20); near(r.n, 15);
  });
  test("stockpile cone", () => {
    const r = stockpile(3, 0, 4);
    near(r.volume, (Math.PI * 4 * 9) / 3, 1e-9);
  });
});

describe("measurement & infrastructure", () => {
  test("units & scale", () => {
    near(convertUnit(1, "ft", "m"), 0.3048);
    near(scaleDistance(62, 500), 31);
  });
  test("tape temperature correction sign", () => {
    const r = tapeCorrections({ measured: 100, tempC: 35, standardTempC: 20, alpha: 11.6e-6,
      tensionN: 50, standardTensionN: 50, areaMm2: 2.5, youngsGpa: 200,
      massPerM: 0, spanM: 30, heightDiff: 0 });
    near(r.temp, 0.0174, 1e-9); near(r.corrected, 100.0174, 1e-9);
  });
  test("stadia level sight", () => {
    const r = stadia(0.85, 0);
    near(r.horizontal, 85); near(r.vertical, 0);
  });
  test("pipe invert fall & cover", () => {
    const r = pipeInvert(98.5, 45, 1, 100.2, 100.05, 300);
    near(r.endInvert, 98.05); near(r.coverStart, 1.4);
  });
  test("road section", () => {
    const r = roadSection(7, 2.5, 1.5);
    near(r.topWidth, 14.5); near(r.area, 26.875);
  });
});

describe("mini cad dxf + converter", () => {
  test("DXF contains entities and layers", () => {
    const dxf = entitiesToDxf([
      { id: 1, kind: "line", pts: [{ x: 0, y: 0 }, { x: 10, y: 5 }], layer: "DRAW" },
      { id: 2, kind: "point", pts: [{ x: 3, y: 4 }], text: "P1", layer: "POINTS" },
      { id: 3, kind: "circle", pts: [{ x: 0, y: 0 }], r: 7, layer: "DRAW" },
    ], [{ name: "DRAW", color: "#000", visible: true }, { name: "POINTS", color: "#111", visible: true }]);
    expect(dxf).toContain("LINE"); expect(dxf).toContain("CIRCLE");
    expect(dxf).toContain("P1"); expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
  });
  test("CSV parse with and without names", () => {
    const pts = parsePointsCsv("P1,500100.25,4056100.5,812.4\n500145.8,4056148.2");
    expect(pts.length).toBe(2);
    expect(pts[0]!.name).toBe("P1"); near(pts[0]!.z!, 812.4);
    expect(pts[1]!.name).toBe("P2");
  });
  test("KML round-trip UTM31", () => {
    const kml = pointsToKml([{ name: "BM1", e: 500000, n: 4056000, z: 800 }]);
    const back = parseKmlPoints(kml);
    expect(back.length).toBe(1);
    near(back[0]!.e, 500000, 0.01); near(back[0]!.n, 4056000, 0.01);
  });
});
