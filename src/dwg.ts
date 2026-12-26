// DWG → DXF conversion, fully in-browser via LibreDWG compiled to
// WebAssembly (@mlightcad/libredwg-web, GPL-3.0). The whole engine is
// embedded same-origin under public/engine/ (JS + gzip/base64 wasm
// data, precached — see dwgEngine.ts) and the conversion worker is a
// real same-origin module worker (dwg-worker.ts): WebKit refuses
// blob: workers / blob: module scripts under the production CSP,
// which broke engine loading on iPhone on 2026-12-26. Opening a DWG
// never needs the internet after the first app load/install. The DWG
// file never leaves
// the device: conversion runs locally and the resulting DXF bytes are
// handed straight to the existing DXF reader.
//
// Reliability (the silent-failure fixes): two CDN mirrors with real
// abort timeouts, ONE worker spawned and engine-loaded on the FIRST
// DWG open — never preloaded when the reader mounts, so opening the
// reader (or a DXF) costs no wasm heap at all; the embedded engine
// stays precached for offline use, it just is not instantiated until
// a DWG actually needs it (a single wasm instance — the old design
// loaded the engine on the main thread for preload AND a second
// instance in a throwaway worker, doubling memory next to a 50 MB
// file on iPhone),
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
// (dxf/hugeParse.ts, imported by dwg-worker.ts): the
// DXF bytes never cross to the main thread, only the capped drawing
// summary does, with progress % and cancel (terminate + reload).
// The converted DXF returns as a Blob handle (browser-managed, not
// a main-thread bytes copy) so «تنزيل DXF» keeps working, and the
// worker is then RECYCLED (terminated) after a huge conversion:
// the Emscripten WASM heap only grows, so termination is the only
// way to release it instead of holding hundreds of MB next to the
// drawing the user is now viewing. The next DWG open respawns the
// worker and reloads the embedded engine lazily. Ordinary files
// keep the warm worker — recycling them would just repay the
// engine-load cost for a small heap.
import { parseDxfBytes, type DxfDrawing } from "./dxf";
import {
  HUGE_DXF_BYTES, HugeParseError, parseDxfHuge,
} from "./dxf/hugeParse";
import type { HugeParseCaps } from "./dxf/memoryProfile";
import {
  ENGINE_LOAD_TIMEOUT_MS, loadLibreDwg,
  type DwgLog, type LibreDwgLike,
} from "./dwgEngine";

export { HUGE_DXF_BYTES };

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

/**
 * Converted-DXF output cap. Input is capped at 100 MB, but expansion
 * is unbounded in principle (observed: 26 MB DWG -> 221 MB DXF,
 * ~8.5x). 512 MiB leaves >2x headroom over the largest real case
 * seen while stopping a pathological/corrupt file from allocating
 * gigabytes in the worker before the huge parser's caps can help.
 * Above it the user gets the honest too-large message, never a
 * silently killed page.
 */
export const MAX_DXF_OUTPUT_BYTES = 512 * 1024 * 1024;

export function dxfOutputVerdict(bytes: number): "ok" | "too-large" {
  return bytes > MAX_DXF_OUTPUT_BYTES ? "too-large" : "ok";
}

/**
 * Above this size a DXF (picked directly or converted) is parsed in
 * the worker with the full-fidelity parser instead of synchronously
 * on the main thread. Benchmark (2026-12-26, desktop Bun): a dense
 * 3.8 MB / 100k-line DXF takes ~1.6 s in parseDxfBytes — on a phone
 * that is a multi-second frozen UI with no cancel. In the worker the
 * same parse keeps zoom/pan/cancel alive, and a parser OOM kills
 * only the worker, not the page. Above HUGE_DXF_BYTES the streaming
 * huge parser is used instead (memory caps over fidelity).
 */
export const WORKER_PARSE_BYTES = 2 * 1024 * 1024;

