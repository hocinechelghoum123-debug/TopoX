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
// Jobs: LibreDWG DWG→DXF conversion (engine loaded lazily, one wasm
// instance reused), huge-DXF streaming parse (a converted 221 MB DXF
// never crosses to the main thread), and holding the converted DXF
// bytes so «تنزيل DXF» can hand back a Blob.
import { HUGE_DXF_BYTES, parseDxfHugeCore } from "./dxf/hugeParse";
import { loadLibreDwg, type LibreDwgLike } from "./dwgEngine";

interface WorkerScope {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  onmessage: ((e: MessageEvent) => void) | null;
}
const scope = self as unknown as WorkerScope;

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
  if (msg === "dxf-binary") return "binary";
  if (msg === "dxf-invalid") return "invalid";
  if (msg === "dxf-cancelled") return "cancelled";
  return "invalid";
}

async function parseHugeInWorker(
  bytes: Uint8Array, keepForDownload: boolean,
): Promise<void> {
  const sizeMb = Math.round(bytes.length / 104857.6) / 10;
  log(`parse(worker): streaming parse of ${sizeMb} MB DXF inside worker…`);
  scope.postMessage({ type: "stage", stage: "parsing", dxfSize: bytes.length });
  try {
    const drawing = await parseDxfHugeCore(bytes, {
      onProgress: (pct: number) =>
        scope.postMessage({ type: "parse-progress", pct }),
    });
    log(`parse(worker): done — entities=${drawing.totalEntities}`
      + ` rendered=${drawing.entities.length}`
      + ` points=${drawing.totalPoints ?? drawing.collectedPoints.length}`
      + ` layers=${drawing.layers.length}`
      + (drawing.degraded?.length
        ? ` degraded=${drawing.degraded.join(",")}` : ""));
    scope.postMessage({
      type: "done-parsed", drawing, dxfSize: bytes.length,
      workerHeldDxf: keepForDownload,
    });
  } catch (err) {
    log(`parse(worker): failed — ${err instanceof Error ? err.message : String(err)}`);
    scope.postMessage({
      type: "parse-error", code: parseErrorCode(err),
      dxfSize: bytes.length, workerHeldDxf: keepForDownload,
      message: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    });
  }
}

scope.onmessage = async (e: MessageEvent) => {
  const data = (e.data ?? {}) as {
    type?: string; buffer?: ArrayBuffer; parseHuge?: boolean;
    hugeThreshold?: number;
  };
  if (data.type === "preload") {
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
    await parseHugeInWorker(new Uint8Array(data.buffer), false);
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
      const threshold = data.hugeThreshold ?? HUGE_DXF_BYTES;
      if (data.parseHuge && bytes.length > threshold) {
        // Never transfer a huge DXF to the main thread (iOS kills the
        // page parsing it there): parse here, keep bytes for download.
        lastDxf = bytes;
        log(`convert(worker): DXF ${Math.round(bytes.length / 104857.6) / 10}`
          + " MB — huge, parsing in worker, bytes stay in worker");
        await parseHugeInWorker(bytes, true);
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
