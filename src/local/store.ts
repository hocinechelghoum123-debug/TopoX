// TOPOX standalone (cloud) data layer.
//
// The Muse version stores rows in a server database and file bytes in
// server blob storage. This standalone build keeps the exact same data
// shapes, but persists everything on the device:
//   - structured rows + settings  -> localStorage (one JSON document)
//   - file bytes (photos, PDFs, DWG/DXF uploads, voice notes, logo)
//                                 -> IndexedDB (Blob objects)
// There is no account and no sync: data lives in the browser that
// opened the site. Use Settings -> backup export/import to move data
// between devices (the same JSON the Muse version exports).

export interface ProjectRow {
  id: number; name: string; wilaya: string; commune: string;
  client: string; clientId: number | null; date: string;
  status: "active" | "done" | "paused";
  crs: string | null; datum: string | null; utmZone: number | null;
  /** Management fields (project/client module); optional so stores
   *  and backups written before they existed stay valid. */
  deadline?: string | null;
  location?: string | null;
  lat?: number | null;
  lon?: number | null;
  progress?: number | null;
  budget?: number | null;
  isExample: boolean; createdAt: string; updatedAt: string;
}
export interface ClientRow {
  id: number; name: string; phone: string; email: string;
  company: string; wilaya: string; commune: string; notes: string;
  address?: string;
  isExample: boolean; createdAt: string; updatedAt: string;
}
export interface ExpenseRow {
  id: number; projectId: number; label: string;
  category: string; amount: number; date: string; notes: string;
  createdAt: string;
}
export interface AttachmentRow {
  id: number; projectId: number; name: string; mimeType: string;
  sizeBytes: number; blobKey: string; createdAt: string;
}
export interface ProjectEventRow {
  id: number; projectId: number; kind: string; detail: string;
  createdAt: string;
}
export interface PointRow {
  id: number; projectId: number; name: string;
  e: number; n: number; z: number | null;
  code: string | null; layer: string | null;
  source: string | null; accuracy: number | null;
  /** Free-text point description (field GPS captures); optional so
   *  stores/backups written before it existed stay valid. */
  description?: string | null;
}
export interface NoteRow {
  id: number; title: string; body: string; projectId: number | null;
  isExample: boolean; createdAt: string; updatedAt: string;
}
export interface TaskRow {
  id: number; title: string; done: boolean; dueDate: string;
  projectId: number | null; isExample: boolean; createdAt: string;
}
export interface CalculationRow {
  id: number; type: string; title: string; projectId: number | null;
  /** Offline-queue idempotency key: flushing the same queued report
   *  twice (e.g. the tab died after saving, before dequeuing) must
   *  not create a duplicate report. */
  queueId?: string;
  schemaVersion: number;
  inputs: Record<string, unknown>; results: Record<string, unknown>;
  isExample: boolean; createdAt: string;
}
export interface JobRow {
  id: number; name: string; projectId: number | null;
  isExample: boolean; createdAt: string;
}
export interface QuantityItemRow {
  id: number; jobId: number; name: string; unit: string;
  qty: number; unitPrice: number;
}
export interface EquipmentRow {
  id: number;
  category: "total-station" | "gps" | "level" | "prism" | "tripod" | "accessories";
  name: string; model: string; serial: string; count: number;
  calibrationDue: string; notes: string; isExample: boolean;
}
export interface LibraryRow {
  id: number; name: string;
  folder: "pdf" | "images" | "reports" | "points" | "examples";
  kind: string; link: string; sizeLabel: string;
  blobKey: string | null; mimeType: string | null;
  sizeBytes: number | null; notesJson: string | null;
  isExample: boolean; deletedAt: string | null; createdAt: string;
}
export interface SketchRow {
  id: number; name: string; strokesJson: string;
  isExample: boolean; createdAt: string; updatedAt: string;
}
export interface BenchmarkRow {
  id: number; projectId: number; name: string;
  kind: "benchmark" | "control" | "station" | "boundary";
  status: "good" | "check" | "damaged" | "missing";
  e: number; n: number; z: number | null; description: string;
  photoBlobKey: string | null; photoMimeType: string | null;
  photoName: string; createdAt: string; updatedAt: string;
}
export interface SiteNoteRow {
  id: number; projectId: number | null;
  title: string; body: string; reminderDate: string;
  photoBlobKey: string | null; photoMimeType: string | null;
  photoName: string;
  audioBlobKey: string | null; audioMimeType: string | null;
  audioName: string; audioDurationSecs: number | null;
  createdAt: string; updatedAt: string;
}

