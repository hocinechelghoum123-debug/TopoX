// Motion/UI-library pass (2026-12-31): original FlowNumber digit-roll,
// Bézier easing tokens, stagger/reveal/glass-lite — zero new deps.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DURATION_MS, EASING, digitDelayMs, tokenizeFlowValue } from "../src/motion/flow";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("FlowNumber tokenizing", () => {
  test("plain integer becomes digit columns anchored from the right", () => {
    const tokens = tokenizeFlowValue("33");
    expect(tokens).toEqual([
      { kind: "digit", digit: 3, key: "d1" },
      { kind: "digit", digit: 3, key: "d0" },
    ]);
  });

  test("grouped/decimal/negative values keep static characters", () => {
    const tokens = tokenizeFlowValue("-1 500,25");
    expect(tokens.filter((t) => t.kind === "digit")).toHaveLength(6);
    expect(tokens[0]).toEqual({ kind: "char", char: "-", key: "c0--" });
    // Space becomes NBSP so the roll never collapses the grouping.
    expect(tokens.some((t) => t.kind === "char" && t.char === "\u00A0")).toBe(true);
    expect(tokens.some((t) => t.kind === "char" && t.char === ",")).toBe(true);
  });

  test("gaining a digit keeps existing column keys (9 -> 10)", () => {
    expect(tokenizeFlowValue("9")[0]?.key).toBe("d0");
    expect(tokenizeFlowValue("10").map((t) => t.key)).toEqual(["d1", "d0"]);
  });

  test("stagger is capped and units move first", () => {
    const tokens = tokenizeFlowValue("123456789");
    expect(digitDelayMs(tokens[tokens.length - 1]!)).toBe(0);
    expect(Math.max(...tokens.map(digitDelayMs))).toBeLessThanOrEqual(140);
  });
});

describe("easing tokens stay in sync (flow.ts <-> theme.css)", () => {
  const css = read("src/theme.css");
  test("every curve exists as a CSS custom property", () => {
    expect(css).toContain(`--ease-out-expo: ${EASING.outExpo};`);
    expect(css).toContain(`--ease-premium: ${EASING.premium};`);
    expect(css).toContain(`--ease-in-out: ${EASING.inOut};`);
    expect(css).toContain(`--ease-pop: ${EASING.pop};`);
    expect(css).toContain(`--dur-digit: ${DURATION_MS.digit}ms;`);
    expect(css).toContain(`--dur-screen: ${DURATION_MS.screen}ms;`);
  });

  test("reduced motion, sun theme and print guards are present", () => {
    expect(css).toContain(".flow-digit-strip { transition: none; }");
    expect(css).toContain(':root[data-theme="sun"] .glass-lite');
    expect(css).toContain("prefers-reduced-transparency");
    expect(css).toContain(".reveal-armed > * { opacity: 1; transform: none; }");
  });
});

describe("adoption is surgical, no wholesale installs", () => {
  test("no new runtime dependencies", () => {
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      "@tanstack/react-query",
      "lucide-react",
      "react",
      "react-dom",
    ]);
  });

  test("FlowNumber used for counts/stats, never in the DWG reader", () => {
    expect(read("src/home/Home.tsx")).toContain("<FlowNumber");
    expect(read("src/landing/Landing.tsx")).toContain("<FlowNumber");
    expect(read("src/dxf/DxfScreen.tsx")).not.toContain("FlowNumber");
    // Calculator results settle, they do not roll.
    expect(read("src/ui.tsx")).toContain("value-settle");
    expect(read("src/ui.tsx")).not.toContain("FlowNumber");
  });

  test("landing stats come from canonical constants, prices untouched", () => {
    const landing = read("src/landing/Landing.tsx");
    expect(landing).toContain("String(CALCULATOR_COUNT)");
    expect(landing).toContain("String(PRICING.trialDays)");
    expect(landing).toContain("<Reveal");
  });

  test("bottom nav is glass-lite with a pop indicator", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("glass-lite");
    expect(app).toContain("nav-indicator");
  });
});
