// Regression guard for the 2026-12-26 iPhone failure: the QA
// security pass executed the hash-verified LibreDWG engine from
// blob: URLs (and spawned the conversion worker from a blob: URL),
// which WebKit refuses under the production CSP — Hocine's phone
// showed «تعذّر تحميل محرّك التحويل (LibreDWG)» for BENCHMARKS
// MRU.dwg on both the worker and main-thread paths. The engine JS is
// now self-hosted same-origin, the worker is a real same-origin
// module worker. The wasm binary is now embedded in the app
// (gzip+base64 text, precached) so opening a DWG never needs the
// internet (Hocine, 2026-12-26); the pinned CDN mirrors remain only
// as a last-resort fallback, SHA-384-verified either way.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");
const sha384 = (rel: string) =>
  createHash("sha384")
    .update(readFileSync(new URL(rel, root)))
    .digest("base64");

describe("DWG engine loading under production CSP (iOS regression)", () => {
  test("no blob: module import or blob: worker in the DWG path", () => {
    for (const rel of ["src/dwg.ts", "src/dwgEngine.ts", "src/dwg-worker.ts"]) {
      const src = read(rel);
      expect(src).not.toContain("createObjectURL");
      expect(src).not.toMatch(/import\([^)]*blob/);
    }
    // Same-origin module worker chunk, not a serialised blob source.
    expect(read("src/dwg.ts")).toContain(
      'new Worker(\n        new URL("./dwg-worker.ts", import.meta.url), { type: "module" },\n      )',
    );
    expect(read("src/dwg.ts")).not.toContain("WORKER_SOURCE");
  });

  test("engine JS is self-hosted unmodified at the pinned hashes", () => {
    expect(sha384("public/engine/dist/libredwg-web.js")).toBe(
      "gxXaeMArh2awp3ZaKe6mVmOs1sM0D1JJNgX0M6YBdLA7Ovh7kks7D6WMAWxjxLc9",
    );
    expect(sha384("public/engine/wasm/libredwg-web.js")).toBe(
      "7RhzzQfrUqap2XtgVDJAEFy0GUojuuotZ8uqDGHi9e6gxev9VNoS8bKPfqaNe7dY",
    );
    // dist imports the glue relative to itself: layout must preserve it.
    expect(read("public/engine/dist/libredwg-web.js")).toContain(
      "../wasm/libredwg-web.js",
    );
    expect(read("src/dwgEngine.ts")).toContain(
      'LIBREDWG_ENGINE_URL = "/engine/dist/libredwg-web.js"',
    );
  });

  test("embedded wasm is primary, CDN only fallback, SHA-384-verified", () => {
    const src = read("src/dwgEngine.ts");
    expect(src).toContain(
      'LIBREDWG_WASM_DATA_URL = "/engine/libredwg-wasm-gzip.js"',
    );
    // Embedded source is listed before the CDN mirrors.
    expect(src.indexOf("embedded (offline)")).toBeLessThan(
      src.indexOf("LIBREDWG_WASM_URLS.map"),
    );
    expect(src).toContain(
      "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
    );
    expect(src).toContain(
      "https://unpkg.com/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
    );
    expect(src).toContain(
      '"sJRENxbcwelFRVD5oVlhaWX+IvUm8f2o+67EcFjhH6ur3OPyHsFBsbpt4IUKdNJs"',
    );
    expect(src).toContain("integrity check failed");
    expect(src).toContain('new Decomp("gzip")');
  });

  test("embedded wasm data decodes to the pinned wasm digest", async () => {
    const mod = (await import(
      "../public/engine/libredwg-wasm-gzip.js"
    )) as { default: string };
    const wasm = gunzipSync(Buffer.from(mod.default, "base64"));
    expect(wasm.length).toBe(7_880_690);
    expect(wasm.subarray(0, 4)).toEqual(Buffer.from([0, 0x61, 0x73, 0x6d]));
    expect(createHash("sha384").update(wasm).digest("base64")).toBe(
      "sJRENxbcwelFRVD5oVlhaWX+IvUm8f2o+67EcFjhH6ur3OPyHsFBsbpt4IUKdNJs",
    );
  });

  test("embedded wasm actually converts the sample DWG offline", async () => {
    const [{ default: base64 }, engine, { testDwgBuffer }] = await Promise.all([
      import("../public/engine/libredwg-wasm-gzip.js") as Promise<{ default: string }>,
      import("../public/engine/dist/libredwg-web.js") as Promise<{
        LibreDwg: { createByWasmInstance: (i: unknown) => {
          dwg_write_dxf: (b: ArrayBuffer) => Uint8Array | null;
        } };
        createModule: (o: { wasmBinary: ArrayBuffer }) => Promise<unknown>;
      }>,
      import("../src/dwgSample"),
    ]);
    const wasm = gunzipSync(Buffer.from(base64, "base64"));
    const instance = await engine.createModule({
      wasmBinary: wasm.buffer.slice(
        wasm.byteOffset, wasm.byteOffset + wasm.byteLength,
      ) as ArrayBuffer,
    });
    const out = engine.LibreDwg.createByWasmInstance(instance)
      .dwg_write_dxf(testDwgBuffer());
    expect(out).not.toBeNull();
    expect(out?.length).toBe(85_746);
    const head = new TextDecoder().decode(out?.subarray(0, 64));
    expect(head).toContain("SECTION");
  });

  test("CSP allows same-origin worker/engine, CDN wasm fetch, pdf/ocr workers", () => {
    const vercel = JSON.parse(read("vercel.json")) as {
      headers: { headers: { key: string; value: string }[] }[];
    };
    const csp = vercel.headers[0]?.headers.find(
      (h) => h.key === "Content-Security-Policy",
    )?.value ?? "";
    // Engine JS + worker chunk: same-origin.
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("worker-src 'self'");
    // WebKit has no worker-src: child-src is its fallback.
    expect(csp).toContain("child-src 'self'");
    // pdf.js / Tesseract workers + scripts still come from the CDNs.
    expect(csp).toContain(
      "worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com",
    );
    // Wasm fetch (connect-src) to exactly the two pinned mirrors.
    expect(csp).toContain(
      "connect-src 'self' blob: data: https://cdn.jsdelivr.net https://unpkg.com",
    );
    // Wasm compilation + emscripten Function() in the glue.
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
  });

  test("whole engine incl. embedded wasm is precached + prepare list", () => {
    const vite = read("vite.config.ts");
    expect(vite).toContain('"/engine/dist/libredwg-web.js"');
    expect(vite).toContain('"/engine/wasm/libredwg-web.js"');
    expect(vite).toContain('"/engine/libredwg-wasm-gzip.js"');
    const pwa = read("src/pwa.ts");
    expect(pwa).toContain('"/engine/dist/libredwg-web.js"');
    expect(pwa).toContain('"/engine/wasm/libredwg-web.js"');
    expect(pwa).toContain('"/engine/libredwg-wasm-gzip.js"');
    // DWG readiness must not depend on any CDN file any more.
    expect(pwa).not.toContain("libredwg-web.wasm");
  });
});
