// TOPOX CAD conversion worker — a real same-origin module worker
// (emitted by Vite as its own chunk, precached by the service worker).
//
// It used to be spawned from a blob: URL with the huge-DXF parser
// serialised into its source. Under the production CSP that broke on
// iOS Safari: WebKit refuses blob: workers / blob: module scripts
// under a restrictive policy even when blob: is allow-listed
// (Hocine's iPhone, 2026-12-26: «تعذّر تحميل محرّك التحويل»).
// A same-origin worker script is covered by worker-src 'self'
// (child-src 'self' for WebKit's fallback) and imports the
// self-hosted LibreDWG engine JS from /engine/ — no blob: anywhere
// in the DWG path.
//
// Jobs: LibreDWG DWG→DXF conversion (engine loaded lazily on the
// first DWG open — never preloaded when the reader mounts — and one
// wasm instance reused for ordinary files), huge-DXF streaming
// parse (a converted 221 MB DXF never crosses to the main thread as
// bytes), and handing the converted huge DXF back as a Blob (a
// browser-managed handle, not a JS-heap copy) so «تنزيل DXF» still
// works after the main thread recycles this worker to release the
// grown WASM heap. Only if Blob creation itself fails are the bytes
// held here for download, and then the worker is kept alive until
// they are fetched or cleared.
import { parseDxfBytes } from "./dxf";
import { HUGE_DXF_BYTES, parseDxfHugeCore } from "./dxf/hugeParse";
import { loadLibreDwg, type LibreDwgLike } from "./dwgEngine";

interface WorkerScope {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  onmessage: ((e: MessageEvent) => void) | null;
}
const scope = self as unknown as WorkerScope;

