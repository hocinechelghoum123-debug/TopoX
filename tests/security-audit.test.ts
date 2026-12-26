// Cybersecurity audit regressions (2026-12-26): blob-URL stored XSS,
// zip bombs, unbounded untrusted parsers, backup bounds.
import { describe, expect, test } from "bun:test";
import { safeBlobMimeType, decodeUpload } from "../src/local/store";
import { inflateRawCapped } from "../src/shared/inflate";
import {
  extractKmzKml, parseKmlFeatures, parsePointText,
  MAX_IMPORTED_POINTS,
} from "../src/field/fieldTools";
import { api } from "../src/api";

describe("safeBlobMimeType (blob: stored XSS)", () => {
  test("executable/document types become octet-stream", () => {
    for (const m of ["text/html", "image/svg+xml", "application/xhtml+xml",
      "text/javascript", "application/javascript", "text/xml",
      "application/xml", "text/plain", "text/html;charset=utf-8", "", null]) {
      expect(safeBlobMimeType(m as string)).toBe("application/octet-stream");
    }
  });
  test("raster/pdf/audio/video keep inline preview", () => {
    for (const m of ["image/png", "image/jpeg", "application/pdf",
      "audio/mpeg", "video/mp4"]) {
      expect(safeBlobMimeType(m)).toBe(m);
    }
  });
  test("decodeUpload stores the safe type", () => {
    const blob = decodeUpload(btoa("<script>1</script>"), "text/html");
    expect(blob.type).toBe("application/octet-stream");
  });
});

describe("bounded inflation (zip bombs)", () => {
  async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([data as BlobPart]).stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  test("inflates under the cap", async () => {
    const data = new TextEncoder().encode("hello ".repeat(100));
    const out = await inflateRawCapped(await deflateRaw(data), 10_000);
    expect(out.length).toBe(data.length);
  });
  test("aborts over the cap instead of materialising the bomb", async () => {
    const bomb = await deflateRaw(new Uint8Array(5_000_000)); // zeros
    expect(bomb.length).toBeLessThan(50_000);
    await expect(inflateRawCapped(bomb, 1_000_000)).rejects.toThrow();
  });
  test("oversized KMZ container rejected before parsing", async () => {
    await expect(extractKmzKml(new Uint8Array(26 * 1024 * 1024)))
      .rejects.toThrow();
  });
});

describe("untrusted parser bounds", () => {
  test("oversized KML text rejected", () => {
    expect(() => parseKmlFeatures("x".repeat(25 * 1024 * 1024))).toThrow();
  });
  test("point text capped", () => {
    const lines = Array.from({ length: MAX_IMPORTED_POINTS + 5000 },
      (_, i) => `P${i} 500000 4000000 100`).join("\n");
    expect(parsePointText(lines).length).toBe(MAX_IMPORTED_POINTS);
  });
});

describe("backup bounds", () => {
  test("oversized collection rejected before touching data", async () => {
    await expect(api.importBackup({
      backup: { app: "TOPOX", points: Array.from({ length: 100_001 },
        (_, i) => ({ id: i + 1 })) },
    })).rejects.toThrow();
  });
  test("giant string field rejected", async () => {
    await expect(api.importBackup({
      backup: { app: "TOPOX", notes: [{ id: 1, body: "x".repeat(5_000_001) }] },
    })).rejects.toThrow();
  });
});
