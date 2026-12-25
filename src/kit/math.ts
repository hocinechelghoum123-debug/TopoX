// Pure survey math for the extended Surveyor's Kit calculators.
// Every function is golden-tested in tests/kit.test.ts.

export interface LevelRow { bs: number | null; is: number | null; fs: number | null; }
export interface LevelBookResult {
  levels: number[]; his: (number | null)[];
  sumBs: number; sumFs: number; riseFallCheck: number; misclose: number;
}
/** Rise-and-fall / HI level book. First row needs BS, last needs FS. */
export function levelBook(startRL: number, rows: LevelRow[], endRL?: number): LevelBookResult {
  const levels: number[] = []; const his: (number | null)[] = [];
  let hi: number | null = null; let rl = startRL; let sumBs = 0; let sumFs = 0;
  rows.forEach((row, i) => {
    if (i === 0) { levels.push(startRL); }
    else if (row.fs !== null && hi !== null) { rl = hi - row.fs; levels.push(rl); sumFs += row.fs; }
    else if (row.is !== null && hi !== null) { levels.push(hi - row.is); }
    else levels.push(rl);
    if (row.bs !== null) { const base = i === 0 ? startRL : (levels[i] ?? rl); hi = base + row.bs; sumBs += row.bs; }
    his.push(hi);
  });
  const last = levels[levels.length - 1] ?? startRL;
  return { levels, his, sumBs, sumFs, riseFallCheck: sumBs - sumFs - (last - startRL),
    misclose: endRL !== undefined ? last - endRL : 0 };
}

/** Two-peg test: readings near A / midway; returns collimation error per metre. */
export function twoPeg(aNearA: number, bNearA: number, aMid: number, bMid: number, distance: number) {
  const trueDiff = aMid - bMid;           // midway: error cancels
  const apparentDiff = aNearA - bNearA;   // near A: B reading carries ~full error
  const errorAtB = apparentDiff - trueDiff;
  return { trueDiff, apparentDiff, errorAtB, errorPerM: distance > 0 ? errorAtB / distance : NaN,
    correctedB: bNearA + errorAtB };
}

/** Grid leveling volume vs a design level: average-end / prismoidal cell sum. */
export function gridVolume(levels: number[][], spacingX: number, spacingY: number, design: number) {
  let cut = 0; let fill = 0;
  for (let r = 0; r < levels.length - 1; r++) {
    for (let c = 0; c < (levels[r]?.length ?? 0) - 1; c++) {
      // Perimeter order TL → TR → BR → BL (row-major order would pair
      // diagonal corners and corrupt the cut/fill split on mixed cells).
      const corners = [levels[r]?.[c], levels[r]?.[c + 1], levels[r + 1]?.[c + 1], levels[r + 1]?.[c]]
        .map((z) => (z ?? design) - design);
      const cellArea = spacingX * spacingY;
      // Split cell into 4 triangles from centre (mean depth) — stable for mixed sign.
      const centre = corners.reduce((a, b) => a + b, 0) / 4;
      for (let i = 0; i < 4; i++) {
        const tri = [corners[i] ?? 0, corners[(i + 1) % 4] ?? 0, centre];
        const avg = tri.reduce((a, b) => a + b, 0) / 3;
        const vol = (cellArea / 4) * avg;
        if (vol > 0) cut += vol; else fill += -vol;
      }
    }
  }
  return { cut, fill, net: cut - fill };
}

/** Profile + grade line: design level at each chainage, cut/fill depth. */
export function profileGrade(points: { chainage: number; ground: number }[],
  startChainage: number, startLevel: number, gradePercent: number) {
  return points.map((p) => {
    const design = startLevel + ((p.chainage - startChainage) * gradePercent) / 100;
    return { chainage: p.chainage, ground: p.ground, design, depth: p.ground - design };
  });
}

export interface LinkLeg { bearingDeg: number; distance: number; }
/** Link traverse between two known points, Bowditch distribution. */
export function linkTraverse(start: { e: number; n: number }, end: { e: number; n: number }, legs: LinkLeg[]) {
  const total = legs.reduce((a, l) => a + l.distance, 0);
  let e = start.e; let n = start.n; const raw: { e: number; n: number }[] = [{ e, n }];
  for (const leg of legs) {
    const r = (leg.bearingDeg * Math.PI) / 180;
    e += leg.distance * Math.sin(r); n += leg.distance * Math.cos(r);
    raw.push({ e, n });
  }
  const misE = e - end.e; const misN = n - end.n;
  const misclose = Math.hypot(misE, misN);
  let run = 0; const adjusted = raw.map((p, i) => {
    if (i > 0) run += legs[i - 1]?.distance ?? 0;
    const k = total > 0 ? run / total : 0;
    return { e: p.e - misE * k, n: p.n - misN * k };
  });
  return { adjusted, misE, misN, misclose, total, precision: misclose > 0 ? total / misclose : Infinity };
}