export interface SettingsRow {
  coordDecimals: number;
  angleUnit: "dms" | "decimal" | "grad";
  language: "ar" | "fr" | "en";
  prefs: Record<string, unknown>;
  lastBackupAt: string | null;
  companyName: string;
  companyLogoBlobKey: string | null;
  subscriptionStatus: "free" | "trial" | "pro";
  trialStartedAt: string | null;
  subscriptionPlan: "none" | "monthly" | "yearly";
  previewMode: boolean;
}

export interface Store {
  version: 1;
  /** Monotonic write revision. Two tabs share one localStorage
   *  document; the revision lets a save detect that another tab
   *  wrote since this tab loaded, so the two states are merged
   *  instead of the stale tab silently overwriting the newer one.
   *  Optional so stores/backups written before it existed stay valid. */
  rev?: number;
  projects: ProjectRow[];
  clients: ClientRow[];
  attachments: AttachmentRow[];
  projectEvents: ProjectEventRow[];
  points: PointRow[];
  notes: NoteRow[];
  tasks: TaskRow[];
  calculations: CalculationRow[];
  jobs: JobRow[];
  quantityItems: QuantityItemRow[];
  equipment: EquipmentRow[];
  library: LibraryRow[];
  sketches: SketchRow[];
  benchmarks: BenchmarkRow[];
  siteNotes: SiteNoteRow[];
  expenses: ExpenseRow[];
  settings: SettingsRow;
  nextId: Record<string, number>;
}

const STORE_KEY = "topox-cloud-db-v1";

let cache: Store | null = null;

export function nowIso(): string {
  return new Date().toISOString();
}

const COLLECTIONS = [
  "projects", "clients", "attachments", "projectEvents", "points",
  "notes", "tasks", "calculations", "jobs", "quantityItems", "equipment",
  "library", "sketches", "benchmarks", "siteNotes", "expenses",
] as const;

/** Repair a parsed store in place: missing/corrupt collections become
 *  empty arrays instead of crashing every screen. Returns null when
 *  the value is not a recognisable v1 store at all. */
export function normalizeStore(parsed: unknown): Store | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const store = parsed as Store;
  if (store.version !== 1 || !store.settings
    || typeof store.settings !== "object" || Array.isArray(store.settings)) {
    return null;
  }
  for (const key of COLLECTIONS) {
    const rows = store[key] as unknown;
    const seen = new Set<number>();
    (store as unknown as Record<string, unknown>)[key] = Array.isArray(rows)
      ? rows.filter((r) => {
          if (!r || typeof r !== "object" || Array.isArray(r)) return false;
          const id = (r as { id?: unknown }).id;
          // Duplicate/non-numeric ids make edit/delete hit the wrong
          // record. Keep the first valid row; invalid rows cannot be
          // addressed safely by any screen.
          if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || seen.has(id)) {
            return false;
          }
          seen.add(id);
          return true;
        })
      : [];
  }
  if (!store.nextId || typeof store.nextId !== "object" || Array.isArray(store.nextId)) {
    store.nextId = {};
  }
  for (const [key, value] of Object.entries(store.nextId)) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
      delete store.nextId[key];
    }
  }
  // A missing/reset counter must never reissue an existing id.
  resyncIds(store);
  if (!store.settings.prefs || typeof store.settings.prefs !== "object"
    || Array.isArray(store.settings.prefs)) {
    store.settings.prefs = {};
  }
  return store;
}


// ---------- multi-tab conflict resolution ----------
//
// One localStorage document, possibly several tabs (installed PWA +
// browser tab is the common field case). Each tab holds an in-memory
// copy; without this, whichever tab saved last silently erased the
// other tab's work. saveStore() now compares revisions: if the
// persisted document is newer than the base this tab loaded, the two
// are merged three-way against that base instead of overwritten.
//
// Rules (data-loss-averse):
// - a row added on either side survives;
// - a row edited on both sides: the later updatedAt wins (ties and
//   rows without timestamps: this tab's edit, the one being saved);
// - a row deleted on one side and untouched on the other: deleted;
// - a row deleted on one side and edited on the other: the edit
//   survives (resurrecting is recoverable, losing work is not);
// - settings follow the same untouched-vs-changed rule;
// - id counters take the maximum, so merged rows never collide.

