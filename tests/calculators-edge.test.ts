// Edge / invalid-input audit tests for all TOPOX calculation tools.
// Expected values are hand-computed from standard surveying mathematics.
import { describe, expect, test } from "bun:test";
import {
  adjustPolygonTraverse, circularCurve, distanceBearing, earthworkVolumes,
  formatDMS, intersectBearingBearing, intersectDistanceDistance, isValidDMS,
  latLonToUtm, parseNum, pointFrom, polygonArea, slope, traverseBowditch,
  utmToLatLon,
} from "../src/lib";
import {
  chainageOffset, convertUnit, curvatureRefraction, formatChainage,
  gridVolume, levelBook, linkTraverse, stadia, stockpile,
  subdivideTrapezoid, tapeCorrections, twoFace, verticalCurve,
} from "../src/kit/math";

const near = (a: number, b: number, tol = 1e-9) =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe("input parsing & DMS validity", () => {
  test("parseNum accepts comma decimals, rejects junk/hex/empty", () => {
    near(parseNum("512340,125"), 512340.125);
    near(parseNum(" -2.5 "), -2.5);
    expect(Number.isNaN(parseNum(""))).toBe(true);
    expect(Number.isNaN(parseNum("12abc"))).toBe(true);
    expect(Number.isNaN(parseNum("0x10"))).toBe(true);
    expect(Number.isNaN(parseNum("1.2.3"))).toBe(true);
  });
  test("minutes/seconds must be in [0,60)", () => {
    expect(isValidDMS(36, 52, 11.63)).toBe(true);
    expect(isValidDMS(36, 60, 0)).toBe(false);
    expect(isValidDMS(36, 0, 60)).toBe(false);
    expect(isValidDMS(36, -1, 0)).toBe(false);
    expect(isValidDMS(NaN, 0, 0)).toBe(false);
  });
});

describe("distance / bearing / coordinates", () => {
  test("coincident points: distance 0, bearing undefined (not false north)", () => {
    const r = distanceBearing(100, 200, 100, 200);
    near(r.distance, 0);
    expect(Number.isNaN(r.bearingDeg)).toBe(true);
    expect(formatDMS(r.bearingDeg)).toBe("—");
  });
  test("large UTM coordinates keep mm precision", () => {
    const r = distanceBearing(477812.89, 4013258.847, 477815.89, 4013262.847);
    near(r.distance, 5, 1e-9);
  });
  test("pointFrom negative distance mirrors through station", () => {
    const p = pointFrom(0, 0, -100, 90);
    near(p.e, -100, 1e-9); near(p.n, 0, 1e-9);
  });
});

describe("area / slope", () => {
  test("signed shoelace: CCW positive, CW negative, twiceArea exposed", () => {
    const ccw = polygonArea([{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 }]);
    near(ccw.signedArea, 100); near(ccw.twiceArea, 200);
    const cw = polygonArea([{ e: 0, n: 0 }, { e: 0, n: 10 }, { e: 10, n: 10 }, { e: 10, n: 0 }]);
    near(cw.signedArea, -100); near(cw.area, 100);
  });
  test("repeated closing point does not change area/perimeter", () => {
    const r = polygonArea([
      { e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 }, { e: 0, n: 0 },
    ]);
    near(r.area, 100); near(r.perimeter, 40);
  });
  test("slope 45° and vertical-ish", () => {
    near(slope(0, 10, 10).percent, 100);
    near(slope(0, 10, 10).degrees, 45, 1e-12);
    expect(slope(0, 0, 10).ratioText).not.toContain("Infinity");
  });
});

describe("intersections", () => {
  test("intersection angle reported; weak geometry identifiable", () => {
    const good = intersectBearingBearing({ e: 0, n: 0 }, 45, { e: 100, n: 0 }, 315);
    near(good?.intersectionAngleDeg ?? NaN, 90, 1e-9);
    const weak = intersectBearingBearing({ e: 0, n: 0 }, 45, { e: 100, n: 0 }, 50);
    expect(weak?.intersectionAngleDeg ?? 99).toBeLessThan(30);
  });
  test("tangent circles meet in exactly one point (h=0)", () => {
    const r = intersectDistanceDistance({ e: 0, n: 0 }, 30, { e: 60, n: 0 }, 30, "left");
    near(r?.point.e ?? NaN, 30); near(r?.point.n ?? NaN, 0); near(r?.height ?? NaN, 0);
  });
  test("coincident stations / negative distance → null", () => {
    expect(intersectDistanceDistance({ e: 0, n: 0 }, 10, { e: 0, n: 0 }, 10, "left")).toBeNull();
    expect(intersectDistanceDistance({ e: 0, n: 0 }, -5, { e: 60, n: 0 }, 10, "left")).toBeNull();
  });
});