/** Two-face (FL/FR) horizontal angle mean; faces in decimal degrees. */
export function twoFace(flA: number, flB: number, frA: number, frB: number) {
  const norm = (d: number) => ((d % 360) + 360) % 360;
  const fl = norm(flB - flA); const fr = norm(frB - frA);
  let mean = (fl + fr) / 2;
  if (Math.abs(fl - fr) > 180) mean = norm(mean + 180);
  // Circular spread: 359° vs 1° differ by 2°, not 358°.
  const spread = Math.min(Math.abs(fl - fr), 360 - Math.abs(fl - fr));
  return { fl, fr, mean: norm(mean), spreadArcsec: spread * 3600 };
}

/** Building height from vertical angles (deg, +up) at known distance. */
export function buildingHeight(distance: number, angleTopDeg: number, angleBaseDeg: number, instrumentHeight: number) {
  const top = distance * Math.tan((angleTopDeg * Math.PI) / 180);
  const base = distance * Math.tan((angleBaseDeg * Math.PI) / 180);
  return { height: top - base, topAboveInstrument: top, topLevelAboveGround: instrumentHeight + top };
}

/** Parabolic vertical curve: level at offset x from BVC. grades in %. */
export function verticalCurve(length: number, gradeIn: number, gradeOut: number,
  bvcLevel: number, x: number) {
  const g1 = gradeIn / 100; const g2 = gradeOut / 100;
  const levelAt = (xx: number) => bvcLevel + g1 * xx + ((g2 - g1) * xx * xx) / (2 * length);
  const xExtremum = g2 !== g1 ? (-g1 * length) / (g2 - g1) : NaN;
  return { level: levelAt(x), evcLevel: levelAt(length),
    extremumX: xExtremum, extremumLevel: Number.isFinite(xExtremum) && xExtremum >= 0 && xExtremum <= length
      ? levelAt(xExtremum) : NaN, kValue: Math.abs(gradeOut - gradeIn) > 0 ? length / Math.abs(gradeOut - gradeIn) : Infinity };
}

/** Split a trapezoid parcel by a line parallel to the two parallel sides
 *  (front width a, back width b, depth d) to cut off target area from front. */
export function subdivideTrapezoid(a: number, b: number, depth: number, targetArea: number) {
  const totalArea = ((a + b) / 2) * depth;
  // width at distance x: w(x)=a+(b-a)x/depth ; area(x)=a x+(b-a)x²/(2 depth)
  const k = (b - a) / (2 * depth);
  let x: number;
  if (Math.abs(k) < 1e-12) x = targetArea / a;
  else x = (-a + Math.sqrt(a * a + 4 * k * targetArea)) / (2 * k);
  const widthAtCut = a + ((b - a) * x) / depth;
  return { totalArea, cutDistance: x, widthAtCut, remainingArea: totalArea - targetArea,
    valid: a > 0 && b >= 0 && depth > 0 && targetArea >= 0
      && x >= 0 && x <= depth && targetArea <= totalArea };
}

/** Contour crossing between two points: fraction + interpolated position. */
export function contourCrossing(p1: { e: number; n: number; z: number },
  p2: { e: number; n: number; z: number }, contour: number) {
  const dz = p2.z - p1.z;
  const f = dz !== 0 ? (contour - p1.z) / dz : NaN;
  return { fraction: f, e: p1.e + (p2.e - p1.e) * f, n: p1.n + (p2.n - p1.n) * f,
    crosses: f >= 0 && f <= 1 };
}

/** Stockpile as frustum of a cone (base radius R, top radius r, height h). */
export function stockpile(R: number, r: number, h: number) {
  const volume = (Math.PI * h * (R * R + R * r + r * r)) / 3;
  const slopeLength = Math.hypot(h, R - r);
  return { volume, slopeLength, slopeAngleDeg: (Math.atan2(h, R - r) * 180) / Math.PI,
    baseArea: Math.PI * R * R };
}

export const LENGTH_FACTORS: Record<string, number> = {
  m: 1, cm: 0.01, mm: 0.001, km: 1000, ft: 0.3048, in: 0.0254, yd: 0.9144, mi: 1609.344,
};
export function convertUnit(value: number, from: string, to: string) {
  const f = LENGTH_FACTORS[from]; const t = LENGTH_FACTORS[to];
  return f === undefined || t === undefined ? NaN : (value * f) / t;
}
/** Drawing scale: ground distance from paper distance at 1:scale. */
export function scaleDistance(paperMm: number, scaleDenominator: number) {
  return (paperMm * scaleDenominator) / 1000;
}

