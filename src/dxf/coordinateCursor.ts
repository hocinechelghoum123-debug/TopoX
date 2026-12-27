// Coordinate Cursor: pure view-transform + formatting helpers.
//
// Coordinates are always in the drawing's own coordinate system
// (the DXF/DWG model space the engine parsed, e = X, n = Y). The
// screen position is converted through the current view (centre +
// width in drawing units) and the stage aspect, so pan/zoom/scale
// are respected and pixels are never reported as CAD coordinates.
// No geographic system (UTM or other) is assumed here.

export type CoordPrecision = 2 | 3 | 4 | 6;

export const COORD_PRECISIONS: CoordPrecision[] = [2, 3, 4, 6];

export const COORD_PRECISION_KEY = "topox-coordinate-precision-v1";

/** Touch crosshair sits this many CSS px above the finger so the
 * finger never hides the point being read; the reading is taken
 * at the crosshair, not at the fingertip. */
export const TOUCH_CURSOR_OFFSET_PX = 64;

export interface CursorView { cx: number; cy: number; w: number }
export interface StageRect { left: number; top: number; width: number; height: number }
export interface DrawingPoint { x: number; y: number }

export function isCoordPrecision(value: unknown): value is CoordPrecision {
  return value === 2 || value === 3 || value === 4 || value === 6;
}

export function loadCoordPrecision(
  storage: Pick<Storage, "getItem"> | null | undefined =
    typeof localStorage !== "undefined" ? localStorage : null,
): CoordPrecision {
  try {
    const raw = storage?.getItem(COORD_PRECISION_KEY);
    const parsed = raw === null || raw === undefined ? NaN : Number(raw);
    return isCoordPrecision(parsed) ? parsed : 3;
  } catch {
    return 3;
  }
}

export function saveCoordPrecision(
  precision: CoordPrecision,
  storage: Pick<Storage, "setItem"> | null | undefined =
    typeof localStorage !== "undefined" ? localStorage : null,
): void {
  try {
    storage?.setItem(COORD_PRECISION_KEY, String(precision));
  } catch { /* private mode / quota: the choice just won't persist */ }
}

/** Screen (client) position -> drawing coordinates via the view. */
export function screenToDrawing(
  clientX: number,
  clientY: number,
  rect: StageRect,
  view: CursorView,
): DrawingPoint {
  const aspect = rect.width / rect.height;
  return {
    x: view.cx + ((clientX - rect.left) / rect.width - 0.5) * view.w,
    y: view.cy - ((clientY - rect.top) / rect.height - 0.5) * (view.w / aspect),
  };
}

/** Drawing coordinates -> screen (client) position; exact inverse
 * of screenToDrawing, used to place the crosshair on a snapped
 * point that may differ from the raw pointer position. */
export function drawingToScreen(
  point: DrawingPoint,
  rect: StageRect,
  view: CursorView,
): { clientX: number; clientY: number } {
  const aspect = rect.width / rect.height;
  return {
    clientX: rect.left + ((point.x - view.cx) / view.w + 0.5) * rect.width,
    clientY: rect.top + (0.5 - (point.y - view.cy) / (view.w / aspect)) * rect.height,
  };
}

/** Where the crosshair is aimed for a pointer: mouse/pen read at
 * the pointer itself; touch reads TOUCH_CURSOR_OFFSET_PX above the
 * finger, clamped inside the stage so it stays reachable. */
export function cursorAimPoint(
  clientX: number,
  clientY: number,
  pointerType: string,
  rect: StageRect,
): { clientX: number; clientY: number } {
  if (pointerType !== "touch") return { clientX, clientY };
  return {
    clientX: Math.min(rect.left + rect.width - 8, Math.max(rect.left + 8, clientX)),
    clientY: Math.min(
      rect.top + rect.height - 8,
      Math.max(rect.top + 8, clientY - TOUCH_CURSOR_OFFSET_PX),
    ),
  };
}

export function formatCoordinate(value: number, precision: CoordPrecision): string {
  if (!Number.isFinite(value)) return "—";
  const text = value.toFixed(precision);
  // Avoid "-0.000" for tiny negatives that round to zero.
  return Number(text) === 0 ? (0).toFixed(precision) : text;
}

export function formatCoordinatePair(
  point: DrawingPoint,
  precision: CoordPrecision,
): string {
  return `X=${formatCoordinate(point.x, precision)}, Y=${formatCoordinate(point.y, precision)}`;
}

export interface ReadPoint extends DrawingPoint {
  snapKind?: string;
}

/** CSV of the temporary read-points list, in drawing coordinates
 * at the chosen precision. */
export function coordinateCsv(
  points: ReadPoint[],
  precision: CoordPrecision,
): string {
  const rows = points.map((p, i) => [
    `P${i + 1}`,
    formatCoordinate(p.x, precision),
    formatCoordinate(p.y, precision),
    p.snapKind ?? "",
  ].join(","));
  return ["name,X,Y,snap", ...rows].join("\n");
}
