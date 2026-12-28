import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { filterSortPoints } from "../src/reui/PointsTable";
import type { SurveyPoint } from "../src/lib";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const pt = (id: number, name: string, e: number, n: number, z: number | null, code = ""): SurveyPoint =>
  ({ id, projectId: 1, name, e, n, z, code: code || null, layer: null, source: null, accuracy: null });

describe("ReUI points table (c-table-4 adapted)", () => {
  test("MIT attribution kept with the component", () => {
    expect(read("src/reui/LICENSE-reui.txt")).toContain("MIT License");
    expect(read("src/reui/LICENSE-reui.txt")).toContain("Keenthemes");
    expect(read("src/reui/PointsTable.tsx")).toContain("keenthemes/reui");
    expect(read("src/reui/PointsTable.tsx")).toContain("c-table-4");
  });
  test("no heavy dependency added", () => {
    const pkg = JSON.parse(read("package.json"));
    const deps = Object.keys(pkg.dependencies);
    for (const heavy of ["@tanstack/react-table", "@radix-ui/react-dropdown-menu", "cn", "clsx", "tailwind-merge"])
      expect(deps).not.toContain(heavy);
    expect(read("src/reui/PointsTable.tsx")).not.toMatch(/from "(@radix|@tanstack\/react-table|cn|clsx)/);
  });
  test("integrated in project points, never in CAD workspace", () => {
    expect(read("src/projects/Projects.tsx")).toContain("PointsTable");
    expect(read("src/dxf/DxfScreen.tsx")).not.toContain("reui");
  });
  test("search filters name/code/description, sort is numeric-aware", () => {
    const rows = [pt(1, "P10", 30, 3, 9, "BM"), pt(2, "P2", 10, 2, null), pt(3, "A1", 20, 1, 7, "TP")];
    expect(filterSortPoints(rows, "", { key: "name", dir: 1 }).map((p) => p.name))
      .toEqual(["A1", "P2", "P10"]);
    expect(filterSortPoints(rows, "bm", { key: "name", dir: 1 }).map((p) => p.name)).toEqual(["P10"]);
    expect(filterSortPoints(rows, "", { key: "e", dir: -1 }).map((p) => p.e)).toEqual([30, 20, 10]);
    expect(filterSortPoints(rows, "", { key: "z", dir: 1 }).map((p) => p.name))
      .toEqual(["P2", "A1", "P10"]); // missing Z sorts first ascending
    expect(rows.map((p) => p.name)).toEqual(["P10", "P2", "A1"]); // input untouched
  });
});
