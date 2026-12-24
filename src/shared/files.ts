// Client-side upload preparation: images are downscaled/recompressed
// on-device (phone photos are huge), other files pass through as-is.
// The local data layer enforces the 8 MB ceiling again.

import { bytesToBase64 } from "./base64";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export interface PreparedUpload {
  name: string;
  mimeType: string;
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
    throw new Error("الملف كبير جداً (الحد 8 MB). صغّر الصورة أو قسّم الملف ثم حاول مرة أخرى.");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    name: name.slice(0, 200),
    mimeType,
    dataBase64: bytesToBase64(bytes),
    sizeBytes: bytes.length,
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
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
