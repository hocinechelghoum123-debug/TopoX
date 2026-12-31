// TOPOX standalone API — same method names, arguments and return shapes
// as the Muse server actions, implemented locally:
//   rows/settings -> localStorage, file bytes -> IndexedDB
// (see src/local/store.ts). The UI code is unchanged from the Muse
// version; only this file (plus main.tsx / shared/state.ts) differs.

import { seedStore } from "./local/seed";
import {
  blobUrl, decodeUpload, deleteBlob, loadStore, logProjectEvent,
  nextId, nowIso, putBlob, resyncIds, safeBlobMimeType, saveStore, uploadBlobKey,
  type SettingsRow, type Store,
} from "./local/store";

/** Response type of one api method, e.g. ApiResponse<typeof api, "getState">. */
export type ApiResponse<T, K extends keyof T> =
  T[K] extends (...args: never[]) => Promise<infer R> ? R : never;

function store(): Store {
  return loadStore(seedStore);
}

const TRIAL_DAYS = 7;
const DAY_MS = 86400000;

export interface SubscriptionState {
  status: "free" | "trial" | "expired" | "pro";
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  daysLeft: number | null;
  plan: "none" | "monthly" | "yearly";
  previewMode: boolean;
}

function subscriptionOf(s: SettingsRow): SubscriptionState {
  const started = s.trialStartedAt ? new Date(s.trialStartedAt) : null;
  const ends = started ? new Date(started.getTime() + TRIAL_DAYS * DAY_MS) : null;
  let status: SubscriptionState["status"] = s.subscriptionStatus;
  let daysLeft: number | null = null;
  if (s.subscriptionStatus === "trial" && ends) {
    const remaining = ends.getTime() - Date.now();
    if (remaining <= 0) {
      status = "expired";
      daysLeft = 0;
    } else {
      daysLeft = Math.min(TRIAL_DAYS, Math.ceil(remaining / DAY_MS));
    }
  }
  return {
    status,
    trialStartedAt: started ? started.toISOString() : null,
    trialEndsAt: ends ? ends.toISOString() : null,
    daysLeft,
    plan: s.subscriptionPlan,
    previewMode: s.previewMode,
  };
}

interface UploadInput {
  name: string;
  mimeType: string;
  /** Direct Blob from a picked file (preferred, no base64 copy). */
  blob?: Blob;
  /** Generated files (DXF/PNG text) still arrive base64-encoded. */
  dataBase64?: string;
  sizeBytes?: number;
}

async function putUpload(
  prefix: string, upload: UploadInput,
): Promise<{ key: string; mimeType: string; name: string; sizeBytes: number }> {
  const blob = upload.blob
    ? new Blob([upload.blob], { type: safeBlobMimeType(upload.mimeType || upload.blob.type) })
    : decodeUpload(upload.dataBase64 ?? "", upload.mimeType);
  if (blob.size === 0) throw new Error("الملف فارغ.");
  const key = uploadBlobKey(prefix, upload.name);
  await putBlob(key, blob);
  return { key, mimeType: blob.type, name: upload.name, sizeBytes: blob.size };
}

/** Delete file bytes staged for removal. Call ONLY after saveStore()
 *  has succeeded: deleting earlier would leave the persisted rows
 *  pointing at missing bytes if the save then failed (e.g. quota),
 *  because saveStore rolls the in-memory store back on failure. */
async function deleteStagedBlobs(
  keys: Iterable<string | null | undefined>,
): Promise<void> {
  for (const key of new Set(keys)) await deleteBlob(key);
}

/** Run a mutation (uploads + row changes), persist it, and only then
 *  delete the staged old bytes. On any failure the old bytes stay
 *  untouched and any freshly uploaded bytes are cleaned up, so a
 *  quota failure can neither dangle a row nor orphan a new file. */
async function commitStaged(args: {
  oldKeys?: (string | null | undefined)[];
  freshKeys?: string[];
  work: () => void | Promise<void>;
}): Promise<void> {
  try {
    await args.work();
    saveStore();
  } catch (e) {
    await deleteStagedBlobs(args.freshKeys ?? []);
    throw e;
  }
  await deleteStagedBlobs(args.oldKeys ?? []);
}

function required(value: string, message: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(message);
  return trimmed;
}

/** Only http(s) links may be stored/rendered as hrefs: a backup or
 *  pasted "javascript:…" link must never become a clickable XSS. */
export function safeHttpLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const link = value.trim();
  if (!link) return "";
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? link : "";
  } catch {
    return "";
  }
}

/** Coordinates persisted to JSON must be finite: NaN/Infinity would
 *  serialise as null and silently corrupt a surveying point. */
export function assertFinitePoint(e: unknown, n: unknown, z: unknown): void {
  if (typeof e !== "number" || !Number.isFinite(e)
    || typeof n !== "number" || !Number.isFinite(n)
    || (z !== null && z !== undefined && (typeof z !== "number" || !Number.isFinite(z)))) {
    throw new Error("إحداثيات النقطة غير صالحة. تحقق من E وN وZ ثم حاول مرة أخرى.");
  }
}

const byIdDesc = <T extends { id: number }>(a: T, b: T) => b.id - a.id;
const byIdAsc = <T extends { id: number }>(a: T, b: T) => a.id - b.id;

