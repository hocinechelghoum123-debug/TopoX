// Golden tests for the 14 survey calculators (pure math in client/src/lib.ts).
// Expected values are hand-computed / recorded from the verified build —
// a failure here means a formula changed, not that the test is stale.
import { describe, expect, test } from "bun:test";
import {
  adjustPolygonTraverse, angleDiff, circularCurve, decimalToDMS,
  distanceBearing, dmsToDecimal, earthworkVolumes, formatDMS,
  freeStation, intersectBearingBearing, intersectDistanceDistance,
  latLonToUtm, levelHI, norm360, pointFrom, polygonArea, slope, stakeout,
  traverseBowditch, utmCentralMeridian, utmToLatLon, utmZoneForLongitude,
} from "../src/lib";

const near = (actual: number, expected: number, tol = 1e-9) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tol);

describe("1. distance & bearing", () => {
  test("3-4-5 triangle → 5.000 m, 36°52′11.63″", () => {
    const r = distanceBearing(0, 0, 3, 4);
    near(r.distance, 5);
    expect(r.distance.toFixed(3)).toBe("5.000");
    expect(formatDMS(r.bearingDeg)).toBe("36°52′11.63″");
    near(r.dE, 3); near(r.dN, 4);
  });
  test("cardinal bearings: N=0, E=90, S=180, W=270", () => {
    near(distanceBearing(0, 0, 0, 10).bearingDeg, 0);
    near(distanceBearing(0, 0, 10, 0).bearingDeg, 90);
    near(distanceBearing(0, 0, 0, -10).bearingDeg, 180);
    near(distanceBearing(0, 0, -10, 0).bearingDeg, 270);
  });
});

describe("2. point from point", () => {
  test("100 m due east / due north", () => {
    const e = pointFrom(1000, 2000, 100, 90);
    near(e.e, 1100); near(e.n, 2000);
    const n = pointFrom(1000, 2000, 100, 0);
    near(n.e, 1000); near(n.n, 2100);
  });
  test("round-trips with distanceBearing", () => {
    const p = pointFrom(512340, 4056790, 87.654, 123.456);
    const back = distanceBearing(512340, 4056790, p.e, p.n);
    near(back.distance, 87.654, 1e-9);
    near(back.bearingDeg, 123.456, 1e-9);
  });
});

describe("3. area by coordinates (shoelace)", () => {
  test("10×10 square → 100.00 m², perimeter 40 m", () => {
    const r = polygonArea([
      { e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }, { e: 0, n: 10 },
    ]);
    near(r.area, 100); expect(r.area.toFixed(2)).toBe("100.00");
    near(r.perimeter, 40);
  });
  test("orientation does not change area; triangle 6×4/2=12", () => {
    const cw = polygonArea([{ e: 0, n: 0 }, { e: 0, n: 10 }, { e: 10, n: 10 }, { e: 10, n: 0 }]);
    near(cw.area, 100);
    near(polygonArea([{ e: 0, n: 0 }, { e: 6, n: 0 }, { e: 0, n: 4 }]).area, 12);
  });
});

describe("4. slope between two levels", () => {
  test("+1 m over 20 m → 5 %, 1 : 20", () => {
    const r = slope(100, 101, 20);
    near(r.rise, 1); near(r.percent, 5);
    near(r.degrees, 2.862405226111748, 1e-12);
    expect(r.ratioText).toBe("1 : 20.00");
  });
  test("flat and downhill signs", () => {
    near(slope(50, 50, 10).percent, 0);
    near(slope(101, 100, 20).percent, -5);
  });
});

describe("5. leveling HI", () => {
  test("RL 912.350 + BS 1.425 → HI 913.775; FS readings subtract", () => {
    const r = levelHI(912.35, 1.425, [0.85, 1.775, 2.3]);
    near(r.hi, 913.775);
    near(r.levels[0] ?? NaN, 912.925);
    near(r.levels[1] ?? NaN, 912.0);
    near(r.levels[2] ?? NaN, 911.475);
  });
});

