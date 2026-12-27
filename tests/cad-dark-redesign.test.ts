import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");
describe("professional CAD dark redesign", () => {
  test("dark engineering default, day and sun preserved", () => {
    expect(css).toContain("Professional CAD Dark");
    expect(css).toContain("--bg: #06120c");
    expect(css).toContain(':root[data-theme="day"]');
    expect(css).toContain(':root[data-theme="sun"]');
    expect(css).toContain("--accent: #ffd21f");
  });
});