export interface StoreBase {
  rev: number;
  settingsJson: string;
  /** collection -> id -> content hash at load/last save */
  rows: Map<string, Map<number, string>>;
}

function rowHash(row: unknown): string {
  const text = JSON.stringify(row) ?? "";
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function createStoreBase(store: Store): StoreBase {
  const rows = new Map<string, Map<number, string>>();
  for (const key of COLLECTIONS) {
    const map = new Map<number, string>();
    for (const row of store[key] as { id: number }[]) map.set(row.id, rowHash(row));
    rows.set(key, map);
  }
  return { rev: store.rev ?? 0, settingsJson: JSON.stringify(store.settings), rows };
}

function rowTime(row: { updatedAt?: unknown; createdAt?: unknown }): string {
  if (typeof row.updatedAt === "string") return row.updatedAt;
  if (typeof row.createdAt === "string") return row.createdAt;
  return "";
}

/** Three-way merge of this tab's store with a newer persisted one. */
export function mergeStores(local: Store, persisted: Store, base: StoreBase): Store {
  const merged = persisted;
  for (const key of COLLECTIONS) {
    const baseRows = base.rows.get(key) ?? new Map<number, string>();
    const localById = new Map((local[key] as { id: number }[]).map((r) => [r.id, r]));
    const persistedById = new Map((persisted[key] as { id: number }[]).map((r) => [r.id, r]));
    const out: { id: number }[] = [];
    for (const id of new Set([...localById.keys(), ...persistedById.keys()])) {
      const l = localById.get(id);
      const p = persistedById.get(id);
      const baseHash = baseRows.get(id);
      if (l && p) {
        out.push(rowTime(p as { updatedAt?: unknown }) > rowTime(l as { updatedAt?: unknown }) ? p : l);
      } else if (l) {
        // Only here: added by this tab, or deleted by the other.
        if (baseHash === undefined || rowHash(l) !== baseHash) out.push(l);
      } else if (p) {
        // Only there: added by the other tab, or deleted by this one.
        if (baseHash === undefined || rowHash(p) !== baseHash) out.push(p);
      }
    }
    out.sort((a, b) => a.id - b.id);
    (merged as unknown as Record<string, unknown>)[key] = out;
  }
  // Settings: whichever side actually changed them wins; if both
  // did, this tab's save is the later intent.
  if (JSON.stringify(local.settings) !== base.settingsJson) {
    merged.settings = local.settings;
  }
  merged.nextId = { ...persisted.nextId };
  for (const [key, value] of Object.entries(local.nextId)) {
    merged.nextId[key] = Math.max(merged.nextId[key] ?? 1, value);
  }
  resyncIds(merged);
  merged.rev = Math.max(local.rev ?? 0, persisted.rev ?? 0);
  return merged;
}

let base: StoreBase | null = null;
let storageListenerInstalled = false;

/** Another tab wrote the store: drop this tab's stale copy and let
 *  the UI refetch, instead of editing (and later overwriting) old
 *  data. Mutations save synchronously, so there is no unsaved local
 *  state to lose here. */
function installStorageListener(): void {
  if (storageListenerInstalled || typeof window === "undefined"
    || typeof window.addEventListener !== "function") return;
  storageListenerInstalled = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== STORE_KEY) return;
    cache = null;
    base = null;
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new Event("topox:data-changed"));
    }
  });
}

/** Load the store, seeding the labelled training data on first run.
 *  An unrecognisable saved value is preserved under a recovery key
 *  before seeding, so a corrupt write never silently destroys the
 *  only copy of the user's data. */
