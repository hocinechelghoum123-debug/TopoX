// QA/security audit regressions (2026-12-25): corrupt-store repair,
// CSV formula injection, unsafe library links, backup validation.
import { describe, expect, test } from "bun:test";
import { normalizeStore } from "../src/local/store";
import { seedStore } from "../src/local/seed";
import { csvCell, pointsCsv, type SurveyPoint } from "../src/lib";
import { api, safeHttpLink } from "../src/api";

describe("normalizeStore", () => {
  test("valid seed store passes through", () => {
    const seed = seedStore();
    expect(normalizeStore(seed)).toBe(seed);
  });
  test("missing/corrupt collections become empty, data kept", () => {
    const seed = seedStore() as unknown as Record<string, unknown>;
    const projects = seed.projects;
    delete seed.expenses;
    seed.points = "corrupt";
    seed.notes = [null, 42, { id: 1, title: "ok" }];
    seed.nextId = null;
    const out = normalizeStore(seed);
    expect(out).not.toBeNull();
    expect(out?.projects).toEqual(projects as never);
    expect(out?.expenses).toEqual([]);
    expect(out?.points).toEqual([]);
    expect(out?.notes).toHaveLength(1);
    expect(out?.nextId.projects).toBeGreaterThan(1); // counters resynced, never reissue ids
  });
  test("non-stores are rejected (caller preserves + reseeds)", () => {
    expect(normalizeStore(null)).toBeNull();
    expect(normalizeStore("x")).toBeNull();
    expect(normalizeStore([])).toBeNull();
    expect(normalizeStore({ version: 2, settings: {} })).toBeNull();
    expect(normalizeStore({ version: 1 })).toBeNull();
  });
});

describe("csvCell formula injection", () => {
  test("formula-leading cells are neutralised", () => {
    expect(csvCell("=2+2")).toBe("'=2+2");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-cmd")).toBe("'-cmd");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("\t=cmd")).toBe("'\t=cmd");
  });
  test("separators and quotes are escaped, plain text untouched", () => {
    expect(csvCell("P1")).toBe("P1");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell("a\rb")).toBe('"a\rb"');
  });
  test("pointsCsv neutralises a hostile point name", () => {
    const point = {
      id: 1, projectId: 1, name: "=HYPERLINK(1)", e: 1, n: 2, z: null,
      code: null, layer: null, source: null, accuracy: null,
    } as SurveyPoint;
    expect(pointsCsv([point])).toContain("'=HYPERLINK(1),1,2");
  });
});

describe("safeHttpLink", () => {
  test("http(s) kept, everything else dropped", () => {
    expect(safeHttpLink("https://example.com/a.pdf")).toBe("https://example.com/a.pdf");
    expect(safeHttpLink("http://example.com")).toBe("http://example.com");
    expect(safeHttpLink("javascript:alert(1)")).toBe("");
    expect(safeHttpLink("data:text/html,<script>1</script>")).toBe("");
    expect(safeHttpLink("//example.com")).toBe("");
    expect(safeHttpLink("")).toBe("");
    expect(safeHttpLink(null)).toBe("");
    expect(safeHttpLink(42)).toBe("");
  });
});

describe("importBackup validation", () => {
  test("null rows reject before touching data", async () => {
    await expect(api.importBackup({
      backup: { app: "TOPOX", projects: [null] },
    })).rejects.toThrow();
  });
  test("duplicate ids reject", async () => {
    await expect(api.importBackup({
      backup: { app: "TOPOX", projects: [{ id: 1 }, { id: 1 }] },
    })).rejects.toThrow();
  });
  test("non-array collection rejects", async () => {
    await expect(api.importBackup({
      backup: { app: "TOPOX", points: "nope" },
    })).rejects.toThrow();
  });
});
