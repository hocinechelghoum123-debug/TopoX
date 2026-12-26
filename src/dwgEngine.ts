// LibreDWG engine loader, shared by the main thread (dwg.ts fallback)
// and the conversion worker (dwg-worker.ts).
//
// DWG conversion must NEVER need the internet (Hocine, 2026-12-26:
// opening a DWG file must not require a connection — surveyors work
// where there is no coverage). So the whole engine ships inside the
// app, same-origin, and is precached by the service worker: after
// the first app load/install, DWG files open fully offline.
//
// Why same-origin JavaScript: the QA security pass fetched the pinned
// CDN files, hash-verified them, and executed them from blob: URLs.
// On Hocine's iPhone (2026-12-26) that path failed with «تعذّر تحميل
// محرّك التحويل» on BOTH threads: WebKit refuses blob: module scripts
// (and blob: workers) under a restrictive Content-Security-Policy even
// when blob: is listed in script-src/worker-src, while the previous
// plain https import worked on the same phone. So the two engine
// JavaScript files are self-hosted unmodified under public/engine/
// (see public/engine/NOTICE.txt for source + hashes) and imported
// same-origin — script-src 'self' covers them and their bytes are
// pinned in the repo.
//
// The ~7.9 MB .wasm binary cannot ride in the text-only repo as a
// binary, so it is embedded as text instead: gzip-compressed
// (~2.0 MB) and base64-encoded in public/engine/libredwg-wasm-gzip.js
// (~2.7 MB), imported same-origin only when the first DWG file is
// opened (lazy — reader mount and DXF opens never instantiate the
// engine; it stays precached so that first DWG still opens fully
// offline), gunzipped on-device, and only executed after its
// SHA-384 digest matches the pinned value below.
// The pinned CDN mirrors remain ONLY as a last-resort fallback if the
// embedded copy somehow fails (e.g. a browser without
// DecompressionStream); the normal path makes no network request.

export type DwgLog = (message: string) => void;

// Embedded wasm data module (gzip + base64), same-origin, precached.
export const LIBREDWG_WASM_DATA_URL = "/engine/libredwg-wasm-gzip.js";

// Last-resort fallback only — never the normal path.
export const LIBREDWG_WASM_URLS = [
  "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
  "https://unpkg.com/@mlightcad/libredwg-web@0.10.0/wasm/libredwg-web.wasm",
] as const;

// SHA-384 of the pinned 0.10.0 wasm (verified identical on both
// mirrors, 2026-12-25 and re-verified 2026-12-26; the embedded copy
// is checked against the same digest before execution).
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

async function verifyWasm(bytes: ArrayBuffer, source: string): Promise<ArrayBuffer> {
  if ((await sha384Base64(bytes)) !== LIBREDWG_WASM_SHA384) {
    throw new Error(`integrity check failed for ${source}`);
  }
  return bytes;
}

/**
 * The embedded wasm: import the same-origin data module (precached,
 * so this works with no coverage), base64-decode, gunzip, verify.
 * No network request is made on this path once the app is installed.
 */
