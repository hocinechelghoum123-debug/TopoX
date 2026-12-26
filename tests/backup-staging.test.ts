// R0 subset A: backup excludes attachments/file bytes (trilingual
// warning + payload marker), and old file bytes are deleted only
// after the row change/import is persisted — a quota failure must
// leave rows and their bytes intact (no dangling references), while
// freshly uploaded bytes from a failed save are cleaned up.
import { describe, expect, test } from "bun:test";
import { api } from "../src/api";
import { BACKUP_FILE_BYTES_WARNING, buildBackupPayload } from "../src/prefs";
import type { Store } from "../src/local/store";

// ---- in-memory localStorage (with quota switch) + IndexedDB ----
const storage = new Map<string, string>();
let failWrites = false;
const localStorageMock = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (failWrites) throw new Error("QuotaExceededError");
    storage.set(k, v);
  },
  removeItem: (k: string) => { storage.delete(k); },
};

const blobs = new Map<string, unknown>();
const putKeys: string[] = [];
const deletedKeys: string[] = [];

function idbRequest<T>(run: () => T) {
  const req: {
    result: T | undefined; error: unknown;
    onsuccess: (() => void) | null; onerror: (() => void) | null;
  } = { result: undefined, error: null, onsuccess: null, onerror: null };
  queueMicrotask(() => {
    try {
      req.result = run();
      req.onsuccess?.();
    } catch (e) {
      req.error = e;
      req.onerror?.();
    }
  });
  return req;
}

const indexedDBMock = {
  open: () => idbRequest(() => ({
    transaction: () => ({
      objectStore: () => ({
        put: (blob: unknown, key: string) => idbRequest(() => {
          blobs.set(key, blob);
          putKeys.push(key);
          return key;
        }),
        delete: (key: string) => idbRequest(() => {
          blobs.delete(key);
          deletedKeys.push(key);
          return undefined;
        }),
        get: (key: string) => idbRequest(() => blobs.get(key)),
      }),
    }),
    close: () => {},
  })),
};

(globalThis as Record<string, unknown>).window = {
  localStorage: localStorageMock,
  indexedDB: indexedDBMock,
};

const persisted = (): Store =>
  JSON.parse(storage.get("topox-cloud-db-v1") ?? "{}") as Store;
const upload = (name: string, mimeType: string) => ({
  name, mimeType, dataBase64: btoa("hello-bytes"),
});
const lastPut = () => putKeys[putKeys.length - 1] as string;

describe("backup warning + payload", () => {
  test("warning is complete in Arabic, French and English", () => {
    expect(BACKUP_FILE_BYTES_WARNING).toHaveLength(3);
    const [ar, fr, en] = BACKUP_FILE_BYTES_WARNING;
    expect(ar).toContain("المرفقات");
    expect(fr).toContain("pièces jointes");
    expect(en).toContain("attachments");
    for (const text of BACKUP_FILE_BYTES_WARNING) {
      expect(text.length).toBeGreaterThan(40);
    }
    expect(new Set(BACKUP_FILE_BYTES_WARNING).size).toBe(3);
  });

  test("payload marks fileBytesIncluded false and has no attachments", () => {
    const state = {
      settings: {
        coordDecimals: 3, angleUnit: "dms", language: "ar", companyName: "Co",
      },
      projects: [{ id: 1 }], clients: [], projectEvents: [], points: [],
      notes: [], tasks: [], calculations: [], jobs: [], quantityItems: [],
      equipment: [], library: [{ id: 2, name: "plan.pdf" }], sketches: [],
      benchmarks: [], siteNotes: [], expenses: [],
      attachments: [{ id: 9, name: "must-not-be-exported.pdf" }],
    };
    const payload = buildBackupPayload(state as never, {} as never);
    expect(payload.fileBytesIncluded).toBe(false);
    expect("attachments" in payload).toBe(false);
    expect(payload.projects).toEqual([{ id: 1 }] as never);
    expect(payload.library).toEqual([{ id: 2, name: "plan.pdf" }] as never);
  });
});

