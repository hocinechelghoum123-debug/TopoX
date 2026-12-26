// Performance guards (2026-12-26): FR/EN dictionaries are lazy
// chunks (Arabic source UI never parses them), the GPS per-second
// tick is isolated in tiny components, long-list cards skip
// off-screen rendering.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");

describe("lazy dictionaries", () => {
  test("i18n-data carries no dictionary payload", () => {
    const src = read("src/i18n-data.ts");
    expect(src.length).toBeLessThan(6000);
    expect(src).toContain('import("./i18n-fr")');
    expect(src).toContain('import("./i18n-en")');
    expect(read("src/i18n-fr.ts").length).toBeGreaterThan(90_000);
    expect(read("src/i18n-en.ts").length).toBeGreaterThan(90_000);
  });
  test("LangProvider loads and re-renders on dictionary arrival", () => {
    const src = read("src/i18n.tsx");
    expect(src).toContain("loadDictionary(lang)");
    expect(src).toContain("dictionaryLoaded(lang)");
  });
});

describe("render isolation", () => {
  test("GPS tick lives in small components, not the screen", () => {
    const src = read("src/field/FieldSurvey.tsx");
    expect(src).toContain("function useNow");
    expect(src).toContain("<StaleFixNote fix={fix} />");
    expect(src).toContain("<FixAgeReadout fix={fix} />");
    // Only the isolated hook owns an interval in this screen.
    expect(src.match(/setInterval/g)?.length).toBe(1);
  });
  test("project cards use content-visibility", () => {
    expect(read("src/theme.css")).toContain("content-visibility: auto");
    expect(read("src/projects/Projects.tsx")).toContain("cv-auto");
  });
});
