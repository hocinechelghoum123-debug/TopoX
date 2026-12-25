// Pure project-management logic (deadlines, progress, expenses,
// dashboard statistics, search/filter/sort, report rows). Kept free
// of React/store imports so it is unit-tested directly and shared by
// the projects screen, project detail and the PDF/Excel exporters.

export type ProjectStatus = "active" | "done" | "paused";

export interface ProjectLike {
  id: number;
  name: string;
  wilaya: string;
  commune: string;
  client: string;
  clientId: number | null;
  date: string;
  status: ProjectStatus;
  isExample: boolean;
  updatedAt: string;
  /** Optional management fields (absent in older stores/backups). */
  deadline?: string | null;
  location?: string | null;
  lat?: number | null;
  lon?: number | null;
  progress?: number | null;
  budget?: number | null;
}

export interface ExpenseLike {
  id: number;
  projectId: number;
  label: string;
  category: string;
  amount: number;
  date: string;
}

export const EXPENSE_CATEGORIES = [
  "transport", "equipment", "labour", "materials", "office", "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export function isExpenseCategory(v: string): v is ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(v);
}

/** Clamp a progress value to an integer 0–100 (invalid -> 0). */
export function clampProgress(v: number | null | undefined): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, Math.round(v)));
}

/** A finished project is 100% whatever the stored slider says. */
export function effectiveProgress(p: ProjectLike): number {
  return p.status === "done" ? 100 : clampProgress(p.progress);
}

function dayMs(isoDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export type DeadlineState = "none" | "overdue" | "today" | "soon" | "ok";

/**
 * Deadline state relative to `today` (YYYY-MM-DD). Finished projects
 * are never overdue. "soon" = within the next 7 days.
 */
export function deadlineInfo(
  p: ProjectLike, today: string,
): { state: DeadlineState; daysLeft: number | null } {
  const due = p.deadline ? dayMs(p.deadline) : null;
  const now = dayMs(today);
  if (due === null || now === null) return { state: "none", daysLeft: null };
  const daysLeft = Math.round((due - now) / 86400000);
  if (p.status === "done") return { state: "ok", daysLeft };
  if (daysLeft < 0) return { state: "overdue", daysLeft };
  if (daysLeft === 0) return { state: "today", daysLeft };
  if (daysLeft <= 7) return { state: "soon", daysLeft };
  return { state: "ok", daysLeft };
}

export interface ExpenseSummary {
  total: number;
  count: number;
  byCategory: { category: string; total: number }[];
  budget: number | null;
  /** budget - total; null when no budget is set. */
  remaining: number | null;
  overBudget: boolean;
  /** Expenses as a % of budget; null when no budget. */
  budgetUsedPct: number | null;
}

export function expenseSummary(
  expenses: ExpenseLike[], budget: number | null | undefined,
): ExpenseSummary {
  const valid = expenses.filter(
    (e) => Number.isFinite(e.amount) && e.amount > 0,
  );
  const total = valid.reduce((s, e) => s + e.amount, 0);
  const byCat = new Map<string, number>();
  for (const e of valid) {
    const cat = isExpenseCategory(e.category) ? e.category : "other";
    byCat.set(cat, (byCat.get(cat) ?? 0) + e.amount);
  }
  const b = typeof budget === "number" && Number.isFinite(budget) && budget > 0
    ? budget : null;
  return {
    total,
    count: valid.length,
    byCategory: [...byCat.entries()]
      .map(([category, catTotal]) => ({ category, total: catTotal }))
      .sort((a, b2) => b2.total - a.total),
    budget: b,
    remaining: b === null ? null : b - total,
    overBudget: b !== null && total > b,
    budgetUsedPct: b === null ? null : Math.round((total / b) * 100),
  };
}

export interface ProjectDashboard {
  total: number;
  active: number;
  paused: number;
  done: number;
  overdue: number;
  dueSoon: number;
  /** Mean effective progress of unfinished projects (0 when none). */
  avgProgressOpen: number;
  totalBudget: number;
  totalExpenses: number;
  /** Projects with a deadline in the next 30 days, soonest first. */
  upcoming: { project: ProjectLike; daysLeft: number }[];
}

export function projectDashboard(
  projects: ProjectLike[], expenses: ExpenseLike[], today: string,
): ProjectDashboard {
  const open = projects.filter((p) => p.status !== "done");
  let overdue = 0;
  let dueSoon = 0;
  const upcoming: ProjectDashboard["upcoming"] = [];
  for (const p of projects) {
    const info = deadlineInfo(p, today);
    if (info.state === "overdue") overdue++;
    if (info.state === "soon" || info.state === "today") dueSoon++;
    if (p.status !== "done" && info.daysLeft !== null
      && info.daysLeft >= 0 && info.daysLeft <= 30) {
      upcoming.push({ project: p, daysLeft: info.daysLeft });
    }
  }
  upcoming.sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    total: projects.length,
    active: projects.filter((p) => p.status === "active").length,
    paused: projects.filter((p) => p.status === "paused").length,
    done: projects.filter((p) => p.status === "done").length,
    overdue,
    dueSoon,
    avgProgressOpen: open.length === 0 ? 0
      : Math.round(
        open.reduce((s, p) => s + effectiveProgress(p), 0) / open.length),
    totalBudget: projects.reduce(
      (s, p) => s + (typeof p.budget === "number" && p.budget > 0 ? p.budget : 0), 0),
    totalExpenses: expenseSummary(expenses, null).total,
    upcoming,
  };
}

export type ProjectSort = "recent" | "deadline" | "progress" | "name";
export type ProjectFilter = "all" | ProjectStatus | "overdue";

export function filterProjects<T extends ProjectLike>(
  projects: T[],
  opts: {
    query?: string;
    filter?: ProjectFilter;
    clientId?: number | null;
    sort?: ProjectSort;
    today: string;
  },
): T[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const visible = projects.filter((p) => {
    if (opts.clientId && p.clientId !== opts.clientId) return false;
    if (opts.filter && opts.filter !== "all") {
      if (opts.filter === "overdue") {
        if (deadlineInfo(p, opts.today).state !== "overdue") return false;
      } else if (p.status !== opts.filter) return false;
    }
    if (!q) return true;
    return [p.name, p.client, p.wilaya, p.commune, p.location ?? ""]
      .join(" ").toLowerCase().includes(q);
  });
  const sort = opts.sort ?? "recent";
  const byName = (a: ProjectLike, b: ProjectLike) =>
    a.name.localeCompare(b.name);
  return [...visible].sort((a, b) => {
    if (sort === "name") return byName(a, b);
    if (sort === "progress") {
      return effectiveProgress(b) - effectiveProgress(a) || byName(a, b);
    }
    if (sort === "deadline") {
      const da = a.deadline ? dayMs(a.deadline) : null;
      const db = b.deadline ? dayMs(b.deadline) : null;
      if (da === null && db === null) return byName(a, b);
      if (da === null) return 1; // no deadline goes last
      if (db === null) return -1;
      return da - db || byName(a, b);
    }
    return b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id;
  });
}

/** Validate a lat/lon pair; both empty is fine, one alone is not. */
export function validLatLon(
  lat: number | null, lon: number | null,
): boolean {
  if (lat === null && lon === null) return true;
  if (lat === null || lon === null) return false;
  return Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}
