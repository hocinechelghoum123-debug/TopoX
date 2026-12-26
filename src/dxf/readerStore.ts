// Reader types + on-device persistence (markup, recent files,
// favorites, plan annotations), split from DxfScreen.tsx in Phase A
// with zero behaviour change: same localStorage keys, same shapes.

import {
  parsePlanAnnotations, type PlanAnnotations,
} from "../field/fieldTools";
import { parseEntityMoves, parseEntityOverrides, type EntityMoveMap, type EntityOverrideMap } from "./entityEdit";

/** Race an await against a deadline so nothing can hang silently. */
export function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms),
    ),
  ]);
}

export type MeasureMode = "none" | "distance" | "polygon" | "angle" | "coord" | "note" | "continuous" | "facade" | "arcLength" | "entity" | "scaleCal";

// Mini-CAD style reader chrome: slim right toolbar, floating tool
// panels, and markup shapes drawn over the plan (the source file is
// never modified; shapes persist per file name on-device).
export type CadPanel = "annotation" | "draw" | "edit" | "layer" | "measure" | "dimension" | "color"
  | "survey" | "insert";
export type DrawKind = "point" | "line" | "polyline" | "polygon" | "rect" | "circle" | "arc" | "text" | "dimension"
  | "sketch" | "smartpen" | "arrow" | "revcloud" | "leader" | "multileader" | "ellipse" | "image" | "recording"
  | "dimLinear" | "dimAngular" | "dimRadius" | "dimDiameter" | "dimArc"
  // Inserted ready elements (anchor + size-vector points, see surveyTools).
  | "insertNorth" | "insertScale" | "insertBenchmark"
  | "insertMarker" | "insertLabel" | "insertTable";
export interface MarkupShape {
  id: string;
  kind: DrawKind;
  points: { e: number; n: number }[];
  text?: string;
  color?: string;
  layer?: string;
  annotation?: boolean;
  image?: string;
  audio?: string;
}
export const MARKUP_KEY = "topox-cad-markup-v1";
export function loadMarkup(fileName: string): MarkupShape[] {
  try {
    const all = JSON.parse(window.localStorage.getItem(MARKUP_KEY) ?? "{}") as Record<string, unknown>;
    const value = all[fileName];
    if (!Array.isArray(value)) return [];
    return value.filter((v): v is MarkupShape =>
      !!v && typeof v === "object"
      && typeof (v as MarkupShape).id === "string"
      && Array.isArray((v as MarkupShape).points)).slice(0, 200);
  } catch { return []; }
}
export function saveMarkup(fileName: string, shapes: MarkupShape[]) {
  try {
    const all = JSON.parse(window.localStorage.getItem(MARKUP_KEY) ?? "{}") as Record<string, unknown>;
    if (shapes.length) all[fileName] = shapes; else delete all[fileName];
    window.localStorage.setItem(MARKUP_KEY, JSON.stringify(all));
  } catch { /* storage unavailable */ }
}

// ----- Source-entity moves (overlay per file, original untouched) -----
export const ENTITY_MOVES_KEY = "topox-cad-entity-moves-v1";
export function loadEntityMoves(fileName: string): EntityMoveMap {
  try {
    const all = JSON.parse(window.localStorage.getItem(ENTITY_MOVES_KEY) ?? "{}") as Record<string, unknown>;
    return parseEntityMoves(all[fileName]);
  } catch { return {}; }
}
export function saveEntityMoves(fileName: string, moves: EntityMoveMap) {
  try {
    const all = JSON.parse(window.localStorage.getItem(ENTITY_MOVES_KEY) ?? "{}") as Record<string, unknown>;
    if (Object.keys(moves).length) all[fileName] = moves; else delete all[fileName];
    window.localStorage.setItem(ENTITY_MOVES_KEY, JSON.stringify(all));
  } catch { /* storage unavailable */ }
}

// ----- Recent CAD files + plan note pins (on-device) -----
export const RECENT_KEY = "topox-recent-cad-v1";
export const NOTES_KEY = "topox-cad-notes-v1";
export interface RecentFile {
  name: string; size: number; at: string; libraryId?: number;
  /** IndexedDB key of the original file bytes, kept on-device so a
   * tap on the recent entry reopens it directly (original DWG is
   * stored and reconverted, never the huge converted DXF). */
  blobKey?: string;
}
/** Deterministic per-name key: the recent list is deduped by name,
 * so re-opening a newer copy simply replaces the stored bytes. */
export const recentBlobKey = (name: string) => `recent-cad/${name}`;
export interface NotePin { id: string; e: number; n: number; text: string; at: string }

export function loadRecent(): RecentFile[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((r): r is RecentFile =>
        !!r && typeof r === "object"
        && typeof (r as RecentFile).name === "string"
        && typeof (r as RecentFile).size === "number"
        && typeof (r as RecentFile).at === "string")
        .map((r) => ({
          name: r.name, size: r.size, at: r.at,
          libraryId: typeof r.libraryId === "number" ? r.libraryId : undefined,
          blobKey: typeof r.blobKey === "string" ? r.blobKey : undefined,
        })).slice(0, 8);
    }
  } catch { /* storage unavailable */ }
  return [];
}
export function saveRecent(list: RecentFile[]) {
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); }
  catch { /* ignore */ }
}
export const FAV_KEY = "topox-cad-favorites-v1";
export function loadFavorites(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(FAV_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}
export function saveFavorites(list: string[]) {
  try { window.localStorage.setItem(FAV_KEY, JSON.stringify(list)); }
  catch { /* ignore */ }
}
export function loadAnnotations(fileName: string): PlanAnnotations {
  try {
    const all = JSON.parse(window.localStorage.getItem(NOTES_KEY) ?? "{}") as Record<string, unknown>;
    const value = all[fileName];
    return value === undefined
      ? { notes: [], measurements: [], pdfPins: [] }
      : parsePlanAnnotations(JSON.stringify(value));
  } catch { return { notes: [], measurements: [], pdfPins: [] }; }
}
export function saveAnnotations(fileName: string, annotations: PlanAnnotations) {
  try {
    const all = JSON.parse(window.localStorage.getItem(NOTES_KEY) ?? "{}") as Record<string, unknown>;
    if (annotations.notes.length || annotations.measurements.length || annotations.pdfPins.length) {
      all[fileName] = annotations;
    } else {
      delete all[fileName];
    }
    window.localStorage.setItem(NOTES_KEY, JSON.stringify(all));
  } catch { /* ignore */ }
}
export interface MeasurePoint { e: number; n: number; snapped: boolean; snapKind?: string }


export const ENTITY_OVERRIDES_KEY = "topox-cad-entity-overrides-v1";
export function loadEntityOverrides(fileName: string): EntityOverrideMap {
  try {
    const all = JSON.parse(window.localStorage.getItem(ENTITY_OVERRIDES_KEY) ?? "{}") as Record<string, unknown>;
    return parseEntityOverrides(all[fileName]);
  } catch { return {}; }
}
export function saveEntityOverrides(fileName: string, overrides: EntityOverrideMap) {
  try {
    const all = JSON.parse(window.localStorage.getItem(ENTITY_OVERRIDES_KEY) ?? "{}") as Record<string, unknown>;
    if (Object.keys(overrides).length) all[fileName] = overrides; else delete all[fileName];
    window.localStorage.setItem(ENTITY_OVERRIDES_KEY, JSON.stringify(all));
  } catch { /* storage unavailable */ }
}
