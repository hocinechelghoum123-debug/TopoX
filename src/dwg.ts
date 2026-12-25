// DWG → DXF conversion, fully in-browser via LibreDWG compiled to
// WebAssembly (@mlightcad/libredwg-web, GPL-3.0). The emscripten glue
// contains Function(), which the artifact's closed-bundle build rejects,
// so the pinned library + its ~8 MB wasm binary are lazy-loaded from a
// CDN only when the DWG screen opens — the app itself stays light and
// the first conversion needs a connection. The DWG file never leaves
// the device: conversion runs locally and the resulting DXF bytes are
// handed straight to the existing DXF reader.
//
// Reliability (the silent-failure fixes): two CDN mirrors with real
// abort timeouts, ONE persistent worker spawned and engine-loaded when
// the DWG screen opens (a single wasm instance — the old design loaded
// the engine on the main thread for preload AND a second instance in a
// throwaway worker, doubling memory next to a 50 MB file on iPhone),
// main-thread fallback when the shell blocks workers or the CDN is
// unreachable from one (reported to the user, never hidden), no
// duplicate copy of the file kept in memory (bytes are re-read from
// the File if the worker path dies early), and a step-by-step
// diagnostic log the screen persists and shows, so even a webview
// killed for memory leaves evidence of the last step reached. Every
// path either returns verified DXF bytes or throws a DwgError the UI
// shows with the file name, size and DWG version.
//
// Huge converted DXF (the BENCHMARKS MRU case: 26 MB DWG -> 221 MB
// DXF) is parsed INSIDE the worker with the streaming huge parser
// (dxf/hugeParse.ts, serialised into the worker source below): the
// DXF bytes never cross to the main thread, only the capped drawing
// summary does, with progress % and cancel (terminate + reload).
// The worker keeps the DXF bytes so «تنزيل DXF» can hand back a Blob
// without a main-thread string/bytes copy.
import type { DxfDrawing } from "./dxf";
import {
  HUGE_DXF_BYTES, HugeParseError, parseDxfHuge, parseDxfHugeCore,
} from "./dxf/hugeParse";

export { HUGE_DXF_BYTES };

const LIBREDWG_BASES = [
  "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.10.0",
  "https://unpkg.com/@mlightcad/libredwg-web@0.10.0",
];
// SHA-384 of the pinned 0.10.0 files (verified identical on both
// mirrors, 2026-12-25). Dynamic import() has no SRI attribute, so the
// bytes are fetched, hash-checked, and only then executed — a CDN
// compromise cannot silently swap the converter code or wasm.
const LIBREDWG_SHA384 = {
  dist: "gxXaeMArh2awp3ZaKe6mVmOs1sM0D1JJNgX0M6YBdLA7Ovh7kks7D6WMAWxjxLc9",
  glue: "7RhzzQfrUqap2XtgVDJAEFy0GUojuuotZ8uqDGHi9e6gxev9VNoS8bKPfqaNe7dY",
  wasm: "sJRENxbcwelFRVD5oVlhaWX+IvUm8f2o+67EcFjhH6ur3OPyHsFBsbpt4IUKdNJs",
} as const;

async function sha384Base64(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function fetchVerified(
  url: string, expectedSha384: string, signal: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const bytes = await response.arrayBuffer();
  if ((await sha384Base64(bytes)) !== expectedSha384) {
    throw new Error(`integrity check failed for ${url}`);
  }
  return bytes;
}

export type DwgErrorCode =
  | "not-dwg"
  | "unsupported-version"
  | "corrupt"
  | "load-failed"
  | "timeout"
  | "convert-timeout"
  | "invalid-output"
  | "too-large"
  | "cancelled"
  | "parse-timeout";

/**
 * CAD file size policy (DWG + DXF, shared by the reader screen):
 * real Covadis DWGs routinely exceed the old 25 MB cap, so files up to
 * 100 MB are accepted. Above 50 MB the UI warns that conversion and
 * parsing run on-device and can take a while on a phone; above
 * 100 MB the file is rejected with its actual size and shrink-it
 * guidance instead of risking an out-of-memory crash in the wasm heap
 * or the DXF parser.
 */
export const MAX_CAD_FILE_BYTES = 100 * 1024 * 1024;
export const LARGE_CAD_FILE_BYTES = 50 * 1024 * 1024;

export function cadFileSizeVerdict(
  bytes: number,
): "ok" | "large" | "too-large" {
  if (bytes > MAX_CAD_FILE_BYTES) return "too-large";
  if (bytes > LARGE_CAD_FILE_BYTES) return "large";
  return "ok";
}

/** "42" for 42 MiB, "42.4" when there is a meaningful fraction. */
export function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? String(Math.round(mb)) : String(Math.round(mb * 10) / 10);
}

export class DwgError extends Error {
  code: DwgErrorCode;
  version: string | null;
  constructor(code: DwgErrorCode, version: string | null = null) {
    super(code);
    this.code = code;
    this.version = version;
  }
}

// DWG magic: the first 6 bytes are the version tag, e.g. "AC1032".
const VERSION_LABELS: Record<string, string> = {
  AC1006: "R10",
  AC1009: "R11/R12",
  AC1012: "R13",
  AC1014: "R14",
  AC1015: "2000",
  AC1018: "2004",
  AC1021: "2007",
  AC1024: "2010",
  AC1027: "2013",
  AC1032: "2018",
};

