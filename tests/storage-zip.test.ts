// Phone storage (2026-12-31): no artificial 8 MB library ceiling,
// files live in IndexedDB on the phone, real quota is shown, and a
// full ZIP backup (with attachments) saves to Files/Downloads.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MAX_UPLOAD_BYTES, formatBytes } from "../src/shared/files";
import { MAX_FILE_BYTES } from "../src/local/store";
import { safeZipEntryName, zipBlob } from "../src/export/zip";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("library/attachment ceiling", () => {
  test("100 MB safety ceiling, not 8 MB, in both layers", () => {
    expect(MAX_UPLOAD_BYTES).toBe(100 * 1024 * 1024);
    expect(MAX_FILE_BYTES).toBe(100 * 1024 * 1024);
    for (const path of [
      "src/library/Library.tsx", "src/projects/Projects.tsx",
      "src/field/PlanFiles.tsx", "src/shared/files.ts", "src/local/store.ts",
    ]) {
      expect(read(path)).not.toContain("الحد 8 MB");
      expect(read(path)).toContain("100 MB");
    }
  });
  test("picked files go to IndexedDB as Blobs, no base64 copy, no server", () => {
    const files = read("src/shared/files.ts");
    expect(files).toContain("blob,");
    expect(files).not.toContain("dataBase64: bytesToBase64(bytes)");
    expect(read("src/api.ts")).toContain("upload.blob");
    expect(read("src/local/store.ts")).toContain("QuotaExceededError");
    expect(read("src/local/store.ts")).toContain("مساحة التخزين على هاتفك ممتلئة");
  });
  test("real device quota is shown, honestly", () => {
    const files = read("src/shared/files.ts");
    expect(files).toContain("navigator.storage");
    expect(files).toContain("estimateDeviceStorage");
    expect(files).toContain("saveBlobToPhone");
    expect(files).toContain("canShare");
    const quota = read("src/shared/StorageQuota.tsx");
    expect(quota).toContain("لا خادم");
    expect(read("src/library/Library.tsx")).toContain("StorageQuotaLine");
    expect(read("src/settings/Settings.tsx")).toContain("StorageQuotaLine");
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });
});

describe("full ZIP backup to the phone", () => {
  test("zipBlob builds a valid stored ZIP with unique safe names", async () => {
    const blob = await zipBlob([
      { name: "topox-backup.json", blob: new Blob(['{"app":"TOPOX"}']) },
      { name: "attachments/../evil.txt", blob: new Blob(["hello"]) },
      { name: "attachments/evil.txt", blob: new Blob(["world"]) },
      { name: "attachments/evil.txt", blob: new Blob(["again"]) },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Local header + end-of-central-directory signatures.
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const tail = bytes.slice(bytes.length - 22);
    expect([...tail.slice(0, 4)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("topox-backup.json");
    expect(text).toContain("attachments/evil.txt");
    expect(text).toContain("attachments/evil (2).txt");
    expect(text).not.toContain("../evil");
    expect(safeZipEntryName("/etc/passwd")).toBe("etc/passwd");
  });
  test("prefs builds ZIP with attachments + manifest, Settings saves to phone", () => {
    const prefs = read("src/prefs.ts");
    expect(prefs).toContain("buildFullBackupZip");
    expect(prefs).toContain("attachments/");
    expect(prefs).toContain("library/");
    expect(prefs).toContain("manifest.json");
    expect(prefs).toContain("fileBytesIncluded: true");
    expect(prefs).toContain("saveFullBackupToPhone");
    const settings = read("src/settings/Settings.tsx");
    expect(settings).toContain("حفظ على الهاتف — نسخة كاملة ZIP مع المرفقات");
    expect(settings).toContain("Save to phone — full ZIP backup with attachments");
  });
});
