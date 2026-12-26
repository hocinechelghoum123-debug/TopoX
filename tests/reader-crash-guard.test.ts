// iOS crash guards (2026-12-26): Safari "A problem repeatedly
// occurred" on /#/dxf after the CAD workspace deploy, opening a
// large drawing. The workspace panels must do zero work while
// closed, lists must be windowed, the canvas backing store must
// shrink for dense drawings, and pointermove state writes must be
// coalesced to animation frames.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { canvasDpr } from "../src/dxf/render";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");

describe("canvas DPR cap", () => {
  test("small drawings keep retina, dense drawings step down", () => {
    expect(canvasDpr(100, 3)).toBe(2);
    expect(canvasDpr(6000, 3)).toBe(2);
    expect(canvasDpr(6001, 3)).toBe(1.25);
    expect(canvasDpr(12000, 3)).toBe(1.25);
    expect(canvasDpr(12001, 3)).toBe(1);
    expect(canvasDpr(30000, 3)).toBe(1);
    expect(canvasDpr(30000, 1)).toBe(1);
    expect(canvasDpr(100, 0)).toBe(1);
  });
});

describe("workspace panels do no closed-panel work", () => {
  const screen = read("src/dxf/DxfScreen.tsx");
  const panels = read("src/dxf/WorkspacePanels.tsx");

  test("panel data is gated on the panel being open", () => {
    expect(screen).toContain("if (!leftPanelOpen) return { objects: [], total: 0 }");
    expect(screen).toContain("{leftPanelOpen && (");
    expect(screen).toContain("{rightPanelOpen && (");
    // The old inline per-render 30k passes are gone.
    expect(screen).not.toContain("objectTotal={shownEntities.filter");
    expect(screen).not.toContain(".slice(0, 300)\n                  .map");
  });

  test("object tree is windowed and panels are memoised, no blur", () => {
    expect(panels).toContain("props.objects.slice(0, objectShown)");
    expect(panels).toContain("useState(60)");
    expect(panels).toContain("memo(function LeftWorkspacePanel");
    expect(panels).toContain("memo(function WorkspaceStatusBar");
    expect(panels).not.toContain("ring-white/15 backdrop-blur");
    expect(screen).not.toContain("bg-[#111]/95 text-white backdrop-blur");
  });

  test("per-frame churn is coalesced or gated", () => {
    expect(screen).toContain("schedulePicking(toPlan");
    expect(screen).toContain("scheduleEntityDrag(");
    expect(screen).toContain("scheduleShapeDrag(");
    // Viewport count (30k bbox scan) only for the Details sheet.
    expect(screen).toContain("if (!drawing || !showDetails) return 0");
    // Draw stats do not re-render the screen during pan/zoom.
    expect(screen).toContain("if (showDetails || pendingBlankCheckRef.current) setDrawStats");
  });
});