/** Returns the DWG version tag ("AC1032"…) when the bytes are a DWG. */
export function detectDwgVersion(bytes: Uint8Array): string | null {
  if (bytes.length < 6) return null;
  let tag = "";
  for (let i = 0; i < 6; i++) tag += String.fromCharCode(bytes[i] ?? 0);
  if (/^AC10\d\d$/.test(tag) || /^AC1\.\d$/.test(tag)) return tag;
  return null;
}

export function dwgVersionLabel(tag: string): string {
  return VERSION_LABELS[tag] ?? tag;
}

// LibreDWG reads R13 (AC1012) and newer reliably; older files are
// rejected up front with an honest message instead of a cryptic failure.
function isSupported(tag: string): boolean {
  const num = Number.parseInt(tag.slice(2), 10);
  return Number.isFinite(num) && num >= 1012;
}

interface LibreDwgLike {
  dwg_write_dxf: (fileContent: ArrayBuffer) => Uint8Array | null;
}

interface LibreDwgModule {
  LibreDwg: {
    createByWasmInstance: (instance: unknown) => LibreDwgLike;
  };
  createModule: (options: { wasmBinary: ArrayBuffer }) => Promise<unknown>;
}

/** Diagnostic step logger: the DWG screen shows these lines in its
 * «سجل التشخيص» panel (persisted, screenshot-able), so a failure on
 * the user's phone names the exact step that stopped instead of
 * silence. Messages are short technical English; the screen's own
 * steps are logged in the UI language. */
export type DwgLog = (message: string) => void;
const noopLog: DwgLog = () => {};

function errText(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

const LOAD_TIMEOUT_MS = 45_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms),
    ),
  ]);
}

function hostLabel(base: string): string {
  return base.includes("jsdelivr") ? "jsDelivr" : "unpkg";
}

async function loadFromBase(base: string, log: DwgLog): Promise<LibreDwgLike> {
  const host = hostLabel(base);
  log(`engine(main): loading module + wasm from ${host}…`);
  // AbortController so a hanging wasm download is actually cancelled
  // (a bare Promise.race would leave it running and eating memory
  // while the second mirror downloads in parallel).
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
  try {
    // Variable specifier: the bundler must not try to bundle the CDN
    // module (see header note); the browser loads it at runtime.
    const [distBytes, glueBytes, wasmBinary] = await withTimeout(Promise.all([
      fetchVerified(`${base}/dist/libredwg-web.js`, LIBREDWG_SHA384.dist, controller.signal),
      fetchVerified(`${base}/wasm/libredwg-web.js`, LIBREDWG_SHA384.glue, controller.signal),
      fetchVerified(`${base}/wasm/libredwg-web.wasm`, LIBREDWG_SHA384.wasm, controller.signal),
    ]), LOAD_TIMEOUT_MS, `${host} engine download`);
    // dist imports the glue via a relative specifier; point it at the
    // verified glue bytes (blob URL) so no unverified code executes.
    const glueUrl = URL.createObjectURL(
      new Blob([glueBytes], { type: "text/javascript" }));
    const distSource = new TextDecoder().decode(distBytes)
      .split("../wasm/libredwg-web.js").join(glueUrl);
    const distUrl = URL.createObjectURL(
      new Blob([distSource], { type: "text/javascript" }));
    const mod = await withTimeout(
      import(/* @vite-ignore */ distUrl) as Promise<LibreDwgModule>,
      LOAD_TIMEOUT_MS, `${host} module`,
    );
    log(`engine(main): wasm downloaded (${formatMb(wasmBinary.byteLength)} MB), instantiating…`);
    const instance = await withTimeout(
      mod.createModule({ wasmBinary }), LOAD_TIMEOUT_MS, "wasm instantiate",
    );
    log(`engine(main): ready via ${host}`);
    return mod.LibreDwg.createByWasmInstance(instance);
  } catch (e) {
    controller.abort();
    throw e;
  } finally {
    clearTimeout(abortTimer);
  }
}

let converterPromise: Promise<LibreDwgLike> | null = null;

function loadConverter(log: DwgLog = noopLog): Promise<LibreDwgLike> {
  if (!converterPromise) {
    converterPromise = (async () => {
      let lastError: unknown = null;
      for (const base of LIBREDWG_BASES) {
        try {
          return await loadFromBase(base, log);
        } catch (e) {
          lastError = e;
          log(`engine(main): ${hostLabel(base)} failed — ${errText(e)}`);
        }
      }
      throw lastError instanceof Error ? lastError : new Error("load-failed");
    })();
    // A failed load (e.g. offline) must not poison later attempts.
    converterPromise.catch(() => {
      converterPromise = null;
    });
  }
  return converterPromise;
}

export interface DwgConversion {
  /** ASCII DXF bytes, ready for parseDxfBytes (never decoded whole). */
  dxfBytes: Uint8Array;
  versionTag: string;
  versionLabel: string;
  /** Which thread actually converted — shown to the user, never hidden. */
  via: "worker" | "main";
}