export function loadStore(seed: () => Store): Store {
  installStorageListener();
  if (cache) return cache;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORE_KEY);
    if (raw) {
      const normalized = normalizeStore(JSON.parse(raw) as unknown);
      if (normalized) {
        cache = normalized;
        base = createStoreBase(cache);
        return cache;
      }
    }
  } catch {
    // corrupted/unavailable storage: preserve below, then seed
  }
  if (raw) {
    try {
      const recoveryKey = `${STORE_KEY}-recovery`;
      if (!window.localStorage.getItem(recoveryKey)) {
        window.localStorage.setItem(recoveryKey, raw);
      }
    } catch { /* storage unavailable/full: seeding still proceeds */ }
  }
  cache = seed();
  base = createStoreBase(cache);
  saveStore();
  return cache;
}

export function saveStore(): void {
  if (!cache) return;
  // Conflict check first: if another tab persisted a newer revision
  // since this tab's base, merge instead of silently overwriting it.
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const persisted = raw ? normalizeStore(JSON.parse(raw) as unknown) : null;
    if (persisted && base && (persisted.rev ?? 0) > base.rev) {
      cache = mergeStores(cache, persisted, base);
    }
  } catch { /* unreadable persisted copy: the write below decides */ }
  cache.rev = Math.max(cache.rev ?? 0, base?.rev ?? 0) + 1;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(cache));
    base = createStoreBase(cache);
  } catch {
    // Roll the in-memory cache back to the last persisted document.
    // Otherwise a mutation that reported failure would silently appear
    // in the UI and could be persisted by a later unrelated save.
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      const persisted = raw ? normalizeStore(JSON.parse(raw) as unknown) : null;
      if (persisted) {
        cache = persisted;
        base = createStoreBase(cache);
      }
    } catch { /* keep the error below; storage is unavailable/full */ }
    throw new Error(
      "مساحة التخزين المحلية ممتلئة. صدّر نسخة احتياطية من الإعدادات ثم احذف بعض البيانات أو الملفات.",
    );
  }
}

export function replaceStore(next: Store): void {
  // Deliberate whole-store replacement (backup import): adopt the
  // persisted revision as the base so saveStore treats this as the
  // newest intent and does not merge the pre-import data back in.
  let persistedRev = 0;
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const persisted = raw ? normalizeStore(JSON.parse(raw) as unknown) : null;
    persistedRev = persisted?.rev ?? 0;
  } catch { /* no readable persisted copy */ }
  next.rev = persistedRev;
  cache = next;
  base = createStoreBase(next);
  saveStore();
}

/** Next auto-increment id for a collection (never reuses deleted ids). */
export function nextId(store: Store, collection: string): number {
  const current = store.nextId[collection] ?? 1;
  store.nextId[collection] = current + 1;
  return current;
}

/** After a backup import, keep counters ahead of every imported id. */
export function resyncIds(store: Store): void {
  const collections: [string, { id: number }[]][] = [
    ["projects", store.projects], ["clients", store.clients],
    ["attachments", store.attachments], ["projectEvents", store.projectEvents],
    ["points", store.points], ["notes", store.notes], ["tasks", store.tasks],
    ["calculations", store.calculations], ["jobs", store.jobs],
    ["quantityItems", store.quantityItems], ["equipment", store.equipment],
    ["library", store.library], ["sketches", store.sketches],
    ["benchmarks", store.benchmarks], ["siteNotes", store.siteNotes],
    ["expenses", store.expenses ?? []],
  ];
  for (const [name, rows] of collections) {
    const max = rows.reduce((m, r) => Math.max(m, Number.isSafeInteger(r.id) ? r.id : 0), 0);
    const current = store.nextId[name];
    store.nextId[name] = Math.max(Number.isSafeInteger(current) ? (current as number) : 1, max + 1);
  }
}

export function logProjectEvent(
  store: Store, projectId: number, kind: string, detail = "",
): void {
  if (!projectId) return;
  store.projectEvents.push({
    id: nextId(store, "projectEvents"), projectId, kind,
    detail: detail.slice(0, 300), createdAt: nowIso(),
  });
}

// ---------- file bytes in IndexedDB ----------

const IDB_NAME = "topox-cloud-files";
const IDB_STORE = "files";

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
  });
}

async function idbTx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openIdb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode);
      const req = run(tx.objectStore(IDB_STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
    });
  } finally {
    db.close();
  }
}

