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
  | { kind: "sketch"; id: number | null; nonce?: number }
  | { kind: "sketches" }
  | { kind: "reports" }
  | { kind: "report"; id: number }
  | { kind: "search" }
  | { kind: "settings" }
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