function looksLikeDxf(bytes: Uint8Array): boolean {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const head = decoder.decode(bytes.subarray(0, 4096));
  if (!head.includes("SECTION")) return false;
  // Search for ENTITIES in chunks so a 100+ MB output is never decoded
  // into one giant string just to validate it.
  const CHUNK = 1024 * 1024;
  let tail = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const text = tail + decoder.decode(bytes.subarray(i, i + CHUNK));
    if (text.includes("ENTITIES")) return true;
    tail = text.slice(-16);
  }
  return false;
}

function finishConversion(
  out: Uint8Array | null, tag: string, via: "worker" | "main",
): DwgConversion {
  if (!out || out.length === 0) throw new DwgError("corrupt", tag);
  if (!looksLikeDxf(out)) throw new DwgError("invalid-output", tag);
  return { dxfBytes: out, versionTag: tag, versionLabel: dwgVersionLabel(tag), via };
}

// ----- Persistent worker (preferred path) -----
// One worker, spawned and engine-loaded when the DWG screen opens, then
// reused for every conversion: a single wasm instance instead of the
// old preload-on-main-thread + second instance in a throwaway worker
// (double memory on a phone that may already be holding a 50 MB file).
// The worker source is a plain string importing the same pinned CDN
// module, so no bundling of the emscripten glue is involved. It posts
// "ready" as soon as its script runs — proving blob workers are allowed
// in this shell — before any file buffer is transferred, so a blocked
// worker is detected while the buffer is still intact for the
// main-thread fallback. Every step is logged to the diagnostic panel.
const WORKER_SOURCE = `
let converter = null;
let loadPromise = null;
let lastDxf = null;
function log(message) { self.postMessage({ type: "log", message }); }
function hostLabel(base) { return base.includes("jsdelivr") ? "jsDelivr" : "unpkg"; }
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(label + " timed out after " + Math.round(ms / 1000) + "s")), ms)),
  ]);
}
const SHA384 = ${JSON.stringify(LIBREDWG_SHA384)};
async function sha384Base64(bytes) {
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function fetchVerified(url, expected, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
  const bytes = await response.arrayBuffer();
  if ((await sha384Base64(bytes)) !== expected) {
    throw new Error("integrity check failed for " + url);
  }
  return bytes;
}
async function loadFromBase(base) {
  const host = hostLabel(base);
  log("engine(worker): loading module + wasm from " + host + "…");
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), ${LOAD_TIMEOUT_MS});
  try {
    const parts = await withTimeout(Promise.all([
      fetchVerified(base + "/dist/libredwg-web.js", SHA384.dist, controller.signal),
      fetchVerified(base + "/wasm/libredwg-web.js", SHA384.glue, controller.signal),
      fetchVerified(base + "/wasm/libredwg-web.wasm", SHA384.wasm, controller.signal),
    ]), ${LOAD_TIMEOUT_MS}, host + " engine download");
    const glueUrl = URL.createObjectURL(new Blob([parts[1]], { type: "text/javascript" }));
    const distSource = new TextDecoder().decode(parts[0])
      .split("../wasm/libredwg-web.js").join(glueUrl);
    const distUrl = URL.createObjectURL(new Blob([distSource], { type: "text/javascript" }));
    const mod = await withTimeout(import(distUrl), ${LOAD_TIMEOUT_MS}, host + " module");
    const bin = parts[2];
    log("engine(worker): wasm downloaded (" + (Math.round(bin.byteLength / 104857.6) / 10) + " MB), instantiating…");
    const inst = await withTimeout(mod.createModule({ wasmBinary: bin }), ${LOAD_TIMEOUT_MS}, "wasm instantiate");
    log("engine(worker): ready via " + host);
    return mod.LibreDwg.createByWasmInstance(inst);
  } catch (e) {
    controller.abort();
    throw e;
  } finally {
    clearTimeout(abortTimer);
  }
}
function load(bases) {
  if (converter) return Promise.resolve(converter);
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    let last = null;
    for (const base of bases) {
      try {
        converter = await loadFromBase(base);
        return converter;
      } catch (e) {
        last = e;
        log("engine(worker): " + hostLabel(base) + " failed — " + (e && e.name ? e.name + ": " + e.message : String(e)));
      }
    }
    loadPromise = null;
    throw last || new Error("load-failed");
  })();
  return loadPromise;
}
function parseErrorCode(err) {
  const msg = err && err.message ? err.message : String(err);
  if (msg === "dxf-binary") return "binary";
  if (msg === "dxf-invalid") return "invalid";
  if (msg === "dxf-cancelled") return "cancelled";
  return "invalid";
}
async function parseHugeInWorker(bytes, keepForDownload) {
  const sizeMb = Math.round(bytes.length / 104857.6) / 10;
  log("parse(worker): streaming parse of " + sizeMb + " MB DXF inside worker…");
  self.postMessage({ type: "stage", stage: "parsing", dxfSize: bytes.length });
  try {
    const drawing = await parseDxfHugeCore(bytes, {
      onProgress: (pct) => self.postMessage({ type: "parse-progress", pct }),
    });
    log("parse(worker): done — entities=" + drawing.totalEntities
      + " rendered=" + drawing.entities.length
      + " points=" + (drawing.totalPoints ?? drawing.collectedPoints.length)
      + " layers=" + drawing.layers.length
      + (drawing.degraded && drawing.degraded.length ? " degraded=" + drawing.degraded.join(",") : ""));
    self.postMessage({
      type: "done-parsed", drawing, dxfSize: bytes.length,
      workerHeldDxf: !!keepForDownload,
    });
  } catch (err) {
    log("parse(worker): failed — " + (err && err.message ? err.message : String(err)));
    self.postMessage({
      type: "parse-error", code: parseErrorCode(err),
      dxfSize: bytes.length, workerHeldDxf: !!keepForDownload,
      message: err && err.name ? err.name + ": " + err.message : String(err),
    });
  }
}
self.onmessage = async (e) => {
  const data = e.data || {};
  if (data.type === "preload") {
    try {
      await load(data.bases);
      self.postMessage({ type: "engine-ready" });
    } catch (err) {
      self.postMessage({
        type: "engine-error",
        message: err && err.name ? err.name + ": " + err.message : String(err),
      });
    }
    return;
  }
  if (data.type === "parse-dxf") {
    const bytes = new Uint8Array(data.buffer);
    await parseHugeInWorker(bytes, false);
    return;
  }
  if (data.type === "download-dxf") {
    if (lastDxf) {
      try {
        const blob = new Blob([lastDxf], { type: "application/dxf" });
        self.postMessage({ type: "dxf-blob", blob });
      } catch (err) {
        self.postMessage({
          type: "dxf-blob-error",
          message: err && err.message ? err.message : String(err),
        });
      }
    } else {
      self.postMessage({ type: "dxf-blob-error", message: "no converted DXF held in worker" });
    }
    return;
  }
  if (data.type === "clear-dxf") {
    lastDxf = null;
    return;
  }
  if (data.type === "convert") {
    let stage = "loading";
    try {
      const conv = await load(data.bases);
      stage = "converting";
      self.postMessage({ type: "stage", stage: "converting" });
      const out = conv.dwg_write_dxf(data.buffer);
      if (!out || out.length === 0) {
        self.postMessage({ type: "error", code: "corrupt", stage });
        return;
      }
      const bytes = out instanceof Uint8Array ? out : new Uint8Array(out);
      if (data.parseHuge && bytes.length > data.hugeThreshold) {
        // Never transfer a huge DXF to the main thread (iOS kills the
        // page parsing it there): parse here, keep bytes for download.
        lastDxf = bytes;
        log("convert(worker): DXF " + (Math.round(bytes.length / 104857.6) / 10)
          + " MB — huge, parsing in worker, bytes stay in worker");
        await parseHugeInWorker(bytes, true);
        return;
      }
      lastDxf = null;
      self.postMessage({ type: "done", bytes }, [bytes.buffer]);
    } catch (err) {
      self.postMessage({
        type: "error",
        code: err instanceof RangeError ? "too-large"
          : stage === "converting" ? "corrupt" : "load-failed",
        stage,
        message: err && err.name ? err.name + ": " + err.message : String(err),
      });
    }
  }
};
self.postMessage({ type: "ready" });
` + "\nconst parseDxfHugeCore = (" + parseDxfHugeCore.toString() + ");\n";
// The assignment above matters: the bundler/minifier renames the
// function declaration, so embedding its bare toString() would leave
// the worker calling a name that no longer exists.

