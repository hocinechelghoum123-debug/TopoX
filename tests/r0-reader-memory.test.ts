// R0 subset B regression guards (reader memory):
//  1. Canvas getImageData painted-pixel diagnosis runs on the first
//     draw after a load (and the blank-recovery redraw) only — never
//     on pan/zoom/resize/magnifier draws.
//  2. The DWG engine is not preloaded when the reader mounts; it
//     loads on the first DWG open. The embedded, precached engine
//     (offline DWG) is preserved — only instantiation is deferred.
//  3. The conversion worker is recycled (terminated) after a huge
//     conversion to release the grown WASM heap, with the converted
//     DXF handed over as a Blob so «تنزيل DXF» keeps working; if the
//     worker still holds the bytes, recycling defers to
//     download/clear instead of breaking the download.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  HUGE_DXF_BYTES, LARGE_CAD_FILE_BYTES,
  shouldRecycleWorkerAfterConversion,
} from "../src/dwg";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");

describe("worker recycle threshold", () => {
  test("ordinary conversions keep the warm worker", () => {
    expect(shouldRecycleWorkerAfterConversion(1024, 2048)).toBe(false);
    expect(shouldRecycleWorkerAfterConversion(
      LARGE_CAD_FILE_BYTES, HUGE_DXF_BYTES,
    )).toBe(false);
  });

  test("huge input or huge converted DXF recycles", () => {
    // BENCHMARKS MRU shape: 26 MB DWG -> 221 MB DXF.
    expect(shouldRecycleWorkerAfterConversion(
      26 * 1024 * 1024, 221 * 1024 * 1024,
    )).toBe(true);
    expect(shouldRecycleWorkerAfterConversion(
      LARGE_CAD_FILE_BYTES + 1, 1024,
    )).toBe(true);
    expect(shouldRecycleWorkerAfterConversion(
      1024, HUGE_DXF_BYTES + 1,
    )).toBe(true);
  });
});

describe("canvas diagnosis is first-draw only", () => {
  const render = read("src/dxf/render.tsx");
  const screen = read("src/dxf/DxfScreen.tsx");

  test("getImageData is gated by the diagnosis request + one-shot guard", () => {
    expect(render).toContain("diagnosePainted?: boolean");
    expect(render).toContain("paintedPixels: number | null");
    const sampleAt = render.indexOf("ctx.getImageData");
    expect(sampleAt).toBeGreaterThan(-1);
    // The only getImageData call sits behind both guards.
    expect(render.match(/ctx\.getImageData\(/g)).toHaveLength(1);
    const before = render.slice(0, sampleAt);
    expect(before).toContain("if (diagnoseRef.current");
    expect(before).toContain("sampled.entities === entities");
    expect(before).toContain("sampled.strokeBoost === strokeBoost");
    // Unsampled draws report null (unknown), never 0 (blank).
    expect(render).toContain("let paintedPixels: number | null = null;");
  });

  test("screen requests diagnosis only while a blank check is pending", () => {
    expect(screen).toContain(
      "diagnosePainted={pendingBlankCheckRef.current}",
    );
    // Exactly one canvas diagnoses: the main preview, not the magnifier.
    expect(screen.match(/diagnosePainted=/g)).toHaveLength(1);
    // Null (unsampled) must not read as blank in the recovery check.
    expect(screen).toContain("stats.paintedPixels === 0");
    expect(screen).not.toContain("!stats.paintedPixels");
  });
});

describe("no DWG engine preload on reader mount", () => {
  const screen = read("src/dxf/DxfScreen.tsx");
  const dwg = read("src/dwg.ts");
  const worker = read("src/dwg-worker.ts");

  test("reader mount does not load the engine", () => {
    expect(screen).not.toContain("preloadDwgConverter");
    expect(dwg).not.toContain("export async function preloadDwgConverter");
    expect(dwg).not.toContain('{ type: "preload" }');
    expect(worker).not.toContain('data.type === "preload"');
  });

  test("first DWG open loads the engine (worker, then main fallback)", () => {
    expect(dwg).toContain('{ type: "load-engine" }');
    expect(worker).toContain('data.type === "load-engine"');
    // Both DWG entry points go through ensureEngineWorker.
    expect(dwg.match(/await ensureEngineWorker\(log\)/g)).toHaveLength(2);
    expect(screen).toContain("convertDwgAndOpen(");
  });

  test("embedded offline engine is preserved, only deferred", () => {
    const engine = read("src/dwgEngine.ts");
    expect(engine).toContain(
      'LIBREDWG_WASM_DATA_URL = "/engine/libredwg-wasm-gzip.js"',
    );
    expect(engine.indexOf("embedded (offline)")).toBeLessThan(
      engine.indexOf("LIBREDWG_WASM_URLS.map"),
    );
    expect(engine).toContain("first DWG file is");
  });
});

describe("worker recycle after huge conversion", () => {
  const dwg = read("src/dwg.ts");
  const worker = read("src/dwg-worker.ts");
  const screen = read("src/dxf/DxfScreen.tsx");

  test("huge DXF returns as a Blob handle, bytes not held", () => {
    expect(worker).toContain(
      'dxfBlob = new Blob([bytes as BlobPart], { type: "application/dxf" });',
    );
    expect(worker).toContain("workerHeldDxf, dxfBlob,");
    expect(dwg).toContain("dxfBlob: Blob | null;");
    // Download uses the handed-over Blob first.
    expect(screen).toContain("dxfBlob: result.dxfBlob ??");
  });

  test("recycle terminates the session on every huge-convert path", () => {
    expect(dwg).toContain("function recycleWorkerAfterHugeConversion(");
    // convertDwgToDxf bytes + convertDwgAndOpen bytes/parsed/parse-error.
    expect(
      dwg.match(/recycleWorkerAfterHugeConversion\(\n\s+session,/g),
    ).toHaveLength(4);
    expect(dwg).toContain(
      'dropWorkerSession("recycled after huge conversion")',
    );
    expect(dwg).toContain("workerSession.worker.terminate()");
    // Ordinary files keep the warm worker (threshold-gated).
    expect(dwg).toContain(
      "if (!shouldRecycleWorkerAfterConversion(inputBytes, dxfBytes)) return;",
    );
  });

  test("worker-held DXF defers recycling to download/clear", () => {
    expect(dwg).toContain("recycleAfterDxfRelease");
    expect(dwg).toContain("session.recycleAfterDxfRelease = true;");
    // Both release points recycle.
    expect(
      dwg.match(/recycling worker after huge conversion \(DXF (downloaded|cleared)\)/g),
    ).toHaveLength(2);
  });
});