async function embeddedWasm(): Promise<ArrayBuffer> {
  // Variable specifier: Vite must not try to bundle the self-hosted
  // data file from public/; the browser loads it at runtime.
  const dataUrl: string = LIBREDWG_WASM_DATA_URL;
  const mod = (await import(/* @vite-ignore */ dataUrl)) as {
    default: string;
  };
  const base64 = mod.default;
  if (typeof base64 !== "string" || base64.length === 0) {
    throw new Error("embedded wasm data is empty");
  }
  // Decode: Uint8Array.fromBase64 (Safari 18.2+, Chrome 140+) does
  // this natively with no intermediate binary string; older browsers
  // fall back to chunked atob into one preallocated array (the old
  // parts-then-copy path held the gzipped bytes twice).
  const fromBase64 = (Uint8Array as unknown as {
    fromBase64?: (s: string) => Uint8Array;
  }).fromBase64;
  let gzipped: Uint8Array;
  if (fromBase64) {
    gzipped = fromBase64(base64);
  } else {
    const CHUNK = 65_536; // multiple of 4, so chunk boundaries stay valid
    gzipped = new Uint8Array(Math.ceil(base64.length / 4) * 3);
    let offset = 0;
    for (let i = 0; i < base64.length; i += CHUNK) {
      const binary = atob(base64.slice(i, i + CHUNK));
      for (let j = 0; j < binary.length; j++) {
        gzipped[offset++] = binary.charCodeAt(j);
      }
    }
    gzipped = gzipped.subarray(0, offset);
  }
  const Decomp = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (!Decomp) {
    throw new Error("DecompressionStream unavailable in this browser");
  }
  const stream = new Blob([gzipped as BlobPart]).stream()
    .pipeThrough(new Decomp("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  return verifyWasm(bytes, "embedded wasm");
}

async function fetchVerifiedWasm(
  url: string, signal: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return verifyWasm(await response.arrayBuffer(), url);
}

function hostLabel(url: string): string {
  return url.includes("jsdelivr") ? "jsDelivr" : "unpkg";
}

/**
 * Load + instantiate the LibreDWG converter. `where` is "main" or
 * "worker" for the diagnostic log. The wasm comes from the embedded
 * same-origin copy (offline); the pinned CDN mirrors are tried only
 * if the embedded copy fails. The same-origin module import is cached
 * by the browser/worker module map, so a retry does not re-execute
 * the engine JS.
 */
export async function loadLibreDwg(
  where: "main" | "worker",
  log: DwgLog,
): Promise<LibreDwgLike> {
  // Variable specifier: Vite must not try to bundle the self-hosted
  // engine file from public/; the browser loads it at runtime.
  const engineUrl: string = LIBREDWG_ENGINE_URL;
  const modulePromise = import(
    /* @vite-ignore */ engineUrl,
  ) as Promise<LibreDwgModule>;
  // Avoid an unhandled rejection if the wasm path fails first; the
  // real await below still surfaces the module error.
  modulePromise.catch(() => undefined);

  const sources: { label: string; load: (signal: AbortSignal) => Promise<ArrayBuffer> }[] = [
    { label: "embedded (offline)", load: () => embeddedWasm() },
    ...LIBREDWG_WASM_URLS.map((url) => ({
      label: hostLabel(url),
      load: (signal: AbortSignal) => fetchVerifiedWasm(url, signal),
    })),
  ];

  let lastError: unknown = null;
  for (const source of sources) {
    log(`engine(${where}): loading same-origin module + wasm from ${source.label}…`);
    const controller = new AbortController();
    const abortTimer = setTimeout(
      () => controller.abort(), ENGINE_LOAD_TIMEOUT_MS,
    );
    try {
      const [mod, wasmBinary] = await withTimeout(Promise.all([
        modulePromise,
        source.load(controller.signal),
      ]), ENGINE_LOAD_TIMEOUT_MS, `${source.label} engine load`);
      log(`engine(${where}): wasm ready + verified (${Math.round(wasmBinary.byteLength / 104857.6) / 10} MB) via ${source.label}, instantiating…`);
      const instance = await withTimeout(
        mod.createModule({ wasmBinary }),
        ENGINE_LOAD_TIMEOUT_MS, "wasm instantiate",
      );
      log(`engine(${where}): ready via ${source.label}`);
      return mod.LibreDwg.createByWasmInstance(instance);
    } catch (e) {
      controller.abort();
      lastError = e;
      log(`engine(${where}): ${source.label} failed — ${errText(e)}`);
      // A timeout does not cancel the underlying load/instantiate:
      // trying the next source would run a second engine load (and
      // potentially a second 1 GiB-initial-memory wasm instance)
      // concurrently with the first. Fail honestly instead; the
      // caller drops the worker / retries from a clean state.
      if (e instanceof Error && e.message.includes("timed out")) throw e;
    } finally {
      clearTimeout(abortTimer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("load-failed");
}