describe("6. angle conversion", () => {
  test("DMS ↔ decimal round trip, no 60″ printed", () => {
    near(dmsToDecimal(36, 52, 11.63), 36.86989722222222, 1e-12);
    const d = decimalToDMS(36.86989764584402);
    expect(d.deg).toBe(36); expect(d.min).toBe(52);
    near(d.sec, 11.63, 0.005);
    expect(formatDMS(89.9999999)).toBe("90°00′00.00″");
    near(dmsToDecimal(-1, 30, 0), -1.5);
  });
  test("norm360 / angleDiff wrap", () => {
    near(norm360(-90), 270); near(norm360(720), 0);
    near(angleDiff(10, 350), 20); near(angleDiff(350, 10), -20);
  });
});

describe("7. intersection bearing × bearing", () => {
  test("A(0,0) 45° / B(100,0) 315° → (50,50)", () => {
    const r = intersectBearingBearing({ e: 0, n: 0 }, 45, { e: 100, n: 0 }, 315);
    expect(r).not.toBeNull();
    near(r?.point.e ?? NaN, 50); near(r?.point.n ?? NaN, 50);
    near(r?.distA ?? NaN, 70.71067811865476, 1e-12);
    near(r?.distB ?? NaN, 70.71067811865476, 1e-12);
  });
  test("parallel bearings → null", () => {
    expect(intersectBearingBearing({ e: 0, n: 0 }, 45, { e: 100, n: 0 }, 45)).toBeNull();
  });
});

describe("8. intersection distance × distance", () => {
  test("50/50 on a 60 m base → (30, ±40)", () => {
    const left = intersectDistanceDistance({ e: 0, n: 0 }, 50, { e: 60, n: 0 }, 50, "left");
    near(left?.point.e ?? NaN, 30); near(left?.point.n ?? NaN, 40);
    near(left?.other.n ?? NaN, -40);
    near(left?.baseDistance ?? NaN, 60); near(left?.height ?? NaN, 40);
    const right = intersectDistanceDistance({ e: 0, n: 0 }, 50, { e: 60, n: 0 }, 50, "right");
    near(right?.point.n ?? NaN, -40);
  });
  test("circles that cannot meet → null", () => {
    expect(intersectDistanceDistance({ e: 0, n: 0 }, 10, { e: 60, n: 0 }, 10, "left")).toBeNull();
    expect(intersectDistanceDistance({ e: 0, n: 0 }, 100, { e: 60, n: 0 }, 10, "left")).toBeNull();
  });
});

describe("9. free station (station libre)", () => {
  test("station at (30,40), known A(0,0) B(60,0), exact directions → residual 0", () => {
    // True bearings from S(30,40): to A = atan2(-30,-40), to B = atan2(30,-40).
    const brgA = norm360((Math.atan2(-30, -40) * 180) / Math.PI);
    const brgB = norm360((Math.atan2(30, -40) * 180) / Math.PI);
    // Observed directions carry an arbitrary circle zero of +25°.
    const r = freeStation({ e: 0, n: 0 }, { e: 60, n: 0 }, 50, 50,
      norm360(brgA - 25), norm360(brgB - 25), "left");
    expect(r).not.toBeNull();
    near(r?.station.e ?? NaN, 30); near(r?.station.n ?? NaN, 40);
    near(r?.orientationCorrection ?? NaN, 25, 1e-9);
    near(r?.residualB ?? NaN, 0, 1e-9);
  });
  test("a 1′ direction error shows up as a 1′ residual", () => {
    const brgA = norm360((Math.atan2(-30, -40) * 180) / Math.PI);
    const brgB = norm360((Math.atan2(30, -40) * 180) / Math.PI);
    const r = freeStation({ e: 0, n: 0 }, { e: 60, n: 0 }, 50, 50,
      brgA, brgB + 1 / 60, "left");
    near((r?.residualB ?? NaN) * 3600, 60, 1e-6);
  });
});

