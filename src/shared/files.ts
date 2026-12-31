// Client-side upload preparation: images are downscaled/recompressed
// on-device (phone photos are huge), other files pass through as-is
// and are stored as Blobs in IndexedDB on the phone — never uploaded
// to a server. The old artificial 8 MB ceiling is gone: the safety
// ceiling is 100 MB per file (aligned with the CAD reader), and the
// real limit is the device storage quota the browser reports.

import { bytesToBase64 } from "./base64";

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export interface PreparedUpload {
  name: string;
  mimeType: string;
  /** Direct Blob for IndexedDB (no base64 copy in memory). */
  blob: Blob;
  /** Legacy generated-file path; empty for picked files. */
  dataBase64: string;
  sizeBytes: number;
}


async function compressImage(file: File): Promise<{ blob: Blob; name: string } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1920;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 1_500_000) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return null;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return { blob, name };
  } catch {
    return null;
  }
}

/** Prepare a picked file for upload; throws a user-facing Arabic message. */
export async function prepareUpload(file: File): Promise<PreparedUpload> {
  let blob: Blob = file;
  let name = file.name || "file";
  let mimeType = file.type || "application/octet-stream";
  if (mimeType.startsWith("image/") && mimeType !== "image/gif") {
    const compressed = await compressImage(file);
    if (compressed) {
      blob = compressed.blob;
      name = compressed.name;
      mimeType = "image/jpeg";
    }
  }
  if (blob.size === 0) throw new Error("الملف فارغ.");
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("الملف أكبر من حد الأمان (100 MB للملف). قسّم الملف أو احفظه في ملفات هاتفك مباشرة.");
  }
  return {
    name: name.slice(0, 200),
    mimeType,
    blob,
    dataBase64: "",
    sizeBytes: blob.size,
  };
}

/** Base64 for generated text files (e.g. converted DXF saved to library). */
export function textToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export interface DeviceStorageEstimate {
  usageBytes: number | null;
  quotaBytes: number | null;
  freeBytes: number | null;
  persisted: boolean | null;
}

/** Real browser-reported storage quota for this app on this phone
 *  (navigator.storage.estimate). Nulls when the browser won't say —
 *  the UI must then say so instead of inventing a number. */
export async function estimateDeviceStorage(): Promise<DeviceStorageEstimate> {
  try {
    const storage = navigator.storage;
    if (!storage?.estimate) return { usageBytes: null, quotaBytes: null, freeBytes: null, persisted: null };
    const [estimate, persisted] = await Promise.all([
      storage.estimate(),
      storage.persisted ? storage.persisted().catch(() => null) : Promise.resolve(null),
    ]);
    const usage = typeof estimate.usage === "number" ? estimate.usage : null;
    const quota = typeof estimate.quota === "number" ? estimate.quota : null;
    return {
      usageBytes: usage,
      quotaBytes: quota,
      freeBytes: usage !== null && quota !== null ? Math.max(0, quota - usage) : null,
      persisted,
    };
  } catch {
    return { usageBytes: null, quotaBytes: null, freeBytes: null, persisted: null };
  }
}

/** Ask the browser to keep TOPOX storage persistent (best effort;
 *  the browser decides, often based on installation/engagement). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export type SaveToPhoneMethod = "share" | "download";

/** Save a Blob into the phone's Files/Downloads: the system share
 *  sheet when file sharing is available (iOS: «Save to Files»),
 *  otherwise a normal browser download. Nothing leaves the device
 *  unless the user picks a destination in the share sheet. */
export async function saveBlobToPhone(
  blob: Blob, filename: string,
): Promise<SaveToPhoneMethod> {
  const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title?: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: filename });
    return "share";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "download";
}

/** Library folder/kind guessed from a file name + mime type. */
export function guessLibraryFolder(
  name: string, mimeType: string,
): { folder: "pdf" | "images" | "reports" | "points" | "examples"; kind: string } {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  if (mimeType.startsWith("image/")) return { folder: "images", kind: "صورة" };
  if (ext === "pdf" || mimeType === "application/pdf") return { folder: "pdf", kind: "PDF" };
  if (ext === "dxf") return { folder: "points", kind: "DXF" };
  if (ext === "dwg") return { folder: "points", kind: "DWG" };
  if (ext === "xlsx" || ext === "xls") return { folder: "reports", kind: "XLSX" };
  if (ext === "csv") return { folder: "points", kind: "CSV" };
  if (ext === "txt") return { folder: "points", kind: "TXT" };
  if (ext === "kml") return { folder: "points", kind: "KML" };
  if (ext === "kmz") return { folder: "points", kind: "KMZ" };
  return { folder: "pdf", kind: "أخرى" };
}