export const api = {
  // ---------- state ----------
  async getState(_args: Record<string, never> = {}) {
    const db = store();
    const s = db.settings;
    const [attachmentUrls, libraryUrls, benchmarkUrls, sitePhotoUrls, siteAudioUrls, companyLogoUrl] =
      await Promise.all([
        Promise.all(db.attachments.map((a) => blobUrl(a.blobKey))),
        Promise.all(db.library.map((l) => blobUrl(l.blobKey))),
        Promise.all(db.benchmarks.map((b) => blobUrl(b.photoBlobKey))),
        Promise.all(db.siteNotes.map((n) => blobUrl(n.photoBlobKey))),
        Promise.all(db.siteNotes.map((n) => blobUrl(n.audioBlobKey))),
        blobUrl(s.companyLogoBlobKey),
      ]);
    const attachmentUrlById = new Map(db.attachments.map((a, i) => [a.id, attachmentUrls[i] ?? null]));
    const libraryUrlById = new Map(db.library.map((l, i) => [l.id, libraryUrls[i] ?? null]));
    const benchmarkUrlById = new Map(db.benchmarks.map((b, i) => [b.id, benchmarkUrls[i] ?? null]));
    const sitePhotoUrlById = new Map(db.siteNotes.map((n, i) => [n.id, sitePhotoUrls[i] ?? null]));
    const siteAudioUrlById = new Map(db.siteNotes.map((n, i) => [n.id, siteAudioUrls[i] ?? null]));
    return {
      projects: [...db.projects].sort(byIdDesc),
      clients: [...db.clients].sort((a, b) => a.name.localeCompare(b.name)),
      attachments: [...db.attachments].sort(byIdDesc).map((a) => ({
        id: a.id, projectId: a.projectId, name: a.name, mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        url: attachmentUrlById.get(a.id) ?? null,
        createdAt: a.createdAt,
      })),
      projectEvents: [...db.projectEvents].sort(byIdDesc).slice(0, 2000),
      points: [...db.points].sort(byIdAsc),
      notes: [...db.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      tasks: [...db.tasks].sort(
        (a, b) => Number(a.done) - Number(b.done) || b.id - a.id,
      ),
      calculations: [...db.calculations].sort(byIdDesc),
      jobs: [...db.jobs].sort(byIdDesc),
      quantityItems: [...db.quantityItems].sort(byIdAsc),
      equipment: [...db.equipment].sort(
        (a, b) => a.category.localeCompare(b.category) || a.id - b.id,
      ),
      library: [...db.library].sort(byIdDesc).map((l) => ({
        id: l.id, name: l.name, folder: l.folder, kind: l.kind,
        link: l.link, sizeLabel: l.sizeLabel,
        hasFile: Boolean(l.blobKey), mimeType: l.mimeType,
        sizeBytes: l.sizeBytes,
        url: libraryUrlById.get(l.id) ?? null,
        notesJson: l.notesJson,
        isExample: l.isExample, deletedAt: l.deletedAt,
        createdAt: l.createdAt,
      })),
      sketches: [...db.sketches].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      benchmarks: [...db.benchmarks]
        .sort((a, b) => a.projectId - b.projectId || a.id - b.id)
        .map((b) => ({
          id: b.id, projectId: b.projectId, name: b.name, kind: b.kind,
          status: b.status, e: b.e, n: b.n, z: b.z,
          description: b.description,
          photoUrl: benchmarkUrlById.get(b.id) ?? null,
          photoMimeType: b.photoMimeType, photoName: b.photoName,
          createdAt: b.createdAt, updatedAt: b.updatedAt,
        })),
      siteNotes: [...db.siteNotes]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((n) => ({
          id: n.id, projectId: n.projectId, title: n.title, body: n.body,
          reminderDate: n.reminderDate,
          photoUrl: sitePhotoUrlById.get(n.id) ?? null,
          photoMimeType: n.photoMimeType, photoName: n.photoName,
          audioUrl: siteAudioUrlById.get(n.id) ?? null,
          audioMimeType: n.audioMimeType, audioName: n.audioName,
          audioDurationSecs: n.audioDurationSecs,
          createdAt: n.createdAt, updatedAt: n.updatedAt,
        })),
      expenses: [...(db.expenses ?? [])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.id - a.id),
      settings: {
        coordDecimals: s.coordDecimals, angleUnit: s.angleUnit,
        language: s.language, prefs: s.prefs,
        lastBackupAt: s.lastBackupAt,
        companyName: s.companyName, companyLogoUrl,
        subscription: subscriptionOf(s),
      },
    };
  },

  async getProjectPoints(args: { projectId: number; limit?: number; offset?: number }) {
    const db = store();
    const rows = db.points.filter((p) => p.projectId === args.projectId).sort(byIdAsc);
    const offset = args.offset ?? 0;
    return {
      points: rows.slice(offset, offset + (args.limit ?? 1000)),
      total: rows.length,
    };
  },

  async listCalculations(args: {
    projectId?: number | null; limit?: number; offset?: number;
  } = {}) {
    const db = store();
    const rows = db.calculations
      .filter((c) => !args.projectId || c.projectId === args.projectId)
      .sort(byIdDesc);
    const offset = args.offset ?? 0;
    return {
      calculations: rows.slice(offset, offset + (args.limit ?? 100)),
      total: rows.length,
    };
  },

  // ---------- projects & points ----------
  async saveProject(args: {
    id: number | null; name: string; wilaya: string; commune: string;
    client: string; clientId?: number | null; date: string;
    status: "active" | "done" | "paused";
    crs?: string | null; datum?: string | null; utmZone?: number | null;
    deadline?: string | null; location?: string | null;
    lat?: number | null; lon?: number | null;
    progress?: number | null; budget?: number | null;
  }) {
    const db = store();
    const name = required(args.name, "اسم المشروع مطلوب");
    let clientText = args.client.trim();
    const clientId = args.clientId ?? null;
    if (clientId) {
      const client = db.clients.find((c) => c.id === clientId);
      if (!client) throw new Error("العميل المختار غير موجود.");
      clientText = client.name;
    }
    const values = {
      name, wilaya: args.wilaya.trim(), commune: args.commune.trim(),
      client: clientText, clientId, date: args.date, status: args.status,
      crs: args.crs ?? null, datum: args.datum ?? null,
      utmZone: args.utmZone ?? null,
      deadline: args.deadline?.trim() ? args.deadline.trim() : null,
      location: args.location?.trim() ? args.location.trim().slice(0, 300) : null,
      lat: typeof args.lat === "number" && Number.isFinite(args.lat)
        && args.lat >= -90 && args.lat <= 90 ? args.lat : null,
      lon: typeof args.lon === "number" && Number.isFinite(args.lon)
        && args.lon >= -180 && args.lon <= 180 ? args.lon : null,
      progress: typeof args.progress === "number" && Number.isFinite(args.progress)
        ? Math.min(100, Math.max(0, Math.round(args.progress))) : null,
      budget: typeof args.budget === "number" && Number.isFinite(args.budget)
        && args.budget > 0 ? args.budget : null,
      updatedAt: nowIso(),
    };
    let id = args.id ?? 0;
    if (args.id) {
      const before = db.projects.find((p) => p.id === args.id);
      if (!before) throw new Error("المشروع المطلوب غير موجود. حدّث الصفحة ثم حاول مرة أخرى.");
      const statusChanged = before.status !== args.status;
      Object.assign(before, values);
      logProjectEvent(db, args.id,
        statusChanged ? "status-changed" : "updated",
        statusChanged ? args.status : name);
    } else {
      id = nextId(db, "projects");
      db.projects.push({ id, ...values, isExample: false, createdAt: nowIso() });
      logProjectEvent(db, id, "created", name);
    }
    saveStore();
    return { id };
  },

  async deleteProject(args: { id: number }) {
    const db = store();
    // Stage the file bytes; they are deleted only after the row
    // deletion is persisted, so a quota failure keeps both intact.
    const oldKeys = [
      ...db.attachments.filter((a) => a.projectId === args.id).map((a) => a.blobKey),
      ...db.benchmarks.filter((b) => b.projectId === args.id).map((b) => b.photoBlobKey),
    ];
    await commitStaged({
      oldKeys,
      work: () => {
        db.benchmarks = db.benchmarks.filter((b) => b.projectId !== args.id);
        db.attachments = db.attachments.filter((a) => a.projectId !== args.id);
        db.projectEvents = db.projectEvents.filter((e) => e.projectId !== args.id);
        db.points = db.points.filter((p) => p.projectId !== args.id);
        db.expenses = (db.expenses ?? []).filter((e) => e.projectId !== args.id);
        for (const rows of [db.notes, db.tasks, db.jobs, db.calculations, db.siteNotes]) {
          for (const r of rows) if (r.projectId === args.id) r.projectId = null;
        }
        db.projects = db.projects.filter((p) => p.id !== args.id);
      },
    });
    return { ok: true as const };
  },

  async addPoint(args: {
    projectId: number; name: string; e: number; n: number;
    z: number | null; code?: string | null; layer?: string | null;
    source?: string | null; accuracy?: number | null;
    description?: string | null;
  }) {
    const db = store();
    const name = required(args.name, "اسم النقطة مطلوب");
    if (!db.projects.some((p) => p.id === args.projectId)) {
      throw new Error("المشروع المختار غير موجود.");
    }
    assertFinitePoint(args.e, args.n, args.z);
    if (args.accuracy !== null && args.accuracy !== undefined
      && (!Number.isFinite(args.accuracy) || args.accuracy < 0)) {
      throw new Error("دقة النقطة غير صالحة.");
    }
    const id = nextId(db, "points");
    db.points.push({
      id, projectId: args.projectId, name, e: args.e, n: args.n, z: args.z,
      code: args.code ?? null, layer: args.layer ?? null,
      source: args.source ?? "manual", accuracy: args.accuracy ?? null,
      description: args.description?.trim() ? args.description.trim().slice(0, 500) : null,
    });
    logProjectEvent(db, args.projectId, "point-added", name);
    saveStore();
    return { id };
  },

  async deletePoint(args: { id: number }) {
    const db = store();
    db.points = db.points.filter((p) => p.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async importPoints(args: {
    projectId: number | null; newProjectName: string | null;
    source?: string;
    points: {
      name: string; e: number; n: number; z: number | null;
      code?: string | null; layer?: string | null;
      description?: string | null;
    }[];
  }) {
    const db = store();
    if (args.points.length === 0) throw new Error("لا نقاط للاستيراد.");
    if (args.points.length > 5000) throw new Error("الحد الأقصى 5000 نقطة في الاستيراد الواحد.");
    // Validate the whole batch before creating a project or writing
    // any point, so a bad row cannot leave a partial import behind.
    for (const p of args.points) assertFinitePoint(p.e, p.n, p.z);
    let projectId = args.projectId ?? 0;
    if (!projectId) {
      const name = (args.newProjectName ?? "").trim();
      if (!name) throw new Error("اختر مشروعاً أو اكتب اسم مشروع جديد.");
      projectId = nextId(db, "projects");
      db.projects.push({
        id: projectId, name, wilaya: "", commune: "", client: "",
        clientId: null, date: "", status: "active",
        crs: null, datum: null, utmZone: null, isExample: false,
        createdAt: nowIso(), updatedAt: nowIso(),
      });
      logProjectEvent(db, projectId, "created", name);
    } else if (!db.projects.some((p) => p.id === projectId)) {
      throw new Error("المشروع المختار غير موجود.");
    }
    for (const p of args.points) {
      db.points.push({
        id: nextId(db, "points"), projectId,
        name: p.name.trim().slice(0, 40) || "P",
        e: p.e, n: p.n, z: p.z,
        code: p.code ?? null, layer: p.layer ?? null,
        source: args.source ?? "dxf", accuracy: null,
        description: p.description?.trim() ? p.description.trim().slice(0, 500) : null,
      });
    }
    logProjectEvent(db, projectId, "points-imported", String(args.points.length));
    saveStore();
    return { projectId, count: args.points.length };
  },

  // ---------- notes & tasks ----------
  async saveNote(args: {
    id: number | null; title: string; body: string;
    projectId: number | null;
  }) {
    const db = store();
    const title = required(args.title, "عنوان الملاحظة مطلوب");
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.notes.find((n) => n.id === args.id);
      if (row) Object.assign(row, {
        title, body: args.body, projectId: args.projectId, updatedAt: nowIso(),
      });
    } else {
      id = nextId(db, "notes");
      db.notes.push({
        id, title, body: args.body, projectId: args.projectId,
        isExample: false, createdAt: nowIso(), updatedAt: nowIso(),
      });
    }
    saveStore();
    return { id };
  },

  async deleteNote(args: { id: number }) {
    const db = store();
    db.notes = db.notes.filter((n) => n.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async saveTask(args: {
    id: number | null; title: string; dueDate: string;
    projectId: number | null;
  }) {
    const db = store();
    const title = required(args.title, "عنوان المهمة مطلوب");
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.tasks.find((t) => t.id === args.id);
      if (row) Object.assign(row, {
        title, dueDate: args.dueDate, projectId: args.projectId,
      });
    } else {
      id = nextId(db, "tasks");
      db.tasks.push({
        id, title, done: false, dueDate: args.dueDate,
        projectId: args.projectId, isExample: false, createdAt: nowIso(),
      });
    }
    saveStore();
    return { id };
  },

  async toggleTask(args: { id: number; done: boolean }) {
    const db = store();
    const row = db.tasks.find((t) => t.id === args.id);
    if (row) row.done = args.done;
    saveStore();
    return { ok: true as const };
  },

  async deleteTask(args: { id: number }) {
    const db = store();
    db.tasks = db.tasks.filter((t) => t.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  // ---------- calculations / reports ----------
  async saveCalculation(args: {
    type: string; title: string;
    inputs: Record<string, string | number>;
    results: Record<string, string | number>;
    projectId?: number | null;
    /** Offline-queue idempotency key (see shared/offline.tsx). */
    queueId?: string;
  }) {
    const db = store();
    const title = required(args.title, "عنوان التقرير مطلوب");
    if (args.queueId) {
      const existing = db.calculations.find((c) => c.queueId === args.queueId);
      if (existing) return { id: existing.id, duplicate: true };
    }
    const id = nextId(db, "calculations");
    db.calculations.push({
      id, type: args.type, title,
      ...(args.queueId ? { queueId: args.queueId } : {}),
      inputs: { ...args.inputs }, results: { ...args.results },
      projectId: args.projectId ?? null, schemaVersion: 1,
      isExample: false, createdAt: nowIso(),
    });
    if (args.projectId) logProjectEvent(db, args.projectId, "report-saved", title);
    if (db.settings.prefs.autosaveLibrary === true) {
      db.library.push({
        id: nextId(db, "library"), name: title, folder: "reports",
        kind: "PDF", link: "", sizeLabel: "", blobKey: null,
        mimeType: null, sizeBytes: null, notesJson: null,
        isExample: false, deletedAt: null, createdAt: nowIso(),
      });
    }
    saveStore();
    return { id };
  },

  async deleteCalculation(args: { id: number }) {
    const db = store();
    db.calculations = db.calculations.filter((c) => c.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async deleteCalculations(args: { ids: number[] }) {
    const db = store();
    const before = db.calculations.length;
    const ids = new Set(args.ids);
    db.calculations = db.calculations.filter((c) => !ids.has(c.id));
    saveStore();
    return { deleted: before - db.calculations.length };
  },

  /** Delete ONLY the seeded example rows (isExample) and their
   *  dependent points/items/attachments. Real user data is never
   *  touched; example data is never re-seeded after first run. */
  async deleteExampleData(_args: Record<string, never> = {}) {
    const db = store();
    const exampleProjectIds = new Set(db.projects.filter((p) => p.isExample).map((p) => p.id));
    const exampleJobIds = new Set(db.jobs.filter((j) => j.isExample).map((j) => j.id));
    const oldKeys = [
      ...db.attachments.filter((a) => exampleProjectIds.has(a.projectId)).map((a) => a.blobKey),
      ...db.benchmarks.filter((b) => exampleProjectIds.has(b.projectId)).map((b) => b.photoBlobKey),
      ...db.library.filter((l) => l.isExample).map((l) => l.blobKey),
    ];
    let deleted = 0;
    await commitStaged({
      oldKeys,
      work: () => {
        const drop = <T extends { isExample?: boolean }>(rows: T[]) => {
          const kept = rows.filter((r) => !r.isExample);
          deleted += rows.length - kept.length;
          return kept;
        };
        db.projects = drop(db.projects);
        db.clients = drop(db.clients);
        db.notes = drop(db.notes);
        db.tasks = drop(db.tasks);
        db.calculations = drop(db.calculations);
        db.jobs = drop(db.jobs);
        db.equipment = drop(db.equipment);
        db.library = drop(db.library);
        db.points = db.points.filter((pt) => !exampleProjectIds.has(pt.projectId));
        db.attachments = db.attachments.filter((a) => !exampleProjectIds.has(a.projectId));
        db.benchmarks = db.benchmarks.filter((b) => !exampleProjectIds.has(b.projectId));
        db.projectEvents = db.projectEvents.filter((e) => !exampleProjectIds.has(e.projectId));
        db.expenses = (db.expenses ?? []).filter((e) => !exampleProjectIds.has(e.projectId));
        db.quantityItems = db.quantityItems.filter((q) => !exampleJobIds.has(q.jobId));
        // Real rows that pointed at an example project keep their data.
        for (const rows of [db.notes, db.tasks, db.jobs, db.calculations, db.siteNotes]) {
          for (const r of rows) if (r.projectId !== null && exampleProjectIds.has(r.projectId)) r.projectId = null;
        }
      },
    });
    return { deleted };
  },

  // ---------- quantities ----------
  async saveJob(args: { id: number | null; name: string; projectId: number | null }) {
    const db = store();
    const name = required(args.name, "اسم العمل مطلوب");
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.jobs.find((j) => j.id === args.id);
      if (row) Object.assign(row, { name, projectId: args.projectId });
    } else {
      id = nextId(db, "jobs");
      db.jobs.push({
        id, name, projectId: args.projectId,
        isExample: false, createdAt: nowIso(),
      });
    }
    saveStore();
    return { id };
  },

  async deleteJob(args: { id: number }) {
    const db = store();
    db.quantityItems = db.quantityItems.filter((q) => q.jobId !== args.id);
    db.jobs = db.jobs.filter((j) => j.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async saveQuantityItem(args: {
    id: number | null; jobId: number; name: string; unit: string;
    qty: number; unitPrice: number;
  }) {
    const db = store();
    const values = {
      jobId: args.jobId, name: required(args.name, "اسم البند مطلوب"),
      unit: required(args.unit, "الوحدة مطلوبة"),
      qty: Math.max(0, args.qty), unitPrice: Math.max(0, args.unitPrice),
    };
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.quantityItems.find((q) => q.id === args.id);
      if (row) Object.assign(row, values);
    } else {
      id = nextId(db, "quantityItems");
      db.quantityItems.push({ id, ...values });
    }
    saveStore();
    return { id };
  },

  async deleteQuantityItem(args: { id: number }) {
    const db = store();
    db.quantityItems = db.quantityItems.filter((q) => q.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  // ---------- equipment ----------
  async saveEquipment(args: {
    id: number | null;
    category: "total-station" | "gps" | "level" | "prism" | "tripod" | "accessories";
    name: string; model: string; serial: string; count: number;
    calibrationDue: string; notes: string;
  }) {
    const db = store();
    const values = {
      category: args.category, name: required(args.name, "اسم الجهاز مطلوب"),
      model: args.model.trim(), serial: args.serial.trim(),
      count: Math.min(9999, Math.max(0, Math.round(args.count))),
      calibrationDue: args.calibrationDue, notes: args.notes,
    };
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.equipment.find((e) => e.id === args.id);
      if (row) Object.assign(row, values);
    } else {
      id = nextId(db, "equipment");
      db.equipment.push({ id, ...values, isExample: false });
    }
    saveStore();
    return { id };
  },

  async adjustEquipmentCount(args: { id: number; delta: number }) {
    const db = store();
    const row = db.equipment.find((e) => e.id === args.id);
    const count = Math.max(0, (row?.count ?? 0) + args.delta);
    if (row) row.count = count;
    saveStore();
    return { count };
  },

  async deleteEquipment(args: { id: number }) {
    const db = store();
    db.equipment = db.equipment.filter((e) => e.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  // ---------- library ----------
  async saveLibraryItem(args: {
    id: number | null; name: string;
    folder: "pdf" | "images" | "reports" | "points" | "examples";
    kind: string; link: string; sizeLabel: string;
  }) {
    const db = store();
    const values = {
      name: required(args.name, "اسم الملف مطلوب"), folder: args.folder,
      kind: required(args.kind, "نوع الملف مطلوب"),
      link: safeHttpLink(args.link), sizeLabel: args.sizeLabel.trim(),
    };
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.library.find((l) => l.id === args.id);
      if (row) Object.assign(row, values);
    } else {
      id = nextId(db, "library");
      db.library.push({
        id, ...values, blobKey: null, mimeType: null, sizeBytes: null,
        notesJson: null, isExample: false, deletedAt: null,
        createdAt: nowIso(),
      });
    }
    saveStore();
    return { id };
  },

  async saveLibraryNotes(args: { id: number; notesJson: string }) {
    const db = store();
    const row = db.library.find((l) => l.id === args.id);
    if (row) row.notesJson = args.notesJson;
    saveStore();
    return { ok: true as const };
  },

  async trashLibraryItem(args: { id: number }) {
    const db = store();
    const row = db.library.find((l) => l.id === args.id);
    if (row) row.deletedAt = nowIso();
    saveStore();
    return { ok: true as const };
  },

  async restoreLibraryItem(args: { id: number }) {
    const db = store();
    const row = db.library.find((l) => l.id === args.id);
    if (row) row.deletedAt = null;
    saveStore();
    return { ok: true as const };
  },

  async purgeLibraryItem(args: { id: number }) {
    const db = store();
    const row = db.library.find((l) => l.id === args.id);
    await commitStaged({
      oldKeys: [row?.blobKey],
      work: () => {
        db.library = db.library.filter((l) => l.id !== args.id);
      },
    });
    return { ok: true as const };
  },

  async uploadLibraryFile(args: {
    folder: "pdf" | "images" | "reports" | "points" | "examples";
    kind: string;
  } & UploadInput) {
    const db = store();
    const name = required(args.name, "اسم الملف مطلوب");
    const freshKeys: string[] = [];
    let id = 0;
    await commitStaged({
      freshKeys,
      work: async () => {
        const saved = await putUpload("library", { ...args, name });
        freshKeys.push(saved.key);
        id = nextId(db, "library");
        db.library.push({
          id, name, folder: args.folder, kind: args.kind,
          link: "", sizeLabel: "", blobKey: saved.key,
          mimeType: saved.mimeType, sizeBytes: saved.sizeBytes,
          notesJson: null, isExample: false, deletedAt: null,
          createdAt: nowIso(),
        });
      },
    });
    return { id };
  },

  // ---------- clients & attachments ----------
  async saveClient(args: {
    id: number | null; name: string; phone: string; email: string;
    company: string; wilaya: string; commune: string; notes: string;
    address?: string;
  }) {
    const db = store();
    const values = {
      name: required(args.name, "اسم العميل مطلوب"),
      phone: args.phone.trim(), email: args.email.trim(),
      company: args.company.trim(), wilaya: args.wilaya.trim(),
      commune: args.commune.trim(), notes: args.notes.trim(),
      address: (args.address ?? "").trim().slice(0, 300),
      updatedAt: nowIso(),
    };
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.clients.find((c) => c.id === args.id);
      if (row) Object.assign(row, values);
      for (const p of db.projects) {
        if (p.clientId === args.id) p.client = values.name;
      }
    } else {
      id = nextId(db, "clients");
      db.clients.push({ id, ...values, isExample: false, createdAt: nowIso() });
    }
    saveStore();
    return { id };
  },

  async deleteClient(args: { id: number }) {
    const db = store();
    for (const p of db.projects) {
      if (p.clientId === args.id) p.clientId = null;
    }
    db.clients = db.clients.filter((c) => c.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async saveExpense(args: {
    id: number | null; projectId: number; label: string;
    category: string; amount: number; date: string; notes?: string;
  }) {
    const db = store();
    if (!db.projects.some((p) => p.id === args.projectId)) {
      throw new Error("المشروع غير موجود.");
    }
    if (!Number.isFinite(args.amount) || args.amount <= 0) {
      throw new Error("مبلغ المصروف يجب أن يكون أكبر من صفر.");
    }
    if (!Array.isArray(db.expenses)) db.expenses = [];
    const values = {
      projectId: args.projectId,
      label: required(args.label, "وصف المصروف مطلوب"),
      category: ["transport", "equipment", "labour", "materials", "office", "other"]
        .includes(args.category) ? args.category : "other",
      amount: Math.round(args.amount * 100) / 100,
      date: args.date,
      notes: (args.notes ?? "").trim().slice(0, 500),
    };
    let id = args.id ?? 0;
    if (args.id) {
      const row = db.expenses.find((e) => e.id === args.id);
      if (row) Object.assign(row, values);
    } else {
      id = nextId(db, "expenses");
      db.expenses.push({ id, ...values, createdAt: nowIso() });
      logProjectEvent(db, args.projectId, "expense-added", values.label);
    }
    saveStore();
    return { id };
  },

  async deleteExpense(args: { id: number }) {
    const db = store();
    db.expenses = (db.expenses ?? []).filter((e) => e.id !== args.id);
    saveStore();
    return { ok: true as const };
  },

  async uploadAttachment(args: { projectId: number } & UploadInput) {
    const db = store();
    if (!db.projects.some((p) => p.id === args.projectId)) {
      throw new Error("المشروع غير موجود.");
    }
    const name = required(args.name, "اسم الملف مطلوب");
    const freshKeys: string[] = [];
    let id = 0;
    await commitStaged({
      freshKeys,
      work: async () => {
        const saved = await putUpload("attachments", { ...args, name });
        freshKeys.push(saved.key);
        id = nextId(db, "attachments");
        db.attachments.push({
          id, projectId: args.projectId, name, mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes, blobKey: saved.key, createdAt: nowIso(),
        });
        logProjectEvent(db, args.projectId, "attachment-added", name);
      },
    });
    return { id };
  },

  async deleteAttachment(args: { id: number }) {
    const db = store();
    const row = db.attachments.find((a) => a.id === args.id);
    if (row) {
      // One persisted change (row + event), then the bytes go: the
      // old two-save order could delete the bytes and then fail.
      await commitStaged({
        oldKeys: [row.blobKey],
        work: () => {
          db.attachments = db.attachments.filter((a) => a.id !== args.id);
          logProjectEvent(db, row.projectId, "attachment-deleted", row.name);
        },
      });
    }
    return { ok: true as const };
  },

  // ---------- benchmarks, site notes, company profile ----------
  async saveBenchmark(args: {
    id: number | null; projectId: number; name: string;
    kind: "benchmark" | "control" | "station" | "boundary";
    status: "good" | "check" | "damaged" | "missing";
    e: number; n: number; z: number | null; description: string;
    photo?: UploadInput | null; removePhoto?: boolean;
  }) {
    const db = store();
    if (!db.projects.some((p) => p.id === args.projectId)) {
      throw new Error("المشروع غير موجود.");
    }
    const existing = args.id
      ? db.benchmarks.find((b) => b.id === args.id)
      : undefined;
    if (args.id && !existing) throw new Error("البنش مارك غير موجود.");
    const name = required(args.name, "اسم البنش مارك مطلوب");
    const oldKeys: (string | null | undefined)[] = [];
    const freshKeys: string[] = [];
    let id = args.id ?? 0;
    await commitStaged({
      oldKeys, freshKeys,
      work: async () => {
        let photoBlobKey = existing?.photoBlobKey ?? null;
        let photoMimeType = existing?.photoMimeType ?? null;
        let photoName = existing?.photoName ?? "";
        if (args.photo) {
          const saved = await putUpload("benchmarks", args.photo);
          freshKeys.push(saved.key);
          oldKeys.push(photoBlobKey);
          photoBlobKey = saved.key;
          photoMimeType = saved.mimeType;
          photoName = saved.name;
        } else if (args.removePhoto) {
          oldKeys.push(photoBlobKey);
          photoBlobKey = null;
          photoMimeType = null;
          photoName = "";
        }
        const values = {
          projectId: args.projectId, name,
          kind: args.kind, status: args.status,
          e: args.e, n: args.n, z: args.z,
          description: args.description.trim(),
          photoBlobKey, photoMimeType, photoName, updatedAt: nowIso(),
        };
        if (args.id && existing) {
          Object.assign(existing, values);
        } else {
          id = nextId(db, "benchmarks");
          db.benchmarks.push({ id, ...values, createdAt: nowIso() });
          logProjectEvent(db, args.projectId, "benchmark-added", values.name);
        }
      },
    });
    return { id };
  },

  async deleteBenchmark(args: { id: number }) {
    const db = store();
    const row = db.benchmarks.find((b) => b.id === args.id);
    await commitStaged({
      oldKeys: [row?.photoBlobKey],
      work: () => {
        db.benchmarks = db.benchmarks.filter((b) => b.id !== args.id);
      },
    });
    return { ok: true as const };
  },

  async saveSiteNote(args: {
    id: number | null; projectId: number | null; title: string;
    body: string; reminderDate: string;
    photo?: UploadInput | null; removePhoto?: boolean;
    audio?: UploadInput | null; removeAudio?: boolean;
    audioDurationSecs?: number | null;
  }) {
    const db = store();
    if (args.projectId && !db.projects.some((p) => p.id === args.projectId)) {
      throw new Error("المشروع غير موجود.");
    }
    const existing = args.id
      ? db.siteNotes.find((n) => n.id === args.id)
      : undefined;
    if (args.id && !existing) throw new Error("ملاحظة الموقع غير موجودة.");
    const title = required(args.title, "عنوان ملاحظة الموقع مطلوب");
    const oldKeys: (string | null | undefined)[] = [];
    const freshKeys: string[] = [];
    let id = args.id ?? 0;
    await commitStaged({
      oldKeys, freshKeys,
      work: async () => {
        let photoBlobKey = existing?.photoBlobKey ?? null;
        let photoMimeType = existing?.photoMimeType ?? null;
        let photoName = existing?.photoName ?? "";
        if (args.photo) {
          const saved = await putUpload("site-notes", args.photo);
          freshKeys.push(saved.key);
          oldKeys.push(photoBlobKey);
          photoBlobKey = saved.key;
          photoMimeType = saved.mimeType;
          photoName = saved.name;
        } else if (args.removePhoto) {
          oldKeys.push(photoBlobKey);
          photoBlobKey = null;
          photoMimeType = null;
          photoName = "";
        }
        let audioBlobKey = existing?.audioBlobKey ?? null;
        let audioMimeType = existing?.audioMimeType ?? null;
        let audioName = existing?.audioName ?? "";
        let audioDurationSecs = existing?.audioDurationSecs ?? null;
        if (args.audio) {
          const saved = await putUpload("site-notes", args.audio);
          freshKeys.push(saved.key);
          oldKeys.push(audioBlobKey);
          audioBlobKey = saved.key;
          audioMimeType = saved.mimeType;
          audioName = saved.name;
          audioDurationSecs = args.audioDurationSecs ?? null;
        } else if (args.removeAudio) {
          oldKeys.push(audioBlobKey);
          audioBlobKey = null;
          audioMimeType = null;
          audioName = "";
          audioDurationSecs = null;
        }
        const values = {
          projectId: args.projectId, title,
          body: args.body, reminderDate: args.reminderDate,
          photoBlobKey, photoMimeType, photoName,
          audioBlobKey, audioMimeType, audioName, audioDurationSecs,
          updatedAt: nowIso(),
        };
        if (args.id && existing) {
          Object.assign(existing, values);
        } else {
          id = nextId(db, "siteNotes");
          db.siteNotes.push({ id, ...values, createdAt: nowIso() });
        }
      },
    });
    return { id };
  },

  async deleteSiteNote(args: { id: number }) {
    const db = store();
    const row = db.siteNotes.find((n) => n.id === args.id);
    await commitStaged({
      oldKeys: [row?.photoBlobKey, row?.audioBlobKey],
      work: () => {
        db.siteNotes = db.siteNotes.filter((n) => n.id !== args.id);
      },
    });
    return { ok: true as const };
  },

  async saveCompanyProfile(args: {
    companyName: string;
    logo?: UploadInput | null; removeLogo?: boolean;
  }) {
    const db = store();
    const s = db.settings;
    if (args.logo && !args.logo.mimeType.startsWith("image/")) {
      throw new Error("شعار الشركة يجب أن يكون صورة.");
    }
    const oldKeys: (string | null | undefined)[] = [];
    const freshKeys: string[] = [];
    await commitStaged({
      oldKeys, freshKeys,
      work: async () => {
        if (args.logo) {
          const saved = await putUpload("company", args.logo);
          freshKeys.push(saved.key);
          oldKeys.push(s.companyLogoBlobKey);
          s.companyLogoBlobKey = saved.key;
        } else if (args.removeLogo) {
          oldKeys.push(s.companyLogoBlobKey);
          s.companyLogoBlobKey = null;
        }
        s.companyName = args.companyName.trim();
      },
    });
    return { ok: true as const };
  },

  // ---------- settings & subscription demo ----------
  async saveSettings(args: {
    coordDecimals: number;
    angleUnit: "dms" | "decimal" | "grad";
    language: "fr" | "ar" | "en";
  }) {
    const db = store();
    db.settings.coordDecimals = Math.min(6, Math.max(0, Math.round(args.coordDecimals)));
    db.settings.angleUnit = args.angleUnit;
    db.settings.language = args.language;
    saveStore();
    return { ok: true as const };
  },

  async savePrefs(args: { prefs: Record<string, unknown> }) {
    const db = store();
    if (JSON.stringify(args.prefs).length > 20000) {
      throw new Error("الإعدادات كبيرة جداً.");
    }
    db.settings.prefs = args.prefs;
    saveStore();
    return { ok: true as const };
  },

  async resetSettings(_args: Record<string, never> = {}) {
    const db = store();
    db.settings.coordDecimals = 3;
    db.settings.angleUnit = "dms";
    db.settings.prefs = {};
    saveStore();
    return { ok: true as const };
  },

  async markBackup(_args: Record<string, never> = {}) {
    const db = store();
    db.settings.lastBackupAt = nowIso();
    saveStore();
    return { lastBackupAt: db.settings.lastBackupAt };
  },

  async startTrial(_args: Record<string, never> = {}) {
    const db = store();
    const current = subscriptionOf(db.settings);
    if (current.status === "trial" || current.status === "pro") return current;
    if (current.status === "expired") {
      throw new Error("انتهت تجربتك المجانية من قبل. استعمل إعادة الضبط التجريبية للمعاينة من جديد.");
    }
    db.settings.subscriptionStatus = "trial";
    db.settings.trialStartedAt = nowIso();
    saveStore();
    return subscriptionOf(db.settings);
  },

  async activateDemoPro(args: { plan: "monthly" | "yearly" }) {
    const db = store();
    db.settings.subscriptionStatus = "pro";
    db.settings.subscriptionPlan = args.plan;
    saveStore();
    return subscriptionOf(db.settings);
  },

  async cancelDemoPro(_args: Record<string, never> = {}) {
    const db = store();
    db.settings.subscriptionStatus = db.settings.trialStartedAt ? "trial" : "free";
    db.settings.subscriptionPlan = "none";
    saveStore();
    return subscriptionOf(db.settings);
  },

  async resetSubscriptionDemo(_args: Record<string, never> = {}) {
    const db = store();
    db.settings.subscriptionStatus = "free";
    db.settings.trialStartedAt = null;
    db.settings.subscriptionPlan = "none";
    saveStore();
    return subscriptionOf(db.settings);
  },

  async simulateTrialDay(args: { elapsedDays: number }) {
    const db = store();
    db.settings.subscriptionStatus = "trial";
    db.settings.subscriptionPlan = "none";
    db.settings.trialStartedAt = new Date(
      Date.now() - args.elapsedDays * DAY_MS,
    ).toISOString();
    saveStore();
    return subscriptionOf(db.settings);
  },

  async setPreviewMode(args: { enabled: boolean }) {
    const db = store();
    db.settings.previewMode = args.enabled;
    saveStore();
    return subscriptionOf(db.settings);
  },

  // ---------- backup restore ----------
  async importBackup(args: { backup: Record<string, unknown> }) {
    const b = args.backup as {
      app?: string; exportedAt?: string;
      settings?: Record<string, unknown>;
      [key: string]: unknown;
    };
    if (b.app && b.app !== "TOPOX" && b.app !== "TopoPro") {
      throw new Error("هذا الملف ليس نسخة احتياطية من TOPOX.");
    }
    // Validate the whole backup BEFORE touching current data: a
    // malformed file (null rows, duplicate ids) used to crash midway,
    // after the old file bytes were already deleted.
    const COLLECTION_KEYS = [
      "clients", "projects", "points", "notes", "tasks", "calculations",
      "quantityJobs", "quantityItems", "equipment", "library", "sketches",
      "benchmarks", "siteNotes", "expenses", "projectEvents",
    ];
    let totalRows = 0;
    for (const key of COLLECTION_KEYS) {
      const value = b[key];
      if (value === undefined) continue;
      if (!Array.isArray(value)
        || value.some((r) => !r || typeof r !== "object" || Array.isArray(r))) {
        throw new Error("ملف النسخة الاحتياطية تالف: بيانات غير صالحة، لم يتغيّر شيء.");
      }
      // Untrusted backup: bound row counts and string sizes so a
      // crafted file cannot exhaust memory / localStorage quota.
      totalRows += value.length;
      if (value.length > 100_000 || totalRows > 250_000) {
        throw new Error("ملف النسخة الاحتياطية كبير جداً، لم يتغيّر شيء.");
      }
      for (const row of value as Record<string, unknown>[]) {
        for (const field of Object.values(row)) {
          if (typeof field === "string" && field.length > 5_000_000) {
            throw new Error("ملف النسخة الاحتياطية تالف: حقل ضخم، لم يتغيّر شيء.");
          }
        }
      }
      const ids = value
        .map((r) => (r as Record<string, unknown>).id)
        .filter((id): id is number => typeof id === "number" && id > 0);
      if (new Set(ids).size !== ids.length) {
        throw new Error("ملف النسخة الاحتياطية تالف: معرّفات مكررة، لم يتغيّر شيء.");
      }
    }
    if (b.settings !== undefined
      && (!b.settings || typeof b.settings !== "object" || Array.isArray(b.settings))) {
      throw new Error("ملف النسخة الاحتياطية تالف: إعدادات غير صالحة، لم يتغيّر شيء.");
    }
    const db = store();
    const rows = (key: string): Record<string, unknown>[] =>
      Array.isArray(b[key]) ? (b[key] as Record<string, unknown>[]) : [];
    const num = (v: unknown, fallback = 0) =>
      typeof v === "number" && Number.isFinite(v) ? v : fallback;
    const str = (v: unknown, fallback = "") =>
      typeof v === "string" ? v : fallback;
    const bool = (v: unknown) => v === true || v === 1;
    const date = (v: unknown) => {
      const d = typeof v === "string" ? new Date(v) : null;
      return d && !Number.isNaN(d.getTime()) ? d.toISOString() : nowIso();
    };
    let auto = 1_000_000;
    const idOf = (r: Record<string, unknown>) => {
      const id = num(r.id, 0);
      return id > 0 ? Math.round(id) : auto++;
    };

    // File bytes are not part of the JSON backup (same as the Muse
    // version): restored records keep their metadata, files must be
    // re-uploaded. Old local files are staged here and removed only
    // after the imported store is persisted (below): deleting them
    // first would dangle every current row if the save then failed
    // on quota and rolled back. The company logo is not staged —
    // import keeps the current logo, as before.
    const oldKeys = [
      ...db.attachments.map((a) => a.blobKey),
      ...db.library.map((l) => l.blobKey),
      ...db.benchmarks.map((x) => x.photoBlobKey),
      ...db.siteNotes.flatMap((n) => [n.photoBlobKey, n.audioBlobKey]),
    ];

    const clients = rows("clients");
    const projects = rows("projects");
    const projectIds = new Set(projects.map((p) => p.id));
    const clientIds = new Set(clients.map((c) => c.id));

    db.clients = clients.map((r) => ({
      id: idOf(r), name: str(r.name, "عميل"), phone: str(r.phone),
      email: str(r.email), company: str(r.company), wilaya: str(r.wilaya),
      commune: str(r.commune), notes: str(r.notes),
      address: str(r.address),
      isExample: bool(r.isExample),
      createdAt: date(r.createdAt), updatedAt: date(r.updatedAt ?? r.createdAt),
    }));
    db.projects = projects.map((r) => ({
      id: idOf(r), name: str(r.name, "مشروع"),
      wilaya: str(r.wilaya), commune: str(r.commune), client: str(r.client),
      clientId: typeof r.clientId === "number" && clientIds.has(r.clientId)
        ? r.clientId : null,
      date: str(r.date),
      status: (["active", "done", "paused"].includes(str(r.status))
        ? str(r.status) : "active") as "active" | "done" | "paused",
      crs: typeof r.crs === "string" ? r.crs : null,
      datum: typeof r.datum === "string" ? r.datum : null,
      utmZone: typeof r.utmZone === "number" ? Math.round(r.utmZone) : null,
      deadline: typeof r.deadline === "string" && r.deadline ? r.deadline : null,
      location: typeof r.location === "string" && r.location ? r.location : null,
      lat: typeof r.lat === "number" && r.lat >= -90 && r.lat <= 90 ? r.lat : null,
      lon: typeof r.lon === "number" && r.lon >= -180 && r.lon <= 180 ? r.lon : null,
      progress: typeof r.progress === "number"
        ? Math.min(100, Math.max(0, Math.round(r.progress))) : null,
      budget: typeof r.budget === "number" && r.budget > 0 ? r.budget : null,
      isExample: bool(r.isExample),
      createdAt: date(r.createdAt), updatedAt: date(r.updatedAt ?? r.createdAt),
    }));
    db.points = rows("points").filter((r) => projectIds.has(r.projectId)).map((r) => ({
      id: idOf(r), projectId: num(r.projectId),
      name: str(r.name, "P"), e: num(r.e), n: num(r.n),
      z: typeof r.z === "number" ? r.z : null,
      code: typeof r.code === "string" ? r.code : null,
      layer: typeof r.layer === "string" ? r.layer : null,
      source: typeof r.source === "string" ? r.source : null,
      accuracy: typeof r.accuracy === "number" ? r.accuracy : null,
      description: typeof r.description === "string" ? r.description : null,
    }));
    db.notes = rows("notes").map((r) => ({
      id: idOf(r), title: str(r.title, "ملاحظة"), body: str(r.body),
      projectId: typeof r.projectId === "number" && projectIds.has(r.projectId)
        ? r.projectId : null,
      isExample: bool(r.isExample),
      createdAt: date(r.createdAt), updatedAt: date(r.updatedAt),
    }));
    db.tasks = rows("tasks").map((r) => ({
      id: idOf(r), title: str(r.title, "مهمة"), done: bool(r.done),
      dueDate: str(r.dueDate),
      projectId: typeof r.projectId === "number" ? r.projectId : null,
      isExample: bool(r.isExample), createdAt: date(r.createdAt),
    }));
    db.calculations = rows("calculations").map((r) => ({
      id: idOf(r), type: str(r.type, "distance-bearing"),
      title: str(r.title, "تقرير"),
      inputs: (r.inputs && typeof r.inputs === "object"
        ? r.inputs : {}) as Record<string, unknown>,
      results: (r.results && typeof r.results === "object"
        ? r.results : {}) as Record<string, unknown>,
      projectId: typeof r.projectId === "number" ? r.projectId : null,
      schemaVersion: typeof r.schemaVersion === "number"
        ? Math.round(r.schemaVersion) : 1,
      isExample: bool(r.isExample), createdAt: date(r.createdAt),
    }));
    db.jobs = rows("quantityJobs").map((r) => ({
      id: idOf(r), name: str(r.name, "عمل"),
      projectId: typeof r.projectId === "number" ? r.projectId : null,
      isExample: bool(r.isExample), createdAt: date(r.createdAt),
    }));
    db.quantityItems = rows("quantityItems").map((r) => ({
      id: idOf(r), jobId: num(r.jobId), name: str(r.name, "بند"),
      unit: str(r.unit, "وحدة"), qty: num(r.qty),
      unitPrice: num(r.unitPrice),
    }));
    db.equipment = rows("equipment").map((r) => ({
      id: idOf(r),
      category: (["total-station", "gps", "level", "prism", "tripod", "accessories"]
        .includes(str(r.category)) ? str(r.category) : "accessories") as
        "total-station" | "gps" | "level" | "prism" | "tripod" | "accessories",
      name: str(r.name, "جهاز"), model: str(r.model), serial: str(r.serial),
      count: Math.max(0, Math.round(num(r.count, 1))),
      calibrationDue: str(r.calibrationDue), notes: str(r.notes),
      isExample: bool(r.isExample),
    }));
    db.library = rows("library").map((r) => ({
      id: idOf(r), name: str(r.name, "ملف"),
      folder: (["pdf", "images", "reports", "points", "examples"]
        .includes(str(r.folder)) ? str(r.folder) : "pdf") as
        "pdf" | "images" | "reports" | "points" | "examples",
      kind: str(r.kind, "PDF"), link: safeHttpLink(r.link),
      sizeLabel: str(r.sizeLabel),
      blobKey: null, mimeType: null, sizeBytes: null,
      notesJson: typeof r.notesJson === "string" ? r.notesJson : null,
      isExample: bool(r.isExample),
      deletedAt: typeof r.deletedAt === "string" ? date(r.deletedAt) : null,
      createdAt: date(r.createdAt),
    }));
    db.sketches = rows("sketches").map((r) => ({
      id: idOf(r), name: str(r.name, "كروكي"),
      strokesJson: str(r.strokesJson, "[]"), isExample: bool(r.isExample),
      createdAt: date(r.createdAt), updatedAt: date(r.updatedAt),
    }));
    db.benchmarks = rows("benchmarks")
      .filter((r) => projectIds.has(r.projectId))
      .map((r) => ({
        id: idOf(r), projectId: num(r.projectId),
        name: str(r.name, "BM"),
        kind: (["benchmark", "control", "station", "boundary"]
          .includes(str(r.kind)) ? str(r.kind) : "benchmark") as
          "benchmark" | "control" | "station" | "boundary",
        status: (["good", "check", "damaged", "missing"]
          .includes(str(r.status)) ? str(r.status) : "good") as
          "good" | "check" | "damaged" | "missing",
        e: num(r.e), n: num(r.n),
        z: typeof r.z === "number" ? r.z : null,
        description: str(r.description),
        photoBlobKey: null, photoMimeType: null,
        photoName: str(r.photoName),
        createdAt: date(r.createdAt), updatedAt: date(r.updatedAt ?? r.createdAt),
      }));
    db.siteNotes = rows("siteNotes").map((r) => ({
      id: idOf(r),
      projectId: typeof r.projectId === "number" && projectIds.has(r.projectId)
        ? r.projectId : null,
      title: str(r.title, "ملاحظة موقع"), body: str(r.body),
      reminderDate: str(r.reminderDate),
      photoBlobKey: null, photoMimeType: null, photoName: str(r.photoName),
      audioBlobKey: null, audioMimeType: null, audioName: str(r.audioName),
      audioDurationSecs: typeof r.audioDurationSecs === "number"
        ? Math.round(r.audioDurationSecs) : null,
      createdAt: date(r.createdAt), updatedAt: date(r.updatedAt ?? r.createdAt),
    }));
    db.expenses = rows("expenses")
      .filter((r) => projectIds.has(r.projectId))
      .map((r) => ({
        id: idOf(r), projectId: num(r.projectId),
        label: str(r.label, "مصروف"), category: str(r.category, "other"),
        amount: Math.max(0, num(r.amount)), date: str(r.date),
        notes: str(r.notes), createdAt: date(r.createdAt),
      }));
    db.attachments = [];
    db.projectEvents = rows("projectEvents")
      .filter((r) => projectIds.has(r.projectId))
      .map((r) => ({
        id: idOf(r), projectId: num(r.projectId),
        kind: str(r.kind, "updated"), detail: str(r.detail),
        createdAt: date(r.createdAt),
      }));

    const s = b.settings ?? {};
    db.settings.coordDecimals = Math.min(6, Math.max(0, Math.round(num(s.coordDecimals, 3))));
    db.settings.angleUnit = (["dms", "decimal", "grad"].includes(str(s.angleUnit))
      ? str(s.angleUnit) : "dms") as "dms" | "decimal" | "grad";
    // A backup's language is a saved choice and is preserved; a
    // backup without one must not override the current choice.
    db.settings.language = (["fr", "ar", "en"].includes(str(s.language))
      ? str(s.language) : db.settings.language) as "fr" | "ar" | "en";
    db.settings.prefs = (s.prefs && typeof s.prefs === "object"
      ? s.prefs : {}) as Record<string, unknown>;
    db.settings.companyName = str(s.companyName);
    db.settings.lastBackupAt = b.exportedAt ? date(b.exportedAt) : nowIso();

    resyncIds(db);
    // Persist first; only a successful import may delete old bytes.
    // If saveStore throws (quota), it rolls the store back and the
    // staged bytes above are still there for the restored rows.
    saveStore();
    await deleteStagedBlobs(oldKeys);
    return {
      projects: db.projects.length,
      points: db.points.length,
      reports: db.calculations.length,
    };
  },
};
