import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Animata ripple (landing only)", () => {
  test("MIT attribution kept with the component", () => {
    expect(read("src/animata/LICENSE-animata.txt")).toContain("MIT License");
    expect(read("src/animata/RippleCta.tsx")).toContain("animata.design");
  });
  test("no heavy dependency added", () => {
    const pkg = JSON.parse(read("package.json"));
    const deps = Object.keys(pkg.dependencies);
    expect(deps).not.toContain("motion");
    expect(deps).not.toContain("framer-motion");
    expect(deps).not.toContain("clsx");
    expect(read("src/animata/RippleCta.tsx")).not.toMatch(/from "(motion|framer-motion|clsx)"/);
  });
  test("used on landing, never in CAD workspace", () => {
    expect(read("src/landing/Landing.tsx")).toContain("RippleCta");
    expect(read("src/dxf/DxfScreen.tsx")).not.toContain("animata");
    expect(read("src/home/Home.tsx")).not.toContain("animata");
  });
  test("reduced motion respected", () => {
    expect(read("src/animata/RippleCta.tsx")).toContain("prefers-reduced-motion");
    expect(read("src/animata/ripple-cta.css")).toContain("prefers-reduced-motion");
  });
});
