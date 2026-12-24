export type CalcType =
  | "distance-bearing" | "point-from" | "area" | "slope" | "level-hi" | "angle"
  | "intersect-bb" | "intersect-dd" | "free-station" | "traverse"
  | "stakeout" | "curve" | "earthwork" | "utm"
  // Extended Surveyor's Kit (kit/ExtraCalcs.tsx)
  | "level-book" | "two-peg" | "grid-leveling" | "profile-grade"
  | "link-traverse" | "two-face" | "building-height" | "vertical-curve"
  | "subdivide" | "contours" | "stockpile" | "units-scale"
  | "tape-corrections" | "curvature-refraction" | "stadia" | "compass"
  | "pipe-invert" | "road-section" | "chainage";

export type BarFn = (
  valid: boolean,
  payload: () => { type: string; title: string; inputs: Record<string, string | number | undefined>; results: Record<string, string | number | undefined> },
) => React.ReactNode;