interface WorkerSession {
  worker: Worker;
  url: string;
  engineReady: boolean;
}

export type CadStage = "loading" | "converting" | "parsing";

/** What a worker convert/parse operation can come back with. */
export type WorkerCadResult =
  | { kind: "bytes"; bytes: Uint8Array }
  | {
      kind: "parsed"; drawing: DxfDrawing; dxfSize: number;
      workerHeldDxf: boolean;
    }
  | {
      kind: "parse-error"; code: "binary" | "invalid" | "cancelled";
      dxfSize: number; workerHeldDxf: boolean; message?: string;
    };

let workerSession: WorkerSession | null = null;
let workerStartPromise: Promise<WorkerSession | null> | null = null;
let workerLog: DwgLog = noopLog;
let engineWaiter: ((ok: boolean, message?: string) => void) | null = null;
let downloadWaiter: {
  resolve: (blob: Blob) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
} | null = null;
let pendingOp: {
  stage: CadStage;
  resolve: (result: WorkerCadResult) => void;
  reject: (error: unknown) => void;
  onStage?: (stage: CadStage, dxfSize?: number) => void;
  onParseProgress?: (pct: number) => void;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

function dropWorkerSession(reason: string): void {
  if (workerSession) {
    workerLog(`engine(worker): session dropped (${reason})`);
    workerSession.worker.terminate();
    URL.revokeObjectURL(workerSession.url);
    workerSession = null;
  }
  workerStartPromise = null;
}

function settlePending(result: WorkerCadResult): void {
  const pending = pendingOp;
  if (!pending) return;
  pendingOp = null;
  clearTimeout(pending.timer);
  pending.resolve(result);
}

function handleWorkerMessage(session: WorkerSession, e: MessageEvent): void {
  const msg = e.data as {
    type: string; stage?: string; code?: string; bytes?: Uint8Array;
    message?: string; pct?: number; drawing?: DxfDrawing;
    dxfSize?: number; workerHeldDxf?: boolean; blob?: Blob;
  };
  if (msg.type === "log" && msg.message) {
    workerLog(msg.message);
    return;
  }
  if (msg.type === "engine-ready" || msg.type === "engine-error") {
    if (msg.type === "engine-ready") session.engineReady = true;
    const waiter = engineWaiter;
    engineWaiter = null;
    waiter?.(msg.type === "engine-ready", msg.message);
    return;
  }
  if (msg.type === "dxf-blob" || msg.type === "dxf-blob-error") {
    const waiter = downloadWaiter;
    downloadWaiter = null;
    if (!waiter) return;
    clearTimeout(waiter.timer);
    if (msg.type === "dxf-blob" && msg.blob) waiter.resolve(msg.blob);
    else waiter.reject(new Error(msg.message ?? "dxf download failed"));
    return;
  }
  const pending = pendingOp;
  if (!pending) return;
  if (msg.type === "stage" && (msg.stage === "converting" || msg.stage === "parsing")) {
    pending.stage = msg.stage;
    pending.onStage?.(msg.stage, msg.dxfSize);
    if (msg.stage === "converting") workerLog("convert(worker): converting…");
    else {
      workerLog(
        `parse(worker): parsing DXF ${formatMb(msg.dxfSize ?? 0)} MB in worker…`,
      );
    }
    return;
  }
  if (msg.type === "parse-progress" && typeof msg.pct === "number") {
    pending.onParseProgress?.(msg.pct);
    return;
  }
  if (msg.type === "done" && msg.bytes) {
    settlePending({ kind: "bytes", bytes: msg.bytes });
    return;
  }
  if (msg.type === "done-parsed" && msg.drawing) {
    settlePending({
      kind: "parsed", drawing: msg.drawing,
      dxfSize: msg.dxfSize ?? 0, workerHeldDxf: !!msg.workerHeldDxf,
    });
    return;
  }
  if (msg.type === "parse-error") {
    settlePending({
      kind: "parse-error",
      code: msg.code === "binary" || msg.code === "cancelled"
        ? msg.code : "invalid",
      dxfSize: msg.dxfSize ?? 0,
      workerHeldDxf: !!msg.workerHeldDxf,
      message: msg.message,
    });
    return;
  }
  if (msg.type === "error") {
    pendingOp = null;
    clearTimeout(pending.timer);
    workerLog(`convert(worker): error ${msg.code ?? "?"} at ${msg.stage ?? "?"}${msg.message ? ` — ${msg.message}` : ""}`);
    // A wasm instance that just failed a conversion may be in a bad
    // state; the next attempt reloads a fresh engine.
    if (workerSession === session) dropWorkerSession("conversion error");
    pending.reject(new DwgError((msg.code as DwgErrorCode) || "corrupt"));
  }
}

/**
 * Spawns the worker (script only — the engine loads separately, so
 * huge-DXF parsing works even when the CDN engine cannot load).
 * Resolves null, with the reason logged, when workers are blocked.
 */
function startWorkerSession(log: DwgLog): Promise<WorkerSession | null> {
  workerLog = log;
  if (workerSession) return Promise.resolve(workerSession);
  if (workerStartPromise) return workerStartPromise;
  if (typeof Worker === "undefined" || typeof Blob === "undefined") {
    log("engine(worker): Worker/Blob unavailable in this shell");
    return Promise.resolve(null);
  }
  workerStartPromise = (async (): Promise<WorkerSession | null> => {
    let worker: Worker;
    let url: string;
    try {
      url = URL.createObjectURL(
        new Blob([WORKER_SOURCE], { type: "text/javascript" }),
      );
      worker = new Worker(url, { type: "module" });
    } catch (e) {
      log(`engine(worker): creation blocked — ${errText(e)}`);
      workerStartPromise = null;
      return null;
    }
    const session: WorkerSession = { worker, url, engineReady: false };
    const scriptReady = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 8_000);
      worker.onmessage = (e: MessageEvent) => {
        if ((e.data as { type?: string }).type === "ready") {
          clearTimeout(timer);
          resolve(true);
        }
      };
      worker.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    });
    if (!scriptReady) {
      log("engine(worker): unavailable — worker script did not start within 8s (blocked by shell/CSP?)");
      worker.terminate();
      URL.revokeObjectURL(url);
      workerStartPromise = null;
      return null;
    }
    log("engine(worker): script started");
    workerSession = session;
    worker.onmessage = (e) => handleWorkerMessage(session, e);
    worker.onerror = (e) => {
      const message = e.message || "worker error";
      workerLog(`engine(worker): crashed — ${message}`);
      const waiter = engineWaiter;
      engineWaiter = null;
      waiter?.(false, message);
      const dl = downloadWaiter;
      downloadWaiter = null;
      if (dl) {
        clearTimeout(dl.timer);
        dl.reject(new Error(message));
      }
      const pending = pendingOp;
      if (pending) {
        pendingOp = null;
        clearTimeout(pending.timer);
        // Dying mid-conversion/parse is almost always memory; dying
        // before it starts is fallback-eligible (load-failed).
        pending.reject(new DwgError(
          pending.stage === "loading" ? "load-failed" : "too-large",
        ));
      }
      if (workerSession === session) dropWorkerSession("worker crash");
    };
    return session;
  })();
  return workerStartPromise;
}

