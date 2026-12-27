import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const screen = readFileSync(new URL("../src/dxf/DxfScreen.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const plan = readFileSync(new URL("../src/field/PlanFiles.tsx", import.meta.url), "utf8");

describe("professional CAD workspace redesign", () => {
  test("empty, loading and drawing states are explicit", () => {
    expect(screen).toContain('data-cad-state={busy ? "loading" : drawing ? "drawing" : "empty"}');
    expect(screen).toContain("Empty CAD workspace");
    expect(screen).toContain("CAD workspace ready");
    expect(screen).toContain('role="alertdialog"');
  });

  test("floating + opens a real DWG/DXF/PDF import menu, RTL-aware", () => {
    expect(screen).toContain("fixed end-4 z-40");
    expect(screen).toContain('L("استيراد DWG", "Importer DWG", "Import DWG")');
    expect(screen).toContain('L("استيراد DXF", "Importer DXF", "Import DXF")');
    expect(screen).toContain('L("استيراد PDF", "Importer PDF", "Import PDF")');
    expect(screen).toContain('accept=".dwg,*/*"');
    expect(screen).toContain('accept=".dxf,*/*"');
    expect(screen).toContain('accept=".pdf,application/pdf,*/*"');
    expect(screen).toContain("dwgInputRef.current?.click()");
    expect(screen).toContain("pdfInputRef.current?.click()");
  });

  test("PDF picked in DWG workspace opens in the plan viewer, in memory only", () => {
    expect(screen).toContain("onImportPdf(file)");
    expect(app).toContain("setPendingPlanFile(file)");
    expect(app).toContain("initialFile={pendingPlanFile}");
    expect(plan).toContain("void openLocalFile(initialFile)");
  });

  test("organized toolbar: select pan zoom fit measure layers properties undo redo", () => {
    expect(screen).toContain('"CAD toolbar"');
    for (const id of ["select", "pan", "zoom", "fit", "measure", "layers", "properties"]) {
      expect(screen).toContain(`id: "${id}"`);
    }
    expect(screen).toContain('navMode !== "select"');
    expect(screen).toContain('navMode === "zoom"');
    expect(screen).toContain("Add another file");
  });

  test("entry has no recent/favorites/drawings section; CAD stage fills the space", () => {
    expect(screen).not.toContain("homeTab");
    expect(screen).not.toContain('role="tablist"');
    expect(screen).not.toContain('L("حديثة", "Récents", "Recent")');
    expect(screen).not.toContain('L("المفضلة", "Favoris", "Favorites")');
    expect(screen).not.toContain('L("المخططات", "Plans", "Drawings")');
    expect(screen).not.toContain("loadFavorites");
    expect(screen).not.toContain("saveFavorites");
    expect(screen).toContain(
      'className="pointer-events-none flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center text-white"',
    );
    expect(screen).toContain('"relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto');
    // Stored files/data and reopen plumbing are untouched: only the
    // entry section UI was removed.
    expect(screen).toContain("loadRecent");
    expect(screen).toContain("saveRecent");
    expect(screen).toContain("recentBlobKey");
    expect(screen).toContain("const reopenRecent = async");
  });

  test("dark grid workspace with axes, grid on by default", () => {
    expect(screen).toContain("useState(true);\n  const [importMenuOpen");
    expect(screen).toContain('darkCanvas ? "#050807"');
    expect(screen).toContain(">Y</text>");
    expect(screen).toContain(">X</text>");
  });
});
