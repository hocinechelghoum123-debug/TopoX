import type { CalcType } from "../calculators/types";

export type Route =
  | { kind: "home" }
  | { kind: "projects" }
  | { kind: "project"; id: number }
  | { kind: "calculators" }
  | { kind: "calculator"; type: CalcType }
  | { kind: "notes" }
  | { kind: "quantities" }
  | { kind: "job"; id: number }
  | { kind: "equipment" }
  | { kind: "library" }
  | { kind: "reports" }
  | { kind: "report"; id: number }
  | { kind: "search" }
  | { kind: "settings" }
  | { kind: "register" }
  | { kind: "subscription"; lockedNotice?: boolean }
  | { kind: "dxf" }
  | { kind: "clients" }
  | { kind: "client"; id: number }
  | { kind: "minicad" }
  | { kind: "learn" }
  | { kind: "converter" }
  | { kind: "simulator"; device: "level" | "total-station" }
  | { kind: "planfiles"; libraryId?: number }
  | { kind: "field"; projectId?: number };

const CALC_TYPES = new Set<string>([
  "distance-bearing", "point-from", "area", "slope", "level-hi", "angle",
  "intersect-bb", "intersect-dd", "free-station", "traverse", "stakeout",
  "curve", "earthwork", "utm", "level-book", "two-peg", "grid-leveling",
  "profile-grade", "link-traverse", "two-face", "building-height",
  "vertical-curve", "subdivide", "contours", "stockpile", "units-scale",
  "tape-corrections", "curvature-refraction", "stadia", "compass",
  "pipe-invert", "road-section", "chainage",
]);

const SIMPLE_KINDS = new Set([
  "home", "projects", "calculators", "notes", "quantities", "equipment",
  "library", "reports", "search", "settings", "register", "dxf",
  "clients", "minicad", "learn", "converter",
]);

function positiveId(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Stable identity for remounting a screen when its entity changes. */
export function routeKey(route: Route): string {
  switch (route.kind) {
    case "project":
    case "job":
    case "report":
    case "client":
      return `${route.kind}:${route.id}`;
    case "calculator":
      return `calculator:${route.type}`;
    case "simulator":
      return `simulator:${route.device}`;
    case "planfiles":
      return `planfiles:${route.libraryId ?? ""}`;
    case "field":
      return `field:${route.projectId ?? ""}`;
    case "subscription":
      return `subscription:${route.lockedNotice ? "locked" : ""}`;
    default:
      return route.kind;
  }
}

/**
 * Hash routes keep Android/browser Back inside TOPOX without needing
 * server rewrites for every screen. They contain only screen/entity ids,
 * never user-entered text or coordinates.
 */
export function routeToHash(route: Route): string {
  switch (route.kind) {
    case "home":
      return "#/";
    case "project":
    case "job":
    case "report":
    case "client":
      return `#/${route.kind}/${route.id}`;
    case "calculator":
      return `#/calculator/${route.type}`;
    case "simulator":
      return `#/simulator/${route.device}`;
    case "planfiles":
      return route.libraryId ? `#/planfiles/${route.libraryId}` : "#/planfiles";
    case "field":
      return route.projectId ? `#/field/${route.projectId}` : "#/field";
    case "subscription":
      return route.lockedNotice ? "#/subscription/locked" : "#/subscription";
    default:
      return `#/${route.kind}`;
  }
}

export function routeFromHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [kind, arg] = parts;
  if (!kind) return { kind: "home" };
  if (SIMPLE_KINDS.has(kind) && parts.length === 1) {
    return { kind } as Route;
  }
  if (kind === "project" || kind === "job" || kind === "report" || kind === "client") {
    const id = positiveId(arg);
    return id && parts.length === 2 ? { kind, id } : { kind: "home" };
  }
  if (kind === "calculator" && arg && CALC_TYPES.has(arg) && parts.length === 2) {
    return { kind: "calculator", type: arg as CalcType };
  }
  if (kind === "simulator" && (arg === "level" || arg === "total-station") && parts.length === 2) {
    return { kind: "simulator", device: arg };
  }
  if (kind === "planfiles") {
    if (!arg) return { kind: "planfiles" };
    const libraryId = positiveId(arg);
    return libraryId && parts.length === 2 ? { kind: "planfiles", libraryId } : { kind: "library" };
  }
  if (kind === "field") {
    if (!arg) return { kind: "field" };
    const projectId = positiveId(arg);
    return projectId && parts.length === 2 ? { kind: "field", projectId } : { kind: "field" };
  }
  if (kind === "subscription") {
    return arg === "locked" && parts.length === 2
      ? { kind: "subscription", lockedNotice: true }
      : { kind: "subscription" };
  }
  return { kind: "home" };
}