/** Worker session with the LibreDWG engine loaded inside it. */
async function ensureEngineWorker(
  log: DwgLog,
): Promise<WorkerSession | null> {
  const session = await startWorkerSession(log);
  if (!session) return null;
  if (session.engineReady) return session;
  log("engine(worker): loading engine…");
  const ok = await new Promise<{ ok: boolean; message?: string }>((resolve) => {
    const timer = setTimeout(
      () => resolve({ ok: false, message: "engine load timed out" }),
      LOAD_TIMEOUT_MS * 2 + 20_000,
    );
    engineWaiter = (ready, message) => {
      clearTimeout(timer);
      resolve({ ok: ready, message });
    };
    session.worker.postMessage({ type: "preload", bases: LIBREDWG_BASES });
  });
  if (!ok.ok) {
    // Keep the session: huge-DXF parsing does not need the engine.
    log(`engine(worker): engine unavailable — ${ok.message ?? "load failed"} (worker kept for DXF parsing)`);
    return null;
  }
  log("engine(worker): ready");
  return session;
}

export interface EnginePreload {
  ok: boolean;
  via: "worker" | "main" | null;
  error: string | null;
}

/**
 * Warm the conversion engine up front (DWG screen mount) so its status
 * is known — and any failure visible with its reason — before a file
 * is chosen. Worker first; if the shell blocks workers or the CDN is
 * unreachable from one, the main thread is tried and reported as such.
 */
