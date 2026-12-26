// LibreDWG engine loader, shared by the main thread (dwg.ts fallback)
// and the conversion worker (dwg-worker.ts).
//
// Why same-origin JavaScript: the QA security pass fetched the pinned
// CDN files, hash-verified them, and executed them from blob: URLs.
// On Hocine's iPhone (2026-12-26) that path failed with «تعذّر تحميل
// محرّك التحويل» on BOTH threads: WebKit refuses blob: module scripts
// (and blob: workers) under a restrictive Content-Security-Policy even
// when blob: is listed in script-src/worker-src, while the previous
// plain https import worked on the same phone. So the two engine
// JavaScript files are now self-hosted unmodified under
// public/engine/ (see public/engine/NOTICE.txt for source + hashes)
// and imported same-origin — script-src 'self' covers them, they are
// precached for offline use, and their bytes are pinned in the repo.
//
// The ~7.9 MB .wasm binary cannot ride in the text-only repo, so it is
// still fetched from the pinned CDN mirrors — but only executed after
// its SHA-384 digest matches the pinned value below, so a CDN
// compromise cannot silently swap the converter. connect-src in
// vercel.json allows exactly those two hosts for this fetch.

export type DwgLog = (message: string) => void;

export const LIBREDWG_WASM_URLS = [
  "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
  "https://unpkg.com/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
] as const;

// SHA-384 of the pinned 0.10.0 wasm (verified identical on both
// mirrors, 2026-12-25 and re-verified 2026-12-26).
export const LIBREDWG_WASM_SHA384 =
  "sJRENxbcwelFRVD5oVlhaWX+IvUm8f2o+67EcFjhH6ur3OPyHsFBsbpt4IUKdNJs";

// Same-origin engine entry; it imports ../wasm/libredwg-web.js
// relative to itself, i.e. /engine/wasm/libredwg-web.js.
export const LIBREDWG_ENGINE_URL = "/engine/dist/libredwg-web.js";

export interface LibreDwgLike {
  dwg_write_dxf: (fileContent: ArrayBuffer) => Uint8Array | null;
}

interface LibreDwgModule {
  LibreDwg: {
    createByWasmInstance: (instance: unknown) => LibreDwgLike;
  };
  createModule: (options: { wasmBinary: ArrayBuffer }) => Promise<unknown>;
}

export const ENGINE_LOAD_TIMEOUT_MS = 45_000;

function errText(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms),
    ),
  ]);
}

async function sha384Base64(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function fetchVerifiedWasm(
  url: string, signal: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const bytes = await response.arrayBuffer();
  if ((await sha384Base64(bytes)) !== LIBREDWG_WASM_SHA384) {
    throw new Error(`integrity check failed for ${url}`);
  }
  return bytes;
}

function hostLabel(url: string): string {
  return url.includes("jsdelivr") ? "jsDelivr" : "unpkg";
}

/**
 * Load + instantiate the LibreDWG converter. `where` is "main" or
 * "worker" for the diagnostic log. Tries each wasm mirror in turn;
 * the same-origin module import is cached by the browser/worker
 * module map, so a mirror retry does not re-execute the engine JS.
 */
export async function loadLibreDwg(
  where: "main" | "worker",
  log: DwgLog,
): Promise<LibreDwgLike> {
  let lastError: unknown = null;
  for (const wasmUrl of LIBREDWG_WASM_URLS) {
    const host = hostLabel(wasmUrl);
    log(`engine(${where}): loading same-origin module + wasm from ${host}…`);
    const controller = new AbortController();
    const abortTimer = setTimeout(
      () => controller.abort(), ENGINE_LOAD_TIMEOUT_MS,
    );
    try {
      // Variable specifier: Vite must not try to bundle the self-hosted
      // engine file from public/; the browser loads it at runtime.
      const engineUrl: string = LIBREDWG_ENGINE_URL;
      const [mod, wasmBinary] = await withTimeout(Promise.all([
        import(/* @vite-ignore */ engineUrl) as Promise<LibreDwgModule>,
        fetchVerifiedWasm(wasmUrl, controller.signal),
      ]), ENGINE_LOAD_TIMEOUT_MS, `${host} engine download`);
      log(`engine(${where}): wasm downloaded + verified (${Math.round(wasmBinary.byteLength / 104857.6) / 10} MB), instantiating…`);
      const instance = await withTimeout(
        mod.createModule({ wasmBinary }),
        ENGINE_LOAD_TIMEOUT_MS, "wasm instantiate",
      );
      log(`engine(${where}): ready via ${host}`);
      return mod.LibreDwg.createByWasmInstance(instance);
    } catch (e) {
      controller.abort();
      lastError = e;
      log(`engine(${where}): ${host} failed — ${errText(e)}`);
    } finally {
      clearTimeout(abortTimer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("load-failed");
}