export async function putBlob(key: string, blob: Blob): Promise<void> {
  try {
    await idbTx("readwrite", (s) => s.put(blob, key));
  } catch (e) {
    if (e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22)) {
      throw new Error("مساحة التخزين على هاتفك ممتلئة. احذف ملفات من المكتبة أو حرّر مساحة على الجهاز ثم حاول مرة أخرى.");
    }
    throw e;
  }
}

/** Stored file bytes, or null when missing/unavailable. */
export async function getBlob(key: string | null | undefined): Promise<Blob | null> {
  if (!key) return null;
  try {
    return (await idbTx<Blob | undefined>("readonly", (s) => s.get(key))) ?? null;
  } catch {
    return null;
  }
}

export async function deleteBlob(key: string | null | undefined): Promise<void> {
  if (!key) return;
  urlCache.delete(key);
  try {
    await idbTx("readwrite", (s) => s.delete(key));
  } catch {
    // row change stands even if byte cleanup fails
  }
}

const urlCache = new Map<string, string>();

/** MIME types that may be served inline from a blob: URL.
 *  A blob: URL inherits the app origin, so opening an uploaded
 *  HTML/SVG/XML/JS file as a document would run its script with
 *  full access to localStorage/IndexedDB (stored XSS via a file a
 *  colleague sent). Anything not on this list is re-wrapped as
 *  application/octet-stream, so the browser downloads it instead
 *  of rendering/executing it. Raster images, PDF, audio and video
 *  keep their inline preview; SVG deliberately does not. */
const INLINE_SAFE_MIME = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
  "image/bmp", "image/x-icon", "image/vnd.microsoft.icon",
  "application/pdf",
  "audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/x-wav",
  "audio/webm", "audio/aac", "audio/flac",
  "video/mp4", "video/webm", "video/ogg",
]);

export function safeBlobMimeType(mimeType: string | null | undefined): string {
  const clean = (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return INLINE_SAFE_MIME.has(clean) ? clean : "application/octet-stream";
}

/** Object URL for a stored file, or null when the bytes are missing.
 *  The blob is re-wrapped with a safe MIME type (see above) so a
 *  stored file can never execute as a same-origin document. */
export async function blobUrl(key: string | null): Promise<string | null> {
  if (!key) return null;
  const cached = urlCache.get(key);
  if (cached) return cached;
  try {
    const blob = await idbTx<Blob | undefined>("readonly", (s) => s.get(key));
    if (!blob) return null;
    const safe = safeBlobMimeType(blob.type);
    const served = safe === blob.type ? blob : new Blob([blob], { type: safe });
    const url = URL.createObjectURL(served);
    urlCache.set(key, url);
    return url;
  } catch {
    return null;
  }
}

/** Safety ceiling for attachments / library files (decoded bytes):
 *  100 MB, aligned with the CAD reader. The real limit is the
 *  device storage quota (see estimateDeviceStorage). */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** Decode a base64 upload into a Blob, enforcing the size ceiling. */
export function decodeUpload(dataBase64: string, mimeType: string): Blob {
  const clean = dataBase64.replace(/\s/g, "");
  const approx = Math.floor((clean.length * 3) / 4);
  if (approx > MAX_FILE_BYTES) {
    throw new Error("الملف أكبر من حد الأمان (100 MB للملف). قسّم الملف أو احفظه في ملفات هاتفك مباشرة.");
  }
  let bytes: Uint8Array;
  try {
    const binary = atob(clean);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  } catch {
    throw new Error("تعذّرت قراءة الملف المرفوع. جرّب ملفاً آخر.");
  }
  if (bytes.length === 0) throw new Error("الملف فارغ.");
  if (bytes.length > MAX_FILE_BYTES) {
    throw new Error("الملف أكبر من حد الأمان (100 MB للملف). قسّم الملف أو احفظه في ملفات هاتفك مباشرة.");
  }
  return new Blob([bytes.buffer as ArrayBuffer], { type: safeBlobMimeType(mimeType) });
}

/** Safe blob key for an uploaded file (keeps the extension). */
export function uploadBlobKey(prefix: string, name: string): string {
  const ext = (name.match(/\.[A-Za-z0-9]{1,10}$/)?.[0] ?? "").toLowerCase();
  return `${prefix}/${crypto.randomUUID()}${ext}`;
}
