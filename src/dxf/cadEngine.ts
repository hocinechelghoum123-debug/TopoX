// Clean TypeScript interface between the React CAD workspace and the
// C/WebAssembly DWG engine. UI components import ONLY this facade;
// low-level engine/worker details stay behind it (dwg.ts/dwgEngine.ts
// + dwg-worker.ts). All processing is on-device/offline; private
// files are never uploaded.
import {
  HUGE_DXF_BYTES, MAX_CAD_FILE_BYTES, WORKER_PARSE_BYTES, DwgError,
  cadFileSizeVerdict, cancelCadWorkerWork, clearWorkerDxf,
  convertDwgAndOpen, detectDwgVersion, downloadWorkerDxf,
  dwgVersionLabel, formatMb, parseDxfFileInWorker,
  type CadStage,
} from "../dwg";

export type { CadStage };
export { DwgError, HUGE_DXF_BYTES, MAX_CAD_FILE_BYTES, WORKER_PARSE_BYTES };

export interface CadEngine {
  readonly maxFileBytes: number;
  readonly workerParseBytes: number;
  sizeVerdict(bytes: number): ReturnType<typeof cadFileSizeVerdict>;
  detectVersion(bytes: Uint8Array): string | null;
  versionLabel(tag: string): string;
  formatMb(bytes: number): string;
  /** Convert DWG (WASM, worker) and open; progress via onStage/onPct. */
  convertAndOpen: typeof convertDwgAndOpen;
  /** Parse a large DXF in the worker (UI stays responsive). */
  parseDxfInWorker: typeof parseDxfFileInWorker;
  /** Cancel in-flight worker work (terminate; engine respawns). */
  cancel(): void;
  downloadConvertedDxf(): Promise<Blob>;
  clearConvertedDxf(): void;
}

export const cadEngine: CadEngine = {
  maxFileBytes: MAX_CAD_FILE_BYTES,
  workerParseBytes: WORKER_PARSE_BYTES,
  sizeVerdict: cadFileSizeVerdict,
  detectVersion: detectDwgVersion,
  versionLabel: dwgVersionLabel,
  formatMb,
  convertAndOpen: convertDwgAndOpen,
  parseDxfInWorker: parseDxfFileInWorker,
  cancel: () => cancelCadWorkerWork(),
  downloadConvertedDxf: () => downloadWorkerDxf(),
  clearConvertedDxf: clearWorkerDxf,
};

// Named re-exports so existing call sites keep working through the facade.
export {
  cadFileSizeVerdict, cancelCadWorkerWork, clearWorkerDxf,
  convertDwgAndOpen, detectDwgVersion, downloadWorkerDxf,
  dwgVersionLabel, formatMb, parseDxfFileInWorker,
};
