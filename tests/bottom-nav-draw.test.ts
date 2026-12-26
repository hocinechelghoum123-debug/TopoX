// Hocine's request (2026-12-26): remove «رسم» (quick sketch)
// completely — no bottom-nav tab, no quick action, no sketch screen.
// The DWG tab remains the single entry to the CAD workspace, and
// stored sketch data is preserved in the store/backup (not deleted).
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { routeFromHash } from "../src/shared/route";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");

describe("«رسم» quick sketch removed", () => {
  test("no رسم tab, DWG tab remains", () => {
    const app = read("src/App.tsx");
    expect(app).not.toContain('item("sketch"');
    expect(app).not.toContain('sketch: "رسم"');
    expect(app).toContain(
      '{item("dxf", t("قراءة DXF / DWG"), <Layers size={22} aria-hidden />, { kind: "dxf" })}',
    );
  });

  test("sketch screen, routes and entry points are gone", () => {
    expect(existsSync(new URL("src/Sketch.tsx", root))).toBe(false);
    const home = read("src/home/Home.tsx");
    expect(home).not.toContain("رسم سريع");
    expect(home).not.toContain('kind: "sketch"');
    expect(read("src/search/Search.tsx")).not.toContain("الكروكيات");
    expect(read("src/api.ts")).not.toContain("saveSketch");
    expect(read("src/api.ts")).not.toContain("deleteSketch");
  });

  test("old sketch hashes fall back home, stored data preserved", () => {
    expect(routeFromHash("#/sketch/new")).toEqual({ kind: "home" });
    expect(routeFromHash("#/sketch/9")).toEqual({ kind: "home" });
    expect(routeFromHash("#/sketches")).toEqual({ kind: "home" });
    // Collection stays in store + backup import so existing user
    // sketches are never deleted by the feature removal.
    expect(read("src/local/store.ts")).toContain("sketches: SketchRow[]");
    expect(read("src/api.ts")).toContain('db.sketches = rows("sketches")');
    expect(read("src/prefs.ts")).toContain("sketches: state.sketches");
  });
});