// Converted huge DXF goes to IndexedDB (disk) under this key prefix
// instead of crossing to the main thread as a Blob: a memory-backed
// 221 MB Blob retained next to the drawing is exactly the retention
// that gets iOS Safari tabs killed. Download reads the handle back.
async function storeConvertedDxf(key: string, bytes: Uint8Array): Promise<boolean> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("topox-cloud-files", 1);
      req.onupgradeneeded = () => { req.result.createObjectStore("files"); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put(
          new Blob([bytes as BlobPart], { type: "application/dxf" }), key,
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB tx error"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB tx aborted"));
      });
      return true;
    } finally { db.close(); }
  } catch (err) {
    log(`parse(worker): converted DXF IndexedDB store failed — ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

let converter: LibreDwgLike | null = null;
let loadPromise: Promise<LibreDwgLike> | null = null;
let lastDxf: Uint8Array | null = null;

function log(message: string): void {
  scope.postMessage({ type: "log", message });
}

function load(): Promise<LibreDwgLike> {
  if (converter) return Promise.resolve(converter);
  if (loadPromise) return loadPromise;
  loadPromise = loadLibreDwg("worker", log)
    .then((conv) => {
      converter = conv;
      return conv;
    })
    .catch((e: unknown) => {
      loadPromise = null;
      throw e;
    });
  return loadPromise;
}

function parseErrorCode(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === "dxf-binary" || msg === "binary") return "binary";
  if (msg === "dxf-invalid" || msg === "invalid") return "invalid";
  if (msg === "dxf-cancelled" || msg === "cancelled") return "cancelled";
  return "invalid";
}

async function parseInWorker(
  bytesIn: Uint8Array, keepForDownload: boolean,
  mode: "huge" | "full" = "huge",
  caps?: Parameters<typeof parseDxfHugeCore>[1] extends { caps?: infer C } ? C : never,
  storeKey?: string,
): Promise<void> {
  let bytes: Uint8Array | null = bytesIn;
  const sizeMb = Math.round(bytes.length / 104857.6) / 10;
  log(`parse(worker): ${mode === "huge" ? "streaming" : "full-fidelity"} parse of ${sizeMb} MB DXF inside worker…`);
  scope.postMessage({ type: "stage", stage: "parsing", dxfSize: bytes.length });
  let drawing: Awaited<ReturnType<typeof parseDxfHugeCore>> | null = null;
  let parseErr: unknown = null;
  try {
    // "full" keeps every fidelity feature of the main-thread parser
    // (blocks, dimensions, hatches) but off the UI thread: a dense
    // 3.8 MB DXF measured ~1.6 s synchronously on desktop, a frozen
    // phone UI with no cancel. No % progress exists inside the
    // synchronous full parser — the UI shows elapsed + cancel
    // (terminate), never a fabricated percentage.
    drawing = mode === "full"
      ? parseDxfBytes(bytes)
      : await parseDxfHugeCore(bytes, {
        caps,
        onProgress: (pct: number) =>
          scope.postMessage({ type: "parse-progress", pct }),
      });
    log(`parse(worker): done — entities=${drawing.totalEntities}`
      + ` rendered=${drawing.entities.length}`
      + ` points=${drawing.totalPoints ?? drawing.collectedPoints.length}`
      + ` layers=${drawing.layers.length}`
      + (drawing.degraded?.length
        ? ` degraded=${drawing.degraded.join(",")}` : ""));
  } catch (err) {
    parseErr = err;
    log(`parse(worker): failed — ${err instanceof Error ? err.message : String(err)}`);
  }
  // Hand the converted DXF to the main thread as a Blob handle so
  // this worker can be recycled right after a huge conversion (the
  // WASM heap only ever grows; terminating the worker is the only
  // way to give it back). The Blob is browser-managed storage, not
  // a main-thread JS copy of 221 MB, and it is created only after
  // parsing so it never coexists with the parse peak. If Blob
  // creation fails, keep the bytes here instead and say so
  // (workerHeldDxf) — the main thread then defers recycling until
  // the download is fetched or cleared. A parse failure still hands
  // the DXF over: download stays available, never silent.
  let dxfBlob: Blob | null = null;
  let dxfStoredKey: string | null = null;
  if (keepForDownload && bytes) {
    // Preferred: disk (IndexedDB), no Blob retained on either thread.
    if (storeKey && await storeConvertedDxf(storeKey, bytes)) {
      dxfStoredKey = storeKey;
      lastDxf = null;
      log(`parse(worker): converted DXF stored in IndexedDB (${Math.round(bytes.length / 104857.6) / 10} MB), no Blob retained`);
    } else {
      try {
        dxfBlob = new Blob([bytes as BlobPart], { type: "application/dxf" });
        lastDxf = null;
      } catch (err) {
        log(`parse(worker): DXF Blob handoff failed — ${err instanceof Error ? err.message : String(err)}; bytes held in worker for download`);
        lastDxf = bytes;
      }
    }
  }
  const dxfSize = bytes?.length ?? 0;
  // Release the DXF bytes before posting the drawing clone: the two
  // must not coexist longer than necessary in this worker's heap.
  if (!lastDxf) bytes = null;
  const workerHeldDxf = keepForDownload && !dxfBlob && !dxfStoredKey;
  const result = drawing
    ? {
        type: "done-parsed", drawing, dxfSize,
        workerHeldDxf, dxfBlob, dxfStoredKey,
      }
    : {
        type: "parse-error", code: parseErrorCode(parseErr),
        dxfSize, workerHeldDxf, dxfBlob, dxfStoredKey,
        message: parseErr instanceof Error ? `${parseErr.name}: ${parseErr.message}` : String(parseErr),
      };
  try {
    scope.postMessage(result);
  } catch (err) {
    // Structured-cloning the Blob itself failed (old WebKit): fall
    // back to holding the bytes here for download and say so, so
    // the main thread defers recycling — never a hung operation.
    if (!dxfBlob) throw err;
    log(`parse(worker): DXF Blob post failed — ${err instanceof Error ? err.message : String(err)}; bytes held in worker for download`);
    lastDxf = bytes;
    scope.postMessage({ ...result, workerHeldDxf: true, dxfBlob: null, dxfStoredKey: null });
  }
}

scope.onmessage = async (e: MessageEvent) => {
  const data = (e.data ?? {}) as {
    type?: string; buffer?: ArrayBuffer; parseInWorker?: boolean;
    hugeThreshold?: number; workerParseThreshold?: number;
    maxOutputBytes?: number; mode?: string;
    caps?: Parameters<typeof parseDxfHugeCore>[1] extends { caps?: infer C } ? C : never;
    storeKey?: string;
  };
  // First DWG open only: the reader no longer preloads the engine
  // on mount, so this arrives when a DWG is actually opened (the
  // convert message below would load it lazily too).
  if (data.type === "load-engine") {
    try {
      await load();
      scope.postMessage({ type: "engine-ready" });
    } catch (err) {
      scope.postMessage({
        type: "engine-error",
        message: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      });
    }
    return;
  }
  if (data.type === "parse-dxf" && data.buffer) {
    await parseInWorker(
      new Uint8Array(data.buffer), false,
      data.mode === "full" ? "full" : "huge", data.caps,
    );
    return;
  }
  if (data.type === "download-dxf") {
    if (lastDxf) {
      try {
        const blob = new Blob([lastDxf as BlobPart], { type: "application/dxf" });
        scope.postMessage({ type: "dxf-blob", blob });
      } catch (err) {
        scope.postMessage({
          type: "dxf-blob-error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      scope.postMessage({
        type: "dxf-blob-error",
        message: "no converted DXF held in worker",
      });
    }
    return;
  }
  if (data.type === "clear-dxf") {
    lastDxf = null;
    return;
  }
  if (data.type === "convert" && data.buffer) {
    let stage = "loading";
    try {
      const conv = await load();
      stage = "converting";
      scope.postMessage({ type: "stage", stage: "converting" });
      const out = conv.dwg_write_dxf(data.buffer);
      if (!out || out.length === 0) {
        scope.postMessage({ type: "error", code: "corrupt", stage });
        return;
      }
      const bytes = out instanceof Uint8Array ? out : new Uint8Array(out);
      // Output cap (see MAX_DXF_OUTPUT_BYTES in dwg.ts): expansion
      // from a capped 100 MB input is otherwise unbounded, and the
      // huge parser's caps only help after these bytes exist.
      if (data.maxOutputBytes && bytes.length > data.maxOutputBytes) {
        log(`convert(worker): DXF ${Math.round(bytes.length / 104857.6) / 10} MB exceeds output cap — refusing`);
        scope.postMessage({ type: "error", code: "too-large", stage });
        return;
      }
      const threshold = data.hugeThreshold ?? HUGE_DXF_BYTES;
      const workerParseThreshold = data.workerParseThreshold ?? threshold;
      if (data.parseInWorker && bytes.length > workerParseThreshold) {
        // Never parse a multi-MB DXF on the main thread (frozen UI,
        // iOS page kill at 221 MB): parse here — full-fidelity up to
        // the huge threshold, streaming above it — then hand back a
        // Blob handle so the main thread can recycle this worker
        // after a huge conversion (see parseInWorker).
        const mode = bytes.length > threshold ? "huge" : "full";
        log(`convert(worker): DXF ${Math.round(bytes.length / 104857.6) / 10}`
          + ` MB — ${mode} parse in worker, DXF returns as Blob handle`);
        await parseInWorker(bytes, true, mode, data.caps, data.storeKey);
        return;
      }
      lastDxf = null;
      scope.postMessage({ type: "done", bytes }, [bytes.buffer as ArrayBuffer]);
    } catch (err) {
      scope.postMessage({
        type: "error",
        code: err instanceof RangeError ? "too-large"
          : stage === "converting" ? "corrupt" : "load-failed",
        stage,
        message: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      });
    }
  }
};

scope.postMessage({ type: "ready" });