describe("traverse / earthwork / curve", () => {
  test("Bowditch with a zero-length leg does not divide by zero", () => {
    const r = traverseBowditch({ e: 0, n: 0 }, { e: 100, n: 0 }, [
      { bearingDeg: 90, distance: 0 }, { bearingDeg: 90, distance: 100 },
    ]);
    near(r.linearMisclosure, 0, 1e-9);
    near(r.adjusted[2]?.e ?? NaN, 100, 1e-9);
  });
  test("polygon traverse triangle (n=3, angle sum 180°)", () => {
    // Equilateral-ish: bearings 90, 330, 210 via interior 60° left traverse.
    const r = adjustPolygonTraverse({ e: 0, n: 0 }, 90, [
      { name: "P1", observedAngleDeg: 60, distanceToNext: 100 },
      { name: "P2", observedAngleDeg: 60, distanceToNext: 100 },
      { name: "P3", observedAngleDeg: 60, distanceToNext: 100 },
    ]);
    near(r.theoreticalAngleSumDeg, 180);
    expect(r.linearMisclosure).toBeLessThan(1e-9);
  });
  test("earthwork zero areas and single section", () => {
    near(earthworkVolumes([{ chainage: 0, area: 0 }, { chainage: 10, area: 0 }]).netVolume, 0);
    expect(earthworkVolumes([{ chainage: 0, area: 10 }]).segments).toHaveLength(0);
  });
  test("curve Δ→0: tangent/arc → R·Δ, chord ≈ arc", () => {
    const r = circularCurve(1000, 0.01);
    near(r.arcLength, 1000 * 0.01 * Math.PI / 180, 1e-12);
    expect(Math.abs(r.chord - r.arcLength)).toBeLessThan(1e-6);
  });
});

describe("UTM", () => {
  test("equator on central meridian zone 31: E=500000, N=0, γ=0, k=k0", () => {
    const u = latLonToUtm(0, 3, 31);
    near(u.easting, 500000, 1e-6); near(u.northing, 0, 1e-6);
    near(u.convergenceDeg, 0, 1e-12); near(u.scaleFactor, 0.9996, 1e-12);
  });
  test("convergence sign: west of meridian in N hemisphere is negative", () => {
    expect(latLonToUtm(36.264, 2.753, 31).convergenceDeg).toBeLessThan(0);
    expect(latLonToUtm(36.264, 3.247, 31).convergenceDeg).toBeGreaterThan(0);
  });
  test("zone-edge round trip stays within 1e-7°", () => {
    const u = latLonToUtm(36.8, 0.1, 31); // near western edge of zone 31
    const back = utmToLatLon(31, "N", u.easting, u.northing);
    expect(Math.abs(back.lat - 36.8)).toBeLessThan(1e-7);
    expect(Math.abs(back.lon - 0.1)).toBeLessThan(1e-7);
  });
});

describe("kit: leveling / volumes", () => {
  test("level book change point (FS+BS same row) chains correctly", () => {
    const r = levelBook(100, [
      { bs: 1.5, is: null, fs: null },
      { bs: 1.2, is: null, fs: 0.5 },   // change point: RL=101.0, HI=102.2
      { bs: null, is: null, fs: 2.2 },  // RL=100.0
    ], 100);
    near(r.levels[1] ?? NaN, 101, 1e-9);
    near(r.levels[2] ?? NaN, 100, 1e-9);
    near(r.riseFallCheck, 0, 1e-9); near(r.misclose, 0, 1e-9);
  });
  test("grid volume mixed cut/fill cell splits by perimeter triangles", () => {
    // One 10×10 cell, depths TL=+2 TR=0 BR=-2 BL=0 vs design.
    // Perimeter triangles (centre depth 0): depths (2,0,0),(0,-2,0),
    // (-2,0,0),(0,2,0) — two cut + two fill, each 25×2/3 → cut=fill=100/3.
    const r = gridVolume([[102, 100], [100, 98]], 10, 10, 100);
    near(r.cut, 100 / 3, 1e-9); near(r.fill, 100 / 3, 1e-9); near(r.net, 0, 1e-9);
  });
  test("grid volume planar slope = area × mean depth", () => {
    const r = gridVolume([[100, 102], [100, 102]], 10, 10, 100);
    near(r.cut, 100, 1e-9); near(r.fill, 0, 1e-9);
  });
  test("stockpile cylinder limit r=R: V=πR²h, slope 90°", () => {
    const r = stockpile(5, 5, 3);
    near(r.volume, Math.PI * 25 * 3, 1e-9);
    near(r.slopeAngleDeg, 90, 1e-9);
  });
  test("subdivide narrowing trapezoid (b<a) and invalid target", () => {
    const r = subdivideTrapezoid(60, 40, 80, 2000);
    near(60 * r.cutDistance - 0.125 * r.cutDistance ** 2, 2000, 1e-6);
    expect(r.valid).toBe(true);
    expect(subdivideTrapezoid(40, 60, 80, 99999).valid).toBe(false);
    expect(subdivideTrapezoid(40, 60, 80, -10).valid).toBe(false);
  });
});

