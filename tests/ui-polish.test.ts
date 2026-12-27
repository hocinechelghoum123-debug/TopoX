import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("UI polish guards", () => {
  test("identity tokens exist for light, night and sun", () => {
    const css = read("src/theme.css");
    for (const token of ["--tint-green", "--tint-yellow", "--nav-active", "--accent: #f5c400"]) {
      expect(css).toContain(token);
    }
    expect(css).not.toContain("sketch-menu-pop");
  });

  test("home has no statistics strip and uses theme tints", () => {
    const home = read("src/home/Home.tsx");
    expect(home).not.toContain("نظرة سريعة");
    expect(home).not.toContain("dark:bg-");
    expect(home).toContain("var(--tint-yellow)");
  });

  test("bottom nav stays five tabs with yellow active indicator", () => {
    const app = read("src/App.tsx");
    for (const key of ['"home"', '"library"', '"dxf"', '"reports"', '"search"']) {
      expect(app).toContain(`item(${key}`);
    }
    expect(app).toContain("bg-[var(--accent)]");
    expect(app).toContain("var(--nav-active)");
  });

  test("reader entry is a clean dark CAD stage with no file tab bar", () => {
    const dxf = read("src/dxf/DxfScreen.tsx");
    // Recent/Favorites/Drawings entry section removed at Hocine's
    // request; the floating add-file button is the entry action.
    expect(dxf).not.toContain('role="tablist"');
    expect(dxf).not.toContain('className="flex bg-[#111] text-white"');
    expect(dxf).toContain("var(--warning-bg)");
    expect(dxf).toContain('bg-[#050807]');
    expect(dxf).toContain('L("إضافة ملف", "Ajouter un fichier", "Add file")');
  });
});
