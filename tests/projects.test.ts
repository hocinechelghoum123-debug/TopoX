import { describe, expect, test } from "bun:test";
import {
  clampProgress, deadlineInfo, effectiveProgress, expenseSummary,
  filterProjects, projectDashboard, validLatLon,
  type ExpenseLike, type ProjectLike,
} from "../src/projects/projectLogic";

const P = (patch: Partial<ProjectLike>): ProjectLike => ({
  id: 1, name: "Projet", wilaya: "Médéa", commune: "Médéa",
  client: "", clientId: null, date: "2026-12-01", status: "active",
  isExample: false, updatedAt: "2026-12-20T00:00:00Z", ...patch,
});
const E = (patch: Partial<ExpenseLike>): ExpenseLike => ({
  id: 1, projectId: 1, label: "Transport", category: "transport",
  amount: 1000, date: "2026-12-20", ...patch,
});
const TODAY = "2026-12-25";

describe("progress", () => {
  test("clamps and rounds, invalid is 0", () => {
    expect(clampProgress(140)).toBe(100);
    expect(clampProgress(-5)).toBe(0);
    expect(clampProgress(33.6)).toBe(34);
    expect(clampProgress(null)).toBe(0);
    expect(clampProgress(Number.NaN)).toBe(0);
  });
  test("done project is 100% whatever the slider says", () => {
    expect(effectiveProgress(P({ status: "done", progress: 40 }))).toBe(100);
    expect(effectiveProgress(P({ progress: 40 }))).toBe(40);
    expect(effectiveProgress(P({}))).toBe(0); // old store, no field
  });
});

describe("deadlines", () => {
  test("states relative to today", () => {
    expect(deadlineInfo(P({}), TODAY).state).toBe("none");
    expect(deadlineInfo(P({ deadline: "2026-12-20" }), TODAY))
      .toEqual({ state: "overdue", daysLeft: -5 });
    expect(deadlineInfo(P({ deadline: TODAY }), TODAY).state).toBe("today");
    expect(deadlineInfo(P({ deadline: "2027-01-01" }), TODAY))
      .toEqual({ state: "soon", daysLeft: 7 });
    expect(deadlineInfo(P({ deadline: "2027-02-01" }), TODAY).state).toBe("ok");
  });
  test("finished project is never overdue; bad date is none", () => {
    expect(deadlineInfo(P({ status: "done", deadline: "2026-01-01" }), TODAY).state)
      .toBe("ok");
    expect(deadlineInfo(P({ deadline: "not-a-date" }), TODAY).state).toBe("none");
  });
});

describe("expenses", () => {
  test("totals, categories, budget remaining and over-budget", () => {
    const s = expenseSummary([
      E({ amount: 3000 }),
      E({ id: 2, category: "labour", amount: 2000 }),
      E({ id: 3, category: "transport", amount: 500 }),
      E({ id: 4, category: "bogus", amount: 100 }),
      E({ id: 5, amount: -50 }), // invalid rows are ignored
    ], 5000);
    expect(s.total).toBe(5600);
    expect(s.count).toBe(4);
    expect(s.byCategory[0]).toEqual({ category: "transport", total: 3500 });
    expect(s.byCategory.at(-1)).toEqual({ category: "other", total: 100 });
    expect(s.remaining).toBe(-600);
    expect(s.overBudget).toBe(true);
    expect(s.budgetUsedPct).toBe(112);
  });
  test("no budget -> null remaining, never over budget", () => {
    const s = expenseSummary([E({})], null);
    expect(s.remaining).toBeNull();
    expect(s.overBudget).toBe(false);
    expect(expenseSummary([], 0).budget).toBeNull();
  });
});

describe("dashboard", () => {
  test("counts, averages, money and upcoming order", () => {
    const projects = [
      P({ id: 1, progress: 50, budget: 10000, deadline: "2026-12-30" }),
      P({ id: 2, progress: 100, status: "done", deadline: "2026-12-01" }),
      P({ id: 3, status: "paused", progress: 10, deadline: "2026-12-20" }),
      P({ id: 4, deadline: "2027-01-20" }),
    ];
    const d = projectDashboard(projects, [E({ amount: 1500 })], TODAY);
    expect(d.total).toBe(4);
    expect(d.active).toBe(2);
    expect(d.done).toBe(1);
    expect(d.paused).toBe(1);
    expect(d.overdue).toBe(1);
    expect(d.dueSoon).toBe(1);
    expect(d.avgProgressOpen).toBe(20); // (50+10+0)/3
    expect(d.totalBudget).toBe(10000);
    expect(d.totalExpenses).toBe(1500);
    expect(d.upcoming.map((u) => u.project.id)).toEqual([1, 4]);
  });
  test("empty is all zeros", () => {
    const d = projectDashboard([], [], TODAY);
    expect(d.avgProgressOpen).toBe(0);
    expect(d.upcoming).toEqual([]);
  });
});

describe("search / filter / sort", () => {
  const projects = [
    P({ id: 1, name: "Bornage A", client: "Ahmed", progress: 20, deadline: "2027-01-10", updatedAt: "2026-12-24T00:00:00Z" }),
    P({ id: 2, name: "Levé B", commune: "Berrouaghia", clientId: 7, progress: 80, deadline: "2026-12-20", updatedAt: "2026-12-25T00:00:00Z" }),
    P({ id: 3, name: "Plan C", status: "done", location: "RN1" }),
  ];
  test("query matches name, client, commune, location", () => {
    expect(filterProjects(projects, { query: "ahmed", today: TODAY }).map((p) => p.id)).toEqual([1]);
    expect(filterProjects(projects, { query: "berrouaghia", today: TODAY }).map((p) => p.id)).toEqual([2]);
    expect(filterProjects(projects, { query: "rn1", today: TODAY }).map((p) => p.id)).toEqual([3]);
  });
  test("status, overdue and client filters", () => {
    expect(filterProjects(projects, { filter: "done", today: TODAY }).map((p) => p.id)).toEqual([3]);
    expect(filterProjects(projects, { filter: "overdue", today: TODAY }).map((p) => p.id)).toEqual([2]);
    expect(filterProjects(projects, { clientId: 7, today: TODAY }).map((p) => p.id)).toEqual([2]);
  });
  test("sorts: recent, deadline (none last), progress, name", () => {
    expect(filterProjects(projects, { sort: "recent", today: TODAY }).map((p) => p.id)).toEqual([2, 1, 3]);
    expect(filterProjects(projects, { sort: "deadline", today: TODAY }).map((p) => p.id)).toEqual([2, 1, 3]);
    expect(filterProjects(projects, { sort: "progress", today: TODAY }).map((p) => p.id)).toEqual([3, 2, 1]);
    expect(filterProjects(projects, { sort: "name", today: TODAY }).map((p) => p.id)).toEqual([1, 2, 3]);
  });
});

describe("lat/lon validation", () => {
  test("both empty ok, one alone or out of range rejected", () => {
    expect(validLatLon(null, null)).toBe(true);
    expect(validLatLon(36.264, 2.753)).toBe(true);
    expect(validLatLon(36.264, null)).toBe(false);
    expect(validLatLon(91, 2)).toBe(false);
    expect(validLatLon(36, 181)).toBe(false);
  });
});
