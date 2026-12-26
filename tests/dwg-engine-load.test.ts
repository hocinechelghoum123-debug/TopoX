// Regression guard for the 2026-12-26 iPhone failure: the QA
// security pass executed the hash-verified LibreDWG engine from
// blob: URLs (and spawned the conversion worker from a blob: URL),
// which WebKit refuses under the production CSP — Hocine's phone
// showed «تعذّر تحميل محرّك التحويل (LibreDWG)» for BENCHMARKS
// MRU.dwg on both the worker and main-thread paths. The engine JS is
// now self-hosted same-origin, the worker is a real same-origin
// module worker, and only the wasm binary is fetched from the pinned
// CDN mirrors after SHA-384 verification.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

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

  test("wasm is fetched from pinned mirrors and SHA-384-verified", () => {
    const src = read("src/dwgEngine.ts");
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

  test("engine JS is precached and in the offline-prepare list", () => {
    const vite = read("vite.config.ts");
    expect(vite).toContain('"/engine/dist/libredwg-web.js"');
    expect(vite).toContain('"/engine/wasm/libredwg-web.js"');
    const pwa = read("src/pwa.ts");
    expect(pwa).toContain('"/engine/dist/libredwg-web.js"');
    expect(pwa).toContain('"/engine/wasm/libredwg-web.js"');
  });
});