describe("10. traverse — Bowditch legs mode", () => {
  test("perfect square closes exactly, precision infinite", () => {
    const legs = [90, 0, 270, 180].map((b) => ({ bearingDeg: b, distance: 100 }));
    const r = traverseBowditch({ e: 1000, n: 1000 }, { e: 1000, n: 1000 }, legs);
    near(r.linearMisclosure, 0, 1e-9);
    near(r.totalLength, 400);
    const last = r.adjusted[r.adjusted.length - 1];
    near(last?.e ?? NaN, 1000, 1e-9); near(last?.n ?? NaN, 1000, 1e-9);
  });
  test("misclosure is distributed by leg length and end is forced to known", () => {
    // East 100 then north 100: computed end (1100,1100), known (1100.04, 1099.97).
    const r = traverseBowditch({ e: 1000, n: 1000 }, { e: 1100.04, n: 1099.97 }, [
      { bearingDeg: 90, distance: 100 }, { bearingDeg: 0, distance: 100 },
    ]);
    near(r.misclosureE, -0.04, 1e-9); near(r.misclosureN, 0.03, 1e-9);
    near(r.linearMisclosure, 0.05, 1e-9);
    near(r.precisionDenominator, 4000, 1e-6);
    const mid = r.adjusted[1]; // halfway: half the correction applied
    near(mid?.e ?? NaN, 1100.02, 1e-9); near(mid?.n ?? NaN, 999.985, 1e-9);
    const end = r.adjusted[2];
    near(end?.e ?? NaN, 1100.04, 1e-9); near(end?.n ?? NaN, 1099.97, 1e-9);
  });
});

describe("10b. traverse adjustment — polygon (Enhanced Traverse sheet)", () => {
  const stations = (angles: number[], dists: number[]) =>
    angles.map((a, i) => ({
      name: `P${i + 1}`, observedAngleDeg: a, distanceToNext: dists[i] ?? 0,
    }));

  test("square 100 m, one angle 90°00′36″ → +36″, −9″/angle, 0.012341 m, 1:32412", () => {
    const r = adjustPolygonTraverse({ e: 1000, n: 1000 }, 90,
      stations([90 + 36 / 3600, 90, 90, 90], [100, 100, 100, 100]));
    near(r.angularMisclosureArcsec, 36, 1e-6);
    near(r.correctionPerAngleArcsec, -9, 1e-6);
    near(r.correctedAngleSumDeg, 360, 1e-9);
    expect(r.linearMisclosure.toFixed(6)).toBe("0.012341");
    expect(Math.round(r.precisionDenominator)).toBe(32412);
    near(r.adjustedClosing.e, 1000, 1e-9);
    near(r.adjustedClosing.n, 1000, 1e-9);
    near(r.sumAdjustedDN, 0, 1e-9); near(r.sumAdjustedDE, 0, 1e-9);
    near(r.totalDistance, 400);
  });

  test("rectangle 120×80, four 90° angles → exact closure and coordinates", () => {
    const r = adjustPolygonTraverse({ e: 1000, n: 1000 }, 90,
      stations([90, 90, 90, 90], [120, 80, 120, 80]));
    near(r.angularMisclosureArcsec, 0, 1e-9);
    expect(r.linearMisclosure).toBeLessThan(1e-9);
    const coords = r.rows.map((row) => [Math.round(row.e), Math.round(row.n)]);
    expect(coords).toEqual([[1000, 1000], [1120, 1000], [1120, 1080], [1000, 1080]]);
    near(r.adjustedClosing.e, 1000, 1e-9);
    near(r.adjustedClosing.n, 1000, 1e-9);
  });

  test("right-side (clockwise) mirror also closes", () => {
    const r = adjustPolygonTraverse({ e: 1000, n: 1000 }, 90,
      stations([90, 90, 90, 90], [100, 100, 100, 100]), "right");
    expect(r.linearMisclosure).toBeLessThan(1e-9);
    near(r.adjustedClosing.e, 1000, 1e-9);
    near(r.adjustedClosing.n, 1000, 1e-9);
  });
});

