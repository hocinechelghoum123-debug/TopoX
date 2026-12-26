import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const screen = readFileSync(new URL("../src/dxf/DxfScreen.tsx", import.meta.url), "utf8");

describe("DWG reader floating add-file button", () => {
  test("entry screen shows a prominent floating button wired to the CAD picker", () => {
    expect(screen).toContain("{!drawing && !busy && (");
    expect(screen).toContain('htmlFor="topox-cad-file"');
    expect(screen).toContain("fixed end-4 z-40");
    expect(screen).toContain("safe-area-inset-bottom) + 20px");
    expect(screen).toContain('L("إضافة ملف", "Ajouter un fichier", "Add file")');
    expect(screen).toContain("DWG · DXF");
  });

  test("picker remains the existing memory-safe DWG/DXF input", () => {
    expect(screen).toContain('accept=".dwg,.dxf,*/*"');
    expect(screen).toContain("onPick(file)");
  });
});