export async function preloadDwgConverter(log: DwgLog = noopLog): Promise<EnginePreload> {
  log("engine: preload started");
  const session = await ensureEngineWorker(log);
  if (session) return { ok: true, via: "worker", error: null };
  log("engine: falling back to main-thread engine");
  try {
    await loadConverter(log);
    return { ok: true, via: "main", error: null };
  } catch (e) {
    const error = errText(e);
    log(`engine: preload failed — ${error}`);
    return { ok: false, via: null, error };
  }
}

/**
 * Cancel whatever the worker is doing (convert or huge parse): the
 * worker is terminated and the pending operation rejects as
 * "cancelled". The next operation respawns it and reloads the engine.
 */
export function cancelCadWorkerWork(log: DwgLog = noopLog): void {
  workerLog = log;
  const pending = pendingOp;
  pendingOp = null;
  if (pending) clearTimeout(pending.timer);
  const waiter = engineWaiter;
  engineWaiter = null;
  waiter?.(false, "cancelled");
  dropWorkerSession("cancelled by user");
  log("worker: cancelled by user — worker stopped, engine will reload");
  pending?.reject(new DwgError("cancelled"));
}

/** Drop the converted DXF bytes the worker is holding for download. */
export function clearWorkerDxf(): void {
  workerSession?.worker.postMessage({ type: "clear-dxf" });
}

/**
 * The converted huge DXF as a Blob, straight from the worker that
 * holds the bytes — no main-thread copy of a 221 MB file.
 */
export function downloadWorkerDxf(log: DwgLog = noopLog): Promise<Blob> {
  workerLog = log;
  const session = workerSession;
  if (!session) {
    return Promise.reject(
      new Error("worker no longer holds the converted DXF"),
    );
  }
  if (downloadWaiter) {
    return Promise.reject(new Error("DXF download already in progress"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      downloadWaiter = null;
      reject(new Error("DXF download from worker timed out"));
    }, 120_000);
    downloadWaiter = { resolve, reject, timer };
    log("download(worker): requesting converted DXF blob…");
    session.worker.postMessage({ type: "download-dxf" });
  });
}

function runWorkerOp(
  session: WorkerSession,
  message: Record<string, unknown>,
  transfer: Transferable[],
  opts: {
    budgetMs: number;
    timeoutCode: DwgErrorCode;
    tag?: string;
    onStage?: (stage: CadStage, dxfSize?: number) => void;
    onParseProgress?: (pct: number) => void;
    log: DwgLog;
  },
): Promise<WorkerCadResult> {
  return new Promise((resolve, reject) => {
    if (pendingOp) {
      reject(new DwgError("load-failed", opts.tag ?? null));
      return;
    }
    const timer = setTimeout(() => {
      pendingOp = null;
      opts.log(`worker: no result within ${Math.round(opts.budgetMs / 60_000)} min — stopping worker`);
      dropWorkerSession("operation timeout");
      reject(new DwgError(opts.timeoutCode, opts.tag ?? null));
    }, opts.budgetMs);
    pendingOp = {
      stage: "loading",
      resolve,
      reject: (e) => reject(
        e instanceof DwgError && !e.version && opts.tag
          ? new DwgError(e.code, opts.tag)
          : e,
      ),
      onStage: opts.onStage,
      onParseProgress: opts.onParseProgress,
      timer,
    };
    session.worker.postMessage(message, transfer);
  });
}

function convertInWorker(
  session: WorkerSession,
  buffer: ArrayBuffer,
  tag: string,
  parseHuge: boolean,
  onStage: ((stage: CadStage, dxfSize?: number) => void) | undefined,
  onParseProgress: ((pct: number) => void) | undefined,
  log: DwgLog,
): Promise<WorkerCadResult> {
  // Generous but finite: a conversion (plus huge parse) that never
  // returns must end in an explicit message, not an endless spinner.
  const budgetMs = Math.min(
    15 * 60_000,
    5 * 60_000 + Math.floor(buffer.byteLength / (25 * 1024 * 1024)) * 60_000,
  );
  log(`convert(worker): sending ${formatMb(buffer.byteLength)} MB to worker…`);
  return runWorkerOp(
    session,
    {
      type: "convert", buffer, bases: LIBREDWG_BASES,
      parseHuge, hugeThreshold: HUGE_DXF_BYTES,
    },
    [buffer],
    {
      budgetMs, timeoutCode: "convert-timeout", tag,
      onStage, onParseProgress, log,
    },
  );
}