describe("11. setting out (implantation)", () => {
  test("backsight due north; target NE at 45° turn, 141.421 m", () => {
    const r = stakeout({ e: 0, n: 0 }, { e: 0, n: 100 },
      [{ name: "T1", e: 100, n: 100 }, { name: "T2", e: 0, n: -50 }]);
    near(r.backsightBearing, 0); near(r.backsightDistance, 100);
    near(r.rows[0]?.angleFromBacksight ?? NaN, 45);
    near(r.rows[0]?.distance ?? NaN, 141.4213562373095, 1e-12);
    near(r.rows[1]?.angleFromBacksight ?? NaN, 180);
    near(r.rows[1]?.distance ?? NaN, 50);
  });
});

describe("12. circular curve elements", () => {
  test("R=100, Δ=60° → tangent 57.735, chord 100, arc 104.720", () => {
    const r = circularCurve(100, 60);
    expect(r.tangent.toFixed(3)).toBe("57.735");
    expect(r.chord.toFixed(3)).toBe("100.000");
    expect(r.arcLength.toFixed(3)).toBe("104.720");
    near(r.external, 15.470053837925146, 1e-12);
    near(r.midOrdinate, 13.397459621556129, 1e-12);
  });
});

describe("13. earthwork volumes (average end area)", () => {
  test("two 10 m² cut sections 20 m apart → 200 m³ cut", () => {
    const r = earthworkVolumes([
      { chainage: 0, area: 10 }, { chainage: 20, area: 10 },
    ]);
    near(r.cutVolume, 200); near(r.fillVolume, 0); near(r.netVolume, 200);
  });
  test("sign change +10 → −10 over 10 m → 25 cut + 25 fill", () => {
    const r = earthworkVolumes([
      { chainage: 0, area: 10 }, { chainage: 10, area: -10 },
    ]);
    near(r.cutVolume, 25); near(r.fillVolume, 25); near(r.netVolume, 0);
  });
  test("pure fill and multi-segment sums", () => {
    const r = earthworkVolumes([
      { chainage: 0, area: -8 }, { chainage: 10, area: -12 },
      { chainage: 30, area: -12 },
    ]);
    near(r.fillVolume, 100 + 240); near(r.cutVolume, 0);
    expect(r.segments).toHaveLength(2);
  });
});

describe("14. UTM ↔ lat/lon (WGS84)", () => {
  test("Médéa (36.264, 2.753) → 31N E=477812.890 N=4013258.847", () => {
    expect(utmZoneForLongitude(2.753)).toBe(31);
    near(utmCentralMeridian(31), 3);
    const u = latLonToUtm(36.264, 2.753, 31);
    expect(u.zone).toBe(31); expect(u.hemisphere).toBe("N");
    expect(u.easting.toFixed(3)).toBe("477812.890");
    expect(u.northing.toFixed(3)).toBe("4013258.847");
  });
  test("round trip returns within 1e-7 degrees", () => {
    const u = latLonToUtm(36.264, 2.753, 31);
    const back = utmToLatLon(31, "N", u.easting, u.northing);
    expect(Math.abs(back.lat - 36.264)).toBeLessThan(1e-7);
    expect(Math.abs(back.lon - 2.753)).toBeLessThan(1e-7);
  });
  test("southern hemisphere northing offset round-trips", () => {
    const u = latLonToUtm(-33.86, 151.21, 56);
    expect(u.hemisphere).toBe("S");
    const back = utmToLatLon(56, "S", u.easting, u.northing);
    expect(Math.abs(back.lat + 33.86)).toBeLessThan(1e-7);
    expect(Math.abs(back.lon - 151.21)).toBeLessThan(1e-7);
  });
});
