import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  COORD_PRECISION_KEY, TOUCH_CURSOR_OFFSET_PX, coordinateCsv,
  cursorAimPoint, drawingToScreen, formatCoordinate,
  formatCoordinatePair, isCoordPrecision, loadCoordPrecision,
  saveCoordPrecision, screenToDrawing,
} from "../src/dxf/coordinateCursor";

const rect = { left: 100, top: 50, width: 400, height: 800 };

describe("Coordinate Cursor view transform", () => {
  test("stage centre reads the view centre, corners scale by view width", () => {
    const view = { cx: 512330, cy: 4056780, w: 200 };
    const centre = screenToDrawing(300, 450, rect, view);
    expect(centre.x).toBeCloseTo(512330, 9);
    expect(centre.y).toBeCloseTo(4056780, 9);
    // Left edge = centre - w/2; top edge = centre + (w/aspect)/2,
    // aspect = 0.5 so the vertical span is 400 drawing units.
    const corner = screenToDrawing(100, 50, rect, view);
    expect(corner.x).toBeCloseTo(512230, 9);
    expect(corner.y).toBeCloseTo(4056980, 9);
  });

  test("zooming in (smaller view width) keeps the same drawing point", () => {
    const wide = { cx: 1000, cy: 2000, w: 400 };
    const zoomed = { cx: 1000, cy: 2000, w: 40 };
    // Same relative position, 10x zoom: offsets shrink 10x.
    const a = screenToDrawing(400, 250, rect, wide);
    const b = screenToDrawing(400, 250, rect, zoomed);
    expect(a.x - 1000).toBeCloseTo(10 * (b.x - 1000), 9);
    expect(a.y - 2000).toBeCloseTo(10 * (b.y - 2000), 9);
  });

  test("drawingToScreen is the exact inverse (snapped crosshair)", () => {
    const view = { cx: -35.5, cy: 128.25, w: 87.5 };
    const point = { x: -12.345, y: 160.001 };
    const screen = drawingToScreen(point, rect, view);
    const back = screenToDrawing(screen.clientX, screen.clientY, rect, view);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  });

  test("local drawing coordinates are read as-is, no UTM assumed", () => {
    const view = { cx: 50, cy: 50, w: 100 };
    const p = screenToDrawing(300, 450, rect, view);
    expect(p).toEqual({ x: 50, y: 50 });
  });
});

describe("Coordinate Cursor touch aiming", () => {
  test("touch crosshair sits above the finger, mouse/pen at pointer", () => {
    const touch = cursorAimPoint(300, 450, "touch", rect);
    expect(touch.clientX).toBe(300);
    expect(touch.clientY).toBe(450 - TOUCH_CURSOR_OFFSET_PX);
    expect(cursorAimPoint(300, 450, "mouse", rect))
      .toEqual({ clientX: 300, clientY: 450 });
    expect(cursorAimPoint(300, 450, "pen", rect))
      .toEqual({ clientX: 300, clientY: 450 });
  });

  test("touch aim clamps inside the stage near the top edge", () => {
    const aim = cursorAimPoint(300, 60, "touch", rect);
    expect(aim.clientY).toBe(rect.top + 8);
  });
});

describe("Coordinate Cursor precision", () => {
  test("formats 2/3/4/6 decimals and normalises negative zero", () => {
    expect(formatCoordinate(512330.1234567, 2)).toBe("512330.12");
    expect(formatCoordinate(512330.1234567, 3)).toBe("512330.123");
    expect(formatCoordinate(512330.1234567, 4)).toBe("512330.1235");
    expect(formatCoordinate(512330.1234567, 6)).toBe("512330.123457");
    expect(formatCoordinate(-0.00001, 3)).toBe("0.000");
    expect(formatCoordinatePair({ x: 1.5, y: -2.25 }, 2))
      .toBe("X=1.50, Y=-2.25");
  });

  test("precision persists and invalid stored values fall back", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    expect(loadCoordPrecision(storage)).toBe(3);
    saveCoordPrecision(6, storage);
    expect(store.get(COORD_PRECISION_KEY)).toBe("6");
    expect(loadCoordPrecision(storage)).toBe(6);
    store.set(COORD_PRECISION_KEY, "5");
    expect(loadCoordPrecision(storage)).toBe(3);
    expect(isCoordPrecision(4)).toBe(true);
    expect(isCoordPrecision(5)).toBe(false);
  });
});

describe("Coordinate Cursor CSV export", () => {
  test("exports named X/Y rows at the chosen precision with snap", () => {
    const csv = coordinateCsv([
      { x: 512330.1234, y: 4056780.9876, snapKind: "END" },
      { x: 10, y: -3.5 },
    ], 3);
    expect(csv).toBe(
      "name,X,Y,snap\n"
      + "P1,512330.123,4056780.988,END\n"
      + "P2,10.000,-3.500,",
    );
    expect(coordinateCsv([], 2)).toBe("name,X,Y,snap");
  });
});

describe("Coordinate Cursor wiring guards", () => {
  const screen = readFileSync(
    new URL("../src/dxf/DxfScreen.tsx", import.meta.url), "utf8",
  );

  test("live readout paints via refs/rAF, not React state per move", () => {
    expect(screen).toContain("paintCoordinateCursor");
    expect(screen).toContain("coordXRef.current.textContent");
    expect(screen).toContain("crosshairRef");
    expect(screen).toContain("scheduleCoordinateCursor");
    // Mouse hover tracked even with no button down.
    expect(screen).toContain('e.pointerType === "mouse"');
  });

  test("cursor tool snaps, captures on release, pinch still zooms", () => {
    expect(screen).toContain("coordCursorActive || measureMode");
    expect(screen).toContain("computeCoordinateCursor(");
    expect(screen).toContain("setReadPoint({");
    expect(screen).toContain("hideCoordinateCursor();");
    expect(screen).toContain("exportReadPointsCsv");
    expect(screen).toContain("COORD_PRECISIONS.map");
  });
});