export interface DwgConvertOptions {
  log?: DwgLog;
  /**
   * Re-read the file bytes if the worker path fails before converting
   * (the transferred buffer is gone by then). Lets the caller avoid
   * keeping a second full copy of a large file in memory just in case.
   */
  reloadBuffer?: () => Promise<ArrayBuffer>;
  /** Parse progress % for a huge converted DXF. */
  onParseProgress?: (pct: number) => void;
  /** Main-thread huge parse: cooperative cancel check. */
  isCancelled?: () => boolean;
}

async function convertOnMain(
  buffer: ArrayBuffer,
  tag: string,
  onStage: ((stage: "converting") => void) | undefined,
  log: DwgLog,
): Promise<Uint8Array> {
  let converter: LibreDwgLike;
  try {
    converter = await loadConverter(log);
  } catch (e) {
    if (e instanceof Error && e.message.includes("timed out")) {
      throw new DwgError("timeout", tag);
    }
    throw new DwgError("load-failed", tag);
  }
  onStage?.("converting");
  log("convert(main): converting…");
  // Let the progress UI paint before the synchronous wasm conversion.
  await new Promise((resolve) => setTimeout(resolve, 30));
  let out: Uint8Array | null;
  try {
    out = converter.dwg_write_dxf(buffer);
  } catch (e) {
    log(`convert(main): failed — ${errText(e)}`);
    if (e instanceof RangeError) throw new DwgError("too-large", tag);
    throw new DwgError("corrupt", tag);
  }
  const conversion = finishConversion(out, tag, "main");
  log(`convert: done via main thread — DXF ${formatMb(conversion.dxfBytes.length)} MB`);
  return conversion.dxfBytes;
}

function validateDwg(buffer: ArrayBuffer, log: DwgLog): string {
  const tag = detectDwgVersion(new Uint8Array(buffer));
  if (!tag) throw new DwgError("not-dwg");
  if (cadFileSizeVerdict(buffer.byteLength) === "too-large") {
    throw new DwgError("too-large", tag);
  }
  if (!isSupported(tag)) throw new DwgError("unsupported-version", tag);
  log(`convert: DWG ${dwgVersionLabel(tag)} (${tag}), ${formatMb(buffer.byteLength)} MB`);
  return tag;
}

/**
 * Converts DWG bytes to ASCII DXF bytes locally. Throws DwgError with a
 * code the UI maps to an honest AR/FR/EN message. The converted bytes
 * are verified to look like a DXF (SECTION … ENTITIES) before they are
 * returned — success is never faked, and failure is never silent.
 * (Engine-test / small-file path; the reader uses convertDwgAndOpen,
 * which keeps a huge converted DXF inside the worker.)
 */
export async function convertDwgToDxf(
  buffer: ArrayBuffer,
  onStage?: (stage: "loading" | "converting") => void,
  options: DwgConvertOptions = {},
): Promise<DwgConversion> {
  const log = options.log ?? noopLog;
  const tag = validateDwg(buffer, log);
  onStage?.("loading");
  const session = await ensureEngineWorker(log);
  if (session) {
    try {
      const result = await convertInWorker(
        session, buffer, tag, false,
        (stage) => { if (stage !== "parsing") onStage?.(stage); },
        undefined, log,
      );
      if (result.kind !== "bytes") throw new DwgError("invalid-output", tag);
      const conversion = finishConversion(result.bytes, tag, "worker");
      log(`convert: done via worker — DXF ${formatMb(conversion.dxfBytes.length)} MB`);
      return conversion;
    } catch (e) {
      if (
        e instanceof DwgError && e.code === "load-failed" && options.reloadBuffer
      ) {
        log("convert: worker path failed before converting — re-reading file for main thread");
        buffer = await options.reloadBuffer();
      } else {
        throw e;
      }
    }
  } else {
    log("convert: worker unavailable — converting on main thread (screen may pause)");
  }
  const out = await convertOnMain(buffer, tag, onStage, log);
  return finishConversion(out, tag, "main");
}

export interface DwgOpened {
  /** Parsed drawing when the converted DXF was huge (parsed in the
   * worker, or chunked on the main thread as fallback). */
  drawing: DxfDrawing | null;
  /** Converted DXF bytes for the normal parser / download; null when
   * the worker holds them (huge) — download via downloadWorkerDxf. */
  dxfBytes: Uint8Array | null;
  dxfSize: number;
  workerHeldDxf: boolean;
  /** Huge-parse failure: drawing is null but the DXF may still be
   * downloadable (workerHeldDxf / dxfBytes) — never silent. */
  parseError: "binary" | "invalid" | "cancelled" | null;
  versionTag: string;
  versionLabel: string;
  via: "worker" | "main";
}