describe("kit: angles / corrections / chainage", () => {
  test("two-face wrap: 359° vs 1° mean 0°, spread 2° not 358°", () => {
    const r = twoFace(0, 359, 180, 181);
    near(r.fl, 359); near(r.fr, 1);
    near(r.mean, 0, 1e-9);
    near(r.spreadArcsec, 7200, 1e-6);
  });
  test("tape slope correction is exact √(L²−h²)−L", () => {
    const r = tapeCorrections({
      measured: 50, tempC: 20, standardTempC: 20, alpha: 11.6e-6,
      tensionN: 50, standardTensionN: 50, areaMm2: 2.5, youngsGpa: 200,
      massPerM: 0, spanM: 30, heightDiff: 30, // 30-40-50 triangle
    });
    near(r.slope, -10, 1e-12);
    near(r.corrected, 40, 1e-12);
  });
  test("tape sag sign and magnitude (one span)", () => {
    const r = tapeCorrections({
      measured: 30, tempC: 20, standardTempC: 20, alpha: 0,
      tensionN: 50, standardTensionN: 50, areaMm2: 2.5, youngsGpa: 200,
      massPerM: 0.02, spanM: 30, heightDiff: 0,
    });
    const w = 0.02 * 9.80665;
    near(r.sag, -(w * w * 30 ** 3) / (24 * 50 * 50), 1e-12);
    expect(r.sag).toBeLessThan(0);
  });
  test("curvature exact form, zero distance", () => {
    near(curvatureRefraction(0).combined, 0, 1e-15);
    const r = curvatureRefraction(1000, 0);
    near(r.curvature, Math.sqrt(6371000 ** 2 + 1000 ** 2) - 6371000, 1e-15);
  });
  test("stadia inclined sight", () => {
    const r = stadia(1, 30);
    near(r.horizontal, 100 * 0.75, 1e-9);            // cos²30 = 3/4
    near(r.vertical, 100 * Math.sin(Math.PI / 3) / 2, 1e-9);
  });
  test("chainage negative and offset side convention", () => {
    expect(formatChainage(-10)).toBe("-0+010.00");
    expect(formatChainage(0)).toBe("0+000.00");
    const r = chainageOffset({ e: 0, n: 0 }, { e: 0, n: 1000 }, { e: 30, n: 250 });
    near(r.chainage, 250); near(r.offset, 30); // east = right of northbound
  });
  test("link traverse misclosure distribution ends on known point", () => {
    const r = linkTraverse({ e: 0, n: 0 }, { e: 100.05, n: 99.95 }, [
      { bearingDeg: 0, distance: 100 }, { bearingDeg: 90, distance: 100 },
    ]);
    near(r.adjusted[2]?.e ?? NaN, 100.05, 1e-9);
    near(r.adjusted[2]?.n ?? NaN, 99.95, 1e-9);
    near(r.misclose, Math.hypot(0.05, 0.05), 1e-9);
  });
  test("vertical curve equal grades: straight line, K infinite", () => {
    const r = verticalCurve(100, 2, 2, 100, 50);
    near(r.level, 101, 1e-12);
    expect(r.kValue).toBe(Infinity);
    expect(Number.isNaN(r.extremumLevel)).toBe(true);
  });
  test("unknown unit → NaN, not silent metres", () => {
    expect(Number.isNaN(convertUnit(1, "furlong", "m"))).toBe(true);
    near(convertUnit(1, "mi", "m"), 1609.344, 1e-12);
  });
});