// The api tests below share one store and run in order.
describe("staged blob deletion", () => {
  const keys: Record<string, string> = {};

  test("quota failure on deleteProject/import keeps old bytes + rows", async () => {
    await api.uploadAttachment({ projectId: 1, ...upload("a.pdf", "application/pdf") });
    keys.attachment = lastPut();
    await api.saveBenchmark({
      id: null, projectId: 1, name: "BM1", kind: "benchmark", status: "good",
      e: 1, n: 2, z: null, description: "",
      photo: upload("bm.jpg", "image/jpeg"),
    });
    keys.benchmarkPhoto = lastPut();
    await api.saveSiteNote({
      id: null, projectId: 1, title: "Note", body: "", reminderDate: "",
      photo: upload("site.jpg", "image/jpeg"),
      audio: upload("site.m4a", "audio/mp4"),
    });
    keys.siteAudio = lastPut();
    keys.sitePhoto = putKeys[putKeys.length - 2] as string;
    await api.uploadLibraryFile({
      folder: "pdf", kind: "PDF", ...upload("plan.pdf", "application/pdf"),
    });
    keys.library = lastPut();
    await api.saveCompanyProfile({
      companyName: "Co", logo: upload("logo.png", "image/png"),
    });
    keys.logo = lastPut();
    for (const key of Object.values(keys)) expect(blobs.has(key)).toBe(true);

    failWrites = true;
    await expect(api.deleteProject({ id: 1 })).rejects.toThrow();
    expect(deletedKeys).not.toContain(keys.attachment);
    expect(deletedKeys).not.toContain(keys.benchmarkPhoto);
    expect(persisted().projects.map((p) => p.id)).toContain(1);
    expect(persisted().attachments).toHaveLength(1);
    expect(persisted().benchmarks).toHaveLength(1);

    const backup = {
      app: "TOPOX",
      projects: [{ id: 9, name: "Imported" }],
      benchmarks: [{
        id: 5, projectId: 9, name: "BM9", kind: "benchmark", status: "good",
        e: 3, n: 4, z: null, description: "",
      }],
      settings: { coordDecimals: 3, angleUnit: "dms", language: "ar", prefs: {} },
    };
    await expect(api.importBackup({ backup })).rejects.toThrow();
    for (const key of [
      keys.attachment, keys.benchmarkPhoto, keys.sitePhoto,
      keys.siteAudio, keys.library,
    ]) {
      expect(deletedKeys).not.toContain(key);
      expect(blobs.has(key)).toBe(true);
    }
    expect(persisted().projects.map((p) => p.id)).toContain(1);

    failWrites = false;
    const res = await api.importBackup({ backup });
    expect(res.projects).toBe(1);
    // Successful import deletes the staged old bytes — except the
    // company logo, which import has always kept.
    for (const key of [
      keys.attachment, keys.benchmarkPhoto, keys.sitePhoto,
      keys.siteAudio, keys.library,
    ]) {
      expect(deletedKeys).toContain(key);
      expect(blobs.has(key)).toBe(false);
    }
    expect(deletedKeys).not.toContain(keys.logo);
    expect(blobs.has(keys.logo)).toBe(true);
    expect(persisted().projects.map((p) => p.id)).toEqual([9]);
    expect(persisted().attachments).toEqual([]);
    expect(persisted().settings.companyLogoBlobKey).toBe(keys.logo);
  });

  test("quota failure replacing/removing files keeps old, cleans fresh", async () => {
    await api.saveBenchmark({
      id: 5, projectId: 9, name: "BM9", kind: "benchmark", status: "good",
      e: 3, n: 4, z: null, description: "",
      photo: upload("bm9.jpg", "image/jpeg"),
    });
    const oldPhoto = lastPut();

    failWrites = true;
    await expect(api.saveBenchmark({
      id: 5, projectId: 9, name: "BM9", kind: "benchmark", status: "good",
      e: 3, n: 4, z: null, description: "",
      photo: upload("bm9-new.jpg", "image/jpeg"),
    })).rejects.toThrow();
    const freshPhoto = lastPut();
    expect(freshPhoto).not.toBe(oldPhoto);
    expect(deletedKeys).toContain(freshPhoto); // orphan cleaned up
    expect(deletedKeys).not.toContain(oldPhoto); // old bytes intact
    expect(persisted().benchmarks[0].photoBlobKey).toBe(oldPhoto);

    await expect(api.saveCompanyProfile({
      companyName: "Co", logo: upload("logo-new.png", "image/png"),
    })).rejects.toThrow();
    expect(deletedKeys).toContain(lastPut());
    expect(deletedKeys).not.toContain(keys.logo);
    expect(persisted().settings.companyLogoBlobKey).toBe(keys.logo);

    failWrites = false;
    await api.saveBenchmark({
      id: 5, projectId: 9, name: "BM9", kind: "benchmark", status: "good",
      e: 3, n: 4, z: null, description: "", removePhoto: true,
    });
    expect(deletedKeys).toContain(oldPhoto);
    expect(persisted().benchmarks[0].photoBlobKey).toBeNull();

    await api.saveCompanyProfile({ companyName: "Co", removeLogo: true });
    expect(deletedKeys).toContain(keys.logo);
    expect(persisted().settings.companyLogoBlobKey).toBeNull();
  });

  test("site-note replace, attachment delete and upload are staged too", async () => {
    const note = await api.saveSiteNote({
      id: null, projectId: 9, title: "Field", body: "", reminderDate: "",
      photo: upload("f.jpg", "image/jpeg"),
      audio: upload("f.m4a", "audio/mp4"),
    });
    const oldAudio = lastPut();
    const oldPhoto = putKeys[putKeys.length - 2] as string;

    failWrites = true;
    await expect(api.saveSiteNote({
      id: note.id, projectId: 9, title: "Field", body: "", reminderDate: "",
      photo: upload("f2.jpg", "image/jpeg"),
      audio: upload("f2.m4a", "audio/mp4"),
    })).rejects.toThrow();
    expect(deletedKeys).toContain(putKeys[putKeys.length - 1]);
    expect(deletedKeys).toContain(putKeys[putKeys.length - 2]);
    expect(deletedKeys).not.toContain(oldPhoto);
    expect(deletedKeys).not.toContain(oldAudio);
    const savedNote = persisted().siteNotes.find((n) => n.id === note.id);
    expect(savedNote.photoBlobKey).toBe(oldPhoto);
    expect(savedNote.audioBlobKey).toBe(oldAudio);
    failWrites = false;

    const att = await api.uploadAttachment({
      projectId: 9, ...upload("b.pdf", "application/pdf"),
    });
    const attKey = lastPut();
    failWrites = true;
    await expect(api.deleteAttachment({ id: att.id })).rejects.toThrow();
    expect(deletedKeys).not.toContain(attKey);
    expect(persisted().attachments.map((a) => a.id)).toContain(att.id);

    await expect(api.uploadLibraryFile({
      folder: "pdf", kind: "PDF", ...upload("c.pdf", "application/pdf"),
    })).rejects.toThrow();
    expect(deletedKeys).toContain(lastPut()); // fresh orphan cleaned
    failWrites = false;

    await api.deleteAttachment({ id: att.id });
    expect(deletedKeys).toContain(attKey);
    expect(persisted().attachments.map((a) => a.id)).not.toContain(att.id);
    expect(
      persisted().projectEvents.some((e) => e.kind === "attachment-deleted"),
    ).toBe(true);

    await api.deleteSiteNote({ id: note.id });
    expect(deletedKeys).toContain(oldPhoto);
    expect(deletedKeys).toContain(oldAudio);
  });
});