export function cadFileSizeVerdict(
  bytes: number,
): "ok" | "large" | "too-large" {
  if (bytes > MAX_CAD_FILE_BYTES) return "too-large";
  if (bytes > LARGE_CAD_FILE_BYTES) return "large";
  return "ok";
}

/**
 * Recycle (terminate) the conversion worker after this conversion?
 * The WASM heap grows to fit the largest conversion and never
 * shrinks, so a huge input (over LARGE_CAD_FILE_BYTES) or a huge
 * converted DXF (over HUGE_DXF_BYTES, the streaming-parse threshold)
 * leaves a heap worth releasing before the user starts viewing the
 * drawing. Ordinary conversions keep the warm engine.
 */
export function shouldRecycleWorkerAfterConversion(
  inputBytes: number, dxfBytes: number,
): boolean {
  return inputBytes > LARGE_CAD_FILE_BYTES || dxfBytes > HUGE_DXF_BYTES;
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

/** Diagnostic step logger: the DWG screen shows these lines in its
 * «سجل التشخيص» panel (persisted, screenshot-able), so a failure on
 * the user's phone names the exact step that stopped instead of
 * silence. Messages are short technical English; the screen's own
 * steps are logged in the UI language. */
export type { DwgLog } from "./dwgEngine";
const noopLog: DwgLog = () => {};

function errText(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

let converterPromise: Promise<LibreDwgLike> | null = null;

function loadConverter(log: DwgLog = noopLog): Promise<LibreDwgLike> {
  if (!converterPromise) {
    converterPromise = loadLibreDwg("main", log);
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

const SECTION_BYTES = [83, 69, 67, 84, 73, 79, 78]; // "SECTION"
const ENTITIES_BYTES = [69, 78, 84, 73, 84, 73, 69, 83]; // "ENTITIES"

function containsBytes(
  bytes: Uint8Array, pattern: number[], limit = bytes.length,
): boolean {
  const first = pattern[0] as number;
  const end = Math.min(limit, bytes.length) - pattern.length;
  outer: for (let i = 0; i <= end; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < pattern.length; j++) {
      if (bytes[i + j] !== pattern[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Cheap output sanity check: SECTION near the head and an ENTITIES
 * section somewhere. Pure byte search — the previous version decoded
 * the whole output in 1 MB TextDecoder chunks just to validate it,
 * which for a 24 MB result allocated ~24 MB of strings on the main
 * thread before parsing even started.
 */
export function looksLikeDxf(bytes: Uint8Array): boolean {
  if (!containsBytes(bytes, SECTION_BYTES, 4096)) return false;
  return containsBytes(bytes, ENTITIES_BYTES);
}

function finishConversion(
  out: Uint8Array | null, tag: string, via: "worker" | "main",
): DwgConversion {
  if (!out || out.length === 0) throw new DwgError("corrupt", tag);
  if (dxfOutputVerdict(out.length) === "too-large") {
    throw new DwgError("too-large", tag);
  }
  if (!looksLikeDxf(out)) throw new DwgError("invalid-output", tag);
  return { dxfBytes: out, versionTag: tag, versionLabel: dwgVersionLabel(tag), via };
}

// ----- Conversion worker (preferred path) -----
// One same-origin module worker (dwg-worker.ts, emitted by Vite and
// precached), spawned and engine-loaded on the first DWG open (NOT
// preloaded when the reader mounts), then reused for ordinary
// conversions: a single wasm instance instead of
// preload-on-main-thread + a second instance in a throwaway worker
// (double memory on a phone that may already be holding a 50 MB
// file). After a huge conversion it is recycled (terminated) to
// release the grown WASM heap; the next DWG open respawns it.
// It posts "ready" as soon as its script runs — proving workers are
// allowed in this shell — before any file buffer is transferred, so a
// blocked worker is detected while the buffer is still intact for the
// main-thread fallback. Every step is logged to the diagnostic panel.
interface WorkerSession {
  worker: Worker;
  engineReady: boolean;
  /**
   * A huge conversion finished but the worker still holds the DXF
   * bytes for download (Blob handoff failed): recycle as soon as
   * they are downloaded or cleared, not before.
   */
  recycleAfterDxfRelease?: boolean;
}

export type CadStage = "loading" | "converting" | "parsing";

/** What a worker convert/parse operation can come back with. */
export type WorkerCadResult =
  | { kind: "bytes"; bytes: Uint8Array }
  | {
      kind: "parsed"; drawing: DxfDrawing; dxfSize: number;
      workerHeldDxf: boolean;
      /** Converted huge DXF as a Blob handle (download without a
       * main-thread bytes copy); null when the worker holds it. */
      dxfBlob: Blob | null;
      /** Converted DXF stored in IndexedDB under this key (preferred:
       * no 221 MB Blob retained on the main thread). */
      dxfStoredKey: string | null;
    }
  | {
      kind: "parse-error"; code: "binary" | "invalid" | "cancelled";
      dxfSize: number; workerHeldDxf: boolean; message?: string;
      dxfBlob: Blob | null;
      dxfStoredKey: string | null;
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
    workerSession = null;
  }
  workerStartPromise = null;
}

/**
 * Recycle the worker after a huge conversion so the grown WASM heap
 * is released (termination is the only way — the heap never
 * shrinks). The converted DXF has already reached the main thread
 * as bytes or a Blob handle, so «تنزيل DXF» is unaffected; the next
 * DWG open respawns the worker and reloads the embedded engine
 * lazily (offline, precached). If the worker still holds the DXF
 * bytes for download (Blob handoff failed), recycling is deferred
 * until download/clear instead of breaking the download.
 */
function recycleWorkerAfterHugeConversion(
  session: WorkerSession, inputBytes: number, dxfBytes: number,
  workerHeldDxf: boolean, log: DwgLog,
): void {
  if (!shouldRecycleWorkerAfterConversion(inputBytes, dxfBytes)) return;
  if (workerSession !== session) return; // already dropped/recycled
  if (workerHeldDxf) {
    session.recycleAfterDxfRelease = true;
    log("engine(worker): huge conversion — worker still holds DXF for download, recycle deferred until download/clear");
    return;
  }
  log(`engine(worker): recycling worker after huge conversion (DWG ${formatMb(inputBytes)} MB -> DXF ${formatMb(dxfBytes)} MB) to release WASM heap; engine reloads on next DWG open`);
  dropWorkerSession("recycled after huge conversion");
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
    dxfBlob?: Blob | null; dxfStoredKey?: string | null;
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
      dxfBlob: msg.dxfBlob ?? null, dxfStoredKey: msg.dxfStoredKey ?? null,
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
      dxfBlob: msg.dxfBlob ?? null, dxfStoredKey: msg.dxfStoredKey ?? null,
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
  if (typeof Worker === "undefined") {
    log("engine(worker): Worker unavailable in this shell");
    return Promise.resolve(null);
  }
  workerStartPromise = (async (): Promise<WorkerSession | null> => {
    let worker: Worker;
    try {
      // Same-origin module worker chunk (worker-src 'self'); never a
      // blob: worker — WebKit refuses those under a restrictive CSP.
      worker = new Worker(
        new URL("./dwg-worker.ts", import.meta.url), { type: "module" },
      );
    } catch (e) {
      log(`engine(worker): creation blocked — ${errText(e)}`);
      workerStartPromise = null;
      return null;
    }
    const session: WorkerSession = { worker, engineReady: false };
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

/**
 * Worker session with the LibreDWG engine loaded inside it. Called
 * only when a DWG is actually opened (first DWG open loads the
 * embedded engine; reader mount and DXF opens never do).
 */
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
      ENGINE_LOAD_TIMEOUT_MS * 2 + 20_000,
    );
    engineWaiter = (ready, message) => {
      clearTimeout(timer);
      resolve({ ok: ready, message });
    };
    session.worker.postMessage({ type: "load-engine" });
  });
  if (!ok.ok) {
    // Keep the session: huge-DXF parsing does not need the engine.
    log(`engine(worker): engine unavailable — ${ok.message ?? "load failed"} (worker kept for DXF parsing)`);
    return null;
  }
  log("engine(worker): ready");
  return session;
}

// NOTE: there is deliberately no engine preload API. The reader
// used to warm the engine on mount, which instantiated the ~7.9 MB
// wasm (and its heap) for every reader visit — including DXF-only
// use. The embedded engine stays precached for offline use and is
// loaded on the first DWG open instead (ensureEngineWorker above,
// main-thread fallback in convertOnMain); the converting UI already
// shows its "loading" stage for that first open, and a load failure
// surfaces there with the file named, never silently.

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

/**
 * Drop the converted DXF bytes the worker is holding for download.
 * If recycling was deferred for those bytes (huge conversion, Blob
 * handoff failed), clearing them is the moment to recycle.
 */
export function clearWorkerDxf(): void {
  const session = workerSession;
  if (!session) return;
  if (session.recycleAfterDxfRelease) {
    workerLog("engine(worker): recycling worker after huge conversion (DXF cleared) to release WASM heap; engine reloads on next DWG open");
    dropWorkerSession("recycled after huge conversion");
    return;
  }
  session.worker.postMessage({ type: "clear-dxf" });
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
    downloadWaiter = {
      resolve: (blob) => {
        // Deferred recycle: the DXF is safely out as a Blob, so the
        // huge-conversion WASM heap can finally be released.
        if (session.recycleAfterDxfRelease && workerSession === session) {
          log("engine(worker): recycling worker after huge conversion (DXF downloaded) to release WASM heap; engine reloads on next DWG open");
          dropWorkerSession("recycled after huge conversion");
        }
        resolve(blob);
      },
      reject, timer,
    };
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
  parseInWorker: boolean,
  onStage: ((stage: CadStage, dxfSize?: number) => void) | undefined,
  onParseProgress: ((pct: number) => void) | undefined,
  log: DwgLog,
  caps?: HugeParseCaps,
  storeKey?: string,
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
      type: "convert", buffer,
      parseInWorker, hugeThreshold: HUGE_DXF_BYTES,
      workerParseThreshold: WORKER_PARSE_BYTES,
      maxOutputBytes: MAX_DXF_OUTPUT_BYTES, caps, storeKey,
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
  /** Huge-parse memory caps for this device profile. */
  caps?: HugeParseCaps;
  /** IndexedDB key for the converted DXF (disk, not a retained Blob). */
  storeKey?: string;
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
  if (shouldRecycleWorkerAfterConversion(
    buffer.byteLength, conversion.dxfBytes.length,
  )) {
    // Main-thread analogue of worker recycling: drop the converter
    // so its grown WASM heap can be collected; the next DWG open
    // reloads the embedded engine. (No terminate on this thread.)
    converterPromise = null;
    log("engine(main): huge conversion — converter dropped to release WASM heap; engine reloads on next DWG open");
  }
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
 * which parses a huge converted DXF inside the worker.)
 */
export async function convertDwgToDxf(
  buffer: ArrayBuffer,
  onStage?: (stage: "loading" | "converting") => void,
  options: DwgConvertOptions = {},
): Promise<DwgConversion> {
  const log = options.log ?? noopLog;
  const tag = validateDwg(buffer, log);
  const inputBytes = buffer.byteLength; // buffer is transferred below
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
      recycleWorkerAfterHugeConversion(
        session, inputBytes, conversion.dxfBytes.length, false, log,
      );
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
  /** Converted DXF bytes for the normal parser / download; null for
   * a huge DXF, which arrives as dxfBlob instead. */
  dxfBytes: Uint8Array | null;
  /** Converted huge DXF as a Blob handle for «تنزيل DXF» (the worker
   * is recycled after handing it over); null otherwise. */
  dxfBlob: Blob | null;
  dxfSize: number;
  /** True only when the worker still holds the DXF bytes (Blob
   * handoff failed) — download via downloadWorkerDxf, and recycling
   * is deferred until then. */
  workerHeldDxf: boolean;
  /** Converted DXF in IndexedDB under this key; download reads it back. */
  dxfStoredKey: string | null;
  /** Huge-parse failure: drawing is null but the DXF may still be
   * downloadable (dxfBlob / workerHeldDxf / dxfBytes) — never silent. */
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
  const inputBytes = buffer.byteLength; // buffer is transferred below
  const base = { versionTag: tag, versionLabel: dwgVersionLabel(tag) };
  onStage?.("loading");
  const session = await ensureEngineWorker(log);
  if (session) {
    try {
      const result = await convertInWorker(
        session, buffer, tag, true, onStage, options.onParseProgress, log,
        options.caps, options.storeKey,
      );
      if (result.kind === "bytes") {
        const conversion = finishConversion(result.bytes, tag, "worker");
        log(`convert: done via worker — DXF ${formatMb(conversion.dxfBytes.length)} MB`);
        recycleWorkerAfterHugeConversion(
          session, inputBytes, conversion.dxfBytes.length, false, log,
        );
        return {
          ...base, drawing: null, dxfBytes: conversion.dxfBytes,
          dxfBlob: null, dxfSize: conversion.dxfBytes.length,
          workerHeldDxf: false, dxfStoredKey: null, parseError: null, via: "worker",
        };
      }
      if (result.kind === "parsed") {
        log(`convert+parse: done via worker — DXF ${formatMb(result.dxfSize)} MB parsed in worker, drawing summary received`);
        // Huge by construction (dxfSize > HUGE_DXF_BYTES): recycle
        // now that drawing + DXF Blob are on this thread.
        recycleWorkerAfterHugeConversion(
          session, inputBytes, result.dxfSize, result.workerHeldDxf, log,
        );
        return {
          ...base, drawing: result.drawing, dxfBytes: null,
          dxfBlob: result.dxfBlob, dxfSize: result.dxfSize,
          workerHeldDxf: result.workerHeldDxf,
          dxfStoredKey: result.dxfStoredKey,
          parseError: null, via: "worker",
        };
      }
      log(`convert+parse: DXF ${formatMb(result.dxfSize)} MB converted but parse failed (${result.code}) — download still available`);
      recycleWorkerAfterHugeConversion(
        session, inputBytes, result.dxfSize, result.workerHeldDxf, log,
      );
      return {
        ...base, drawing: null, dxfBytes: null,
        dxfBlob: result.dxfBlob, dxfSize: result.dxfSize,
        workerHeldDxf: result.workerHeldDxf,
        dxfStoredKey: result.dxfStoredKey,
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
  if (out.length <= WORKER_PARSE_BYTES) {
    return {
      ...base, drawing: null, dxfBytes: out, dxfBlob: null,
      dxfSize: out.length,
      workerHeldDxf: false, dxfStoredKey: null, parseError: null, via: "main",
    };
  }
  if (out.length <= HUGE_DXF_BYTES) {
    // Worker unavailable: full-fidelity parse here (screen may pause,
    // already warned) rather than handing bytes back for a second
    // synchronous parse in the screen.
    onStage?.("parsing", out.length);
    try {
      const drawing = parseDxfBytes(out);
      return {
        ...base, drawing, dxfBytes: out, dxfBlob: null,
        dxfSize: out.length,
        workerHeldDxf: false, dxfStoredKey: null, parseError: null, via: "main",
      };
    } catch (e) {
      const code = e instanceof Error && e.message === "binary"
        ? "binary" as const : "invalid" as const;
      return {
        ...base, drawing: null, dxfBytes: out, dxfBlob: null,
        dxfSize: out.length,
        workerHeldDxf: false, dxfStoredKey: null, parseError: code, via: "main",
      };
    }
  }
  onStage?.("parsing", out.length);
  log(`parse(main): huge DXF ${formatMb(out.length)} MB — chunked streaming parse on main thread (worker unavailable)`);
  try {
    const drawing = await parseDxfHuge(out, {
      caps: options.caps,
      onProgress: options.onParseProgress,
      yieldNow: () => new Promise((resolve) => setTimeout(resolve, 0)),
      isCancelled: options.isCancelled,
    });
    log(`parse(main): done — entities=${drawing.totalEntities} rendered=${drawing.entities.length}`);
    // Do NOT retain the huge DXF bytes next to the drawing on the
    // main thread (the iOS kill); download re-converts from the
    // stored original. dxfBytes null is the honest signal.
    return {
      ...base, drawing, dxfBytes: null, dxfBlob: null,
      dxfSize: out.length,
      workerHeldDxf: false, dxfStoredKey: null, parseError: null, via: "main",
    };
  } catch (e) {
    if (e instanceof HugeParseError) {
      return {
        ...base, drawing: null, dxfBytes: null, dxfBlob: null,
        dxfSize: out.length,
        workerHeldDxf: false, dxfStoredKey: null, parseError: e.code, via: "main",
      };
    }
    throw e;
  }
}

/**
 * Parse a DXF file (picked directly, not converted) in the worker:
 * full-fidelity parser above WORKER_PARSE_BYTES, streaming huge
 * parser above HUGE_DXF_BYTES (progress % + cancel either way —
 * cancel terminates the worker). Main-thread fallback when workers
 * are blocked: chunked huge parse, or the full parser with the
 * screen-pause already warned about. The buffer is transferred
 * (zero-copy) when the worker path is taken.
 */
export async function parseDxfFileInWorker(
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
      {
        type: "parse-dxf", buffer, caps: options.caps,
        mode: buffer.byteLength > HUGE_DXF_BYTES ? "huge" : "full",
      },
      [buffer],
      {
        budgetMs, timeoutCode: "parse-timeout",
        onParseProgress: options.onParseProgress, log,
      },
    );
    if (result.kind === "parsed") {
      log(`parse(worker): done — entities=${result.drawing.totalEntities} rendered=${result.drawing.entities.length}`);
      // A huge DXF parse leaves the worker heap grown (block defs,
      // pair arrays); recycle it like after a huge conversion.
      if (result.dxfSize > HUGE_DXF_BYTES) {
        log("engine(worker): recycling worker after huge DXF parse to release heap");
        dropWorkerSession("recycled after huge DXF parse");
      }
      return { drawing: result.drawing, via: "worker" };
    }
    if (result.kind === "parse-error") {
      throw new HugeParseError(result.code);
    }
    throw new HugeParseError("invalid");
  }
  if (buffer.byteLength <= HUGE_DXF_BYTES) {
    log("parse(main): worker unavailable — full-fidelity parse on main thread (screen may pause)");
    try {
      return { drawing: parseDxfBytes(new Uint8Array(buffer)), via: "main" };
    } catch (e) {
      throw new HugeParseError(
        e instanceof Error && e.message === "binary" ? "binary" : "invalid",
      );
    }
  }
  log("parse(main): worker unavailable — chunked streaming parse on main thread");
  const drawing = await parseDxfHuge(new Uint8Array(buffer), {
    onProgress: options.onParseProgress,
    yieldNow: () => new Promise((resolve) => setTimeout(resolve, 0)),
    isCancelled: options.isCancelled,
  });
  return { drawing, via: "main" };
}

/** Back-compat alias (huge DXF entry point). */
export const parseHugeDxfFile = parseDxfFileInWorker;