/** Tape corrections: temperature, tension, sag, slope. alpha per °C. */
export function tapeCorrections(o: {
  measured: number; tempC: number; standardTempC: number; alpha: number;
  tensionN: number; standardTensionN: number; areaMm2: number; youngsGpa: number;
  massPerM: number; spanM: number; heightDiff: number;
}) {
  const temp = o.alpha * (o.tempC - o.standardTempC) * o.measured;
  const tension = ((o.tensionN - o.standardTensionN) * o.measured) /
    (o.areaMm2 * 1e-6 * o.youngsGpa * 1e9);
  const w = o.massPerM * 9.80665;
  const sag = o.spanM > 0 && o.tensionN > 0
    ? -((w * w * o.spanM ** 3) / (24 * o.tensionN * o.tensionN)) * (o.measured / o.spanM) : 0;
  // Exact slope reduction √(L²−h²)−L (not the −h²/2L approximation);
  // undefined when |h| > L.
  const slopeCorr = o.measured > 0 && Math.abs(o.heightDiff) <= o.measured
    ? Math.sqrt(o.measured * o.measured - o.heightDiff * o.heightDiff) - o.measured
    : NaN;
  const total = temp + tension + sag + slopeCorr;
  return { temp, tension, sag, slope: slopeCorr, total, corrected: o.measured + total };
}

/** Curvature & refraction correction (m) for distance km; k=0.13 typical. */
export function curvatureRefraction(distanceM: number, k = 0.13) {
  const R = 6371000;
  // Exact earth-curvature drop √(R²+D²)−R (series D²/2R is its approximation).
  const curvature = Math.sqrt(R * R + distanceM * distanceM) - R;
  const refraction = k * curvature;
  return { curvature, refraction, combined: curvature - refraction };
}

/** Stadia tacheometry: K=100, C≈0; vertical angle deg. */
export function stadia(intercept: number, verticalAngleDeg: number, k = 100, c = 0) {
  const v = (verticalAngleDeg * Math.PI) / 180;
  const horizontal = k * intercept * Math.cos(v) ** 2 + c * Math.cos(v);
  const vertical = (k * intercept * Math.sin(2 * v)) / 2 + c * Math.sin(v);
  return { horizontal, vertical, slopeDistance: k * intercept * Math.cos(v) + c };
}

/** Magnetic → true bearing with declination (east positive). */
export function compassBearing(magneticDeg: number, declinationDeg: number) {
  const norm = (d: number) => ((d % 360) + 360) % 360;
  const trueBearing = norm(magneticDeg + declinationDeg);
  const points = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return { trueBearing, backBearing: norm(trueBearing + 180),
    cardinal: points[Math.round(trueBearing / 22.5) % 16] ?? "N" };
}

/** Pipe invert levels along a run at a gradient (1 in X or %). */
export function pipeInvert(startInvert: number, length: number, gradientPercent: number,
  groundStart: number, groundEnd: number, diameterMm: number) {
  const fall = (length * gradientPercent) / 100;
  const endInvert = startInvert - fall;
  return { fall, endInvert, coverStart: groundStart - (startInvert + diameterMm / 1000),
    coverEnd: groundEnd - (endInvert + diameterMm / 1000),
    depthStart: groundStart - startInvert, depthEnd: groundEnd - endInvert };
}

/** Road cross-section: formation width, side slopes 1:s, centre depth. */
export function roadSection(formationWidth: number, depth: number, sideSlope: number) {
  const topWidth = formationWidth + 2 * sideSlope * Math.abs(depth);
  const area = ((formationWidth + topWidth) / 2) * Math.abs(depth);
  return { topWidth, area, volumePer100m: area * 100 };
}

/** Chainage & offset of a point from a straight alignment A→B. */
export function chainageOffset(a: { e: number; n: number }, b: { e: number; n: number },
  p: { e: number; n: number }) {
  const de = b.e - a.e; const dn = b.n - a.n;
  const len = Math.hypot(de, dn);
  const ux = de / len; const un = dn / len;
  const chainage = (p.e - a.e) * ux + (p.n - a.n) * un;
  const offset = (p.e - a.e) * un - (p.n - a.n) * ux; // + = right of A→B
  return { chainage, offset, footE: a.e + ux * chainage, footN: a.n + un * chainage, alignmentLength: len };
}

export function formatChainage(m: number): string {
  if (!Number.isFinite(m)) return "—";
  const sign = m < 0 ? "-" : "";
  const abs = Math.abs(m);
  const km = Math.floor(abs / 1000); const rest = abs - km * 1000;
  return `${sign}${km}+${rest.toFixed(2).padStart(6, "0")}`;
}