/**
 * Convert a DWG and open it: a converted DXF above HUGE_DXF_BYTES is
 * parsed inside the worker (progress % via onParseProgress, cancel via
 * cancelCadWorkerWork) and only the capped drawing summary crosses to
 * the main thread. Smaller results return DXF bytes for the existing
 * full-fidelity parser. Main-thread fallback parses huge output in
 * yielding chunks so progress paints and cancel works there too.
 */
export async function convertDwgAndOpen(
  buffer: ArrayBuffer,
  onStage?: (stage: CadStage, dxfSize?: number) => void,
  options: DwgConvertOptions = {},
): Promise<DwgOpened> {
  const log = options.log ?? noopLog;
  const tag = validateDwg(buffer, log);
  const base = { versionTag: tag, versionLabel: dwgVersionLabel(tag) };
  onStage?.("loading");
  const session = await ensureEngineWorker(log);
  if (session) {
    try {
      const result = await convertInWorker(
        session, buffer, tag, true, onStage, options.onParseProgress, log,
      );
      if (result.kind === "bytes") {
        const conversion = finishConversion(result.bytes, tag, "worker");
        log(`convert: done via worker — DXF ${formatMb(conversion.dxfBytes.length)} MB`);
        return {
          ...base, drawing: null, dxfBytes: conversion.dxfBytes,
          dxfSize: conversion.dxfBytes.length, workerHeldDxf: false,
          parseError: null, via: "worker",
        };
      }
      if (result.kind === "parsed") {
        log(`convert+parse: done via worker — DXF ${formatMb(result.dxfSize)} MB parsed in worker, drawing summary received`);
        return {
          ...base, drawing: result.drawing, dxfBytes: null,
          dxfSize: result.dxfSize, workerHeldDxf: result.workerHeldDxf,
          parseError: null, via: "worker",
        };
      }
      log(`convert+parse: DXF ${formatMb(result.dxfSize)} MB converted but parse failed (${result.code}) — download still available`);
      return {
        ...base, drawing: null, dxfBytes: null,
        dxfSize: result.dxfSize, workerHeldDxf: result.workerHeldDxf,
        parseError: result.code, via: "worker",
      };
    } catch (e) {
      if (
        e instanceof DwgError && e.code === "load-failed" && options.reloadBuffer
      ) {
        log("convert: worker path failed before converting — re-reading file for main thread");
        buffer = await options.reloadBuffer();
      } else {
        throw e;
      }
    }
  } else {
    log("convert: worker unavailable — converting on main thread (screen may pause)");
  }

  const out = await convertOnMain(buffer, tag, onStage, log);
  if (out.length <= HUGE_DXF_BYTES) {
    return {
      ...base, drawing: null, dxfBytes: out, dxfSize: out.length,
      workerHeldDxf: false, parseError: null, via: "main",
    };
  }
  onStage?.("parsing", out.length);
  log(`parse(main): huge DXF ${formatMb(out.length)} MB — chunked streaming parse on main thread (worker unavailable)`);
  try {
    const drawing = await parseDxfHuge(out, {
      onProgress: options.onParseProgress,
      yieldNow: () => new Promise((resolve) => setTimeout(resolve, 0)),
      isCancelled: options.isCancelled,
    });
    log(`parse(main): done — entities=${drawing.totalEntities} rendered=${drawing.entities.length}`);
    return {
      ...base, drawing, dxfBytes: out, dxfSize: out.length,
      workerHeldDxf: false, parseError: null, via: "main",
    };
  } catch (e) {
    if (e instanceof HugeParseError) {
      return {
        ...base, drawing: null, dxfBytes: out, dxfSize: out.length,
        workerHeldDxf: false, parseError: e.code, via: "main",
      };
    }
    throw e;
  }
}

/**
 * Parse a huge DXF file (picked directly, not converted) in the
 * worker with progress + cancel; chunked main-thread fallback when
 * workers are blocked. The buffer is transferred (zero-copy) when the
 * worker path is taken.
 */
export async function parseHugeDxfFile(
  buffer: ArrayBuffer,
  options: DwgConvertOptions = {},
): Promise<{ drawing: DxfDrawing; via: "worker" | "main" }> {
  const log = options.log ?? noopLog;
  const session = await startWorkerSession(log);
  if (session) {
    const budgetMs = Math.min(
      15 * 60_000,
      5 * 60_000 + Math.floor(buffer.byteLength / (50 * 1024 * 1024)) * 60_000,
    );
    log(`parse(worker): sending DXF ${formatMb(buffer.byteLength)} MB to worker…`);
    const result = await runWorkerOp(
      session,
      { type: "parse-dxf", buffer },
      [buffer],
      {
        budgetMs, timeoutCode: "parse-timeout",
        onParseProgress: options.onParseProgress, log,
      },
    );
    if (result.kind === "parsed") {
      log(`parse(worker): done — entities=${result.drawing.totalEntities} rendered=${result.drawing.entities.length}`);
      return { drawing: result.drawing, via: "worker" };
    }
    if (result.kind === "parse-error") {
      throw new HugeParseError(result.code);
    }
    throw new HugeParseError("invalid");
  }
  log("parse(main): worker unavailable — chunked streaming parse on main thread");
  const drawing = await parseDxfHuge(new Uint8Array(buffer), {
    onProgress: options.onParseProgress,
    yieldNow: () => new Promise((resolve) => setTimeout(resolve, 0)),
    isCancelled: options.isCancelled,
  });
  return { drawing, via: "main" };
}
