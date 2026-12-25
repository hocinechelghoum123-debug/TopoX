import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { assertFinitePoint } from "../src/api";
import { normalizeStore } from "../src/local/store";
import { seedStore } from "../src/local/seed";
import { routeFromHash, routeKey, routeToHash, type Route } from "../src/shared/route";

describe("Android/browser Back hash routes", () => {
  test("every route kind round-trips", () => {
    const routes: Route[] = [
      { kind: "home" }, { kind: "projects" }, { kind: "project", id: 7 },
      { kind: "calculators" }, { kind: "calculator", type: "traverse" },
      { kind: "notes" }, { kind: "quantities" }, { kind: "job", id: 3 },
      { kind: "equipment" }, { kind: "library" },
      { kind: "sketch", id: null, nonce: 123 }, { kind: "sketch", id: 9 },
      { kind: "sketches" }, { kind: "reports" }, { kind: "report", id: 4 },
      { kind: "search" }, { kind: "settings" },
      { kind: "subscription", lockedNotice: true }, { kind: "dxf" },
      { kind: "clients" }, { kind: "client", id: 2 }, { kind: "minicad" },
      { kind: "learn" }, { kind: "converter" },
      { kind: "simulator", device: "total-station" },
      { kind: "planfiles", libraryId: 5 }, { kind: "field", projectId: 7 },
    ];
    for (const route of routes) {
      expect(routeFromHash(routeToHash(route))).toEqual(route);
    }
  });

  test("hostile or malformed hashes fall back safely", () => {
    expect(routeFromHash("#/project/0")).toEqual({ kind: "home" });
    expect(routeFromHash("#/project/1e3")).toEqual({ kind: "home" });
    expect(routeFromHash("#/calculator/../../etc")).toEqual({ kind: "home" });
    expect(routeFromHash("#/unknown")).toEqual({ kind: "home" });
    expect(routeFromHash("")).toEqual({ kind: "home" });
  });

  test("screen identity changes with entity, not only kind", () => {
    expect(routeKey({ kind: "project", id: 1 })).not.toBe(routeKey({ kind: "project", id: 2 }));
    expect(routeKey({ kind: "calculator", type: "area" }))
      .not.toBe(routeKey({ kind: "calculator", type: "slope" }));
  });
});

describe("store identity integrity", () => {
  test("duplicate/invalid ids dropped and counters resynchronised", () => {
    const store = seedStore();
    const first = store.projects[0];
    if (!first) throw new Error("seed project missing");
    store.projects.push({ ...first, name: "duplicate" });
    store.projects.push({ ...first, id: Number.NaN, name: "invalid" });
    store.nextId = { projects: 1 };
    const normalized = normalizeStore(store);
    expect(normalized).not.toBeNull();
    expect(normalized?.projects.filter((p) => p.id === first.id)).toHaveLength(1);
    expect(normalized?.projects.some((p) => p.name === "invalid")).toBe(false);
    expect(normalized?.nextId.projects).toBeGreaterThan(first.id);
  });
});

describe("point coordinate validation", () => {
  test("finite E/N/Z accepted, null Z accepted", () => {
    expect(() => assertFinitePoint(477812.89, 4013258.847, null)).not.toThrow();
    expect(() => assertFinitePoint(0, 0, 0)).not.toThrow();
  });
  test("NaN/Infinity rejected before JSON can corrupt them to null", () => {
    expect(() => assertFinitePoint(Number.NaN, 1, null)).toThrow();
    expect(() => assertFinitePoint(1, Number.POSITIVE_INFINITY, null)).toThrow();
    expect(() => assertFinitePoint(1, 2, Number.NaN)).toThrow();
  });
});

describe("boot recovery under production CSP", () => {
  test("watchdog is external, precached, and no inline script remains", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
    expect(html).toContain('<script src="/boot-watchdog.js"></script>');
    expect(html).not.toMatch(/<script>\s*setTimeout/);
    expect(vite).toContain('"/boot-watchdog.js"');
  });
});
