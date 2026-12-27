// قراءة DXF / DWG — open an ASCII .dxf (AutoCAD/Covadis) or a .dwg
// (converted to DXF locally in the browser via LibreDWG wasm, see
// dwg.ts), preview the drawing north-up with pan/pinch-zoom,
// toggle/isolate/search layers, measure distance & area with snapping,
// extract points, import them into a project, export CSV, and write a
// DXF back from a project's points.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
AlertTriangle, ArrowRightLeft, ArrowUp, Check, Clock, Copy, Crosshair,
  Download, Eraser, Eye, EyeOff, FileDown, FileImage, Focus,
  History, Layers, LoaderCircle, MapPin, Maximize2, Ruler, Save, Search,
  Redo2, Shapes, Share2, Snowflake, Sun, Trash2, Triangle, Type, Undo2, Upload,
  X as XIcon,
  Circle, FlipHorizontal2, Minus, Move, PenTool, Pentagon,
  Plus, RotateCw, Scaling, Spline, Square, StickyNote, Waypoints,
  MoreVertical, Palette, Mic, Image as ImageIcon, ArrowUpRight,
  Cloud, Slash, Scissors, Expand, Slice, CornerUpRight, List, Hash, Gauge, CircleDot, Diameter, ChevronRight,
  Radius, Baseline, AudioLines, FolderOpen, SlidersHorizontal,
  Calculator, Compass, Table, Tag, Navigation, PictureInPicture2,
  MousePointer2, Hand, ZoomIn, FileText, } from "lucide-react";
import { api } from "../api";
import { deleteBlob, getBlob, putBlob } from "../local/store";

import { FIELDS } from "../shared/state";
import { useT } from "../i18n";
import {
  DxfError, countEntitiesInRect, entityBbox, entityKindCounts,
  extractPoints, generatePointsDxf, insunitsLabel, parseDxfBytes,
  robustFitBounds,
  type DxfDrawing, type DxfEntity,
} from "../dxf";
import {
  DwgError, HUGE_DXF_BYTES, MAX_CAD_FILE_BYTES, WORKER_PARSE_BYTES,
  cadFileSizeVerdict, cancelCadWorkerWork, clearWorkerDxf,
  convertDwgAndOpen, detectDwgVersion, downloadWorkerDxf,
  dwgVersionLabel, formatMb, parseDxfFileInWorker, type CadStage,
} from "./cadEngine";
import { HugeParseError } from "./hugeParse";
import {
  AREA_UNIT_LABEL, convertArea, convertLength, distanceBearing, downloadText,
  fmt, formatDMS, formatDateTime, polygonArea,
  type LibraryItem, type Prefs, type Project, type SurveyPoint,
} from "../lib";
import { assemblePdf } from "../export/pdf";
import { downloadBytes } from "../export/xlsx";
import { ACI_COLORS, DxfCanvas, type DrawStats, type DxfView } from "./render";
import { bytesToBase64 } from "../shared/base64";
import {
  Card, ErrorText, Field, GhostButton, PrimaryButton, ResultRow,
  inputClass,
} from "../ui";
import {
  coordinateReadout, parsePlanAnnotations, serializePlanAnnotations,
  type MeasurementPin, type PdfPin, type PlanAnnotations,
} from "../field/fieldTools";
import { L, tri, useTri } from "../field/tri";
import { PromptDialog, type PromptRequest } from "./PromptDialog";
import {
  loadAnnotations, loadEntityMoves, loadEntityOverrides, loadMarkup, loadRecent,
  recentBlobKey, saveAnnotations, saveEntityMoves, saveEntityOverrides,
  saveMarkup, saveRecent, withDeadline,
  type CadPanel, type DrawKind, type MarkupShape, type MeasureMode,
  type MeasurePoint, type NotePin, type RecentFile,
} from "./readerStore";
import {
  LeftWorkspacePanel, RightPropertiesPanel, WorkspaceStatusBar,
} from "./WorkspacePanels";
import {
  DELETED_LAYER, applyEntityMoves, applyEntityOverrides, entityAnchor,
  entityDimensions, entityFingerprint, entityMoveKey, generateEntitiesDxf,
  hitTestEntity, isDeletedEntity, translateEntity,
  type EntityMoveMap, type EntityOverride, type EntityOverrideMap,
} from "./entityEdit";
import {
  armOpenAttempt, capsForProfile, clearOpenAttempt, consumeCrashLoopFlag,
  detectMemoryProfile, type MemoryProfile,
} from "./memoryProfile";
import {
  COORD_PRECISIONS, coordinateCsv, cursorAimPoint, drawingToScreen,
  formatCoordinate, formatCoordinatePair, isCoordPrecision,
  loadCoordPrecision, saveCoordPrecision, screenToDrawing,
  type CoordPrecision, type ReadPoint,
} from "./coordinateCursor";
import {
  SURVEY_MIN_POINTS, chooseBubbleMode, clampBubblePos, computeSurvey,
  insertGeometry, insertSize, isInsertKind, markupToEntities, surveyOverlay,
  type InsertKind, type SurveyResult, type SurveyTool,
} from "./surveyTools";


const PALETTE = ["#0B5D3B", "#F5C400", "#16a34a", "#2563eb", "#dc2626", "#0891b2", "#c026d3", "#65a30d"];

type View = DxfView;
const ASPECT = 4 / 3; // preview width / height

function fitView(drawing: DxfDrawing, aspect: number = ASPECT): View {
  // Robust bounds: one stray entity far from the plan must not zoom the
  // preview out until the drawing is an invisible speck (silent blank).
  const fit = robustFitBounds(drawing.entities);
  const b = fit?.bounds
    ?? drawing.bounds
    ?? { minE: 0, minN: 0, maxE: 100, maxN: 100 };
  const w = Math.max(b.maxE - b.minE, 1);
  const h = Math.max(b.maxN - b.minN, 1);
  const viewW = Math.max(w, h * aspect) * 1.15;
  const cx = (b.minE + b.maxE) / 2;
  const cy = (b.minN + b.maxN) / 2;
  return {
    cx: Number.isFinite(cx) ? cx : 0,
    cy: Number.isFinite(cy) ? cy : 0,
    w: Number.isFinite(viewW) && viewW > 0 ? viewW : 100,
  };
}

/** Frame the WHOLE drawing (full entity bounds, no outlier trim) —
 * the blank-preview recovery path when the robust fit framed nothing. */
function fitAllView(drawing: DxfDrawing, aspect: number = ASPECT): View {
  const b = drawing.bounds ?? robustFitBounds(drawing.entities)?.bounds
    ?? { minE: 0, minN: 0, maxE: 100, maxN: 100 };
  const w = Math.max(b.maxE - b.minE, 1);
  const h = Math.max(b.maxN - b.minN, 1);
  const viewW = Math.max(w, h * aspect) * 1.1;
  return {
    cx: (b.minE + b.maxE) / 2,
    cy: (b.minN + b.maxN) / 2,
    w: Number.isFinite(viewW) && viewW > 0 ? viewW : 100,
  };
}


/** Fit a view around an entity set (Model or one Layout). */
function fitEntities(
  entities: DxfEntity[],
  bounds: DxfDrawing["bounds"],
  aspect: number = ASPECT,
): View {
  const fit = robustFitBounds(entities);
  const b = fit?.bounds ?? bounds ?? { minE: 0, minN: 0, maxE: 100, maxN: 100 };
  const w = Math.max(b.maxE - b.minE, 1);
  const h = Math.max(b.maxN - b.minN, 1);
  return {
    cx: (b.minE + b.maxE) / 2,
    cy: (b.minN + b.maxN) / 2,
    w: Math.max(w, h * aspect) * 1.15,
  };
}

function ProgressBar({ label, pct }: { label: string; pct?: number | null }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct ?? undefined}
      aria-valuemin={pct === null || pct === undefined ? undefined : 0}
      aria-valuemax={pct === null || pct === undefined ? undefined : 100}
      className="mx-auto mt-3 h-2 w-full max-w-xs overflow-hidden rounded-full bg-[var(--border)]"
    >
      {pct === null || pct === undefined ? (
        <div className="progress-slide h-full w-1/3 rounded-full bg-[var(--accent)]" aria-hidden />
      ) : (
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
          aria-hidden
        />
      )}
    </div>
  );
}

export function DxfScreen({
  prefs, projects, allPoints, library, dec, onBack, onOpenProject, onImportPdf,
}: {
  prefs: Prefs;
  projects: Project[];
  allPoints: SurveyPoint[];
  library: LibraryItem[];
  dec: number;
  onBack: () => void;
  onOpenProject: (id: number) => void;
  onImportPdf?: (file: File) => void;
}) {
  const { t, tk, lang } = useT();
  const t3 = useTri();
  const queryClient = useQueryClient();
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  // Memory profile: iOS/low-memory devices parse huge files with far
  // lower caps; a fresh open-attempt flag at mount means the previous
  // session died mid-open (iOS memory kill) -> safe profile + notice.
  const [crashLoopFile] = useState(() => consumeCrashLoopFlag());
  const [memoryProfile] = useState<MemoryProfile>(() =>
    detectMemoryProfile(
      typeof navigator !== "undefined" ? navigator : {}, !!crashLoopFile,
    ));
  const hugeCaps = capsForProfile(memoryProfile);
  const stableDrawTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (stableDrawTimerRef.current) clearTimeout(stableDrawTimerRef.current);
    clearOpenAttempt();
  }, []);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [parsingInfo, setParsingInfo] = useState<{ name: string; sizeMb: string | null } | null>(null);
  const parsing = parsingInfo !== null;
  // The conversion engine is NOT preloaded on mount: it loads
  // (embedded, offline) on the first DWG open, inside the converting
  // stage the customer already sees. No engine status/test controls.
  // Instant feedback the moment a file is chosen, before any reading.
  const [picked, setPicked] = useState<{
    name: string; sizeMb: string; type: string;
  } | null>(null);
  // Blank-preview auto-recovery: stroke boost + last draw statistics.
  const [strokeBoost, setStrokeBoost] = useState(1);
  const [drawStats, setDrawStats] = useState<DrawStats | null>(null);
  const [recovered, setRecovered] = useState(false);
  const pendingBlankCheckRef = useRef(false);
  const blankRecoveryRef = useRef(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [includeVertices, setIncludeVertices] = useState(false);
  const [view, setView] = useState<View>({ cx: 0, cy: 0, w: 100 });
  const [projectId, setProjectId] = useState("");
  const [newName, setNewName] = useState("");
  const [importError, setImportError] = useState("");
  const [imported, setImported] = useState<{ projectId: number; count: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [layerQuery, setLayerQuery] = useState("");
  const [measureMode, setMeasureMode] = useState<MeasureMode>("none");
  // CAD stage chrome: open toolbar panel, markup drawing, live aspect.
  const [panel, setPanel] = useState<CadPanel | null>(null);
  const [drawKind, setDrawKind] = useState<DrawKind | null>(null);
  // Survey Center: calculations from points picked on the drawing.
  const [surveyTool, setSurveyTool] = useState<SurveyTool | null>(null);
  const [surveyPts, setSurveyPts] = useState<MeasurePoint[]>([]);
  const [surveyDist, setSurveyDist] = useState("10");
  const [surveyBearing, setSurveyBearing] = useState("0");
  const [surveySaved, setSurveySaved] = useState(false);
  // Insert ready elements: tap places the anchor.
  const [insertKind, setInsertKind] = useState<InsertKind | null>(null);
  // Bubble minimize: in-app draggable snapshot bubble (PiP where the
  // browser truly supports streaming the canvas; see surveyTools).
  const [bubble, setBubble] = useState<{ x: number; y: number; img: string } | null>(null);
  const bubbleDragRef = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const video = pipVideoRef.current;
    if (!video) return;
    const onLeave = () => {
      const stream = video.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => { track.stop(); });
      video.srcObject = null;
    };
    video.addEventListener("leavepictureinpicture", onLeave);
    return () => video.removeEventListener("leavepictureinpicture", onLeave);
  }, []);
  const [draftPts, setDraftPts] = useState<{ e: number; n: number }[]>([]);
  const [shapes, setShapes] = useState<MarkupShape[]>([]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [stageFullscreen, setStageFullscreen] = useState(false);
  // One history for markup shapes AND source-entity moves, so the
  // top-bar undo/redo covers both kinds of edit.
  type EditSnapshot = { shapes: MarkupShape[]; moves: EntityMoveMap; overrides: EntityOverrideMap };
  const [undoStack, setUndoStack] = useState<EditSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditSnapshot[]>([]);
  const dragShapeRef = useRef<{ id: string; startE: number; startN: number; orig: { e: number; n: number }[]; before: MarkupShape[] } | null>(null);
  // Source-entity moving: overlay translations per file (original
  // bytes never modified), selected entity, explicit move tool.
  const [entityMoves, setEntityMoves] = useState<EntityMoveMap>({});
  const [entityOverrides, setEntityOverrides] = useState<EntityOverrideMap>({});
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [selectedEntityIndex, setSelectedEntityIndex] = useState<number | null>(null);
  const [selectionKind, setSelectionKind] = useState<"shape" | "entity" | null>(null);
  const [moveEntityMode, setMoveEntityMode] = useState(false);
  const [entityDrag, setEntityDrag] = useState<{ index: number; de: number; dn: number } | null>(null);
  const dragEntityRef = useRef<{
    index: number; startE: number; startN: number;
    origDe: number; origDn: number; de: number; dn: number;
    before: EditSnapshot;
  } | null>(null);
  // Tap-to-select candidate outside edit mode: pan still wins the
  // drag, a near-stationary tap selects the entity under the finger.
  const tapEntityRef = useRef<{ index: number; x: number; y: number } | null>(null);
  const [aspect, setAspect] = useState(ASPECT);
  const aspectRef = useRef(ASPECT);
  const [measurePts, setMeasurePts] = useState<MeasurePoint[]>([]);
  // FastView-style reader state: Model/Layout space, recent files,
  // note pins, found-text highlight, saved-measurement feedback.
  const [space, setSpace] = useState<string>("model");
  const [recent, setRecent] = useState<RecentFile[]>(loadRecent);
  // Honest, customer-facing note about keeping a file on-device
  // (pick-once prompt for old entries, storage-full warning).
  const [recentNotice, setRecentNotice] = useState("");
  // Original file awaiting on-device storage once it opens OK.
  const pendingStoreRef = useRef<{ name: string; file: File; alreadyStored: boolean } | null>(null);
  // Reader chrome state.
  const [darkCanvas, setDarkCanvas] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [navMode, setNavMode] = useState<"select" | "pan" | "zoom">("select");
  const [hideAnnotations, setHideAnnotations] = useState(false);
  const [hideMeasure, setHideMeasure] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [markupColor, setMarkupColor] = useState("#F5C400");
  const [colorMode, setColorMode] = useState<"color" | "byLayer" | "byBlock">("color");
  const [aciValue, setAciValue] = useState(2);
  const [precision, setPrecision] = useState(dec);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [measureResults, setMeasureResults] = useState<string[]>([]);
  const [currentLayer, setCurrentLayer] = useState("0");
  const [customLayers, setCustomLayers] = useState<string[]>([]);
  const [prevHidden, setPrevHidden] = useState<Set<string> | null>(null);
  const [toolMsg, setToolMsg] = useState("");
  // In-app prompt dialog (replaces window.prompt): one request at a
  // time, callback receives the string or null on cancel.
  const [promptReq, setPromptReq] = useState<PromptRequest | null>(null);
  const askPrompt = (
    title: string,
    initial: string,
    inputMode: PromptRequest["inputMode"],
    onSubmit: (value: string | null) => void,
  ) => setPromptReq({
    title, initial, inputMode,
    onSubmit: (value) => { setPromptReq(null); onSubmit(value); },
  });
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<{ rec: MediaRecorder; chunks: Blob[]; at: { e: number; n: number } } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pendingImageAtRef = useRef<{ e: number; n: number } | null>(null);
  const sketchingRef = useRef(false);
  const [pins, setPins] = useState<NotePin[]>([]);
  const [pinnedMeasurements, setPinnedMeasurements] = useState<MeasurementPin[]>([]);
  const [pdfPins, setPdfPins] = useState<PdfPin[]>([]);
  const [picking, setPicking] = useState<MeasurePoint | null>(null);
  // Coordinate Cursor: live drawing-coordinate readout. The live
  // position lives in refs and paints straight to the DOM (crosshair
  // transform + X/Y bar text) inside one rAF, so pointermove never
  // re-renders this screen or redraws the canvas.
  const [coordCursorActive, setCoordCursorActive] = useState(false);
  const [coordPrecision, setCoordPrecision] = useState<CoordPrecision>(loadCoordPrecision);
  const [readPoint, setReadPoint] = useState<ReadPoint | null>(null);
  const [readPoints, setReadPoints] = useState<ReadPoint[]>([]);
  const [readListOpen, setReadListOpen] = useState(false);
  const [readCopied, setReadCopied] = useState(false);
  const crosshairRef = useRef<HTMLDivElement>(null);
  const coordXRef = useRef<HTMLSpanElement>(null);
  const coordYRef = useRef<HTMLSpanElement>(null);
  const coordSnapRef = useRef<HTMLSpanElement>(null);
  const cursorReadingRef = useRef<ReadPoint & { snapped: boolean } | null>(null);
  const cursorRafRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<{
    clientX: number; clientY: number; pointerType: string; aimOffset: boolean;
  } | null>(null);
  const [utmZone, setUtmZone] = useState(31);
  const [coordCopied, setCoordCopied] = useState(false);
  const [currentLibraryId, setCurrentLibraryId] = useState<number | null>(null);
  const [pendingPin, setPendingPin] = useState<{ e: number; n: number } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [notesMsg, setNotesMsg] = useState("");
  const [highlightText, setHighlightText] = useState<{ e: number; n: number; text: string } | null>(null);
  const [measureSaved, setMeasureSaved] = useState(false);
  const [exportMsg, setExportMsg] = useState("");
  const metaRef = useRef<{ name: string; size: number } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [exportProjectId, setExportProjectId] = useState("");
  const [exportClosed, setExportClosed] = useState(false);
  // DWG → DXF conversion state (local, in-browser; see dwg.ts).
  const [converting, setConverting] = useState<{
    name: string; sizeMb: string; stage: CadStage; dxfSizeMb?: string;
  } | null>(null);
  const [parsePct, setParsePct] = useState<number | null>(null);
  const cancelRef = useRef(false);
  const [converted, setConverted] = useState<{
    dwgName: string; dxfName: string; dxfBlob: Blob | null;
    dxfStoredKey: string | null;
    workerHeld: boolean; dxfSize: number;
    versionLabel: string; via: "worker" | "main";
  } | null>(null);
  const [savedToLibrary, setSavedToLibrary] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dwgInputRef = useRef<HTMLInputElement>(null);
  const dxfInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    startView: View; startX: number; startY: number; pinchDist: number;
    startMidX: number; startMidY: number; pinched: boolean;
  } | null>(null);
  // View updates during a gesture go through a ref + one rAF flush.
  // Calling setView on every pointermove re-rendered the whole screen
  // and redrew up to 30k canvas entities per event, which on iPhone
  // saturated the main thread and made pinch/pan feel dead.
  const viewRef = useRef(view);
  const viewRafRef = useRef<number | null>(null);
  useEffect(() => { viewRef.current = view; }, [view]);
  const scheduleView = (next: View) => {
    const w = Math.min(1e9, Math.max(1e-4, next.w));
    viewRef.current = { ...next, w };
    if (viewRafRef.current !== null) return;
    viewRafRef.current = window.requestAnimationFrame(() => {
      viewRafRef.current = null;
      setView(viewRef.current);
    });
  };
  // Pointermove fires far faster than frames on iPhone; writing
  // picking/entityDrag/shapes state per event re-renders the whole
  // 4.5k-line screen (and redraws the magnifier) per event. Coalesce
  // to one state write per animation frame, latest value wins.
  const pickingRafRef = useRef<number | null>(null);
  const pendingPickingRef = useRef<MeasurePoint | null>(null);
  const schedulePicking = (pt: MeasurePoint | null) => {
    pendingPickingRef.current = pt;
    if (pickingRafRef.current !== null) return;
    pickingRafRef.current = window.requestAnimationFrame(() => {
      pickingRafRef.current = null;
      setPicking(pendingPickingRef.current);
    });
  };
  const cancelScheduledPicking = () => {
    if (pickingRafRef.current !== null) {
      window.cancelAnimationFrame(pickingRafRef.current);
      pickingRafRef.current = null;
    }
    pendingPickingRef.current = null;
  };
  const entityDragRafRef = useRef<number | null>(null);
  const pendingEntityDragRef = useRef<{ index: number; de: number; dn: number } | null>(null);
  const scheduleEntityDrag = (d: { index: number; de: number; dn: number }) => {
    pendingEntityDragRef.current = d;
    if (entityDragRafRef.current !== null) return;
    entityDragRafRef.current = window.requestAnimationFrame(() => {
      entityDragRafRef.current = null;
      if (pendingEntityDragRef.current) setEntityDrag(pendingEntityDragRef.current);
    });
  };
  const cancelScheduledEntityDrag = () => {
    if (entityDragRafRef.current !== null) {
      window.cancelAnimationFrame(entityDragRafRef.current);
      entityDragRafRef.current = null;
    }
    pendingEntityDragRef.current = null;
  };
  const shapeDragRafRef = useRef<number | null>(null);
  const pendingShapeDragRef = useRef<((prev: MarkupShape[]) => MarkupShape[]) | null>(null);
  const scheduleShapeDrag = (fn: (prev: MarkupShape[]) => MarkupShape[]) => {
    pendingShapeDragRef.current = fn;
    if (shapeDragRafRef.current !== null) return;
    shapeDragRafRef.current = window.requestAnimationFrame(() => {
      shapeDragRafRef.current = null;
      const f = pendingShapeDragRef.current;
      pendingShapeDragRef.current = null;
      if (f) setShapes(f);
    });
  };
  const zoomBy = (factor: number) => {
    const v = viewRef.current;
    scheduleView({ ...v, w: v.w * factor });
  };
  // iOS Safari steals pinch as a page gesture unless its proprietary
  // gesture events are cancelled; wheel must be non-passive to zoom
  // to cursor instead of scrolling the page.
  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const stop = (e: Event) => e.preventDefault();
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const v = viewRef.current;
      const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const w = Math.min(1e9, Math.max(1e-4, v.w * factor));
      const uppOld = v.w / rect.width;
      const uppNew = w / rect.width;
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      scheduleView({
        w,
        cx: v.cx + dx * (uppOld - uppNew),
        cy: v.cy - dy * (uppOld - uppNew),
      });
    };
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    el.addEventListener("gestureend", stop);
    el.addEventListener("wheel", onWheelNative, { passive: false });
    return () => {
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
      el.removeEventListener("gestureend", stop);
      el.removeEventListener("wheel", onWheelNative);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing]);

  // Elapsed-time ticker so a long conversion visibly progresses
  // (it pauses only during the synchronous wasm/parse burst itself).
  const busy = converting !== null || parsing;
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(
      () => setElapsedSec(Math.floor((Date.now() - started) / 1000)), 500,
    );
    return () => window.clearInterval(id);
  }, [busy]);

  // The CAD stage fills the screen width and most of its height in
  // both orientations, so the view aspect follows the real stage size.
  useEffect(() => {
    const el = previewRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const next = r.width / r.height;
        // ResizeObserver echoes and sub-pixel jitter must not
        // re-render the whole reader.
        if (Math.abs(next - aspectRef.current) < 0.001) return;
        aspectRef.current = next;
        setAspect(next);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawing]);

  const log = (_msg: string) => {};

  useEffect(() => {
    // No DWG engine preload on mount: mounting the reader (or
    // opening a DXF) must not instantiate the wasm engine/heap. It
    // loads on the first DWG open via convertDwgAndOpen, still fully
    // offline from the precached embedded copy; a load failure
    // surfaces then, naming the file.
    // React types have no onCancel for file inputs; the native
    // `cancel` event (picker dismissed) is logged so a picker that
    // opens and closes without a choice is visible in the log.
    const onCancel = () => log(t("أُلغي اختيار الملف أو لم يُختر ملف"));
    const inputs = [fileRef.current];
    inputs.forEach((input) => input?.addEventListener("cancel", onCancel));
    return () => inputs.forEach(
      (input) => input?.removeEventListener("cancel", onCancel),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every failure is shown where the user is looking, not below the fold.
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  // Note pins persist on the library record (when saved there) and
  // locally per file name as the fallback.
  useEffect(() => {
    const annotations: PlanAnnotations = {
      notes: pins, measurements: pinnedMeasurements, pdfPins,
    };
    if (fileName) saveAnnotations(fileName, annotations);
    if (!currentLibraryId) return;
    const id = window.setTimeout(() => {
      void api.saveLibraryNotes({
        id: currentLibraryId,
        notesJson: serializePlanAnnotations(annotations),
      }).catch(() => { /* local copy still holds the pins */ });
    }, 600);
    return () => window.clearTimeout(id);
  }, [pins, pinnedMeasurements, pdfPins, fileName, currentLibraryId]);

  useEffect(() => {
    if (fileName) saveMarkup(fileName, shapes);
  }, [shapes, fileName]);

  useEffect(() => {
    if (fileName) saveEntityMoves(fileName, entityMoves);
  }, [entityMoves, fileName]);
  useEffect(() => {
    if (fileName) saveEntityOverrides(fileName, entityOverrides);
  }, [entityOverrides, fileName]);

  // Extracted points feed only the Details sheet; building up to
  // 50k point objects on open (next to the drawing) is retention
  // the phone does not need until the user asks for them.
  const points = useMemo(
    () => (drawing && showDetails ? extractPoints(drawing, includeVertices) : []),
    [drawing, includeVertices, showDetails],
  );
  // Entities of the space being viewed: Model, or one Layout
  // (paper-space entities, filtered by their group-410 layout name
  // when the file carries it).
  const rawShownEntities = useMemo<DxfEntity[]>(() => {
    if (!drawing) return [];
    if (space === "model" || drawing.paperSpaceOnly) return drawing.entities;
    return (drawing.paperEntities ?? []).filter(
      (e) => !e.layout || e.layout === space,
    );
  }, [drawing, space]);
  // What the user sees/measure/snaps to: source entities with the
  // saved move overlay applied (original file bytes untouched).
  const shownEntities = useMemo<DxfEntity[]>(
    () => applyEntityOverrides(
      applyEntityMoves(rawShownEntities, entityMoves, space),
      entityOverrides, space, rawShownEntities,
    ),
    [rawShownEntities, entityMoves, entityOverrides, space],
  );
  const effectiveHidden = useMemo(
    () => new Set([...hidden, DELETED_LAYER]), [hidden],
  );
  // Blank-preview diagnostic inputs: what would actually be drawn.
  const visibleCount = useMemo(() => {
    let n = 0;
    for (const e of shownEntities) if (!effectiveHidden.has(e.layer)) n += 1;
    return n;
  }, [shownEntities, effectiveHidden]);
  const fitInfo = useMemo(
    () => (drawing ? robustFitBounds(drawing.entities) : null),
    [drawing],
  );
  const bboxes = useMemo(
    () => shownEntities.map(entityBbox),
    [shownEntities],
  );
  const viewportCount = useMemo(() => {
    // Only the Details sheet displays this; scanning up to 30k
    // bboxes on every pan/zoom frame for a hidden number is pure
    // main-thread churn on the phone.
    if (!drawing || !showDetails) return 0;
    const viewH = view.w / aspect;
    return countEntitiesInRect(shownEntities, bboxes, {
      minE: view.cx - view.w / 2, maxE: view.cx + view.w / 2,
      minN: view.cy - viewH / 2, maxN: view.cy + viewH / 2,
    }, effectiveHidden);
  }, [drawing, shownEntities, bboxes, view, effectiveHidden, aspect, showDetails]);
  const layerColor = useMemo(() => {
    const map = new Map<string, string>();
    drawing?.layers.forEach((l, i) => {
      map.set(
        l.name,
        l.trueColor
          || (l.color !== null && ACI_COLORS[l.color])
          || PALETTE[i % PALETTE.length]
          || "#334155",
      );
    });
    return map;
  }, [drawing]);
  const layerLinetype = useMemo(() => {
    const map = new Map<string, string | null>();
    drawing?.layers.forEach((l) => map.set(l.name, l.linetype));
    return map;
  }, [drawing]);

  // Snap candidates by kind (settings → المؤشر والالتقاط): END/MID/CEN/
  // QUA/INT are static; PER/TAN/NEA depend on the cursor/last point and
  // are resolved in toPlan.
  // Snap candidates are built only when a snapping tool is active:
  // up to 30k point objects retained from open, for a tool the user
  // may never pick, is exactly the retention that kills iOS tabs.
  const snapActive = coordCursorActive || measureMode !== "none" || drawKind !== null
    || surveyTool !== null || insertKind !== null
    || panel === "measure" || panel === "draw" || panel === "dimension"
    || panel === "annotation" || panel === "survey" || panel === "insert";
  const snapData = useMemo(() => {
    const points: { e: number; n: number; kind: string }[] = [];
    const segments: { a: { e: number; n: number }; b: { e: number; n: number } }[] = [];
    const circles: { e: number; n: number; r: number }[] = [];
    if (!drawing || !snapActive) return { points, segments, circles };
    for (const entity of shownEntities) {
      if (effectiveHidden.has(entity.layer)) continue;
      if (entity.kind === "polyline") {
        const pts = entity.pts;
        if (prefs.snaps.END) for (const pt of pts) points.push({ e: pt.e, n: pt.n, kind: "END" });
        const segCount = entity.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          if (!a || !b) continue;
          if (segments.length < 4000) segments.push({ a, b });
          if (prefs.snaps.MID) points.push({ e: (a.e + b.e) / 2, n: (a.n + b.n) / 2, kind: "MID" });
        }
      } else if (entity.kind === "point") {
        // NOD: node snap on POINT entities (works even with END off).
        if (prefs.snaps.NOD) points.push({ e: entity.e, n: entity.n, kind: "NOD" });
        else if (prefs.snaps.END) points.push({ e: entity.e, n: entity.n, kind: "END" });
      } else if (entity.kind === "circle" || entity.kind === "arc") {
        circles.push({ e: entity.e, n: entity.n, r: entity.r });
        if (prefs.snaps.CEN) points.push({ e: entity.e, n: entity.n, kind: "CEN" });
        if (prefs.snaps.QUA) {
          points.push(
            { e: entity.e + entity.r, n: entity.n, kind: "QUA" },
            { e: entity.e - entity.r, n: entity.n, kind: "QUA" },
            { e: entity.e, n: entity.n + entity.r, kind: "QUA" },
            { e: entity.e, n: entity.n - entity.r, kind: "QUA" },
          );
        }
      }
      if (points.length > 12000) break;
    }
    if (prefs.snaps.INT) {
      const segs = segments.slice(0, 500);
      outer: for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
          const s1 = segs[i]; const s2 = segs[j];
          if (!s1 || !s2) continue;
          const d1e = s1.b.e - s1.a.e; const d1n = s1.b.n - s1.a.n;
          const d2e = s2.b.e - s2.a.e; const d2n = s2.b.n - s2.a.n;
          const denom = d1e * d2n - d1n * d2e;
          if (Math.abs(denom) < 1e-12) continue;
          const t = ((s2.a.e - s1.a.e) * d2n - (s2.a.n - s1.a.n) * d2e) / denom;
          const u = ((s2.a.e - s1.a.e) * d1n - (s2.a.n - s1.a.n) * d1e) / denom;
          if (t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999) {
            points.push({ e: s1.a.e + t * d1e, n: s1.a.n + t * d1n, kind: "INT" });
            if (points.length > 12000) break outer;
          }
        }
      }
    }
    return { points, segments, circles };
  }, [drawing, shownEntities, effectiveHidden, prefs.snaps, snapActive]);

  const textMatches = useMemo(() => {
    if (!drawing || layerQuery.trim().length < 2) return [];
    const q = layerQuery.trim().toLowerCase();
    return shownEntities
      .filter((e): e is Extract<DxfEntity, { kind: "text" }> =>
        e.kind === "text" && e.text.toLowerCase().includes(q))
      .slice(0, 20);
  }, [drawing, shownEntities, layerQuery]);

  const shrinkGuidance = () =>
    t("لتصغير الملف: افتحه في AutoCAD أو Covadis، نفّذ PURGE ثم AUDIT، احفظ نسخة جديدة، أو قسّم الطبقات إلى ملفات أصغر، ثم حاول مرة أخرى.");

  // Every failure names the file, its size and (for DWG) its version,
  // so a problem is never silent or anonymous.
  const fileTag = (name: string, sizeBytes: number, versionTag?: string | null) =>
    `${name} · ${formatMb(sizeBytes)} MB${versionTag ? ` · DWG ${dwgVersionLabel(versionTag)} (${versionTag})` : ""}`;

  const applyDrawing = (parsed: DxfDrawing, name: string) => {
    const kinds = Object.entries(entityKindCounts(parsed.entities))
      .map(([k, v]) => `${k}=${v}`).join(" ");
    const types = Object.entries(parsed.typeCounts)
      .sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, v]) => `${k}=${v}`).join(" ");
    log(`${t("اكتمل التحليل")}: ${t("عناصر الملف")}=${parsed.totalEntities} `
      + `${t("عناصر معروضة")}=${parsed.entities.length} ${t("الطبقات")}=${parsed.layers.length} `
      + `paper=${parsed.paperSpaceEntities} truncated=${parsed.truncated} unsupported=${parsed.unsupported}`
      + (parsed.hugeMode
        ? ` huge=1 points=${parsed.totalPoints ?? parsed.collectedPoints.length} degraded=${(parsed.degraded ?? []).join(",")}`
        : ""));
    log(`types: ${types}`);
    log(`kinds: ${kinds}`);
    if (parsed.bounds) {
      log(`bounds: E ${fmt(parsed.bounds.minE, dec)}…${fmt(parsed.bounds.maxE, dec)} `
        + `N ${fmt(parsed.bounds.minN, dec)}…${fmt(parsed.bounds.maxN, dec)}`);
    }
    setStrokeBoost(1);
    setRecovered(false);
    blankRecoveryRef.current = 0;
    setDrawStats(null);
    pendingBlankCheckRef.current = true;
    setDrawing(parsed);
    setFileName(name);
    setHidden(new Set());
    setImported(null);
    setImportError("");
    setMeasureMode("none");
    setMeasurePts([]);
    setMeasureSaved(false);
    setSpace("model");
    setHighlightText(null);
    setPendingPin(null);
    setNoteText("");
    setNotesMsg("");
    setExportMsg("");
    // Note pins live on the library file record when the file is
    // saved there; localStorage is only the not-yet-saved fallback.
    const libItem = library.find((item) => item.hasFile
      && (item.name === name
        || (metaRef.current
          && item.name === metaRef.current.name.replace(/\.dwg$/i, ".dxf"))));
    setCurrentLibraryId(libItem?.id ?? null);
    const annotations = libItem?.notesJson
      ? parsePlanAnnotations(libItem.notesJson)
      : loadAnnotations(name);
    setPins(annotations.notes);
    setPinnedMeasurements(annotations.measurements);
    setPdfPins(annotations.pdfPins);
    setPicking(null);
    // Temporary read-points belong to the previous drawing.
    setReadPoint(null);
    setReadPoints([]);
    setReadListOpen(false);
    cursorReadingRef.current = null;
    setLayerQuery("");
    setPanel(null);
    setDrawKind(null);
    setDraftPts([]);
    setShapes(loadMarkup(name));
    setSelectedShapeId(null);
    setEntityMoves(loadEntityMoves(name));
    setEntityOverrides(loadEntityOverrides(name));
    setLeftPanelOpen(false);
    setRightPanelOpen(false);
    setSelectedEntityIndex(null);
    setSelectionKind(null);
    setMoveEntityMode(false);
    setEntityDrag(null);
    dragEntityRef.current = null;
    setUndoStack([]);
    setRedoStack([]);
    setView(fitView(parsed, aspectRef.current));
    // Recent-files list (fast reopen): every file that actually
    // opened, newest first, with its original bytes kept in
    // IndexedDB so tapping the entry reopens it directly.
    const meta = metaRef.current;
    if (meta && meta.size > 0) {
      const pending = pendingStoreRef.current?.name === meta.name
        ? pendingStoreRef.current : null;
      pendingStoreRef.current = null;
      const key = recentBlobKey(meta.name);
      setRecent((prev) => {
        const old = prev.find((r) => r.name === meta.name);
        const entry: RecentFile = {
          name: meta.name, size: meta.size, at: new Date().toISOString(),
          libraryId: old?.libraryId,
          blobKey: pending?.alreadyStored || old?.blobKey === key ? key : old?.blobKey,
        };
        const next = [entry, ...prev.filter((r) => r.name !== meta.name)].slice(0, 8);
        saveRecent(next);
        // Bytes of entries pushed out of the list are dropped too.
        for (const evicted of prev) {
          if (evicted.blobKey && !next.some((r) => r.blobKey === evicted.blobKey)) {
            void deleteBlob(evicted.blobKey);
          }
        }
        return next;
      });
      if (pending && !pending.alreadyStored) {
        // Store the ORIGINAL file (a 26 MB DWG, not its ~221 MB
        // converted DXF); reopening reconverts. Fire-and-forget so
        // opening never waits on storage; failure is said out loud.
        void putBlob(key, pending.file).then(() => {
          setRecent((prev) => {
            if (!prev.some((r) => r.name === meta.name)) {
              void deleteBlob(key); // list was cleared meanwhile
              return prev;
            }
            const next = prev.map((r) =>
              r.name === meta.name ? { ...r, blobKey: key } : r);
            saveRecent(next);
            return next;
          });
        }).catch(() => {
          setRecentNotice(t3(L(
            `تعذّر حفظ «${meta.name}» على الجهاز (مساحة التخزين ممتلئة)، لذا ستختاره من الجهاز في المرة القادمة.`,
            `Impossible de conserver « ${meta.name} » sur l'appareil (stockage plein) ; vous le choisirez depuis l'appareil la prochaine fois.`,
            `Could not keep "${meta.name}" on this device (storage full), so you will pick it from the device next time.`,
          )));
        });
      }
    }
    setNewName(name.replace(/\.(dxf|dwg)$/i, ""));
    // Crash-loop guard: the open only counts as survived once the
    // drawing has stayed up a few seconds; dying before that arms
    // the safe profile for the next attempt.
    if (stableDrawTimerRef.current) clearTimeout(stableDrawTimerRef.current);
    stableDrawTimerRef.current = setTimeout(clearOpenAttempt, 4000);
  };

  const parseErrorMessage = (
    code: "binary" | "invalid" | "cancelled",
    name: string, sizeBytes: number, originTag?: string | null,
  ): string => {
    if (code === "cancelled") return t("أُلغي فتح الملف. يمكنك اختيار الملف مرة أخرى.");
    const base = code === "binary"
      ? t("هذا الملف DXF ثنائي (Binary) ولا يمكن قراءته هنا. من AutoCAD أو Covadis: احفظه بصيغة DXF نصية (ASCII DXF) ثم حاول مرة أخرى.")
      : t("تعذّرت قراءة هذا الملف: ليس DXF نصياً صالحاً أو لا يحتوي على عناصر رسم. احفظه من AutoCAD أو Covadis بصيغة ASCII DXF وحاول مرة أخرى.");
    return `${fileTag(name, sizeBytes, originTag)} — ${
      cadFileSizeVerdict(sizeBytes) === "large"
        ? `${tk("تعذّرت قراءة هذا الملف الكبير ({size} MB) على الهاتف.", { size: formatMb(sizeBytes) })} ${base} ${shrinkGuidance()}`
        : base
    }`;
  };

  const load = async (
    bytes: Uint8Array, name: string, sizeBytes = 0,
    originTag?: string | null,
  ): Promise<boolean> => {
    cancelRef.current = false;
    setParsePct(null);
    if (!metaRef.current || metaRef.current.name !== name) {
      metaRef.current = { name, size: sizeBytes > 0 ? sizeBytes : bytes.length };
    }
    setParsingInfo({ name, sizeMb: sizeBytes > 0 ? formatMb(sizeBytes) : null });
    setError("");
    log(`${t("بدء تحليل DXF")}: ${name} (${formatMb(bytes.length)} MB)`);
    // Let the progress state paint before parsing starts.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      let parsed: DxfDrawing;
      if (bytes.length > WORKER_PARSE_BYTES) {
        // Multi-MB DXF: parse in the worker (full-fidelity, or
        // streaming above the huge threshold) with cancel — never a
        // multi-second synchronous freeze on the main thread.
        const huge = bytes.length > HUGE_DXF_BYTES;
        log(`parse: DXF ${formatMb(bytes.length)} MB — worker ${huge ? "streaming" : "full-fidelity"} parse`);
        setParsePct(huge ? 0 : null);
        const buffer = bytes.byteOffset === 0
          && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer as ArrayBuffer
          : bytes.slice().buffer as ArrayBuffer;
        const result = await parseDxfFileInWorker(buffer, {
          caps: hugeCaps,
          log,
          onParseProgress: (pct) => setParsePct(pct),
          isCancelled: () => cancelRef.current,
        });
        parsed = result.drawing;
        log(`parse: DXF opened via ${result.via}`);
      } else {
        parsed = parseDxfBytes(bytes);
      }
      applyDrawing(parsed, name);
      return true;
    } catch (e) {
      const cancelled = (e instanceof HugeParseError && e.code === "cancelled")
        || (e instanceof DwgError && e.code === "cancelled");
      log(`${t("خطأ")}: parse ${name} — ${e instanceof Error ? e.message : String(e)}`);
      setDrawing(null);
      if (cancelled) {
        setError(t("أُلغي فتح الملف. يمكنك اختيار الملف مرة أخرى."));
      } else if (e instanceof DwgError && e.code === "parse-timeout") {
        setError(`${fileTag(name, sizeBytes, originTag)} — ${t("انتهت مهلة تحليل هذا الملف الضخم فأُوقف. جرّب تصغيره في AutoCAD أو Covadis (PURGE ثم AUDIT) أو تقسيم الطبقات، ثم حاول مرة أخرى.")}`);
      } else if (e instanceof HugeParseError) {
        setError(parseErrorMessage(e.code, name, sizeBytes, originTag));
      } else {
        setError(parseErrorMessage(
          e instanceof DxfError && e.code === "binary" ? "binary" : "invalid",
          name, sizeBytes, originTag,
        ));
      }
      return false;
    } finally {
      setParsingInfo(null);
      setParsePct(null);
    }
  };

  const dwgErrorText = (e: unknown, file: File, versionTag?: string | null): string => {
    const sizeBytes = file.size;
    const large = cadFileSizeVerdict(sizeBytes) !== "ok";
    const withGuidance = (base: string) =>
      `${fileTag(file.name, sizeBytes, versionTag)} — ${large ? `${base} ${shrinkGuidance()}` : base}`;
    if (e instanceof DwgError) {
      switch (e.code) {
        case "too-large":
          return withGuidance(tk("تعذّر تحويل هذا الملف الكبير ({size} MB) على الهاتف: نفدت ذاكرة المحوّل أو تجاوز الحد ({limit} MB).", { size: formatMb(sizeBytes), limit: formatMb(MAX_CAD_FILE_BYTES) }));
        case "unsupported-version":
          return withGuidance(t("إصدار DWG هذا قديم جداً ولا يدعمه المحوّل (يدعم R13 فأحدث). افتحه في AutoCAD أو Covadis واحفظه بصيغة DXF أو DWG أحدث، ثم حاول مرة أخرى."));
        case "load-failed":
          return withGuidance(t("تعذّر تحميل محرّك التحويل (LibreDWG) من داخل التطبيق. أعد فتح التطبيق وحاول مرة أخرى، أو احفظ الملف بصيغة DXF من AutoCAD أو Covadis."));
        case "timeout":
          return withGuidance(t("طال تحميل محرّك التحويل أكثر من اللازم. حاول مرة أخرى، أو احفظ الملف بصيغة DXF من AutoCAD أو Covadis."));
        case "convert-timeout":
          return withGuidance(t("طال تحويل هذا الملف أكثر من اللازم فأُوقف. جرّب تصغيره في AutoCAD أو Covadis (PURGE ثم AUDIT) أو حفظه بصيغة DXF، ثم حاول مرة أخرى."));
        case "invalid-output":
          return withGuidance(t("تم التحويل لكن النتيجة ليست DXF صالحاً، فلم تُفتح. جرّب حفظ الملف بصيغة DXF من AutoCAD أو Covadis."));
        case "cancelled":
          return t("أُلغي فتح الملف. يمكنك اختيار الملف مرة أخرى.");
        case "parse-timeout":
          return withGuidance(t("انتهت مهلة تحليل هذا الملف الضخم فأُوقف. جرّب تصغيره في AutoCAD أو Covadis (PURGE ثم AUDIT) أو تقسيم الطبقات، ثم حاول مرة أخرى."));
        case "not-dwg":
          return withGuidance(t("هذا الملف ليس DWG حقيقياً رغم امتداده. تحقق من الملف، أو احفظه بصيغة DXF من AutoCAD أو Covadis."));
        default:
          return withGuidance(t("تعذّر تحويل هذا الـDWG: قد يكون تالفاً أو من إصدار أحدث مما يدعمه المحوّل. احفظه من AutoCAD أو Covadis بصيغة DXF وحاول مرة أخرى."));
      }
    }
    return withGuidance(t("تعذّر تحويل هذا الـDWG: قد يكون تالفاً أو من إصدار أحدث مما يدعمه المحوّل. احفظه من AutoCAD أو Covadis بصيغة DXF وحاول مرة أخرى."));
  };

  const readFile = async (file: File, alreadyStored = false) => {
    // No silent path: whatever happens, the user sees a stage, the
    // opened drawing, or an explicit error naming the file.
    try {
      cancelRef.current = false;
      setParsePct(null);
      metaRef.current = { name: file.name, size: file.size };
      armOpenAttempt(file.name, file.size);
      pendingStoreRef.current = { name: file.name, file, alreadyStored };
      setError("");
      setConverted(null);
      clearWorkerDxf();
      setSavedToLibrary(false);
      if (cadFileSizeVerdict(file.size) === "too-large") {
        log(`${t("خطأ")}: ${file.name} ${formatMb(file.size)} MB > ${formatMb(MAX_CAD_FILE_BYTES)} MB`);
        setDrawing(null);
        setError(
          `${fileTag(file.name, file.size)} — ${tk("الملف {size} MB — كبير جداً (الحد {limit} MB).", {
            size: formatMb(file.size), limit: formatMb(MAX_CAD_FILE_BYTES),
          })} ${shrinkGuidance()}`,
        );
        return;
      }
      // A large file starts immediately (with the warning shown during
      // the work) — no extra confirmation tap that can look like the
      // file simply did not open.
      setParsingInfo({ name: file.name, sizeMb: formatMb(file.size) });
      log(`${t("بدء قراءة بايتات الملف")}: ${file.name} (${formatMb(file.size)} MB)`);
      let buffer: ArrayBuffer;
      try {
        buffer = await withDeadline(file.arrayBuffer(), 180_000, "file read");
      } catch (e) {
        log(`${t("خطأ")}: read ${file.name} — ${e instanceof Error ? e.message : String(e)}`);
        setParsingInfo(null);
        setDrawing(null);
        setError(
          `${fileTag(file.name, file.size)} — ${e instanceof Error && e.message.includes("timed out")
            ? t("انتهت مهلة قراءة الملف من الجهاز. حاول مرة أخرى، أو انسخ الملف إلى «ملفات» على الهاتف أولاً.")
            : `${tk("تعذّرت قراءة هذا الملف الكبير ({size} MB) على الهاتف.", { size: formatMb(file.size) })} ${shrinkGuidance()}`}`,
        );
        return;
      }
      log(`${t("اكتملت قراءة البايتات")}: ${formatMb(buffer.byteLength)} MB`);
      const versionTag = detectDwgVersion(new Uint8Array(buffer));
      if (!versionTag) {
        setParsingInfo(null);
        if (/\.dwg$/i.test(file.name)) {
          log(`${t("خطأ")}: ${file.name} — no DWG magic (AC10xx)`);
          setDrawing(null);
          setError(dwgErrorText(new DwgError("not-dwg"), file));
          return;
        }
        log(`${t("الملف DXF — بدء التحليل")}: ${file.name}`);
        await load(new Uint8Array(buffer), file.name, file.size);
        return;
      }
      log(`${t("إصدار DWG")}: ${dwgVersionLabel(versionTag)} (${versionTag})`);
      // DWG: convert locally; a huge converted DXF is parsed inside
      // the worker and never crosses to the main thread (221 MB DXF
      // on the main thread got the iOS page killed — user log).
      setParsingInfo(null);
      setConverting({ name: file.name, sizeMb: formatMb(file.size), stage: "loading" });
      setDrawing(null);
      try {
        log(`${t("بدء التحويل")}: ${file.name}`);
        const result = await convertDwgAndOpen(
          buffer,
          (stage, dxfSize) => setConverting((prev) => (prev
            ? {
                ...prev, stage,
                dxfSizeMb: dxfSize ? formatMb(dxfSize) : prev.dxfSizeMb,
              }
            : prev)),
          {
            log,
            reloadBuffer: () => withDeadline(file.arrayBuffer(), 180_000, "file re-read"),
            onParseProgress: (pct) => setParsePct(pct),
            isCancelled: () => cancelRef.current,
            caps: hugeCaps,
            storeKey: `converted-dxf/${file.name.replace(/\.dwg$/i, "")}.dxf`,
          },
        );
        log(`${t("اكتمل التحويل")}: DXF ${formatMb(result.dxfSize)} MB (${result.via === "worker" ? t("خيط منفصل") : t("الخيط الرئيسي")})`);
        const dxfName = `${file.name.replace(/\.dwg$/i, "")}.dxf`;
        const convertedInfo = {
          dwgName: file.name,
          dxfName,
          // Huge DXF arrives as a Blob handle (worker recycled after
          // handing it over); smaller results arrive as bytes.
          // Never wrap huge bytes in a retained Blob; huge results
          // live in IndexedDB (dxfStoredKey) or are re-converted.
          dxfBlob: result.dxfBlob ?? (result.dxfBytes && result.dxfBytes.length <= 8 * 1024 * 1024
            ? new Blob([result.dxfBytes as BlobPart], { type: "application/dxf" })
            : null),
          dxfStoredKey: result.dxfStoredKey,
          workerHeld: result.workerHeldDxf,
          dxfSize: result.dxfSize,
          versionLabel: result.versionLabel,
          via: result.via,
        };
        if (result.drawing) {
          log(`${t("بدء تحليل DXF")}: ${dxfName} (${formatMb(result.dxfSize)} MB) — ${result.via === "worker" ? "worker" : "main"}`);
          applyDrawing(result.drawing, dxfName);
          setConverted(convertedInfo);
          setSavedToLibrary(false);
        } else if (result.parseError) {
          // Converted but not displayable: say so, keep download.
          setDrawing(null);
          setConverted(convertedInfo);
          setSavedToLibrary(false);
          setError(
            result.parseError === "cancelled"
              ? t("أُلغي فتح الملف. يمكنك اختيار الملف مرة أخرى.")
              : `${fileTag(file.name, file.size, result.versionTag)} — ${tk("تم التحويل إلى DXF ({size} MB) لكن تعذّر تحليله للعرض. يمكنك تنزيل نسخة DXF المحوّلة وفتحها في AutoCAD أو Covadis.", { size: formatMb(result.dxfSize) })}`,
          );
        } else if (result.dxfBytes) {
          setConverting((prev) => (prev ? { ...prev, stage: "parsing" } : prev));
          const opened = await load(result.dxfBytes, dxfName, file.size, result.versionTag);
          if (opened) {
            setConverted(convertedInfo);
            setSavedToLibrary(false);
          }
        }
      } catch (e) {
        log(`${t("خطأ")}: convert ${file.name} — ${e instanceof DwgError ? e.code : e instanceof Error ? e.message : String(e)}`);
        setConverted(null);
        if (e instanceof DwgError && (e.code === "load-failed" || e.code === "timeout")) {
        }
        setError(dwgErrorText(e, file, versionTag));
      } finally {
        setConverting(null);
        setParsePct(null);
      }
    } catch (e) {
      // Last-resort guard: an unexpected failure still speaks.
      setParsingInfo(null);
      setConverting(null);
      setDrawing(null);
      setError(
        `${fileTag(file.name, file.size)} — ${t("حدث خطأ غير متوقع أثناء فتح الملف. حاول مرة أخرى، أو احفظ الملف بصيغة DXF من AutoCAD أو Covadis.")}`,
      );
      log(`${t("خطأ")}: ${file.name} — ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  // Shared by both file inputs: react visibly the instant `change`
  // fires, before a single byte is read or converted.
  const onPick = (file: File | undefined, alreadyStored = false) => {
    if (!file) {
      log(t("أُلغي اختيار الملف أو لم يُختر ملف"));
      return;
    }
    setRecentNotice("");
    setImportMenuOpen(false);
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      if (onImportPdf) { onImportPdf(file); return; }
      setError(t3(L("افتح PDF من قارئ المخططات في المكتبة.", "Ouvrez le PDF depuis le lecteur de plans.", "Open the PDF from the plan reader in the library.")));
      return;
    }
    setPicked({ name: file.name, sizeMb: formatMb(file.size), type: file.type || "—" });
    log(`${t("تم اختيار الملف")}: ${file.name} · ${formatMb(file.size)} MB · type=${file.type || "—"}`);
    if (!parsing && !converting) void readFile(file, alreadyStored);
  };

  const cancelWork = () => {
    cancelRef.current = true;
    clearOpenAttempt();
    log(t("أُلغي فتح الملف. يمكنك اختيار الملف مرة أخرى."));
    cancelCadWorkerWork(log);
  };

  // Blank-preview auto-diagnosis: first draw after a load must paint
  // something. If the canvas reports zero drawn entities or zero
  // painted pixels while the file has entities, recover automatically
  // (show all layers + fit whole drawing + thicker strokes) and say so.
  // Painted pixels are sampled on that first draw only (and on the
  // recovery redraw): pan/zoom draws report paintedPixels=null
  // (not sampled — unknown, never blank) and keep the diagnosed
  // value for the details panel.
  const handleDrawn = (stats: DrawStats) => {
    // Draw stats only feed the Details sheet. Writing them on every
    // pan/zoom frame re-rendered the whole screen a second time per
    // frame; skip unless someone can see them or a blank check runs.
    if (showDetails || pendingBlankCheckRef.current) setDrawStats((prev) => {
      const merged: DrawStats = {
        ...stats,
        paintedPixels: stats.paintedPixels ?? prev?.paintedPixels ?? null,
      };
      return prev && prev.drawn === merged.drawn
        && prev.culled === merged.culled
        && prev.paintedPixels === merged.paintedPixels ? prev : merged;
    });
    if (!pendingBlankCheckRef.current || !drawing) return;
    pendingBlankCheckRef.current = false;
    log(`draw: drawn=${stats.drawn} culled=${stats.culled} paintedPx=${stats.paintedPixels} viewport=${viewportCount}`);
    if (space === "model" && drawing.entities.length > 0 && (stats.drawn === 0 || stats.paintedPixels === 0)
      && blankRecoveryRef.current < 2) {
      blankRecoveryRef.current += 1;
      log(t("المعاينة فارغة — استرجاع تلقائي: إظهار كل الطبقات وملاءمة الملف كله وخطوط أسمك"));
      setHidden(new Set());
      setView(fitAllView(drawing, aspectRef.current));
      setStrokeBoost(3);
      setRecovered(true);
      pendingBlankCheckRef.current = true; // verify the recovery draw
    }
  };

  const handleDrawnRef = useRef(handleDrawn);
  handleDrawnRef.current = handleDrawn;
  const stableHandleDrawn = useCallback(
    (stats: DrawStats) => handleDrawnRef.current(stats), [],
  );

  const downloadConverted = async () => {
    if (!converted) return;
    let blob = converted.dxfBlob
      ?? (converted.dxfStoredKey ? await getBlob(converted.dxfStoredKey) : null);
    if (!blob) {
      try {
        blob = await downloadWorkerDxf(log);
        log(`download: DXF blob received from worker (${formatMb(blob.size)} MB)`);
      } catch (e) {
        log(`${t("خطأ")}: download DXF — ${e instanceof Error ? e.message : String(e)}`);
        setError(t("تعذّر تنزيل نسخة DXF المحوّلة من الذاكرة. حوّل الملف مرة أخرى ثم نزّلها مباشرة."));
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = converted.dxfName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const saveToLibrary = useMutation({
    mutationFn: async () => {
      if (!converted) throw new Error("no converted file");
      if (converted.dxfSize > 8 * 1024 * 1024) {
        throw new Error(tk(
          "نسخة DXF المحوّلة {size} MB — أكبر من حد المكتبة (8 MB). نزّلها بزر «تنزيل DXF» بدلاً من حفظها هنا.",
          { size: formatMb(converted.dxfSize) },
        ));
      }
      const blob = converted.dxfBlob
        ?? (converted.dxfStoredKey ? await getBlob(converted.dxfStoredKey) : null)
        ?? await downloadWorkerDxf(log);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return api.uploadLibraryFile({
        name: converted.dxfName,
        folder: "points",
        kind: "DXF",
        mimeType: "application/dxf",
        dataBase64: bytesToBase64(bytes),
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setSavedToLibrary(true);
      if (res.id > 0) setCurrentLibraryId(res.id);
      if (converted && res.id > 0) {
        setRecent((prev) => {
          const next = prev.map((r) =>
            r.name === converted.dwgName || r.name === converted.dxfName
              ? { ...r, libraryId: res.id } : r);
          saveRecent(next);
          return next;
        });
      }
    },
    onError: (e) => setError(
      e instanceof Error && e.message.includes("MB")
        ? e.message
        : t("تعذّر الحفظ في المكتبة، حاول مرة أخرى."),
    ),
  });

  const importMutation = useMutation({
    mutationFn: () => api.importPoints({
      projectId: projectId ? Number(projectId) : null,
      newProjectName: projectId ? null : newName.trim(),
      points: points.slice(0, 5000).map((p) => ({ name: p.name, e: p.e, n: p.n, z: p.z })),
    }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setImported(res);
      setImportError("");
    },
    onError: () => setImportError(t("تعذّر الاستيراد، حاول مرة أخرى.")),
  });

  const submitImport = () => {
    if (!projectId && !newName.trim()) {
      setImportError(t("اختر مشروعاً موجوداً أو اكتب اسم مشروع جديد."));
      return;
    }
    setImportError("");
    importMutation.mutate();
  };

  const exportCsv = () => {
    const rows = ["name,E,N,Z", ...points.map((p) => `${p.name},${p.e},${p.n},${p.z ?? ""}`)];
    downloadText(`${fileName.replace(/\.dxf$/i, "") || "dxf"}-points.csv`, rows.join("\n"), "text/csv;charset=utf-8");
  };

  const exportProject = projects.find((p) => p.id === Number(exportProjectId)) ?? projects[0];
  const exportPoints = exportProject
    ? allPoints.filter((p) => p.projectId === exportProject.id)
    : [];
  const exportDxf = () => {
    if (!exportProject || exportPoints.length === 0) return;
    const dxf = generatePointsDxf(
      exportPoints.map((p) => ({ name: p.name, e: p.e, n: p.n, z: p.z })),
      { closedBoundary: exportClosed },
    );
    downloadText(`${exportProject.name}.dxf`, dxf, "application/dxf;charset=utf-8");
  };

  // ----- Measure tools -----
  const toPlan = (clientX: number, clientY: number, rect: DOMRect): MeasurePoint => {
    // viewRef, not view state: during a gesture the ref already
    // holds the latest pan/zoom while state waits for its rAF.
    const raw = screenToDrawing(clientX, clientY, rect, viewRef.current);
    const e = raw.x;
    const n = raw.y;
    const tolerance = viewRef.current.w * 0.025;
    let best: { e: number; n: number; kind: string } | null = null;
    let bestDist = tolerance;
    const consider = (cand: { e: number; n: number; kind: string }) => {
      const d = Math.hypot(cand.e - e, cand.n - n);
      if (d < bestDist) { bestDist = d; best = cand; }
    };
    for (const p of snapData.points) consider(p);
    const last = measurePts[measurePts.length - 1];
    // NEA: nearest point on a segment. PER: foot of the perpendicular
    // from the previous measure point. TAN: tangent point on a circle
    // from the previous measure point.
    if (prefs.snaps.NEA || prefs.snaps.PER) {
      for (const seg of snapData.segments) {
        const de = seg.b.e - seg.a.e;
        const dn = seg.b.n - seg.a.n;
        const len2 = de * de + dn * dn;
        if (len2 === 0) continue;
        if (prefs.snaps.NEA) {
          const t = Math.min(1, Math.max(0, ((e - seg.a.e) * de + (n - seg.a.n) * dn) / len2));
          consider({ e: seg.a.e + t * de, n: seg.a.n + t * dn, kind: "NEA" });
        }
        if (prefs.snaps.PER && last) {
          const t = ((last.e - seg.a.e) * de + (last.n - seg.a.n) * dn) / len2;
          if (t >= 0 && t <= 1) {
            consider({ e: seg.a.e + t * de, n: seg.a.n + t * dn, kind: "PER" });
          }
        }
      }
    }
    if (prefs.snaps.TAN && last) {
      for (const c of snapData.circles) {
        const de = last.e - c.e;
        const dn = last.n - c.n;
        const dist = Math.hypot(de, dn);
        if (dist <= c.r || dist === 0) continue;
        const base = Math.atan2(dn, de);
        const offset = Math.acos(Math.min(1, c.r / dist));
        for (const sign of [1, -1]) {
          const ang = base + sign * offset;
          consider({ e: c.e + c.r * Math.cos(ang), n: c.n + c.r * Math.sin(ang), kind: "TAN" });
        }
      }
    }
    const found = best as { e: number; n: number; kind: string } | null;
    return found
      ? { e: found.e, n: found.n, snapped: true, snapKind: found.kind }
      : { e, n, snapped: false };
  };

  // ----- Coordinate Cursor -----
  // Paint the live reading straight to the DOM: crosshair transform
  // (placed on the snapped point when snapped), X/Y bar text and
  // the snap label. No React state, no canvas redraw.
  const paintCoordinateCursor = (
    reading: (ReadPoint & { snapped: boolean }) | null,
    rect: DOMRect | null,
  ) => {
    const crosshair = crosshairRef.current;
    if (crosshair) {
      if (reading && rect) {
        const at = drawingToScreen(
          { x: reading.x, y: reading.y }, rect, viewRef.current,
        );
        crosshair.style.transform =
          `translate(${at.clientX - rect.left}px, ${at.clientY - rect.top}px) translate(-50%, -50%)`;
        crosshair.style.color = reading.snapped ? "#16a34a" : "#F5C400";
        crosshair.style.opacity = "1";
      } else if (!reading) {
        crosshair.style.opacity = "0";
      }
      // reading + no rect = bar-only repaint (precision change):
      // leave the crosshair exactly where it is.
    }
    if (reading) {
      if (coordXRef.current) {
        coordXRef.current.textContent = formatCoordinate(reading.x, coordPrecision);
      }
      if (coordYRef.current) {
        coordYRef.current.textContent = formatCoordinate(reading.y, coordPrecision);
      }
      if (coordSnapRef.current) {
        coordSnapRef.current.textContent = reading.snapKind ?? "";
      }
    }
  };
  const computeCoordinateCursor = (
    clientX: number, clientY: number, pointerType: string,
    aimOffset: boolean, rect: DOMRect,
  ): ReadPoint & { snapped: boolean } => {
    // Touch aiming: the crosshair (and the reading) sits above the
    // finger so the finger never hides the point. Mouse/pen read
    // exactly at the pointer. Snapping reuses toPlan, so the
    // reading is in drawing coordinates, never pixels.
    const aim = aimOffset
      ? cursorAimPoint(clientX, clientY, pointerType, rect)
      : { clientX, clientY };
    const pt = toPlan(aim.clientX, aim.clientY, rect);
    return { x: pt.e, y: pt.n, snapKind: pt.snapKind, snapped: pt.snapped };
  };
  const scheduleCoordinateCursor = (
    clientX: number, clientY: number, pointerType: string, aimOffset: boolean,
  ) => {
    pendingCursorRef.current = { clientX, clientY, pointerType, aimOffset };
    if (cursorRafRef.current !== null) return;
    cursorRafRef.current = window.requestAnimationFrame(() => {
      cursorRafRef.current = null;
      const pending = pendingCursorRef.current;
      pendingCursorRef.current = null;
      const el = previewRef.current;
      if (!pending || !el) return;
      const rect = el.getBoundingClientRect();
      const reading = computeCoordinateCursor(
        pending.clientX, pending.clientY, pending.pointerType,
        pending.aimOffset, rect,
      );
      cursorReadingRef.current = reading;
      paintCoordinateCursor(reading, rect);
    });
  };
  const hideCoordinateCursor = () => {
    if (cursorRafRef.current !== null) {
      window.cancelAnimationFrame(cursorRafRef.current);
      cursorRafRef.current = null;
    }
    pendingCursorRef.current = null;
    paintCoordinateCursor(null, null);
  };
  // Precision change repaints the bar from the last reading.
  useEffect(() => {
    saveCoordPrecision(coordPrecision);
    const reading = cursorReadingRef.current;
    if (reading) {
      if (coordXRef.current) coordXRef.current.textContent = formatCoordinate(reading.x, coordPrecision);
      if (coordYRef.current) coordYRef.current.textContent = formatCoordinate(reading.y, coordPrecision);
    }
  }, [coordPrecision]);
  useEffect(() => {
    if (!drawing) return;
    const centre = { x: viewRef.current.cx, y: viewRef.current.cy, snapped: false };
    cursorReadingRef.current = centre;
    const precision = loadCoordPrecision();
    if (coordXRef.current) coordXRef.current.textContent = formatCoordinate(centre.x, precision);
    if (coordYRef.current) coordYRef.current.textContent = formatCoordinate(centre.y, precision);
    if (coordSnapRef.current) coordSnapRef.current.textContent = "";
  }, [drawing]);
  const copyCoordinateText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setReadCopied(true);
    window.setTimeout(() => setReadCopied(false), 2000);
  };
  const exportReadPointsCsv = () => {
    if (readPoints.length === 0) return;
    const base = fileName.replace(/\.(dwg|dxf)$/i, "") || "topox";
    downloadText(
      `${base}-coordinates.csv`,
      coordinateCsv(readPoints, coordPrecision),
      "text/csv;charset=utf-8",
    );
  };

  const addMeasurePoint = (p: MeasurePoint) => {
    setMeasureSaved(false);
    setMeasurePts((prev) => {
      if (measureMode === "distance" || measureMode === "facade" || measureMode === "scaleCal") return prev.length >= 2 ? [p] : [...prev, p];
      if (measureMode === "angle" || measureMode === "arcLength") return prev.length >= 3 ? [p] : [...prev, p];
      if (measureMode === "coord" || measureMode === "entity") return [p];
      return [...prev, p];
    });
  };

  const measureDistance = measureMode === "distance" && measurePts.length === 2
    ? distanceBearing(measurePts[0]?.e ?? 0, measurePts[0]?.n ?? 0, measurePts[1]?.e ?? 0, measurePts[1]?.n ?? 0)
    : null;
  const measurePolygon = measureMode === "polygon" && measurePts.length >= 3
    ? polygonArea(measurePts)
    : null;
  // Angle at the middle point (point – vertex – point).
  const measureAngle = measureMode === "angle" && measurePts.length === 3
    ? (() => {
        const [a, v, b] = measurePts;
        if (!a || !v || !b) return null;
        const v1 = { e: a.e - v.e, n: a.n - v.n };
        const v2 = { e: b.e - v.e, n: b.n - v.n };
        const l1 = Math.hypot(v1.e, v1.n);
        const l2 = Math.hypot(v2.e, v2.n);
        if (l1 === 0 || l2 === 0) return null;
        const cos = Math.min(1, Math.max(-1, (v1.e * v2.e + v1.n * v2.n) / (l1 * l2)));
        return { deg: (Math.acos(cos) * 180) / Math.PI, arm1: l1, arm2: l2 };
      })()
    : null;
  const measureCoord = measureMode === "coord" && measurePts.length === 1
    ? measurePts[0] ?? null
    : null;
  const extraMeasure: string | null = (() => {
    const pts = measurePts;
    if (measureMode === "continuous" && pts.length >= 2) {
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.e - pts[i-1]!.e, pts[i]!.n - pts[i-1]!.n);
      return `${t3(L("طول مستمر", "Longueur continue", "Continuous length"))}: ${fmt(total * scaleFactor, precision)} m · ${pts.length - 1} ${t3(L("قطعة", "segments", "segment(s)"))}`;
    }
    if (measureMode === "facade" && pts.length === 2) {
      const w = Math.abs(pts[1]!.e - pts[0]!.e) * scaleFactor, h = Math.abs(pts[1]!.n - pts[0]!.n) * scaleFactor;
      return `${t3(L("واجهة", "Façade", "Facade"))}: ${fmt(w, precision)} × ${fmt(h, precision)} m = ${fmt(w * h, precision)} m²`;
    }
    if (measureMode === "arcLength" && pts.length === 3) {
      const [a, m, b] = pts as [MeasurePoint, MeasurePoint, MeasurePoint];
      const d = 2 * (a.e * (m.n - b.n) + m.e * (b.n - a.n) + b.e * (a.n - m.n));
      if (Math.abs(d) < 1e-12) return null;
      const ux = ((a.e**2 + a.n**2) * (m.n - b.n) + (m.e**2 + m.n**2) * (b.n - a.n) + (b.e**2 + b.n**2) * (a.n - m.n)) / d;
      const uy = ((a.e**2 + a.n**2) * (b.e - m.e) + (m.e**2 + m.n**2) * (a.e - b.e) + (b.e**2 + b.n**2) * (m.e - a.e)) / d;
      const r = Math.hypot(a.e - ux, a.n - uy);
      const ang = (q: MeasurePoint) => Math.atan2(q.n - uy, q.e - ux);
      let sweep = Math.abs(ang(b) - ang(a));
      const midSweep = Math.abs(ang(m) - ang(a));
      if (midSweep > sweep) sweep = 2 * Math.PI - sweep;
      return `${t3(L("طول القوس", "Longueur d'arc", "Arc length"))}: ${fmt(r * sweep * scaleFactor, precision)} m · R=${fmt(r * scaleFactor, precision)} m`;
    }
    if (measureMode === "entity" && pts.length === 1) {
      const hit = shapes.find((sh) => sh.points.some((q) => Math.hypot(q.e - pts[0]!.e, q.n - pts[0]!.n) <= view.w * 0.08));
      if (!hit) return t3(L("انقر قرب شكل مرسوم لقياسه", "Touchez une forme dessinée", "Tap near a drawn shape to measure it"));
      let len = 0;
      for (let i = 1; i < hit.points.length; i++) len += Math.hypot(hit.points[i]!.e - hit.points[i-1]!.e, hit.points[i]!.n - hit.points[i-1]!.n);
      const area = hit.points.length >= 3 ? Math.abs(polygonArea(hit.points).area) : 0;
      return `${hit.kind}: ${t3(L("الطول", "Longueur", "Length"))} ${fmt(len * scaleFactor, precision)} m${area ? ` · ${t3(L("المساحة", "Surface", "Area"))} ${fmt(area * scaleFactor * scaleFactor, precision)} m²` : ""}`;
    }
    if (measureMode === "scaleCal" && pts.length === 2) {
      const drawn = Math.hypot(pts[1]!.e - pts[0]!.e, pts[1]!.n - pts[0]!.n);
      return `${t3(L("مسافة الرسم", "Distance dessin", "Drawing distance"))}: ${fmt(drawn, precision)} · ×${fmt(scaleFactor, 4)}`;
    }
    return null;
  })();
  const hasMeasureResult = Boolean(
    measureDistance || measurePolygon || measureAngle || measureCoord || extraMeasure,
  );
  // Coordinate readout: UTM + Lat/Lon together for the point being
  // picked (loupe) or the last placed point, with copy + Maps link.
  const readoutPoint = picking ?? measureCoord
    ?? measurePts[measurePts.length - 1] ?? null;
  const readout = readoutPoint
    ? coordinateReadout(readoutPoint.e, readoutPoint.n, utmZone, dec)
    : null;
  const measureLabel = measureDistance
    ? `${fmt(convertLength(measureDistance.distance, prefs.lengthUnit), dec)} ${prefs.lengthUnit} · ${formatDMS(measureDistance.bearingDeg)}`
    : measurePolygon
      ? `${fmt(convertArea(measurePolygon.area, prefs.areaUnit), prefs.areaUnit === "ha" ? 4 : 2)} ${t(AREA_UNIT_LABEL[prefs.areaUnit])} · ${fmt(convertLength(measurePolygon.perimeter, prefs.lengthUnit), dec)} ${prefs.lengthUnit}`
      : measureAngle
        ? formatDMS(measureAngle.deg)
        : measureCoord
          ? `E=${fmt(measureCoord.e, dec)} N=${fmt(measureCoord.n, dec)}`
          : extraMeasure ?? "";
  const pinMeasurement = () => {
    if (!hasMeasureResult || measureMode === "none" || measureMode === "note") return;
    setPinnedMeasurements((prev) => [...prev, {
      id: `${Date.now()}-${prev.length}`,
      mode: (["distance","polygon","angle","coord"].includes(measureMode) ? measureMode : measureMode === "polygon" || measureMode === "facade" ? "polygon" : "distance") as MeasurementPin["mode"],
      points: measurePts.map((pt) => ({
        e: pt.e, n: pt.n, snapKind: pt.snapKind,
      })),
      label: measureLabel,
      at: new Date().toISOString(),
    }]);
  };
  const copyReadout = async () => {
    if (!readout) return;
    try {
      await navigator.clipboard.writeText(readout.copyText);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = readout.copyText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCoordCopied(true);
    window.setTimeout(() => setCoordCopied(false), 2000);
  };

  const saveMeasure = useMutation({
    mutationFn: () => {
      const inputs: Record<string, string> = {
        [t("الملف")]: fileName,
        [t("نقاط القياس")]: measurePts
          .map((pt, i) => `${i + 1}: E=${fmt(pt.e, dec)} N=${fmt(pt.n, dec)}${pt.snapKind ? ` (${pt.snapKind})` : ""}`)
          .join(" · "),
      };
      const results: Record<string, string> = {};
      if (measureDistance) {
        results[`${t("المسافة المقاسة")} (${prefs.lengthUnit})`] =
          fmt(convertLength(measureDistance.distance, prefs.lengthUnit), dec);
        results[t("الاتجاه — Gisement")] = formatDMS(measureDistance.bearingDeg);
        results[`ΔE / ΔN (${prefs.lengthUnit})`] =
          `${fmt(convertLength(measureDistance.dE, prefs.lengthUnit), dec)} / ${fmt(convertLength(measureDistance.dN, prefs.lengthUnit), dec)}`;
      } else if (measurePolygon) {
        results[`${t("المساحة المقاسة")} (${t(AREA_UNIT_LABEL[prefs.areaUnit])})`] =
          fmt(convertArea(measurePolygon.area, prefs.areaUnit), prefs.areaUnit === "ha" ? 4 : 2);
        results[t("المساحة (هكتار)")] = fmt(measurePolygon.area / 10000, 4);
        results[`${t("المحيط")} (${prefs.lengthUnit})`] =
          fmt(convertLength(measurePolygon.perimeter, prefs.lengthUnit), dec);
      } else if (measureAngle) {
        results[t("الزاوية المقاسة")] = formatDMS(measureAngle.deg);
        results[`${t("طولا الضلعين")} (${prefs.lengthUnit})`] =
          `${fmt(convertLength(measureAngle.arm1, prefs.lengthUnit), dec)} / ${fmt(convertLength(measureAngle.arm2, prefs.lengthUnit), dec)}`;
      } else if (measureCoord) {
        results["E"] = fmt(measureCoord.e, dec);
        results["N"] = fmt(measureCoord.n, dec);
        const coordReadout = coordinateReadout(measureCoord.e, measureCoord.n, utmZone, dec);
        if (coordReadout) {
          results["Lat / Lon"] = `${coordReadout.lat.toFixed(7)}, ${coordReadout.lon.toFixed(7)}`;
          results["Google Maps"] = coordReadout.mapsUrl;
        }
        if (measureCoord.snapKind) results[t("الالتقاط:")] = measureCoord.snapKind;
      }
      return api.saveCalculation({
        type: "dxf-measure",
        title: `${t("قياس على المخطط")} — ${fileName}`,
        inputs, results, projectId: null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setMeasureSaved(true);
    },
    onError: () => setError(t("تعذّر حفظ القياس في التقارير، حاول مرة أخرى.")),
  });

  // Note pins: companion JSON in the library, tied to the file name,
  // so the notes travel with the saved file record.
  const saveNotesToLibrary = useMutation({
    mutationFn: async () => {
      if (currentLibraryId) {
        // Pins attach to the file's own library record.
        await api.saveLibraryNotes({
          id: currentLibraryId,
          notesJson: serializePlanAnnotations({
            notes: pins, measurements: pinnedMeasurements, pdfPins,
          }),
        });
        return { id: currentLibraryId };
      }
      const payload = JSON.stringify({
        app: "TOPOX", file: fileName,
        notes: pins.map((pin) => ({ e: pin.e, n: pin.n, text: pin.text, at: pin.at })),
        measurements: pinnedMeasurements,
      }, null, 2);
      return api.uploadLibraryFile({
        name: `${fileName.replace(/\.(dxf|dwg)$/i, "")}-notes.json`,
        folder: "points", kind: "JSON", mimeType: "application/json",
        dataBase64: bytesToBase64(new TextEncoder().encode(payload)),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setNotesMsg(t("حُفظت الملاحظات في المكتبة مع اسم الملف."));
    },
    onError: () => setNotesMsg(t("تعذّر حفظ الملاحظات في المكتبة، حاول مرة أخرى.")),
  });

  // ----- Export current view (PNG / A4 landscape PDF) -----
  const composeViewCanvas = (targetW: number, targetH: number, headerH: number) => {
    const source = previewRef.current?.querySelector("canvas");
    if (!source || source.width === 0) return null;
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, targetW, headerH);
    ctx.fillStyle = "#F5C400";
    ctx.fillRect(0, headerH, targetW, Math.max(3, headerH / 18));
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(headerH * 0.42)}px 'IBM Plex Sans Arabic', sans-serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(`TOPOX · ${fileName}`, headerH * 0.4, headerH / 2);
    ctx.font = `600 ${Math.round(headerH * 0.3)}px 'IBM Plex Sans Arabic', sans-serif`;
    const dateText = formatDateTime(lang, new Date().toISOString());
    ctx.fillText(dateText, targetW - ctx.measureText(dateText).width - headerH * 0.4, headerH / 2);
    const drawH = targetH - headerH;
    const scale = Math.min(targetW / source.width, drawH / source.height);
    const dw = source.width * scale;
    const dh = source.height * scale;
    const dx = (targetW - dw) / 2;
    const dy = headerH + (drawH - dh) / 2;
    ctx.drawImage(source, dx, dy, dw, dh);
    // Overlay measure points, note pins and found-text highlight.
    const viewH = view.w * (source.height / Math.max(1, source.width));
    const X = (e: number) => dx + ((e - (view.cx - view.w / 2)) / view.w) * dw;
    const Y = (n: number) => dy + (((view.cy + viewH / 2) - n) / viewH) * dh;
    const r = Math.max(6, targetW / 160);
    if (measurePts.length >= 2) {
      ctx.strokeStyle = "#0B5D3B";
      ctx.lineWidth = Math.max(2, targetW / 500);
      ctx.setLineDash([10, 7]);
      ctx.beginPath();
      measurePts.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(X(pt.e), Y(pt.n));
        else ctx.lineTo(X(pt.e), Y(pt.n));
      });
      if (measureMode === "polygon" && measurePts.length >= 3) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const pt of measurePts) {
      ctx.fillStyle = pt.snapped ? "#16a34a" : "#F5C400";
      ctx.beginPath();
      ctx.arc(X(pt.e), Y(pt.n), r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (highlightText) {
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = Math.max(3, targetW / 400);
      ctx.beginPath();
      ctx.arc(X(highlightText.e), Y(highlightText.n), r * 2.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = `700 ${Math.round(r * 2.1)}px 'IBM Plex Sans Arabic', sans-serif`;
    for (const pinned of pinnedMeasurements) {
      if (pinned.points.length >= 2) {
        ctx.strokeStyle = "#b45309";
        ctx.lineWidth = Math.max(2, targetW / 450);
        ctx.beginPath();
        pinned.points.forEach((pt, i) => {
          if (i === 0) ctx.moveTo(X(pt.e), Y(pt.n));
          else ctx.lineTo(X(pt.e), Y(pt.n));
        });
        if (pinned.mode === "polygon" && pinned.points.length >= 3) ctx.closePath();
        ctx.stroke();
      }
      const first = pinned.points[0];
      if (first) {
        ctx.fillStyle = "#b45309";
        ctx.beginPath();
        ctx.arc(X(first.e), Y(first.n), r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#10231A";
        ctx.fillText(pinned.label, X(first.e) + r * 1.4, Y(first.n) - r * 1.2);
      }
    }
    for (const pin of pins) {
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.arc(X(pin.e), Y(pin.n), r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#10231A";
      ctx.fillText(pin.text, X(pin.e) + r * 1.4, Y(pin.n));
    }
    return canvas;
  };
  const shareOrDownload = async (blob: Blob, name: string) => {
    const file = new File([blob], name, { type: blob.type });
    const nav = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
      share?: (data: { files: File[]; title?: string }) => Promise<void>;
    };
    if (nav.canShare?.({ files: [file] }) && nav.share) {
      try {
        await nav.share({ files: [file], title: name });
        return;
      } catch {
        // user dismissed the share sheet; fall through to download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const exportViewPng = () => {
    const source = previewRef.current?.querySelector("canvas");
    if (!source) return;
    const headerH = Math.round(source.width * 0.09);
    const canvas = composeViewCanvas(source.width, source.height + headerH, headerH);
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) { setExportMsg(t("تعذّر تصدير الصورة، حاول مرة أخرى.")); return; }
      void shareOrDownload(blob, `${fileName.replace(/\.(dxf|dwg)$/i, "")}-view.png`);
      setExportMsg(t("صُدّرت صورة العرض الحالي (PNG)."));
    }, "image/png");
  };
  const exportViewPdf = () => {
    // A4 landscape at ~150 dpi with the TOPOX header.
    const canvas = composeViewCanvas(1754, 1240, 110);
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) { setExportMsg(t("تعذّر تصدير PDF، حاول مرة أخرى.")); return; }
      void blob.arrayBuffer().then((buf) => {
        const pdf = assemblePdf([{
          data: new Uint8Array(buf), w: canvas.width, h: canvas.height,
          landscape: true,
        }]);
        downloadBytes(
          `${fileName.replace(/\.(dxf|dwg)$/i, "")}-view.pdf`, pdf, "application/pdf",
        );
        setExportMsg(t("صُدّر العرض الحالي PDF (A4 أفقي)."));
      });
    }, "image/jpeg", 0.92);
  };

  // ----- Recent files: reopen from library storage when saved -----
  const recentLibraryItem = (entry: RecentFile) =>
    library.find((item) => item.id === entry.libraryId && item.hasFile && item.url)
    ?? library.find((item) => item.hasFile && item.url
      && (item.name === entry.name
        || item.name === entry.name.replace(/\.dwg$/i, ".dxf")))
    ?? null;
  const reopenRecent = async (entry: RecentFile) => {
    if (parsing || converting) return;
    // 1) Bytes kept on-device: reopen directly (loading % shows).
    const stored = await getBlob(entry.blobKey ?? recentBlobKey(entry.name));
    if (stored && stored.size > 0) {
      onPick(new File([stored], entry.name, { type: stored.type }), true);
      return;
    }
    // 2) Saved in the library: reopen from there.
    const item = recentLibraryItem(entry);
    if (item?.url) {
      try {
        const response = await fetch(item.url);
        if (!response.ok) throw new Error(String(response.status));
        const blob = await response.blob();
        onPick(new File([blob], item.name, { type: blob.type }), true);
        return;
      } catch {
        setError(tk("تعذّرت إعادة فتح {name} من المكتبة. اختره من الجهاز مرة أخرى.", { name: entry.name }));
        return;
      }
    }
    // 3) Old entry without stored bytes: say so and open the picker
    // once — after this pick it is kept on-device and opens by tap.
    setRecentNotice(t3(L(
      `اختر «${entry.name}» من الجهاز مرة واحدة، وبعدها سيُفتح مباشرة عند الضغط عليه.`,
      `Choisissez « ${entry.name} » depuis l'appareil une seule fois ; ensuite il s'ouvrira directement au toucher.`,
      `Pick "${entry.name}" from your device once; after that it will open directly when you tap it.`,
    )));
    fileRef.current?.click();
  };
  const clearRecent = () => {
    for (const entry of recent) void deleteBlob(entry.blobKey);
    setRecent([]);
    saveRecent([]);
  };

  const layoutNames = drawing
    ? (drawing.layouts && drawing.layouts.length > 0
        ? drawing.layouts
        : (drawing.paperEntities?.length ?? 0) > 0 ? ["Layout1"] : [])
    : [];
  const switchSpace = (next: string) => {
    if (!drawing) return;
    setSpace(next);
    setSelectedEntityIndex(null);
    setEntityDrag(null);
    dragEntityRef.current = null;
    if (selectionKind === "entity") setSelectionKind(null);
    setMeasurePts([]);
    setHighlightText(null);
    if (next === "model") setView(fitView(drawing, aspectRef.current));
    else {
      const entities = (drawing.paperEntities ?? []).filter(
        (e) => !e.layout || e.layout === next,
      );
      setView(fitEntities(entities, drawing.paperBounds ?? null, aspectRef.current));
    }
  };

  const unitsLabel = drawing ? insunitsLabel(drawing.units) : null;
  const visibleLayers = drawing
    ? drawing.layers.filter((l) => l.name.toLowerCase().includes(layerQuery.trim().toLowerCase()))
    : [];

  // ----- Mini-CAD stage: markup drawing + editing over the plan -----
  const commitShapes = (next: MarkupShape[]) => {
    setUndoStack((prev) => [...prev.slice(-49), { shapes, moves: entityMoves, overrides: entityOverrides }]);
    setRedoStack([]);
    setShapes(next);
  };
  const commitEntityMoves = (next: EntityMoveMap) => {
    setUndoStack((prev) => [...prev.slice(-49), { shapes, moves: entityMoves, overrides: entityOverrides }]);
    setRedoStack([]);
    setEntityMoves(next);
  };
  const commitEntityOverrides = (next: EntityOverrideMap) => {
    setUndoStack((prev) => [...prev.slice(-49), { shapes, moves: entityMoves, overrides: entityOverrides }]);
    setRedoStack([]);
    setEntityOverrides(next);
  };
  const undoShapes = () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack(undoStack.slice(0, -1));
    setRedoStack((r) => [...r, { shapes, moves: entityMoves, overrides: entityOverrides }]);
    setShapes(prev.shapes);
    setEntityMoves(prev.moves);
    setEntityOverrides(prev.overrides);
  };
  const redoShapes = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack(redoStack.slice(0, -1));
    setUndoStack((u) => [...u, { shapes, moves: entityMoves, overrides: entityOverrides }]);
    setShapes(next.shapes);
    setEntityMoves(next.moves);
    setEntityOverrides(next.overrides);
  };
  const finishShape = (kind: DrawKind, pts: { e: number; n: number }[]) => {
    if (kind === "text") {
      askPrompt(t3(L("اكتب النص", "Texte", "Text")), "", "text", (raw) => {
        const text = raw?.trim() || undefined;
        if (!text) { setDraftPts([]); return; }
        createShape(kind, pts, text);
      });
      return;
    }
    if ((kind === "leader" || kind === "multileader") && pts.length >= 2) {
      askPrompt(t3(L("نص القائد", "Texte du repère", "Leader text")), "", "text", (raw) => {
        createShape(kind, pts, raw?.trim() || undefined);
      });
      return;
    }
    createShape(kind, pts, undefined);
  };
  const createShape = (kind: DrawKind, pts: { e: number; n: number }[], presetText: string | undefined) => {
    let text: string | undefined = presetText;
    if ((kind === "dimension" || kind === "dimLinear") && pts.length >= 2) {
      const d = kind === "dimLinear"
        ? Math.max(Math.abs(pts[1]!.e - pts[0]!.e), Math.abs(pts[1]!.n - pts[0]!.n))
        : Math.hypot(pts[1]!.e - pts[0]!.e, pts[1]!.n - pts[0]!.n);
      text = `${fmt(d * scaleFactor, precision)} m`;
    }
    if ((kind === "dimRadius" || kind === "dimDiameter") && pts.length >= 2) {
      const r = Math.hypot(pts[1]!.e - pts[0]!.e, pts[1]!.n - pts[0]!.n);
      text = `${kind === "dimRadius" ? "R" : "⌀"}${fmt((kind === "dimRadius" ? r : 2 * r) * scaleFactor, precision)} m`;
    }
    if (kind === "dimAngular" && pts.length >= 3) {
      const [a, v, b] = pts as [{e:number;n:number},{e:number;n:number},{e:number;n:number}];
      const cos = Math.min(1, Math.max(-1,
        ((a.e-v.e)*(b.e-v.e) + (a.n-v.n)*(b.n-v.n)) /
        (Math.hypot(a.e-v.e, a.n-v.n) * Math.hypot(b.e-v.e, b.n-v.n) || 1)));
      text = formatDMS((Math.acos(cos) * 180) / Math.PI);
    }
    if (kind === "dimArc" && pts.length >= 3) {
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i]!.e - pts[i-1]!.e, pts[i]!.n - pts[i-1]!.n);
      text = `${fmt(len * scaleFactor, precision)} m`;
    }
    const shape: MarkupShape = {
      id: `${Date.now()}-${shapes.length}`, kind, points: pts, text,
      color: colorMode === "color" ? markupColor : undefined,
      layer: currentLayer,
      annotation: panel === "annotation" || ["arrow","revcloud","leader","multileader","image","recording"].includes(kind),
    };
    commitShapes([...shapes, shape]);
    setSelectedShapeId(shape.id);
    setSelectionKind("shape");
    setDraftPts([]);
  };
  const addDrawPoint = (pt: { e: number; n: number }) => {
    if (!drawKind) return;
    const next = [...draftPts, pt];
    if (drawKind === "point" || drawKind === "text") { finishShape(drawKind, next); return; }
    if (drawKind === "image") {
      pendingImageAtRef.current = pt;
      imageInputRef.current?.click();
      return;
    }
    if (drawKind === "recording") { void toggleRecording(pt); return; }
    if ((drawKind === "line" || drawKind === "rect" || drawKind === "circle" || drawKind === "dimension"
      || drawKind === "arrow" || drawKind === "ellipse" || drawKind === "leader" || drawKind === "revcloud"
      || drawKind === "dimLinear" || drawKind === "dimRadius" || drawKind === "dimDiameter") && next.length >= 2) {
      finishShape(drawKind, next); return;
    }
    if ((drawKind === "arc" || drawKind === "dimAngular" || drawKind === "dimArc") && next.length >= 3) { finishShape(drawKind, next); return; }
    setDraftPts(next);
  };
  const finishDraft = () => {
    if (!drawKind) return;
    const min = drawKind === "polygon" ? 3 : 2;
    if (draftPts.length >= min) finishShape(drawKind, draftPts);
  };

  // ----- Survey Center: calculations from picked drawing points -----
  const surveyResult: SurveyResult | null = surveyTool
    ? computeSurvey(surveyTool, surveyPts, {
        distance: Number(surveyDist.replace(",", ".")),
        bearingDeg: Number(surveyBearing.replace(",", ".")),
      })
    : null;
  const addSurveyPoint = (p: MeasurePoint) => {
    if (!surveyTool) return;
    setSurveySaved(false);
    setSurveyPts((prev) => {
      // Fixed-count tools restart on the next tap after a result;
      // area/stakeout keep collecting until cleared.
      const fixed = surveyTool === "dist" ? 2
        : surveyTool === "intersect" ? 4
        : surveyTool === "pointFrom" ? 1 : Infinity;
      return prev.length >= fixed ? [p] : [...prev.slice(-60), p];
    });
  };
  const surveyToolLabel = (tool: SurveyTool) => t3(
    tool === "dist" ? L("مسافة واتجاه", "Distance et gisement", "Distance & bearing")
      : tool === "area" ? L("مساحة", "Surface", "Area")
      : tool === "intersect" ? L("تقاطع خطين", "Intersection de lignes", "Line intersection")
      : tool === "pointFrom" ? L("نقطة من نقطة", "Point depuis un point", "Point from point")
      : L("توقيع", "Implantation", "Stakeout"),
  );
  const surveyRows = (result: SurveyResult): [string, string][] => {
    const m = (v: number) => `${fmt(v, dec)} m`;
    switch (result.tool) {
      case "dist": return [
        [t3(L("المسافة", "Distance", "Distance")), m(result.distance)],
        [t3(L("الاتجاه — Gisement", "Gisement", "Bearing")), formatDMS(result.bearingDeg)],
        ["ΔE / ΔN", `${fmt(result.dE, dec)} / ${fmt(result.dN, dec)}`],
      ];
      case "area": return [
        [t3(L("المساحة", "Surface", "Area")), `${fmt(result.area, 2)} m²`],
        [t3(L("المساحة (هكتار)", "Surface (ha)", "Area (ha)")), `${fmt(result.hectares, 4)} ha`],
        [t3(L("المحيط", "Périmètre", "Perimeter")), m(result.perimeter)],
      ];
      case "intersect": return [
        ["E", fmt(result.point.e, dec)], ["N", fmt(result.point.n, dec)],
        [t3(L("زاوية التقاطع", "Angle d'intersection", "Intersection angle")), formatDMS(result.angleDeg)],
        [t3(L("من النقطة 1", "Depuis le point 1", "From point 1")), m(result.distFromA)],
        [t3(L("من النقطة 3", "Depuis le point 3", "From point 3")), m(result.distFromC)],
      ];
      case "pointFrom": return [
        ["E", fmt(result.point.e, dec)], ["N", fmt(result.point.n, dec)],
        [t3(L("المسافة", "Distance", "Distance")), m(result.distance)],
        [t3(L("الاتجاه — Gisement", "Gisement", "Bearing")), formatDMS(result.bearingDeg)],
      ];
      case "stakeout": return [
        [t3(L("اتجاه الخلفية", "Gisement arrière", "Backsight bearing")), formatDMS(result.backsightBearing)],
        ...result.rows.map((row): [string, string] => [
          row.name,
          `${m(row.distance)} · ${formatDMS(row.bearingDeg)} · ∠ ${formatDMS(row.angleFromBacksight)}`,
        ]),
      ];
    }
  };
  const saveSurvey = useMutation({
    mutationFn: () => {
      if (!surveyTool || !surveyResult) throw new Error("no result");
      return api.saveCalculation({
        type: "dxf-measure",
        title: `Survey Center · ${surveyToolLabel(surveyTool)} — ${fileName}`,
        inputs: {
          [t("الملف")]: fileName,
          [t3(L("النقاط الملتقطة", "Points relevés", "Picked points"))]: surveyPts
            .map((pt, i) => `${i + 1}: E=${fmt(pt.e, dec)} N=${fmt(pt.n, dec)}${pt.snapKind ? ` (${pt.snapKind})` : ""}`)
            .join(" · "),
        },
        results: Object.fromEntries(surveyRows(surveyResult)),
        projectId: null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setSurveySaved(true);
    },
    onError: () => setToolMsg(t3(L("تعذّر حفظ النتيجة في التقارير", "Échec d'enregistrement du résultat", "Could not save the result to Reports"))),
  });

  // ----- Insert ready elements (anchor tap, size from current view) --
  const placeInsert = (kind: InsertKind, anchor: { e: number; n: number }) => {
    const w = viewRef.current.w;
    const niceScale = (() => {
      const raw = w / 5;
      const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
      return [1, 2, 5, 10].map((mult) => mult * pow).find((v) => v >= raw) ?? 10 * pow;
    })();
    const size = kind === "insertScale" ? niceScale
      : kind === "insertNorth" ? w / 7
      : kind === "insertTable" ? w / 2.6
      : kind === "insertLabel" ? w / 24
      : w / 13;
    const create = (text: string | undefined) => {
      const shape: MarkupShape = {
        id: `${Date.now()}-${kind}`, kind,
        points: [anchor, { e: anchor.e + size, n: anchor.n }],
        text, color: colorMode === "color" ? markupColor : undefined,
        layer: currentLayer,
      };
      commitShapes([...shapes, shape]);
      setSelectedShapeId(shape.id);
      setSelectionKind("shape");
      setToolMsg(t3(L("أُدرج العنصر وحُفظ على الجهاز — اسحبه لنقله", "Élément inséré et enregistré — glissez pour déplacer", "Element inserted and saved on device — drag to move it")));
    };
    if (kind === "insertNorth" || kind === "insertScale") { create(undefined); return; }
    const promptTitle = kind === "insertTable"
      ? t3(L("صفوف الجدول: خلايا بفواصل ، وصفوف بـ ;", "Lignes : cellules par , lignes par ;", "Table rows: cells by , rows by ;"))
      : kind === "insertBenchmark"
        ? t3(L("اسم البنش مارك", "Nom du repère", "Benchmark name"))
        : kind === "insertMarker"
          ? t3(L("اسم النقطة", "Nom du point", "Point name"))
          : t3(L("اكتب النص", "Texte", "Text"));
    askPrompt(promptTitle, kind === "insertBenchmark" ? "BM" : "", "text", (raw) => {
      if (raw === null) return;
      create(raw.trim() || undefined);
    });
  };

  // ----- Bubble minimize (PiP where supported, else in-app bubble) --
  const minimizeToBubble = async () => {
    const source = previewRef.current?.querySelector("canvas");
    const video = pipVideoRef.current;
    const support = {
      captureStream: !!source && typeof source.captureStream === "function",
      videoPiP: !!video && typeof video.requestPictureInPicture === "function",
      webkitPiP: !!video && typeof (video as HTMLVideoElement & {
        webkitSetPresentationMode?: unknown;
      }).webkitSetPresentationMode === "function",
    };
    if (chooseBubbleMode(support) === "pip" && source && video) {
      try {
        video.srcObject = source.captureStream(12);
        await video.play();
        if (support.videoPiP) await video.requestPictureInPicture();
        else (video as HTMLVideoElement & {
          webkitSetPresentationMode: (mode: string) => void;
        }).webkitSetPresentationMode("picture-in-picture");
        setToolMsg(t3(L("المخطط في فقاعة عائمة — أغلقها للعودة", "Plan en bulle flottante — fermez-la pour revenir", "Drawing in a floating bubble — close it to return")));
        return;
      } catch { /* fall through to the in-app bubble */ }
    }
    // In-app bubble: small snapshot (memory-light), draggable, tap
    // reopens the full drawing. iOS Safari cannot float a web page
    // over other apps, so this bubble lives inside TOPOX — said
    // plainly instead of faking a system bubble.
    const snap = composeViewCanvas(480, 360, 36);
    setBubble({
      x: Math.max(0, window.innerWidth - 168),
      y: Math.max(0, window.innerHeight - 240),
      img: snap ? snap.toDataURL("image/jpeg", 0.72) : "",
    });
    setToolMsg(t3(L(
      "فقاعة داخل TOPOX: اسحبها وانقرها لإعادة الفتح. آيفون لا يسمح بفقاعة فوق التطبيقات الأخرى.",
      "Bulle dans TOPOX : glissez-la, touchez pour rouvrir. iOS ne permet pas de bulle sur les autres apps.",
      "Bubble inside TOPOX: drag it, tap to reopen. iOS does not allow a bubble over other apps.",
    )));
  };
  const selectedShape = shapes.find((sh) => sh.id === selectedShapeId)
    ?? shapes[shapes.length - 1] ?? null;
  const transformSelected = (fn: (pt: { e: number; n: number }, c: { e: number; n: number }) => { e: number; n: number }) => {
    if (!selectedShape) return;
    const c = selectedShape.points.reduce(
      (acc, pt) => ({ e: acc.e + pt.e / selectedShape.points.length, n: acc.n + pt.n / selectedShape.points.length }),
      { e: 0, n: 0 },
    );
    commitShapes(shapes.map((sh) => sh.id === selectedShape.id
      ? { ...sh, points: sh.points.map((pt) => fn(pt, c)) } : sh));
  };
  // ----- Source-entity selection / moving -----
  const selectedEntity = selectedEntityIndex !== null
    ? shownEntities[selectedEntityIndex] ?? null : null;
  const selectedEntityMove = selectedEntityIndex !== null
    ? entityMoves[entityMoveKey(space, selectedEntityIndex)] : undefined;
  const entityKindLabel = useCallback((entity: DxfEntity): string => tri(lang,
    entity.kind === "text" ? L("نص", "Texte", "Text")
      : entity.kind === "circle" ? L("دائرة", "Cercle", "Circle")
        : entity.kind === "arc" ? L("قوس", "Arc", "Arc")
          : entity.kind === "point" ? L("نقطة", "Point", "Point")
            : entity.kind === "image" ? L("صورة", "Image", "Image")
              : L("خط/متعدد", "Ligne/polyligne", "Line/polyline"),
  ), [lang]);
  // Workspace panel data, computed ONLY while the panel is open.
  // Previously these props were built inline on every render: two
  // full passes over up to 30k entities (objects + total) plus
  // layer/file maps, on every pan/zoom frame, even with both
  // panels closed — the render/memory churn behind the iOS tab
  // kill on large drawings. Closed panel = zero panel work, and
  // the panels themselves are not mounted at all.
  const workspaceLayers = useMemo(() => {
    if (!leftPanelOpen || !drawing) return [];
    return drawing.layers.map((l) => ({
      name: l.name, count: l.count,
      color: layerColor.get(l.name) ?? markupColor,
      hidden: hidden.has(l.name),
    }));
  }, [leftPanelOpen, drawing, layerColor, markupColor, hidden]);
  const workspaceObjects = useMemo(() => {
    if (!leftPanelOpen) return { objects: [], total: 0 };
    const objects: { index: number; label: string; layer: string }[] = [];
    let total = 0;
    for (let index = 0; index < shownEntities.length; index++) {
      const entity = shownEntities[index];
      if (!entity || isDeletedEntity(entity)) continue;
      total += 1;
      if (objects.length < 300) {
        objects.push({
          index,
          label: entity.kind === "text" ? entity.text : entityKindLabel(entity),
          layer: entity.layer,
        });
      }
    }
    return { objects, total };
  }, [leftPanelOpen, shownEntities, entityKindLabel]);
  const workspaceFiles = useMemo(() => {
    if (!leftPanelOpen) return [];
    return [
      { name: fileName, meta: space, current: true },
      ...recent.filter((r) => r.name !== fileName).map((r) => ({
        name: r.name, meta: `${formatMb(r.size)} MB`, current: false,
      })),
      ...library.filter((i) => /\.(dwg|dxf)$/i.test(i.name) && i.name !== fileName
        && !recent.some((r) => r.name === i.name)).map((i) => ({
        name: i.name, meta: tri(lang, L("المكتبة", "Bibliothèque", "Library")), current: false,
      })),
    ];
  }, [leftPanelOpen, fileName, space, recent, library, lang]);
  const closeLeftPanel = useCallback(() => setLeftPanelOpen(false), []);
  const closeRightPanel = useCallback(() => setRightPanelOpen(false), []);
  const toggleWorkspaceLayer = useCallback((name: string) => setHidden((prev) => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  }), []);
  const selectWorkspaceObject = useCallback((index: number) => {
    setSelectedEntityIndex(index);
    setSelectionKind("entity");
    const entity = shownEntities[index];
    if (entity) {
      const a = entityAnchor(entity);
      setView((v) => ({ ...v, cx: a.e, cy: a.n }));
    }
    if (window.innerWidth < 1024) setLeftPanelOpen(false);
  }, [shownEntities]);
  const reopenRecentRef = useRef(reopenRecent);
  reopenRecentRef.current = reopenRecent;
  const openWorkspaceFile = useCallback((name: string) => {
    const entry = recent.find((r) => r.name === name);
    const item = library.find((i) => i.name === name);
    setLeftPanelOpen(false);
    void reopenRecentRef.current(entry ?? { name, size: item?.sizeBytes ?? 0, at: item?.createdAt ?? new Date().toISOString(), libraryId: item?.id });
  }, [recent, library]);
  const setEntityMove = (index: number, de: number, dn: number) => {
    const raw = rawShownEntities[index];
    if (!raw) return;
    const key = entityMoveKey(space, index);
    const next = { ...entityMoves };
    if (de === 0 && dn === 0) delete next[key];
    else next[key] = { de, dn, fp: entityFingerprint(raw) };
    commitEntityMoves(next);
  };
  const moveSelectedEntityBy = (de: number, dn: number) => {
    if (selectedEntityIndex === null) return;
    const cur = entityMoves[entityMoveKey(space, selectedEntityIndex)];
    setEntityMove(selectedEntityIndex, (cur?.de ?? 0) + de, (cur?.dn ?? 0) + dn);
  };
  const resetSelectedEntityMove = () => {
    if (selectedEntityIndex === null || !selectedEntityMove) return;
    setEntityMove(selectedEntityIndex, 0, 0);
    setToolMsg(t3(L("أُعيد العنصر إلى موضعه الأصلي", "Entité remise à sa place d'origine", "Entity returned to its original position")));
  };
  const selectedEntityOverride = selectedEntityIndex !== null
    ? entityOverrides[entityMoveKey(space, selectedEntityIndex)] : undefined;
  const setSelectedOverride = (patch: Partial<EntityOverride>) => {
    if (selectedEntityIndex === null) return;
    const raw = rawShownEntities[selectedEntityIndex];
    if (!raw) return;
    const key = entityMoveKey(space, selectedEntityIndex);
    const next = { ...entityOverrides, [key]: { ...entityOverrides[key], fp: entityFingerprint(raw), ...patch } };
    commitEntityOverrides(next);
  };
  const deleteSelectedEntity = () => {
    setSelectedOverride({ deleted: true });
    setToolMsg(t3(L("حُذف العنصر من العرض (تراجع متاح، الملف الأصلي لم يُمسّ)", "Entité supprimée de la vue (annulable, fichier intact)", "Entity deleted from view (undoable, original file untouched)")));
  };
  const restoreSelectedEntity = () => setSelectedOverride({ deleted: false });
  const exportEditedDxf = () => {
    if (!drawing) return;
    const base = fileName.replace(/\.(dxf|dwg)$/i, "") || "topox";
    downloadText(
      `${base}-edited.dxf`,
      // Source entities (moves/overrides applied) plus markup and
      // inserted elements flattened to primitives.
      generateEntitiesDxf([...shownEntities, ...markupToEntities(shapes)], drawing.units),
      "application/dxf;charset=utf-8",
    );
    setToolMsg(drawing.hugeMode || drawing.truncated > 0
      ? t3(L("صُدّر DXF المعدّل بالعناصر المعروضة فقط (ملف ضخم)", "DXF modifié exporté (entités affichées seulement, gros fichier)", "Edited DXF exported with displayed entities only (huge file)"))
      : t3(L("صُدّر DXF المعدّل مع العناصر المنقولة", "DXF modifié exporté avec les entités déplacées", "Edited DXF exported with the moved entities")));
  };
  const editAction = (action: "move" | "copy" | "rotate" | "scale" | "mirror" | "delete") => {
    // A selected source entity: Move nudges it, Delete removes it
    // via the overlay (undoable, original file untouched).
    if (selectionKind === "entity" && selectedEntityIndex !== null) {
      if (action === "move") { moveSelectedEntityBy(view.w / 20, 0); return; }
      if (action === "delete") { deleteSelectedEntity(); return; }
      setToolMsg(t3(L("للعنصر الأصلي: اسحبه للنقل، واحذفه من الخصائص، وعدّل طبقته ولونه ونصه هناك", "Entité d'origine : glissez, supprimez et modifiez calque/couleur/texte dans Propriétés", "Source entity: drag to move; delete and edit layer/colour/text in Properties")));
      return;
    }
    if (!selectedShape) return;
    const step = view.w / 20;
    if (action === "delete") {
      commitShapes(shapes.filter((sh) => sh.id !== selectedShape.id));
      setSelectedShapeId(null);
    } else if (action === "copy") {
      const copy: MarkupShape = {
        id: `${Date.now()}-copy`, kind: selectedShape.kind,
        points: selectedShape.points.map((pt) => ({ e: pt.e + step, n: pt.n + step })),
        text: selectedShape.text,
      };
      commitShapes([...shapes, copy]);
      setSelectedShapeId(copy.id);
    } else if (action === "move") {
      transformSelected((pt) => ({ e: pt.e + step, n: pt.n }));
    } else if (action === "rotate") {
      const a = Math.PI / 12;
      transformSelected((pt, c) => ({
        e: c.e + (pt.e - c.e) * Math.cos(a) - (pt.n - c.n) * Math.sin(a),
        n: c.n + (pt.e - c.e) * Math.sin(a) + (pt.n - c.n) * Math.cos(a),
      }));
    } else if (action === "scale") {
      transformSelected((pt, c) => ({ e: c.e + (pt.e - c.e) * 1.2, n: c.n + (pt.n - c.n) * 1.2 }));
    } else {
      transformSelected((pt, c) => ({ e: 2 * c.e - pt.e, n: pt.n }));
    }
  };

  // ----- FastView-style advanced markup edit ops (simple, working) -----
  const advancedEdit = (op: "trim" | "extend" | "offset" | "fillet" | "chamfer" | "divide") => {
    if (selectionKind === "entity") {
      setToolMsg(t3(L("هذه العملية لأشكال الرسم المضافة؛ العنصر الأصلي يُنقل بالسحب", "Opération pour le dessin ajouté ; l'entité d'origine se déplace en glissant", "That op is for added markup; drag the source entity to move it")));
      return;
    }
    const sh = selectedShape;
    if (!sh || sh.points.length < 2) {
      setToolMsg(t3(L("ارسم خطاً أو شكلاً وحدّده أولاً", "Dessinez et sélectionnez une forme", "Draw and select a shape first")));
      return;
    }
    const pts = sh.points;
    const replace = (points: { e: number; n: number }[], kind: DrawKind = sh.kind) =>
      commitShapes(shapes.map((x) => x.id === sh.id ? { ...x, points, kind } : x));
    if (op === "divide") {
      askPrompt(t3(L("عدد الأقسام", "Nombre de divisions", "Number of divisions")), "4", "numeric", (raw) => {
      const count = Math.max(2, Math.min(100, Math.round(Number(raw) || 0)));
      if (!raw || !count) return;
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.e - pts[i-1]!.e, pts[i]!.n - pts[i-1]!.n);
      const marks: MarkupShape[] = [];
      for (let k = 1; k < count; k++) {
        let target = (total * k) / count;
        for (let i = 1; i < pts.length; i++) {
          const seg = Math.hypot(pts[i]!.e - pts[i-1]!.e, pts[i]!.n - pts[i-1]!.n);
          if (target <= seg) {
            const f = seg ? target / seg : 0;
            marks.push({ id: `${Date.now()}-div${k}`, kind: "point", color: markupColor, layer: currentLayer,
              points: [{ e: pts[i-1]!.e + (pts[i]!.e - pts[i-1]!.e) * f, n: pts[i-1]!.n + (pts[i]!.n - pts[i-1]!.n) * f }] });
            break;
          }
          target -= seg;
        }
      }
      commitShapes([...shapes, ...marks]);
      setToolMsg(`${marks.length} ${t3(L("نقطة تقسيم", "points de division", "division point(s)"))}`);
      });
      return;
    }
    if (op === "offset") {
      askPrompt(t3(L("مسافة الإزاحة (م)", "Distance de décalage (m)", "Offset distance (m)")), fmt(view.w / 50, 2), "decimal", (raw) => {
      const dist = Number(raw);
      if (!raw || !Number.isFinite(dist) || dist === 0) return;
      const off = pts.map((pt, i) => {
        const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
        const dx = b.e - a.e, dy = b.n - a.n, len = Math.hypot(dx, dy) || 1;
        return { e: pt.e + (-dy / len) * dist, n: pt.n + (dx / len) * dist };
      });
      const copy: MarkupShape = { ...sh, id: `${Date.now()}-offset`, points: off };
      commitShapes([...shapes, copy]);
      setSelectedShapeId(copy.id);
      });
      return;
    }
    if (op === "extend" || op === "trim") {
      const f = op === "extend" ? 0.2 : -0.1;
      const a = pts[0]!, b = pts[1]!, c = pts[pts.length - 2]!, d = pts[pts.length - 1]!;
      const head = { e: a.e + (a.e - b.e) * f, n: a.n + (a.n - b.n) * f };
      const tail = { e: d.e + (d.e - c.e) * f, n: d.n + (d.n - c.n) * f };
      replace([head, ...pts.slice(1, -1), tail]);
      return;
    }
    // fillet / chamfer: cut interior corners (fillet adds a mid point
    // approximating the arc; chamfer cuts straight).
    if (pts.length < 3) {
      setToolMsg(t3(L("يحتاج شكلاً بثلاث نقاط على الأقل", "Il faut au moins 3 points", "Needs a shape with at least 3 points")));
      return;
    }
    const out: { e: number; n: number }[] = [pts[0]!];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i-1]!, cur = pts[i]!, next = pts[i+1]!;
      const cut = 0.25;
      const p1 = { e: cur.e + (prev.e - cur.e) * cut, n: cur.n + (prev.n - cur.n) * cut };
      const p2 = { e: cur.e + (next.e - cur.e) * cut, n: cur.n + (next.n - cur.n) * cut };
      out.push(p1);
      if (op === "fillet") out.push({ e: (p1.e + p2.e) / 2 + (cur.e - (p1.e + p2.e) / 2) * 0.45, n: (p1.n + p2.n) / 2 + (cur.n - (p1.n + p2.n) / 2) * 0.45 });
      out.push(p2);
    }
    out.push(pts[pts.length - 1]!);
    replace(out, "polyline");
  };
  const toggleRecording = async (at: { e: number; n: number }) => {
    if (recorderRef.current) {
      recorderRef.current.rec.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result ?? "");
          const shape: MarkupShape = {
            id: `${Date.now()}-voice`, kind: "recording", points: [at],
            text: t3(L("ملاحظة صوتية", "Note vocale", "Voice note")),
            color: markupColor, layer: currentLayer, annotation: true,
            audio: dataUrl.length < 900_000 ? dataUrl : undefined,
          };
          commitShapes([...shapes, shape]);
          setToolMsg(shape.audio
            ? t3(L("حُفظ التسجيل على المخطط", "Enregistrement épinglé", "Recording pinned on drawing"))
            : t3(L("التسجيل طويل، حُفظ كعلامة فقط", "Enregistrement long, marque seulement", "Recording too long, marker only")));
        };
        reader.readAsDataURL(blob);
        recorderRef.current = null;
      };
      recorderRef.current = { rec, chunks, at };
      rec.start();
      setRecording(true);
      setToolMsg(t3(L("جارٍ التسجيل… اضغط الأداة مجدداً للإيقاف", "Enregistrement… touchez à nouveau pour arrêter", "Recording… tap the tool again to stop")));
    } catch {
      setToolMsg(t3(L("لا إذن للميكروفون، أضف ملاحظة نصية بدلاً منه", "Micro refusé, ajoutez une note texte", "Microphone denied, add a text note instead")));
      setMeasureMode("note");
    }
  };
  const layerAction = (op: string) => {
    if (!drawing) return;
    const all = [...drawing.layers.map((l) => l.name), ...customLayers];
    if (op === "new") {
      askPrompt(t3(L("اسم الطبقة الجديدة", "Nom du nouveau calque", "New layer name")), "", "text", (raw) => {
        const name = raw?.trim();
        if (!name) return;
        if (!all.includes(name)) setCustomLayers((prev) => [...prev, name]);
        setCurrentLayer(name);
        setToolMsg(`${t3(L("الطبقة الحالية", "Calque courant", "Current layer"))}: ${name}`);
      });
    } else if (op === "off") {
      setPrevHidden(new Set(hidden));
      setHidden((prev) => new Set([...prev, currentLayer]));
    } else if (op === "offOthers") {
      setPrevHidden(new Set(hidden));
      setHidden(new Set(all.filter((name) => name !== currentLayer)));
    } else if (op === "previous") {
      if (prevHidden) { setHidden(prevHidden); setPrevHidden(null); }
    } else if (op === "allOn") {
      setPrevHidden(new Set(hidden));
      setHidden(new Set());
    } else if (op === "makeCurrent") {
      askPrompt(
        `${t3(L("اسم الطبقة", "Nom du calque", "Layer name"))}:
${all.join(", ")}`,
        currentLayer, "text", (raw) => {
          const name = raw?.trim();
          if (name && all.includes(name)) {
            setCurrentLayer(name);
            setHidden((prev) => { const next = new Set(prev); next.delete(name); return next; });
          }
        });
    }
  };
  const hitShape = (pt: { e: number; n: number }): MarkupShape | null => {
    const tol = viewRef.current.w * 0.045;
    for (let i = shapes.length - 1; i >= 0; i--) {
      const sh = shapes[i]!;
      for (const q of sh.points) if (Math.hypot(q.e - pt.e, q.n - pt.n) <= tol) return sh;
      for (let j = 0; j + 1 < sh.points.length; j++) {
        const a = sh.points[j]!, b = sh.points[j + 1]!;
        const dx = b.e - a.e, dy = b.n - a.n;
        const len2 = dx * dx + dy * dy || 1;
        const tt = Math.max(0, Math.min(1, ((pt.e - a.e) * dx + (pt.n - a.n) * dy) / len2));
        if (Math.hypot(a.e + tt * dx - pt.e, a.n + tt * dy - pt.n) <= tol) return sh;
      }
      if (sh.kind === "circle" && sh.points.length >= 2) {
        const r = Math.hypot(sh.points[1]!.e - sh.points[0]!.e, sh.points[1]!.n - sh.points[0]!.n);
        if (Math.abs(Math.hypot(pt.e - sh.points[0]!.e, pt.n - sh.points[0]!.n) - r) <= tol) return sh;
      }
    }
    return null;
  };
  const escCad = () => {
    setCoordCursorActive(false);
    setNavMode("select");
    setPanel(null);
    setDrawKind(null);
    setSurveyTool(null);
    setSurveyPts([]);
    setInsertKind(null);
    setMoveEntityMode(false);
    setSelectedEntityIndex(null);
    setEntityDrag(null);
    dragEntityRef.current = null;
    setDraftPts([]);
    setMeasureMode("none");
    setMeasurePts([]);
    setPendingPin(null);
    setPicking(null);
  };
  const cadActive = coordCursorActive || panel !== null || drawKind !== null || measureMode !== "none"
    || surveyTool !== null || insertKind !== null;
  // Nice round scale-bar length covering roughly a fifth of the view.
  const scaleBar = (() => {
    const raw = view.w / 5;
    const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
    const nice = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= raw) ?? 10 * pow;
    return { length: nice, pct: (nice / view.w) * 100 };
  })();
  // Selection overlay for a source entity (orange geometry + dashed
  // bbox + grips), drawn translated by the live drag offset.
  const entityOverlay = (entity: DxfEntity, de: number, dn: number) => {
    const moved = translateEntity(entity, de, dn);
    const box = entityBbox(moved);
    const pad = view.w * 0.012;
    const sw = view.w / 110;
    const stroke = "#ff7a00";
    const grips: { e: number; n: number }[] = [
      { e: box.minE - pad, n: box.minN - pad }, { e: box.maxE + pad, n: box.minN - pad },
      { e: box.maxE + pad, n: box.maxN + pad }, { e: box.minE - pad, n: box.maxN + pad },
    ];
    let geometry: ReactNode = null;
    if (moved.kind === "polyline" || moved.kind === "image") {
      const pts = moved.pts.map((p) => `${p.e},${-p.n}`).join(" ");
      geometry = moved.kind === "image" || moved.closed
        ? <polygon points={pts} fill="#ff7a0022" stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
        : <polyline points={pts} fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />;
    } else if (moved.kind === "circle") {
      geometry = <circle cx={moved.e} cy={-moved.n} r={Math.abs(moved.r)} fill="none" stroke={stroke} strokeWidth={sw} />;
    } else if (moved.kind === "arc") {
      let sweep = (moved.end - moved.start) % 360;
      if (sweep < 0) sweep += 360;
      const steps = Math.max(8, Math.ceil(sweep / 6));
      const pts = Array.from({ length: steps + 1 }, (_, i) => {
        const a = ((moved.start + (sweep * i) / steps) * Math.PI) / 180;
        return `${moved.e + moved.r * Math.cos(a)},${-(moved.n + moved.r * Math.sin(a))}`;
      }).join(" ");
      geometry = <polyline points={pts} fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />;
    } else if (moved.kind === "text") {
      geometry = (
        <text x={moved.e} y={-moved.n}
          fontSize={Math.max(moved.height, view.w / 40)} fontWeight={800} fill={stroke}
          textAnchor={moved.halign === 1 ? "middle" : moved.halign === 2 ? "end" : "start"}
          transform={moved.rotation ? `rotate(${-moved.rotation} ${moved.e} ${-moved.n})` : undefined}
          stroke={darkCanvas ? "#000000" : "#ffffff"} strokeWidth={view.w / 500} paintOrder="stroke">
          {moved.text}
        </text>
      );
    } else {
      const r = view.w / 55;
      geometry = (
        <g stroke={stroke} strokeWidth={sw}>
          <circle cx={moved.e} cy={-moved.n} r={r} fill="#ff7a0033" />
          <line x1={moved.e - r * 1.6} y1={-moved.n} x2={moved.e + r * 1.6} y2={-moved.n} />
          <line x1={moved.e} y1={-moved.n - r * 1.6} x2={moved.e} y2={-moved.n + r * 1.6} />
        </g>
      );
    }
    return (
      <g key="entity-selection">
        <rect x={box.minE - pad} y={-(box.maxN + pad)}
          width={Math.max(box.maxE - box.minE + pad * 2, pad * 2)}
          height={Math.max(box.maxN - box.minN + pad * 2, pad * 2)}
          fill="none" stroke={stroke} strokeWidth={view.w / 220}
          strokeDasharray={`${view.w / 45} ${view.w / 70}`} />
        {geometry}
        {grips.map((g, i) => (
          <rect key={i} x={g.e - view.w / 130} y={-g.n - view.w / 130}
            width={view.w / 65} height={view.w / 65}
            fill="#ffffff" stroke={stroke} strokeWidth={view.w / 220} />
        ))}
      </g>
    );
  };
  const shapePath = (sh: MarkupShape): string => {
    const pts = sh.points;
    if (sh.kind === "rect" && pts.length >= 2) {
      const [a, b] = [pts[0]!, pts[1]!];
      return `${a.e},${-a.n} ${b.e},${-a.n} ${b.e},${-b.n} ${a.e},${-b.n}`;
    }
    return pts.map((pt) => `${pt.e},${-pt.n}`).join(" ");
  };

  const exportCard = (
    <Card className={`${showDetails ? "" : "hidden"} order-2 mx-4 mt-4 shrink-0`}>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
        <FileDown size={22} aria-hidden /> {t("تصدير DXF من مشروع")}
      </h2>
      <p className="mb-3 text-sm text-[var(--dim)]">
        {t("يكتب ملف DXF نصياً من نقاط مشروعك: نقاط على طبقة POINTS وأسماؤها على TEXT، يفتح في AutoCAD وCovadis.")}
      </p>
      {projects.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">{t("لا مشاريع بعد. أنشئ مشروعاً وأضف نقاطه أولاً.")}</p>
      ) : (
        <div className="space-y-3">
          <Field label={t("المشروع")}>
            <select
              aria-label={t("مشروع التصدير")}
              value={exportProject ? String(exportProject.id) : ""}
              onChange={(e) => setExportProjectId(e.target.value)}
              className={inputClass}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={exportClosed}
              onChange={(e) => setExportClosed(e.target.checked)}
              aria-label={t("إضافة حدود مغلقة تصل النقاط بالترتيب")}
              className="h-6 w-6 shrink-0 accent-[#F5C400]"
            />
            <span className="font-semibold">{t("إضافة حدود مغلقة تصل النقاط بالترتيب (طبقة BOUNDARY)")}</span>
          </label>
          <PrimaryButton onClick={exportDxf} disabled={exportPoints.length === 0}>
            <Download size={20} aria-hidden />
            {t("تنزيل DXF")} (<span className="num">{exportPoints.length}</span> {t("نقطة")})
          </PrimaryButton>
          {exportPoints.length === 0 && (
            <p className="text-sm text-[var(--dim)]">{t("هذا المشروع بلا نقاط بعد.")}</p>
          )}
        </div>
      )}
    </Card>
  );

  // Separate-app layout: the reader owns the whole viewport
  // (100dvh/100vw edge-to-edge, no app header/padding/bottom nav).
  // File list gets its own slim top bar with a clear back to the main
  // app; an open drawing is a full-screen canvas with only the
  // reader's top bar + bottom tool tabs overlaying it.
  return (
    <div data-cad-state={busy ? "loading" : drawing ? "drawing" : "empty"} className="flex h-dvh w-full flex-col overflow-hidden bg-[#050807]">
      {!drawing && (
        <header
          className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#0a100d] text-white"
          style={{
            paddingTop: "calc(env(safe-area-inset-top) + 10px)",
            paddingBottom: 10,
            paddingLeft: "calc(env(safe-area-inset-left) + 16px)",
            paddingRight: "calc(env(safe-area-inset-right) + 16px)",
          }}
        >
          <button
            type="button"
            onClick={onBack}
            aria-label={t("رجوع")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 active:scale-95"
          >
            <ChevronRight size={22} aria-hidden className="ltr:rotate-180" />
          </button>
          <h1 className="flex min-w-0 flex-1 items-center gap-2.5 truncate text-xl font-bold leading-snug text-white">
            <span aria-hidden className="h-8 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
            {t("قراءة DXF / DWG")}
          </h1>
        </header>
      )}
      <div
        className={drawing
          ? "flex min-h-0 flex-1 flex-col overflow-y-auto"
          : "relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+112px)] pt-4"}
        style={drawing ? undefined : {
          backgroundColor: "#050807",
          backgroundImage:
            "linear-gradient(to right, transparent calc(50% - 0.5px), rgba(245,196,0,0.35) 50%, transparent calc(50% + 0.5px)),"
            + "linear-gradient(to bottom, transparent calc(50% - 0.5px), rgba(245,196,0,0.35) 50%, transparent calc(50% + 0.5px)),"
            + "linear-gradient(to right, rgba(245,196,0,0.07) 1px, transparent 1px),"
            + "linear-gradient(to bottom, rgba(245,196,0,0.07) 1px, transparent 1px),"
            + "linear-gradient(to right, rgba(22,163,74,0.16) 1px, transparent 1px),"
            + "linear-gradient(to bottom, rgba(22,163,74,0.16) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 100% 100%, 28px 28px, 28px 28px, 140px 140px, 140px 140px",
        }}>
        <label
          htmlFor="topox-cad-file"
          aria-label={t("اختر ملف DXF أو DWG")}
          aria-disabled={parsing || converting !== null}
          onClick={(e) => {
            if (parsing || converting) { e.preventDefault(); return; }
            log(t("فتح منتقي الملفات"));
          }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files[0];
            if (file) onPick(file);
          }}
          className={`${!converting && !parsing && !(drawing && showDetails) ? "hidden" : "block"} ${drawing ? "order-2 mx-4 mt-4 shrink-0" : ""} cursor-pointer rounded-[var(--radius)] border-2 border-dashed p-6 text-center transition ${
            dragOver ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          {converting ? (
            <>
              <LoaderCircle size={36} aria-hidden className="mx-auto animate-spin text-[var(--accent-ink)]" />
              <p role="status" className="mt-2 text-lg font-bold">
                {converting.stage === "loading"
                  ? tk("جارٍ تحميل محرّك التحويل لملف {size} MB…", { size: converting.sizeMb })
                  : converting.stage === "parsing"
                    ? tk("جارٍ تحليل DXF الضخم ({size} MB) في خيط منفصل… {pct}٪", {
                        size: converting.dxfSizeMb ?? converting.sizeMb,
                        pct: parsePct ?? 0,
                      })
                    : tk("جارٍ تحويل ملف {size} MB… قد يستغرق وقتاً", { size: converting.sizeMb })}
              </p>
              <p className="num mt-1 font-semibold">
                {converting.name} · {converting.sizeMb} MB
              </p>
              <ProgressBar
                label={t("جارٍ تحويل DWG إلى DXF…")}
                pct={converting.stage === "parsing" ? parsePct : null}
              />
              <p className="num mt-2 text-sm font-semibold text-[var(--dim)]" role="status">
                {tk("الوقت المنقضي: {s} ث", { s: elapsedSec })}
              </p>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("التحويل يتم على جهازك فقط ودون إنترنت، ولا يُرفع الملف إلى أي مكان.")}
              </p>
              {Number.parseFloat(converting.sizeMb) > 50 && (
                <p className="mt-1 flex items-start justify-center gap-1 text-xs font-semibold text-[var(--accent-ink)]">
                  <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0" />
                  <span>{t("قد يستغرق التحويل والفتح وقتاً على الهاتف، وقد تُعرض أول العناصر فقط لحماية الأداء — لكن النقاط وملخص الطبقات يُستخرجان من الملف كله.")}</span>
                </p>
              )}
            </>
          ) : parsing ? (
            <>
              <LoaderCircle size={36} aria-hidden className="mx-auto animate-spin text-[var(--accent-ink)]" />
              <p role="status" className="mt-2 text-lg font-bold">
                {parsingInfo?.sizeMb
                  ? tk("جارٍ قراءة ملف {size} MB وتحليل عناصره… قد يستغرق وقتاً", { size: parsingInfo.sizeMb })
                  : t("جارٍ قراءة الملف وتحليل عناصره…")}
              </p>
              {parsingInfo && (
                <p className="num mt-1 font-semibold">
                  {parsingInfo.name}
                  {parsingInfo.sizeMb ? ` · ${parsingInfo.sizeMb} MB` : ""}
                </p>
              )}
              <ProgressBar label={t("جارٍ قراءة الملف وتحليل عناصره…")} pct={parsePct} />
              {parsePct !== null && (
                <p className="num mt-1 text-sm font-bold text-[var(--accent-ink)]" role="status">
                  {tk("جارٍ تحليل الملف الضخم في خيط منفصل… {pct}٪", { pct: parsePct })}
                </p>
              )}
              <p className="num mt-2 text-sm font-semibold text-[var(--dim)]" role="status">
                {tk("الوقت المنقضي: {s} ث", { s: elapsedSec })}
              </p>
            </>
          ) : (
            <>
              <Upload size={36} aria-hidden className="mx-auto text-[var(--accent-ink)]" />
              <p className="mt-2 text-lg font-bold">{t("اختر ملف DXF أو DWG")}</p>
              <p className="text-sm text-[var(--dim)]">{t("أو اسحب الملف وأفلته هنا")}</p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-semibold text-[var(--accent-ink)]">
                <ArrowRightLeft size={16} aria-hidden />
                {t("ملف DWG يُحوَّل إلى DXF مباشرة ويُفتح هنا")}
              </p>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {t("يدعم DXF نصياً (ASCII) وDWG من R13 إلى 2018 حتى 100 MB: بلوكات، منحنيات، تظليل، أبعاد، نصوص ونقاط. التحويل على جهازك فقط.")}
              </p>
            </>
          )}
          {picked && (
            <p role="status" className="num mt-3 rounded-xl bg-[var(--success)]/12 px-3 py-2 font-bold text-[var(--success)]">
              {tk("تم اختيار الملف: {name} · {size} MB", { name: picked.name, size: picked.sizeMb })}
            </p>
          )}
          {fileName && !converting && <p className="num mt-2 font-bold text-[var(--accent-ink)]">{fileName}</p>}
        </label>
        {busy && (
          <GhostButton onClick={cancelWork}>
            <XIcon /> {t("إلغاء")}
          </GhostButton>
        )}
        {/* accept keeps .dwg/.dxf first plus a wildcard fallback; iOS
            Files can still grey out unknown extensions, so the
            any-file input below is the escape hatch. */}
        <input
          ref={fileRef}
          id="topox-cad-file"
          type="file"
          accept=".dwg,.dxf,*/*"
          aria-label={t("اختر ملف DXF أو DWG")}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            onPick(file);
          }}
        />

        <input ref={dwgInputRef} type="file" accept=".dwg,*/*" className="sr-only"
          aria-label={t3(L("استيراد DWG", "Importer DWG", "Import DWG"))}
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; onPick(file); }} />
        <input ref={dxfInputRef} type="file" accept=".dxf,*/*" className="sr-only"
          aria-label={t3(L("استيراد DXF", "Importer DXF", "Import DXF"))}
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; onPick(file); }} />
        <input ref={pdfInputRef} type="file" accept=".pdf,application/pdf,*/*" className="sr-only"
          aria-label={t3(L("استيراد PDF", "Importer PDF", "Import PDF"))}
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; onPick(file); }} />
        <input ref={imageInputRef} type="file" accept="image/*" className="sr-only"
          aria-label={t3(L("اختر صورة للتعليق", "Choisir une image", "Choose annotation image"))}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            const at = pendingImageAtRef.current;
            if (!file || !at) return;
            if (file.size > 2 * 1024 * 1024) {
              setToolMsg(t3(L("الصورة كبيرة جداً", "Image trop grande", "Image too large")));
              return;
            }
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = String(reader.result ?? "");
              if (dataUrl.length > 1_400_000) {
                setToolMsg(t3(L("الصورة كبيرة جداً", "Image trop grande", "Image too large")));
                return;
              }
              commitShapes([...shapes, {
                id: `${Date.now()}-image`, kind: "image", points: [at], image: dataUrl,
                color: markupColor, layer: currentLayer, annotation: true,
              }]);
            };
            reader.readAsDataURL(file);
          }} />
        {busy && (
          <div role="alertdialog" aria-label={t3(L("جارٍ فتح الملف", "Ouverture du fichier", "Opening file"))}
            className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-[#050807]/95 px-6 text-center text-white" style={{ backgroundImage: "linear-gradient(to right, rgba(245,196,0,0.07) 1px, transparent 1px),linear-gradient(to bottom, rgba(245,196,0,0.07) 1px, transparent 1px)", backgroundSize: "28px 28px" }}>
            <LoaderCircle size={48} aria-hidden className="animate-spin text-[var(--accent)]" />
            <p className="num mt-4 max-w-full truncate text-lg font-black">
              {converting?.name ?? parsingInfo?.name ?? fileName}
            </p>
            {parsePct !== null ? (
              <>
                <p className="num mt-1 text-3xl font-black text-[var(--accent)]" role="status">
                  {`${parsePct}%`}
                </p>
                <div className="mt-3 h-2.5 w-full max-w-xs overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                    style={{ width: `${parsePct}%` }} />
                </div>
              </>
            ) : (
              // Conversion / full parse expose no real % from the
              // engine binding: indeterminate bar + elapsed seconds,
              // never a fabricated percentage.
              <div className="mt-3 h-2.5 w-full max-w-xs overflow-hidden rounded-full bg-white/20" role="status">
                <div className="progress-slide h-full w-1/3 rounded-full bg-[var(--accent)]" aria-hidden />
              </div>
            )}
            <p className="num mt-2 text-sm text-white/70">{tk("الوقت المنقضي: {s} ث", { s: elapsedSec })}</p>
            <button type="button" onClick={cancelWork}
              className="mt-5 flex h-12 items-center gap-2 rounded-full bg-[#dc2626] px-6 font-black text-white active:scale-95">
              <XIcon size={19} aria-hidden /> {t("إلغاء")}
            </button>
          </div>
        )}

        {crashLoopFile && !drawing && (
          <p role="status" className="rounded-2xl bg-[var(--warning-bg)] px-4 py-3 text-sm font-semibold leading-relaxed text-[var(--warning)] ring-1 ring-[var(--accent)]/50">
            {t3(L(
              `توقّف فتح «${crashLoopFile.name}» في المرة السابقة (ذاكرة الهاتف)، لذا سيُفتح الآن بوضع آمن أخف: عناصر معروضة أقل، والملف الأصلي كما هو.`,
              `L'ouverture de « ${crashLoopFile.name} » s'est arrêtée la fois précédente (mémoire du téléphone) ; il s'ouvrira en mode sûr allégé : moins d'éléments affichés, fichier original intact.`,
              `Opening "${crashLoopFile.name}" stopped last time (phone memory), so it will now open in a lighter safe mode: fewer displayed elements, original file untouched.`,
            ))}
          </p>
        )}
        {recentNotice && (
          <p role="status" className={`rounded-xl bg-[var(--accent)]/15 px-3 py-2 font-bold text-[var(--accent-ink)] ${drawing ? "order-2 mx-4 mt-4 shrink-0" : ""}`}>
            {recentNotice}
          </p>
        )}
        {!drawing && !busy && (
          <section aria-label={t3(L("مساحة عمل CAD فارغة", "Espace CAD vide", "Empty CAD workspace"))}
            className="pointer-events-none flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center text-white">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/5 ring-1 ring-[var(--accent)]/50">
              <Crosshair size={32} aria-hidden className="text-[var(--accent)]" />
            </span>
            <h2 className="mt-3 text-xl font-black">
              {t3(L("مساحة عمل CAD جاهزة", "Espace de travail CAD prêt", "CAD workspace ready"))}
            </h2>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-white/65">
              {t3(L(
                "اضغط زر + لاستيراد DWG أو DXF أو PDF.",
                "Touchez + pour importer DWG, DXF ou PDF.",
                "Tap + to import a DWG, DXF or PDF.",
              ))}
            </p>
            <p className="num mt-3 flex gap-1.5 text-xs font-black" aria-hidden>
              {["DWG", "DXF", "PDF"].map((ext) => (
                <span key={ext} className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">{ext}</span>
              ))}
            </p>
            <p className="num mt-3 text-[11px] font-bold text-white/40" aria-hidden>X → · Y ↑ · N ↑</p>
          </section>
        )}
        {recent.length > 0 && (
          <Card className={`!p-4 ${!drawing || (drawing && !showDetails) ? "hidden" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-bold">
                <History size={20} aria-hidden /> {t("ملفات حديثة")}
              </h2>
              <button
                type="button"
                onClick={clearRecent}
                aria-label={t("مسح قائمة الملفات الحديثة")}
                className="flex items-center gap-1 rounded-full px-3 py-2 text-sm font-bold text-[var(--dim)] ring-1 ring-[var(--border)] active:scale-95"
              >
                <Trash2 size={16} aria-hidden /> {t("مسح القائمة")}
              </button>
            </div>
            <ul className="mt-1 divide-y divide-[var(--border)]">
              {recent.map((entry) => {
                const item = recentLibraryItem(entry);
                return (
                  <li key={`${entry.name}-${entry.at}`} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="num block truncate font-bold">{entry.name}</span>
                      <span className="flex items-center gap-1 text-xs text-[var(--dim)]">
                        <Clock size={13} aria-hidden />
                        <span className="num">{formatMb(entry.size)} MB · {formatDateTime(lang, entry.at)}</span>
                        {entry.blobKey
                          ? <span className="font-semibold text-[var(--success)]">· {t3(L("محفوظ على الجهاز", "Conservé sur l'appareil", "Kept on device"))}</span>
                          : item
                            ? <span className="font-semibold text-[var(--success)]">· {t("محفوظ في المكتبة")}</span>
                            : <span>· {t("غير محفوظ في المكتبة")}</span>}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void reopenRecent(entry)}
                      aria-label={`${t("إعادة فتح")} ${entry.name}`}
                      className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
                    >
                      {t("فتح")}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t3(L(
                "الملف المحفوظ على الجهاز أو في المكتبة يُفتح مباشرة عند الضغط عليه.",
                "Un fichier conservé sur l'appareil ou dans la bibliothèque s'ouvre directement au toucher.",
                "A file kept on the device or in the library opens directly when tapped.",
              ))}
            </p>
          </Card>
        )}


        <div ref={errorRef} className={drawing ? "order-2 mx-4 mt-4 shrink-0" : undefined}>
          <ErrorText>{error}</ErrorText>
        </div>
        {!drawing && !converting && !converted && exportCard}

        {converted && !converting && (
          <Card className={`!p-4 ${drawing && !showDetails ? "hidden" : ""} ${drawing ? "order-2 mx-4 mt-4 shrink-0" : ""}`}>
            <p className="flex flex-wrap items-center gap-2 font-bold">
              <span className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1 text-sm text-[var(--on-accent)]">
                <ArrowRightLeft size={15} aria-hidden /> {t("حُوّل من DWG")}
              </span>
              <span className="num">{converted.dwgName}</span>
              <span className="text-sm font-semibold text-[var(--dim)]">
                DWG <span className="num">{converted.versionLabel}</span> ← DXF
              </span>
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("حُوّل الملف على جهازك وفُتح مباشرة في القارئ. نزّل نسخة DXF أو احفظ الملف نفسه في المكتبة.")}{" "}
              {tk("حُوّل عبر {via}.", {
                via: converted.via === "worker" ? t("خيط منفصل") : t("الخيط الرئيسي"),
              })}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <PrimaryButton
                onClick={() => void downloadConverted()}
              >
                <Download size={19} aria-hidden /> {t("تنزيل DXF")}
              </PrimaryButton>
              <GhostButton
                onClick={() => { if (!saveToLibrary.isPending && !savedToLibrary) saveToLibrary.mutate(); }}
              >
                {savedToLibrary ? <Check size={18} aria-hidden /> : <Save size={18} aria-hidden />}
                {savedToLibrary ? t("حُفظ في المكتبة") : t("حفظ في المكتبة")}
              </GhostButton>
            </div>
          </Card>
        )}

        {drawing && (
          <Card className={`!p-4 ${drawing && !showDetails ? "hidden" : ""} ${drawing ? "order-2 mx-4 mt-4 shrink-0" : ""}`}>
            <p className="flex items-start gap-2 font-bold">
              <AlertTriangle size={22} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
              <span>{t("تشخيص عرض الملف")}</span>
            </p>
            <div className="mt-2 space-y-1 text-sm">
              <ResultRow label={t("عناصر الملف")} value={String(drawing.totalEntities)} />
              <ResultRow label={t("عناصر معروضة")} value={`${visibleCount} / ${drawing.entities.length}`} />
              <ResultRow label={t("الطبقات")} value={String(drawing.layers.length)} />
              <ResultRow label={t("عناصر داخل العرض الحالي")} value={String(viewportCount)} />
              {drawStats && (
                <ResultRow
                  label={t("عناصر رُسمت فعلاً / بكسلات مرسومة")}
                  value={`${drawStats.drawn} / ${drawStats.paintedPixels ?? "—"}`}
                />
              )}
              <ResultRow
                label={t("العناصر حسب النوع")}
                value={Object.entries(entityKindCounts(drawing.entities))
                  .map(([k, v]) => `${k}=${v}`).join(" · ")}
              />
              {drawing.bounds && (
                <ResultRow
                  label={t("حدود المخطط")}
                  value={`E ${fmt(drawing.bounds.minE, dec)}…${fmt(drawing.bounds.maxE, dec)} · N ${fmt(drawing.bounds.minN, dec)}…${fmt(drawing.bounds.maxN, dec)}`}
                />
              )}
            </div>
            {recovered && (
              <p className="mt-2 text-sm font-semibold text-[var(--accent-ink)]">
                {t("كانت المعاينة فارغة فطُبّق استرجاع تلقائي: إظهار كل الطبقات وملاءمة الملف كله وخطوط أسمك.")}
              </p>
            )}
            {visibleCount === 0 && (
              <p className="mt-2 text-sm font-semibold text-[var(--danger)]">
                {t("لا عناصر ظاهرة الآن: كل الطبقات مخفية أو العناصر خارج العرض. جرّب إظهار كل الطبقات وملاءمة العرض.")}
              </p>
            )}
            {drawing.paperSpaceOnly && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {t("هذا الملف يحتوي على فضاء الورق فقط (إطار وجدول)، دون عناصر في فضاء النموذج. المعروض هو فضاء الورق نفسه.")}
              </p>
            )}
            {!drawing.paperSpaceOnly && drawing.paperSpaceEntities > 0 && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {tk("وُجدت {n} عنصراً في فضاء الورق (إطار/جدول) فلم تُعرض مع المخطط حتى لا تُفسد ملاءمة العرض.", { n: drawing.paperSpaceEntities })}
              </p>
            )}
            {drawing.hugeMode && (
              <p className="mt-2 text-sm font-semibold text-[var(--accent-ink)]">
                {tk("ملف ضخم: فُتح بوضع خفيف على الذاكرة في خيط منفصل — عُرضت عيّنة من العناصر ({shown} من {total})، لكن النقاط ({points}) والطبقات والحدود مستخرجة من الملف كله.", {
                  shown: drawing.entities.length,
                  total: drawing.totalEntities,
                  points: drawing.totalPoints ?? drawing.collectedPoints.length,
                })}
              </p>
            )}
            {fitInfo?.outliersTrimmed && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                {t("وُجدت عناصر بعيدة جداً عن المخطط، فتم تجاهلها عند ملاءمة العرض حتى يظهر المخطط بوضوح.")}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <PrimaryButton onClick={() => setHidden(new Set())}>
                <Eye size={19} aria-hidden /> {t("إظهار كل الطبقات")}
              </PrimaryButton>
              <GhostButton onClick={() => setView(fitView(drawing, aspectRef.current))}>
                <Maximize2 size={19} aria-hidden /> {t("ملاءمة العرض")}
              </GhostButton>
              <GhostButton onClick={() => { setHidden(new Set()); setView(fitAllView(drawing, aspectRef.current)); setStrokeBoost(3); }}>
                <Focus size={19} aria-hidden /> {t("ملاءمة الملف كله وخطوط أسمك")}
              </GhostButton>
            </div>
          </Card>
        )}

        {drawing && (
          <>
            {bubble && (
              <div className="order-1 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <PictureInPicture2 size={40} aria-hidden className="text-[var(--accent-ink)]" />
                <p className="num font-black">{fileName}</p>
                <p className="max-w-sm text-sm text-[var(--dim)]">
                  {t3(L(
                    "المخطط مصغّر إلى فقاعة داخل TOPOX. اسحب الفقاعة وانقرها لإعادة فتح المخطط كاملاً.",
                    "Plan réduit en bulle dans TOPOX. Glissez la bulle et touchez-la pour rouvrir le plan.",
                    "Drawing minimized to a bubble inside TOPOX. Drag the bubble and tap it to reopen the full drawing.",
                  ))}
                </p>
                <button type="button" onClick={() => setBubble(null)}
                  className="flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 font-black text-[var(--on-accent)] active:scale-95">
                  <Maximize2 size={18} aria-hidden />
                  {t3(L("إعادة فتح المخطط", "Rouvrir le plan", "Reopen drawing"))}
                </button>
              </div>
            )}
            <Card className={`relative order-1 !p-0 overflow-hidden bg-black !rounded-none !shadow-none !ring-0 ${bubble ? "hidden" : stageFullscreen ? "fixed inset-0 z-50" : showDetails ? "h-dvh shrink-0" : "min-h-0 flex-1"}`}>
              {/* FastView-style top bar, overlaying the full-screen canvas */}
              <div
                className="absolute inset-x-0 top-0 z-30 flex items-center gap-1 bg-[#111] text-white"
                style={{
                  paddingTop: "calc(env(safe-area-inset-top) + 6px)",
                  paddingBottom: 6,
                  paddingLeft: "calc(env(safe-area-inset-left) + 6px)",
                  paddingRight: "calc(env(safe-area-inset-right) + 6px)",
                }}
              >
                <button type="button" aria-label={t3(L("إغلاق الملف", "Fermer le fichier", "Close file"))}
                  onClick={() => { setDrawing(null); setStageFullscreen(false); setBubble(null); escCad(); }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                  <XIcon size={19} aria-hidden />
                </button>
                <span className="num min-w-0 flex-1 truncate text-sm font-bold">{fileName}</span>
                <button type="button" aria-label={t3(L("حفظ", "Enregistrer", "Save"))}
                  onClick={() => { saveMarkup(fileName, shapes); saveEntityMoves(fileName, entityMoves); saveEntityOverrides(fileName, entityOverrides); saveAnnotations(fileName, { notes: pins, measurements: pinnedMeasurements, pdfPins }); setToolMsg(t3(L("حُفظت التعليقات والرسم والعناصر المنقولة على الجهاز", "Annotations et entités déplacées enregistrées", "Markup, notes and moved entities saved on device"))); }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                  <Save size={18} aria-hidden />
                </button>
                <button type="button" aria-label={t3(L("بحث عن نص", "Rechercher du texte", "Find text"))} aria-pressed={findOpen}
                  onClick={() => { setFindOpen((v) => !v); setPanel("layer"); }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                  <Search size={18} aria-hidden />
                </button>
                <button type="button" aria-label={t3(L("المزيد", "Plus", "More"))} aria-expanded={overflowOpen}
                  onClick={() => setOverflowOpen((v) => !v)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                  <MoreVertical size={19} aria-hidden />
                </button>
                {overflowOpen && (
                  <div role="menu" className="absolute end-2 z-40 w-64 rounded-2xl bg-[#1c1c1c] p-2 shadow-2xl ring-1 ring-white/15"
                    style={{ top: "calc(env(safe-area-inset-top) + 56px)" }}
                    onPointerDown={(e) => e.stopPropagation()}>
                    {([
                      { label: L("تصغير المخطط إلى فقاعة", "Réduire le plan en bulle", "Minimize drawing to bubble"), fn: () => { void minimizeToBubble(); } },
                      { label: L("وضع العرض: أسود/أبيض", "Mode d'affichage noir/blanc", "View Mode: black/white"), fn: () => setDarkCanvas((v) => !v) },
                      { label: L("الشبكة", "Grille", "Grid"), fn: () => setShowGrid((v) => !v) },
                      { label: L("معلومات الملف", "Informations du fichier", "File Information"), fn: () => setShowDetails(true) },
                      { label: L("تصدير DXF المعدّل", "Exporter le DXF modifié", "Export edited DXF"), fn: exportEditedDxf },
                      { label: L("تصدير PNG", "Exporter PNG", "Export PNG"), fn: exportViewPng },
                      { label: L("تصدير PDF", "Exporter PDF", "Export PDF"), fn: exportViewPdf },
                      { label: L("إخفاء التعليقات", "Masquer les annotations", "Hide annotations"), fn: () => setHideAnnotations((v) => !v) },
                      { label: L("إخفاء نتائج القياس", "Masquer les mesures", "Hide measured result"), fn: () => setHideMeasure((v) => !v) },
                      { label: L("إعادة توليد", "Régénérer", "Regen"), fn: () => setView(fitView(drawing, aspectRef.current)) },
                      { label: L("تفاصيل وملاءمة الشاشة", "Détails / plein écran", "Details / fullscreen"), fn: () => { setShowDetails((v) => !v); } },
                      { label: L("ملء الشاشة", "Plein écran", "Fullscreen"), fn: () => setStageFullscreen((v) => !v) },
                      { label: L("مساعدة", "Aide", "Help"), fn: () => setToolMsg(t3(L("قرص للتكبير، سحب الفراغ لتحريك العرض، واسحب أي خط أو نص أو عنصر لنقله. اختر تبويباً أسفل ثم أداة.", "Pincez pour zoomer, glissez le vide pour la vue, glissez une ligne/un texte/une entité pour la déplacer.", "Pinch to zoom, drag empty space to pan, drag any line/text/entity to move it. Pick a bottom tab then a tool."))) },
                    ] as const).map(({ label, fn }) => (
                      <button key={label[2]} type="button" role="menuitem"
                        onClick={() => { fn(); setOverflowOpen(false); }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-bold text-white active:bg-white/10">
                        {t3(label)}
                      </button>
                    ))}
                    <p className="num px-3 py-1.5 text-xs text-white/60">
                      {fileName} · {drawing.totalEntities} · {drawing.layers.length} {t("الطبقات")}
                      {unitsLabel ? ` · ${unitsLabel}` : ""}
                    </p>
                  </div>
                )}
              </div>
              {toolMsg && (
                <p role="status" className="absolute inset-x-0 z-30 bg-[#0B5D3B]/95 px-3 py-1.5 text-center text-sm font-bold text-white"
                  style={{ top: "calc(env(safe-area-inset-top) + 52px)" }}>{toolMsg}</p>
              )}
              {/* Mini-CAD stage: full-bleed grid canvas, right toolbar,
                  floating tool panels, zoom + scale bar overlays. */}
              <div
                ref={previewRef}
                className="absolute inset-0 touch-none overflow-hidden"
                style={{
                  touchAction: "none",
                  overscrollBehavior: "none",
                  WebkitTouchCallout: "none",
                  userSelect: "none",
                  background: darkCanvas ? "#050807" : "#fdfefe",
                  backgroundImage: showGrid
                    ? "linear-gradient(to right, rgba(245,196,0,0.08) 1px, transparent 1px),"
                      + "linear-gradient(to bottom, rgba(245,196,0,0.08) 1px, transparent 1px),"
                      + "linear-gradient(to right, rgba(22,163,74,0.18) 1px, transparent 1px),"
                      + "linear-gradient(to bottom, rgba(22,163,74,0.18) 1px, transparent 1px)"
                    : "none",
                  backgroundSize: "28px 28px, 28px 28px, 140px 140px, 140px 140px",
                }}
                  onPointerDown={(e) => {
                    // Capture on the stage itself, never e.target:
                    // the target may be an overlay that unmounts
                    // mid-gesture (loupe/readout), which drops
                    // capture and kills the pinch on iOS.
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
                    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    const pts = [...pointersRef.current.values()];
                    if (pts.length === 2) {
                      gestureRef.current = {
                        startView: viewRef.current,
                        startX: e.clientX, startY: e.clientY,
                        pinchDist: Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y),
                        startMidX: (pts[0]!.x + pts[1]!.x) / 2,
                        startMidY: (pts[0]!.y + pts[1]!.y) / 2,
                        pinched: true,
                      };
                      dragShapeRef.current = null;
                      // Pinch cancels an entity drag (overlay only,
                      // nothing committed) and zooms as usual.
                      dragEntityRef.current = null;
                      setEntityDrag(null);
                      tapEntityRef.current = null;
                      setPicking(null);
                      hideCoordinateCursor();
                    } else if (pts.length === 1) {
                      scheduleCoordinateCursor(
                        e.clientX, e.clientY, e.pointerType, coordCursorActive,
                      );
                      gestureRef.current = {
                        startView: viewRef.current,
                        startX: e.clientX, startY: e.clientY,
                        pinchDist: 0, startMidX: e.clientX, startMidY: e.clientY,
                        pinched: false,
                      };
                      if (coordCursorActive) {
                        // Coordinate Cursor owns the single finger:
                        // drag aims the offset crosshair, release
                        // reads the point. Pinch still zooms/pans.
                      } else if (drawKind === "sketch" || drawKind === "smartpen") {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pt = toPlan(e.clientX, e.clientY, rect);
                        sketchingRef.current = true;
                        setDraftPts([{ e: pt.e, n: pt.n }]);
                      } else if (measureMode !== "none" || drawKind || surveyTool || insertKind) {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPicking(toPlan(e.clientX, e.clientY, rect));
                      } else if (navMode !== "select") {
                        // Pan / Zoom navigation modes: never grab an
                        // entity or shape; the gesture moves the view
                        // (pan) or zooms on tap (zoom, on pointer-up).
                      } else {
                        // No draw/measure tool: a tap on a markup
                        // shape drags it; a tap on a SOURCE entity
                        // (line/text/circle…) selects and drags it
                        // (pan locked); empty space pans. In explicit
                        // move-entity mode the source entity wins.
                        const rect = e.currentTarget.getBoundingClientRect();
                        const v = viewRef.current;
                        const pt = {
                          e: v.cx + ((e.clientX - rect.left) / rect.width - 0.5) * v.w,
                          n: v.cy - ((e.clientY - rect.top) / rect.height - 0.5) * (v.w / (rect.width / rect.height)),
                        };
                        const tol = v.w * 0.045;
                        const hit = moveEntityMode ? null : hitShape(pt);
                        if (hit) {
                          setSelectedShapeId(hit.id);
                          setSelectionKind("shape");
                          dragShapeRef.current = { id: hit.id, startE: pt.e, startN: pt.n, orig: hit.points, before: shapes };
                        } else {
                          const entityHit = hitTestEntity(shownEntities, bboxes, pt, tol, effectiveHidden);
                          if (entityHit && (moveEntityMode || panel === "edit"
                            || selectedEntityIndex === entityHit.index)) {
                            const cur = entityMoves[entityMoveKey(space, entityHit.index)];
                            setSelectedEntityIndex(entityHit.index);
                            setSelectionKind("entity");
                            dragEntityRef.current = {
                              index: entityHit.index, startE: pt.e, startN: pt.n,
                              origDe: cur?.de ?? 0, origDn: cur?.dn ?? 0,
                              de: cur?.de ?? 0, dn: cur?.dn ?? 0,
                              before: { shapes, moves: entityMoves, overrides: entityOverrides },
                            };
                            setEntityDrag({ index: entityHit.index, de: 0, dn: 0 });
                          } else if (entityHit) {
                            tapEntityRef.current = { index: entityHit.index, x: e.clientX, y: e.clientY };
                          } else if (moveEntityMode) {
                            setSelectedEntityIndex(null);
                            if (selectionKind === "entity") setSelectionKind(null);
                          }
                        }
                      }
                    }
                  }}
                  onPointerMove={(e) => {
                    if (!pointersRef.current.has(e.pointerId)) {
                      // Mouse hover (no button): live crosshair +
                      // X/Y readout, coalesced to one rAF paint.
                      if (e.pointerType === "mouse") {
                        scheduleCoordinateCursor(
                          e.clientX, e.clientY, e.pointerType, false,
                        );
                      }
                      return;
                    }
                    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    const gesture = gestureRef.current;
                    if (!gesture) return;
                    const pts = [...pointersRef.current.values()];
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (pts.length === 1 && !gesture.pinched) {
                      scheduleCoordinateCursor(
                        e.clientX, e.clientY, e.pointerType, coordCursorActive,
                      );
                      // Aiming the cursor must not pan the drawing.
                      if (coordCursorActive) return;
                    }
                    if (pts.length === 2 && gesture.pinchDist > 0) {
                      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
                      if (dist <= 0) return;
                      const midX = (pts[0]!.x + pts[1]!.x) / 2;
                      const midY = (pts[0]!.y + pts[1]!.y) / 2;
                      // Anchor zoom on the pinch midpoint so the
                      // plan point under the fingers stays put.
                      const sv = gesture.startView;
                      const w = Math.min(sv.w * 50, Math.max(sv.w / 50, sv.w * (gesture.pinchDist / dist)));
                      const uppStart = sv.w / rect.width;
                      const uppNew = w / rect.width;
                      const anchorE = sv.cx + (gesture.startMidX - (rect.left + rect.width / 2)) * uppStart;
                      const anchorN = sv.cy - (gesture.startMidY - (rect.top + rect.height / 2)) * uppStart;
                      scheduleView({
                        w,
                        cx: anchorE - (midX - (rect.left + rect.width / 2)) * uppNew,
                        cy: anchorN + (midY - (rect.top + rect.height / 2)) * uppNew,
                      });
                      return;
                    }
                    if (pts.length !== 1 || gesture.pinched) return;
                    if (dragEntityRef.current) {
                      // Pan is locked while dragging an entity; only
                      // the overlay offset moves until pointer-up.
                      const v = viewRef.current;
                      const pt = {
                        e: v.cx + ((e.clientX - rect.left) / rect.width - 0.5) * v.w,
                        n: v.cy - ((e.clientY - rect.top) / rect.height - 0.5) * (v.w / (rect.width / rect.height)),
                      };
                      const d = dragEntityRef.current;
                      d.de = d.origDe + pt.e - d.startE;
                      d.dn = d.origDn + pt.n - d.startN;
                      scheduleEntityDrag({ index: d.index, de: pt.e - d.startE, dn: pt.n - d.startN });
                      return;
                    }
                    if (dragShapeRef.current) {
                      const v = viewRef.current;
                      const pt = {
                        e: v.cx + ((e.clientX - rect.left) / rect.width - 0.5) * v.w,
                        n: v.cy - ((e.clientY - rect.top) / rect.height - 0.5) * (v.w / (rect.width / rect.height)),
                      };
                      const d = dragShapeRef.current;
                      const de = pt.e - d.startE;
                      const dn = pt.n - d.startN;
                      scheduleShapeDrag((prev) => prev.map((sh) => sh.id === d.id
                        ? { ...sh, points: d.orig.map((q) => ({ e: q.e + de, n: q.n + dn })) }
                        : sh));
                      return;
                    }
                    if ((drawKind === "sketch" || drawKind === "smartpen") && sketchingRef.current) {
                      const pt = toPlan(e.clientX, e.clientY, rect);
                      setDraftPts((prev) => {
                        const last = prev[prev.length - 1];
                        if (last && Math.hypot(last.e - pt.e, last.n - pt.n) < viewRef.current.w / 220) return prev;
                        return [...prev.slice(-600), { e: pt.e, n: pt.n }];
                      });
                      return;
                    }
                    if (measureMode !== "none" || drawKind || surveyTool || insertKind) {
                      schedulePicking(toPlan(e.clientX, e.clientY, rect));
                      return;
                    }
                    const unitsPerPx = gesture.startView.w / rect.width;
                    scheduleView({
                      ...gesture.startView,
                      cx: gesture.startView.cx - (e.clientX - gesture.startX) * unitsPerPx,
                      cy: gesture.startView.cy + (e.clientY - gesture.startY) * unitsPerPx,
                    });
                  }}
                  onPointerUp={(e) => {
                    if (dragEntityRef.current && pointersRef.current.size === 1) {
                      const d = dragEntityRef.current;
                      dragEntityRef.current = null;
                      cancelScheduledEntityDrag(); setEntityDrag(null);
                      const movedBy = Math.hypot(d.de - d.origDe, d.dn - d.origDn);
                      if (movedBy > viewRef.current.w * 0.002) {
                        const raw = rawShownEntities[d.index];
                        if (raw) {
                          const key = entityMoveKey(space, d.index);
                          const next = { ...entityMoves };
                          if (d.de === 0 && d.dn === 0) delete next[key];
                          else next[key] = { de: d.de, dn: d.dn, fp: entityFingerprint(raw) };
                          setUndoStack((prev) => [...prev.slice(-49), d.before]);
                          setRedoStack([]);
                          setEntityMoves(next);
                          setToolMsg(t3(L("نُقل العنصر وحُفظ على الجهاز — الملف الأصلي لم يتغير", "Entité déplacée et enregistrée — fichier d'origine inchangé", "Entity moved and saved on device — original file unchanged")));
                        }
                      }
                    }
                    if (dragShapeRef.current && pointersRef.current.size === 1) {
                      setUndoStack((prev) => [...prev.slice(-49), { shapes: dragShapeRef.current!.before, moves: entityMoves, overrides: entityOverrides }]);
                      setRedoStack([]);
                      dragShapeRef.current = null;
                    }
                    if (tapEntityRef.current && pointersRef.current.size === 1
                      && Math.hypot(e.clientX - tapEntityRef.current.x, e.clientY - tapEntityRef.current.y) < 10) {
                      setSelectedEntityIndex(tapEntityRef.current.index);
                      setSelectionKind("entity");
                      setToolMsg(t3(L("حُدّد العنصر — اسحبه الآن لنقله", "Entité sélectionnée — glissez-la pour la déplacer", "Entity selected — drag it now to move it")));
                    }
                    tapEntityRef.current = null;
                    const gesture = gestureRef.current;
                    const wasSingle = pointersRef.current.size === 1;
                    pointersRef.current.delete(e.pointerId);
                    if (pointersRef.current.size === 1) {
                      // Pinch -> one finger left: rebase so the
                      // remaining finger pans from here, no jump
                      // and no accidental tap placement.
                      const rest = [...pointersRef.current.values()][0]!;
                      gestureRef.current = {
                        startView: viewRef.current,
                        startX: rest.x, startY: rest.y,
                        pinchDist: 0, startMidX: rest.x, startMidY: rest.y,
                        pinched: true,
                      };
                    } else if (pointersRef.current.size === 0) {
                      gestureRef.current = null;
                      cancelScheduledPicking(); setPicking(null);
                    }
                    if (sketchingRef.current && (drawKind === "sketch" || drawKind === "smartpen")) {
                      sketchingRef.current = false;
                      if (draftPts.length >= 2) {
                        const pts = drawKind === "smartpen"
                          ? draftPts.filter((_, i) => i % 2 === 0 || i === draftPts.length - 1)
                          : draftPts;
                        finishShape(drawKind, pts);
                      } else setDraftPts([]);
                    } else if (coordCursorActive && wasSingle && gesture && !gesture.pinched) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const reading = computeCoordinateCursor(
                        e.clientX, e.clientY, e.pointerType, true, rect,
                      );
                      cursorReadingRef.current = reading;
                      paintCoordinateCursor(reading, rect);
                      setReadCopied(false);
                      setReadPoint({
                        x: reading.x, y: reading.y, snapKind: reading.snapKind,
                      });
                    } else if (navMode === "zoom" && measureMode === "none" && !drawKind
                      && !surveyTool && !insertKind && wasSingle && gesture && !gesture.pinched
                      && Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY) < 12) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pt = toPlan(e.clientX, e.clientY, rect);
                      scheduleView({ cx: pt.e, cy: pt.n, w: viewRef.current.w / 1.6 });
                    } else if ((measureMode !== "none" || drawKind || surveyTool || insertKind) && wasSingle
                      && gesture && !gesture.pinched) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pt = toPlan(e.clientX, e.clientY, rect);
                      if (insertKind) {
                        placeInsert(insertKind, { e: pt.e, n: pt.n });
                      } else if (surveyTool) {
                        addSurveyPoint(pt);
                      } else if (drawKind) {
                        addDrawPoint({ e: pt.e, n: pt.n });
                      } else if (measureMode === "note") {
                        setPendingPin({ e: pt.e, n: pt.n });
                        setNotesMsg("");
                      } else {
                        addMeasurePoint(pt);
                      }
                    }
                  }}
                  onPointerCancel={(e) => {
                    dragEntityRef.current = null;
                    cancelScheduledEntityDrag(); setEntityDrag(null);
                    tapEntityRef.current = null;
                    pointersRef.current.delete(e.pointerId);
                    if (pointersRef.current.size === 0) {
                      gestureRef.current = null;
                      cancelScheduledPicking(); setPicking(null);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === "mouse") hideCoordinateCursor();
                  }}
                  onContextMenu={(e) => e.preventDefault()}
              >
                <DxfCanvas
                  entities={shownEntities}
                  bboxes={bboxes}
                  view={view}
                  aspect={aspect}
                  hidden={effectiveHidden}
                  layerColor={layerColor}
                  layerLinetype={layerLinetype}
                  prefs={prefs}
                  strokeBoost={strokeBoost}
                  dark={darkCanvas}
                  excludeIndex={entityDrag?.index ?? null}
                  ariaLabel={t("معاينة المخطط")}
                  className="absolute inset-0 h-full w-full"
                  onDrawn={stableHandleDrawn}
                  // Painted-pixel readback on the first draw after a
                  // load (and the recovery redraw) only — never on
                  // pan/zoom. The magnifier canvas never diagnoses.
                  diagnosePainted={pendingBlankCheckRef.current}
                />
                <svg
                  viewBox={`${view.cx - view.w / 2} ${-view.cy - view.w / aspect / 2} ${view.w} ${view.w / aspect}`}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden
                >
                  {/* Origin axes (E →, N ↑) when in view */}
                  <line x1={0} y1={-view.cy - view.w / aspect / 2} x2={0} y2={-view.cy + view.w / aspect / 2}
                    stroke="#0B5D3B" strokeWidth={view.w / 500} strokeDasharray={`${view.w / 60} ${view.w / 90}`} opacity={0.55} />
                  <line x1={view.cx - view.w / 2} y1={0} x2={view.cx + view.w / 2} y2={0}
                    stroke="#0B5D3B" strokeWidth={view.w / 500} strokeDasharray={`${view.w / 60} ${view.w / 90}`} opacity={0.55} />
                  {view.cx - view.w / 2 < 0 && 0 < view.cx + view.w / 2 && (
                    <text x={view.w / 90} y={-view.cy - view.w / aspect / 2 + view.w / 24}
                      fontSize={view.w / 34} fontWeight={800} fill="#F5C400" opacity={0.8}>Y</text>
                  )}
                  {view.cy - view.w / aspect / 2 < 0 && 0 < view.cy + view.w / aspect / 2 && (
                    <text x={view.cx + view.w / 2 - view.w / 24} y={-view.w / 90}
                      fontSize={view.w / 34} fontWeight={800} fill="#F5C400" opacity={0.8}>X</text>
                  )}
                  {/* Selected source entity (drag overlay while moving) */}
                  {selectedEntity && selectionKind === "entity"
                    && entityOverlay(selectedEntity, entityDrag?.de ?? 0, entityDrag?.dn ?? 0)}
                  {/* Markup shapes drawn over the plan */}
                  {shapes.filter((sh) => !(hideAnnotations && sh.annotation)).map((sh) => {
                    const selected = selectedShape?.id === sh.id;
                    const stroke = selected ? "#ff7a00" : (sh.color ?? (darkCanvas ? "#F5C400" : "#0B5D3B"));
                    const sw = view.w / (selected ? 130 : 180);
                    if (isInsertKind(sh.kind) && sh.points[0]) {
                      const geo = insertGeometry(sh.kind, sh.points[0], insertSize(sh), sh.text);
                      return (
                        <g key={sh.id}>
                          {geo.polylines.map((line, i) => line.closed
                            ? <polygon key={i} points={line.pts.map((p) => `${p.e},${-p.n}`).join(" ")}
                                fill={line.filled ? stroke : "none"} stroke={stroke}
                                strokeWidth={sw} strokeLinejoin="round" />
                            : <polyline key={i} points={line.pts.map((p) => `${p.e},${-p.n}`).join(" ")}
                                fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />)}
                          {geo.circles.map((c, i) => (
                            <circle key={`c${i}`} cx={c.e} cy={-c.n} r={c.r}
                              fill="none" stroke={stroke} strokeWidth={sw} />
                          ))}
                          {geo.points.map((p, i) => (
                            <circle key={`p${i}`} cx={p.e} cy={-p.n} r={view.w / 110} fill={stroke} />
                          ))}
                          {geo.texts.map((tx, i) => (
                            <text key={`t${i}`} x={tx.e} y={-tx.n} fontSize={tx.height}
                              fontWeight={800} fill={stroke}
                              textAnchor={tx.halign === 1 ? "middle" : tx.halign === 2 ? "end" : "start"}
                              stroke={darkCanvas ? "#000000" : "#ffffff"}
                              strokeWidth={view.w / 600} paintOrder="stroke">{tx.text}</text>
                          ))}
                        </g>
                      );
                    }
                    if (sh.kind === "text" && sh.points[0]) {
                      return <text key={sh.id} x={sh.points[0].e} y={-sh.points[0].n}
                        fontSize={view.w / 28} fontWeight={800} fill={stroke}
                        stroke={darkCanvas ? "#000000" : "#ffffff"} strokeWidth={view.w / 500} paintOrder="stroke">{sh.text}</text>;
                    }
                    if (sh.kind === "dimension" && sh.points.length >= 2) {
                      const [a, b] = [sh.points[0]!, sh.points[1]!];
                      const tick = view.w / 45;
                      return (
                        <g key={sh.id}>
                          <line x1={a.e} y1={-a.n} x2={b.e} y2={-b.n} stroke={stroke} strokeWidth={sw} />
                          <line x1={a.e - tick / 2} y1={-a.n - tick / 2} x2={a.e + tick / 2} y2={-a.n + tick / 2} stroke={stroke} strokeWidth={sw} />
                          <line x1={b.e - tick / 2} y1={-b.n - tick / 2} x2={b.e + tick / 2} y2={-b.n + tick / 2} stroke={stroke} strokeWidth={sw} />
                          <text x={(a.e + b.e) / 2} y={-(a.n + b.n) / 2 - view.w / 60}
                            fontSize={view.w / 32} fontWeight={800} fill={stroke} textAnchor="middle"
                            stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke">{sh.text}</text>
                        </g>
                      );
                    }
                    if (sh.kind === "image" && sh.points[0] && sh.image) {
                      const w = view.w / 4;
                      return <image key={sh.id} href={sh.image} x={sh.points[0].e} y={-sh.points[0].n - w * 0.75}
                        width={w} height={w * 0.75} preserveAspectRatio="xMidYMid slice" opacity={0.95} />;
                    }
                    if (sh.kind === "recording" && sh.points[0]) {
                      return (
                        <g key={sh.id}>
                          <circle cx={sh.points[0].e} cy={-sh.points[0].n} r={view.w / 45}
                            fill="#dc2626" stroke="#ffffff" strokeWidth={sw} />
                          <text x={sh.points[0].e + view.w / 38} y={-sh.points[0].n + view.w / 110}
                            fontSize={view.w / 34} fontWeight={800} fill={stroke}
                            stroke={darkCanvas ? "#000" : "#fff"} strokeWidth={view.w / 500} paintOrder="stroke">
                            🎙 {sh.text ?? ""}
                          </text>
                        </g>
                      );
                    }
                    if (sh.kind === "ellipse" && sh.points.length >= 2) {
                      const [a, b] = [sh.points[0]!, sh.points[1]!];
                      return <ellipse key={sh.id} cx={(a.e + b.e) / 2} cy={-(a.n + b.n) / 2}
                        rx={Math.abs(b.e - a.e) / 2} ry={Math.abs(b.n - a.n) / 2}
                        fill="#F5C40022" stroke={stroke} strokeWidth={sw} />;
                    }
                    if ((sh.kind === "arrow" || sh.kind === "leader" || sh.kind === "multileader") && sh.points.length >= 2) {
                      const a = sh.points[0]!, b = sh.points[sh.points.length - 1]!;
                      const ang = Math.atan2(-(b.n - a.n), b.e - a.e);
                      const hl = view.w / 28;
                      const h1 = { e: b.e - hl * Math.cos(ang - 0.42), n: b.n + hl * Math.sin(ang - 0.42) };
                      const h2 = { e: b.e - hl * Math.cos(ang + 0.42), n: b.n + hl * Math.sin(ang + 0.42) };
                      return (
                        <g key={sh.id}>
                          <polyline points={shapePath(sh)} fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
                          <polygon points={`${b.e},${-b.n} ${h1.e},${-h1.n} ${h2.e},${-h2.n}`} fill={stroke} />
                          {sh.text && <text x={a.e} y={-a.n - view.w / 60} fontSize={view.w / 32} fontWeight={800}
                            fill={stroke} stroke={darkCanvas ? "#000" : "#fff"} strokeWidth={view.w / 500} paintOrder="stroke">{sh.text}</text>}
                        </g>
                      );
                    }
                    if (sh.kind === "revcloud" && sh.points.length >= 2) {
                      const [a, b] = [sh.points[0]!, sh.points[1]!];
                      const minE = Math.min(a.e, b.e), maxE = Math.max(a.e, b.e);
                      const minN = Math.min(a.n, b.n), maxN = Math.max(a.n, b.n);
                      const bump = Math.max(view.w / 90, Math.min(maxE - minE, maxN - minN) / 6);
                      const arcs: string[] = [];
                      const edge = (x1: number, y1: number, x2: number, y2: number) => {
                        const len = Math.hypot(x2 - x1, y2 - y1);
                        const n = Math.max(1, Math.round(len / (bump * 2)));
                        for (let i = 1; i <= n; i++) {
                          const x = x1 + ((x2 - x1) * i) / n, y = y1 + ((y2 - y1) * i) / n;
                          arcs.push(`A ${bump} ${bump} 0 0 1 ${x} ${-y}`);
                        }
                      };
                      edge(minE, maxN, maxE, maxN); edge(maxE, maxN, maxE, minN);
                      edge(maxE, minN, minE, minN); edge(minE, minN, minE, maxE * 0 + maxN);
                      return <path key={sh.id} d={`M ${minE} ${-maxN} ${arcs.join(" ")} Z`}
                        fill="none" stroke={stroke} strokeWidth={sw} />;
                    }
                    if ((sh.kind === "dimLinear" || sh.kind === "dimRadius" || sh.kind === "dimDiameter" || sh.kind === "dimAngular" || sh.kind === "dimArc") && sh.points.length >= 2) {
                      const a = sh.points[0]!, b = sh.points[sh.points.length - 1]!;
                      return (
                        <g key={sh.id}>
                          <polyline points={shapePath(sh)} fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
                          <circle cx={a.e} cy={-a.n} r={view.w / 110} fill={stroke} />
                          <circle cx={b.e} cy={-b.n} r={view.w / 110} fill={stroke} />
                          {sh.text && <text x={(a.e + b.e) / 2} y={-(a.n + b.n) / 2 - view.w / 60}
                            fontSize={view.w / 32} fontWeight={800} fill={stroke} textAnchor="middle"
                            stroke={darkCanvas ? "#000" : "#fff"} strokeWidth={view.w / 500} paintOrder="stroke">{sh.text}</text>}
                        </g>
                      );
                    }
                    if (sh.kind === "point" && sh.points[0]) {
                      return <circle key={sh.id} cx={sh.points[0].e} cy={-sh.points[0].n} r={view.w / 70}
                        fill="#F5C400" stroke={stroke} strokeWidth={sw} />;
                    }
                    if (sh.kind === "circle" && sh.points.length >= 2) {
                      const [c, edge] = [sh.points[0]!, sh.points[1]!];
                      return <circle key={sh.id} cx={c.e} cy={-c.n}
                        r={Math.hypot(edge.e - c.e, edge.n - c.n)}
                        fill="#F5C40022" stroke={stroke} strokeWidth={sw} />;
                    }
                    const closed = sh.kind === "polygon" || sh.kind === "rect";
                    return closed
                      ? <polygon key={sh.id} points={shapePath(sh)} fill="#F5C4002b"
                          stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
                      : <polyline key={sh.id} points={shapePath(sh)} fill="none"
                          stroke={stroke} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />;
                  })}
                  {draftPts.length > 0 && (
                    <g>
                      <polyline points={draftPts.map((pt) => `${pt.e},${-pt.n}`).join(" ")}
                        fill="none" stroke="#b45309" strokeWidth={view.w / 150}
                        strokeDasharray={`${view.w / 70} ${view.w / 110}`} strokeLinejoin="round" />
                      {draftPts.map((pt, i) => (
                        <circle key={i} cx={pt.e} cy={-pt.n} r={view.w / 85}
                          fill="#F5C400" stroke="#ffffff" strokeWidth={view.w / 400} />
                      ))}
                    </g>
                  )}
                  {!hideMeasure && measurePts.length > 0 && (
                    <g>
                      {measureMode === "polygon" && measurePts.length >= 3 ? (
                        <polygon
                          points={measurePts.map((p) => `${p.e},${-p.n}`).join(" ")}
                          fill="#F5C40033" stroke="#0B5D3B" strokeWidth={view.w / 160}
                          strokeLinejoin="round"
                        />
                      ) : measurePts.length >= 2 ? (
                        <polyline
                          points={measurePts.map((p) => `${p.e},${-p.n}`).join(" ")}
                          fill="none" stroke="#0B5D3B" strokeWidth={view.w / 160}
                          strokeLinejoin="round" strokeDasharray={`${view.w / 70} ${view.w / 110}`}
                        />
                      ) : null}
                      {measurePts.map((p, i) => (
                        <g key={i}>
                          <circle
                            cx={p.e} cy={-p.n}
                            r={(view.w / 90) * (prefs.cursorSize === "S" ? 0.7 : prefs.cursorSize === "L" ? 1.6 : 1)}
                            fill={p.snapped ? "#16a34a" : "#F5C400"}
                            stroke="#ffffff" strokeWidth={view.w / 400}
                          />
                          <text
                            x={p.e + view.w / 60} y={-p.n - view.w / 60}
                            fontSize={view.w / 34} fontWeight={800} fill="#7C6200"
                          >
                            {i + 1}
                          </text>
                        </g>
                      ))}
                    </g>
                  )}
                  {!hideMeasure && pinnedMeasurements.map((pinned) => (
                    <g key={pinned.id}>
                      {pinned.mode === "polygon" && pinned.points.length >= 3 ? (
                        <polygon
                          points={pinned.points.map((pt) => `${pt.e},${-pt.n}`).join(" ")}
                          fill="#b4530922" stroke="#b45309" strokeWidth={view.w / 180}
                          strokeLinejoin="round"
                        />
                      ) : pinned.points.length >= 2 ? (
                        <polyline
                          points={pinned.points.map((pt) => `${pt.e},${-pt.n}`).join(" ")}
                          fill="none" stroke="#b45309" strokeWidth={view.w / 180}
                          strokeLinejoin="round"
                        />
                      ) : null}
                      {pinned.points.map((pt, i) => (
                        <circle key={i} cx={pt.e} cy={-pt.n} r={view.w / 95}
                          fill="#b45309" stroke="#ffffff" strokeWidth={view.w / 420} />
                      ))}
                      {pinned.points[0] && (
                        <text
                          x={pinned.points[0].e + view.w / 55}
                          y={-pinned.points[0].n - view.w / 55}
                          fontSize={view.w / 34} fontWeight={800} fill="#92400e"
                          stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke"
                        >
                          {pinned.label}
                        </text>
                      )}
                    </g>
                  ))}
                  {surveyTool && surveyPts.length > 0 && (() => {
                    const overlay = surveyOverlay(surveyResult, surveyPts);
                    const cyan = "#22d3ee";
                    return (
                      <g>
                        {surveyTool === "area" && surveyPts.length >= 3 ? (
                          <polygon points={surveyPts.map((p) => `${p.e},${-p.n}`).join(" ")}
                            fill="#22d3ee2b" stroke={cyan} strokeWidth={view.w / 160} strokeLinejoin="round" />
                        ) : surveyPts.length >= 2 && surveyTool !== "stakeout" && surveyTool !== "pointFrom" ? (
                          <polyline points={surveyPts.map((p) => `${p.e},${-p.n}`).join(" ")}
                            fill="none" stroke={cyan} strokeWidth={view.w / 160}
                            strokeDasharray={`${view.w / 70} ${view.w / 110}`} strokeLinejoin="round" />
                        ) : null}
                        {overlay.lines.map((line, i) => (
                          <polyline key={i} points={line.map((p) => `${p.e},${-p.n}`).join(" ")}
                            fill="none" stroke={cyan} strokeWidth={view.w / 190} strokeLinejoin="round" />
                        ))}
                        {surveyPts.map((p, i) => (
                          <g key={i}>
                            <circle cx={p.e} cy={-p.n} r={view.w / 85}
                              fill={p.snapped ? "#16a34a" : cyan}
                              stroke="#ffffff" strokeWidth={view.w / 400} />
                            <text x={p.e + view.w / 55} y={-p.n - view.w / 55}
                              fontSize={view.w / 32} fontWeight={800} fill={cyan}
                              stroke="#000000" strokeWidth={view.w / 600} paintOrder="stroke">
                              {surveyTool === "stakeout"
                                ? (i === 0 ? "S" : i === 1 ? "BS" : `T${i - 1}`)
                                : i + 1}
                            </text>
                          </g>
                        ))}
                        {overlay.point && (
                          <g>
                            <circle cx={overlay.point.e} cy={-overlay.point.n} r={view.w / 60}
                              fill="none" stroke="#ff7a00" strokeWidth={view.w / 200} />
                            <line x1={overlay.point.e - view.w / 38} y1={-overlay.point.n}
                              x2={overlay.point.e + view.w / 38} y2={-overlay.point.n}
                              stroke="#ff7a00" strokeWidth={view.w / 280} />
                            <line x1={overlay.point.e} y1={-overlay.point.n - view.w / 38}
                              x2={overlay.point.e} y2={-overlay.point.n + view.w / 38}
                              stroke="#ff7a00" strokeWidth={view.w / 280} />
                            <text x={overlay.point.e + view.w / 45} y={-overlay.point.n - view.w / 45}
                              fontSize={view.w / 34} fontWeight={800} fill="#ff7a00"
                              stroke="#000000" strokeWidth={view.w / 600} paintOrder="stroke">
                              {`E=${fmt(overlay.point.e, dec)} N=${fmt(overlay.point.n, dec)}`}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })()}
                  {picking && (
                    <g>
                      <circle cx={picking.e} cy={-picking.n} r={view.w / 55}
                        fill="none" stroke={picking.snapped ? "#16a34a" : "#b45309"}
                        strokeWidth={view.w / 260} />
                      <line x1={picking.e - view.w / 30} y1={-picking.n}
                        x2={picking.e + view.w / 30} y2={-picking.n}
                        stroke={picking.snapped ? "#16a34a" : "#b45309"} strokeWidth={view.w / 320} />
                      <line x1={picking.e} y1={-picking.n - view.w / 30}
                        x2={picking.e} y2={-picking.n + view.w / 30}
                        stroke={picking.snapped ? "#16a34a" : "#b45309"} strokeWidth={view.w / 320} />
                      {picking.snapKind && (
                        <text x={picking.e + view.w / 42} y={-picking.n - view.w / 42}
                          fontSize={view.w / 30} fontWeight={800} fill="#16a34a"
                          stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke">
                          {picking.snapKind}
                        </text>
                      )}
                    </g>
                  )}
                  {readPoints.map((p, i) => (
                    <g key={i}>
                      <circle cx={p.x} cy={-p.y} r={view.w / 80}
                        fill="#F5C400" stroke="#0B5D3B" strokeWidth={view.w / 320} />
                      <text x={p.x + view.w / 60} y={-p.y - view.w / 60}
                        fontSize={view.w / 34} fontWeight={800} fill="#F5C400"
                        stroke="#000000" strokeWidth={view.w / 600} paintOrder="stroke">
                        {`P${i + 1}`}
                      </text>
                    </g>
                  ))}
                  {readPoint && (
                    <g>
                      <circle cx={readPoint.x} cy={-readPoint.y} r={view.w / 48}
                        fill="none" stroke="#F5C400" strokeWidth={view.w / 240} />
                      <circle cx={readPoint.x} cy={-readPoint.y} r={view.w / 160}
                        fill="#F5C400" />
                    </g>
                  )}
                  {highlightText && (
                    <g>
                      <circle cx={highlightText.e} cy={-highlightText.n} r={view.w / 22}
                        fill="#dc262622" stroke="#dc2626" strokeWidth={view.w / 220} />
                      <text x={highlightText.e + view.w / 40} y={-highlightText.n - view.w / 40}
                        fontSize={view.w / 30} fontWeight={800} fill="#dc2626">
                        {highlightText.text}
                      </text>
                    </g>
                  )}
                  {!hideAnnotations && pins.map((pin) => (
                    <g key={pin.id}>
                      <circle cx={pin.e} cy={-pin.n} r={view.w / 70}
                        fill="#dc2626" stroke="#ffffff" strokeWidth={view.w / 350} />
                      <text x={pin.e + view.w / 55} y={-pin.n + view.w / 110}
                        fontSize={view.w / 34} fontWeight={700} fill="#10231A"
                        stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke">
                        {pin.text}
                      </text>
                    </g>
                  ))}
                  {pendingPin && (
                    <circle cx={pendingPin.e} cy={-pendingPin.n} r={view.w / 60}
                      fill="none" stroke="#dc2626" strokeWidth={view.w / 240}
                      strokeDasharray={`${view.w / 90} ${view.w / 140}`} />
                  )}
                </svg>
                {/* Coordinate Cursor crosshair: positioned by direct
                    DOM transform from paintCoordinateCursor (no
                    re-render per move); green when snapped. */}
                <div ref={crosshairRef} aria-hidden
                  className="pointer-events-none absolute left-0 top-0 z-20 h-11 w-11 opacity-0"
                  style={{ color: "#F5C400", willChange: "transform" }}>
                  <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-current shadow-[0_0_0_0.5px_rgba(0,0,0,0.55)]" />
                  <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-current shadow-[0_0_0_0.5px_rgba(0,0,0,0.55)]" />
                  <span className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-current bg-black/25" />
                </div>
                <div className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center rounded-full bg-[var(--navy)]/90 px-2 py-1 text-[var(--on-navy)]" style={{ top: "calc(env(safe-area-inset-top) + 60px)" }}>
                  <ArrowUp size={16} aria-hidden />
                  <span className="text-xs font-bold">N</span>
                </div>
                {prefs.magnifier && (picking || measurePts.length > 0 || draftPts.length > 0) && (() => {
                  const lastPt = picking ?? measurePts[measurePts.length - 1] ?? draftPts[draftPts.length - 1];
                  if (!lastPt) return null;
                  const mw = view.w / prefs.magnifierZoom;
                  return (
                    <div className="pointer-events-none absolute start-2 z-10 h-28 w-28 overflow-hidden rounded-2xl shadow-lg ring-2 ring-[var(--accent)]" style={{ bottom: "calc(env(safe-area-inset-bottom) + 120px)" }}>
                      <DxfCanvas
                        entities={shownEntities}
                        bboxes={bboxes}
                        view={{ cx: lastPt.e, cy: lastPt.n, w: mw }}
                        aspect={1}
                        hidden={effectiveHidden}
                        layerColor={layerColor}
                        layerLinetype={layerLinetype}
                        prefs={prefs}
                        strokeBoost={strokeBoost}
                        dark={darkCanvas}
                        ariaLabel={t("العدسة المكبرة")}
                        className="absolute inset-0 h-full w-full"
                      />
                      <svg
                        viewBox={`${lastPt.e - mw / 2} ${-lastPt.n - mw / 2} ${mw} ${mw}`}
                        className="absolute inset-0 h-full w-full"
                        aria-hidden
                      >
                        <circle cx={lastPt.e} cy={-lastPt.n} r={mw / 40} fill="none" stroke="#0B5D3B" strokeWidth={mw / 160} />
                        <line x1={lastPt.e - mw / 14} y1={-lastPt.n} x2={lastPt.e + mw / 14} y2={-lastPt.n} stroke="#0B5D3B" strokeWidth={mw / 220} />
                        <line x1={lastPt.e} y1={-lastPt.n - mw / 14} x2={lastPt.e} y2={-lastPt.n + mw / 14} stroke="#0B5D3B" strokeWidth={mw / 220} />
                      </svg>
                      <span className="num absolute bottom-1 end-1.5 rounded bg-[var(--navy)]/90 px-1.5 text-[11px] font-bold text-[var(--accent)]">
                        ×{prefs.magnifierZoom}
                      </span>
                      {picking && (
                        <span className="num absolute inset-x-1 top-1 truncate rounded bg-[var(--navy)]/90 px-1.5 py-0.5 text-center text-[10px] font-bold text-white">
                          {picking.snapKind ? `${picking.snapKind} · ` : ""}
                          E={fmt(picking.e, dec)} N={fmt(picking.n, dec)}
                        </span>
                      )}
                    </div>
                  );
                })()}
                {/* ===== Mini-CAD chrome over the stage ===== */}
                <div
                  className="absolute z-20 flex max-w-[calc(100%-96px)] flex-wrap items-center gap-1.5" style={{ top: "calc(env(safe-area-inset-top) + 60px)", left: "calc(env(safe-area-inset-left) + 8px)" }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button type="button" role="tab" aria-selected={space === "model"}
                    onClick={() => switchSpace("model")}
                    className={`rounded-full px-3 py-2 text-sm font-bold shadow ring-1 active:scale-95 ${space === "model" ? "bg-[var(--navy-2)] text-[var(--on-navy)] ring-[var(--navy-2)]" : "bg-white/95 text-[#10231a] ring-[var(--border)]"}`}>
                    Model
                  </button>
                  {layoutNames.map((name) => (
                    <button key={name} type="button" role="tab" aria-selected={space === name}
                      onClick={() => switchSpace(name)}
                      className={`num rounded-full px-3 py-2 text-sm font-bold shadow ring-1 active:scale-95 ${space === name ? "bg-[var(--navy-2)] text-[var(--on-navy)] ring-[var(--navy-2)]" : "bg-white/95 text-[#10231a] ring-[var(--border)]"}`}>
                      {name}
                    </button>
                  ))}
                  <button type="button" aria-label={t("تصدير العرض الحالي PNG")} onClick={exportViewPng}
                    className="flex items-center gap-1 rounded-full bg-white/95 px-3 py-2 text-sm font-bold text-[#10231a] shadow ring-1 ring-[var(--border)] active:scale-95">
                    <FileImage size={16} aria-hidden /> PNG
                  </button>
                  <button type="button" aria-label={t("تصدير العرض الحالي PDF")} onClick={exportViewPdf}
                    className="flex items-center gap-1 rounded-full bg-white/95 px-3 py-2 text-sm font-bold text-[#10231a] shadow ring-1 ring-[var(--border)] active:scale-95">
                    <Share2 size={16} aria-hidden /> PDF
                  </button>
                  {cadActive && (
                    <button type="button" onClick={escCad}
                      aria-label={t3(L("إلغاء الأداة الحالية", "Annuler l'outil", "Cancel current tool"))}
                      className="rounded-full bg-[#dc2626] px-3.5 py-2 text-sm font-black tracking-wide text-white shadow active:scale-95">
                      ESC
                    </button>
                  )}
                </div>
                {exportMsg && (
                  <p role="status" className="absolute z-20 rounded-full bg-[var(--navy)]/92 px-3 py-1.5 text-sm font-bold text-white shadow" style={{ top: "calc(env(safe-area-inset-top) + 112px)", left: "calc(env(safe-area-inset-left) + 8px)" }}>
                    {exportMsg}
                  </p>
                )}
                {/* Zoom +/- floating, left edge */}
                <div className="absolute start-2 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5"
                  onPointerDown={(e) => e.stopPropagation()}>
                  <button type="button" aria-label={t("تكبير")} onPointerDown={(e) => { e.stopPropagation(); zoomBy(1 / 1.4); }}
                    className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-full bg-white/95 text-[#0B5D3B] shadow ring-1 ring-[var(--border)] active:scale-95">
                    <Plus size={22} aria-hidden />
                  </button>
                  <button type="button" aria-label={t("تصغير")} onPointerDown={(e) => { e.stopPropagation(); zoomBy(1.4); }}
                    className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-full bg-white/95 text-[#0B5D3B] shadow ring-1 ring-[var(--border)] active:scale-95">
                    <Minus size={22} aria-hidden />
                  </button>
                  <button type="button" aria-label={t("ملاءمة الشاشة")} onClick={() => setView(fitView(drawing, aspectRef.current))}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0B5D3B] shadow ring-1 ring-[var(--border)] active:scale-95">
                    <Maximize2 size={20} aria-hidden />
                  </button>
                  {!hideMeasure && measurePts.length > 0 && (
                    <>
                      <button type="button" aria-label={t("تراجع عن آخر نقطة قياس")}
                        onClick={() => setMeasurePts(measurePts.slice(0, -1))}
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0B5D3B] shadow ring-1 ring-[var(--border)] active:scale-95">
                        <Undo2 size={20} aria-hidden />
                      </button>
                      <button type="button" aria-label={t("مسح القياس")}
                        onClick={() => setMeasurePts([])}
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[var(--danger)] shadow ring-1 ring-[var(--danger)]/40 active:scale-95">
                        <Eraser size={20} aria-hidden />
                      </button>
                    </>
                  )}
                </div>
                {/* Scale bar + live X/Y readout, bottom-left */}
                <div className="pointer-events-none absolute z-10" style={{ bottom: "calc(env(safe-area-inset-bottom) + 66px)", left: "calc(env(safe-area-inset-left) + 8px)" }}>
                  <div style={{ width: `${Math.max(8, scaleBar.pct)}%`, minWidth: 56 }} className="max-w-40">
                    <div className="flex h-2 overflow-hidden rounded-sm ring-1 ring-[#0B5D3B]">
                      <span className="flex-1 bg-[#0B5D3B]" />
                      <span className="flex-1 bg-white" />
                      <span className="flex-1 bg-[#F5C400]" />
                      <span className="flex-1 bg-white" />
                    </div>
                    <p className="num mt-0.5 text-[11px] font-bold text-[#0B5D3B]">
                      {scaleBar.length >= 1000 ? `${fmt(scaleBar.length / 1000, 2)} km` : `${fmt(scaleBar.length, scaleBar.length < 1 ? 2 : 0)} m`}
                    </p>
                  </div>
                </div>
                {draftPts.length > 0 && (
                  <div className="absolute left-1/2 z-20 flex -translate-x-1/2 gap-2" style={{ bottom: "calc(env(safe-area-inset-bottom) + 70px)" }}
                    onPointerDown={(e) => e.stopPropagation()}>
                    <button type="button" onClick={finishDraft}
                      className="flex h-11 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] shadow active:scale-95">
                      <Check size={18} aria-hidden />
                      {t3(L("إنهاء الرسم", "Terminer", "Finish"))} (<span className="num">{draftPts.length}</span>)
                    </button>
                    <button type="button" aria-label={t("تراجع عن آخر نقطة قياس")}
                      onClick={() => setDraftPts(draftPts.slice(0, -1))}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0B5D3B] shadow ring-1 ring-[var(--border)] active:scale-95">
                      <Undo2 size={20} aria-hidden />
                    </button>
                  </div>
                )}
              </div>

              {/* Organized CAD tool rail: select / pan / zoom /
                  measure / layers / properties / undo / redo. */}
              <nav aria-label={t3(L("شريط أدوات CAD", "Barre d'outils CAD", "CAD toolbar"))}
                className="absolute end-2 z-30 flex max-h-[calc(100dvh-240px)] flex-col gap-1 overflow-y-auto rounded-2xl bg-[#111]/92 p-1 text-white shadow-xl ring-1 ring-white/15"
                style={{ top: "calc(env(safe-area-inset-top) + 112px)" }}
                onPointerDown={(e) => e.stopPropagation()}>
                {([
                  { id: "select", icon: MousePointer2, label: L("تحديد", "Sélection", "Select"),
                    active: navMode === "select" && !cadActive,
                    fn: () => { escCad(); setNavMode("select"); } },
                  { id: "pan", icon: Hand, label: L("تحريك العرض", "Déplacer la vue", "Pan"),
                    active: navMode === "pan",
                    fn: () => { escCad(); setNavMode("pan"); } },
                  { id: "zoom", icon: ZoomIn, label: L("تكبير بالنقر", "Zoom au toucher", "Zoom"),
                    active: navMode === "zoom",
                    fn: () => { escCad(); setNavMode("zoom"); } },
                  { id: "fit", icon: Maximize2, label: L("ملاءمة الشاشة", "Ajuster à l'écran", "Fit to screen"),
                    active: false,
                    fn: () => setView(fitView(drawing, aspectRef.current)) },
                  { id: "coordcursor", icon: Crosshair,
                    label: L("مؤشر قراءة الإحداثيات", "Curseur de coordonnées", "Coordinate Cursor"),
                    active: coordCursorActive,
                    fn: () => {
                      if (coordCursorActive) { setCoordCursorActive(false); hideCoordinateCursor(); }
                      else { escCad(); setCoordCursorActive(true); }
                    } },
                  { id: "measure", icon: Ruler, label: L("قياس", "Mesure", "Measure"),
                    active: panel === "measure",
                    fn: () => { setCoordCursorActive(false); setNavMode("select"); setPanel("measure"); setMeasureMode("distance"); setMeasurePts([]); setDrawKind(null); } },
                  { id: "layers", icon: Layers, label: L("الطبقات", "Calques", "Layers"),
                    active: leftPanelOpen,
                    fn: () => { setNavMode("select"); setLeftPanelOpen((v) => !v); } },
                  { id: "properties", icon: SlidersHorizontal, label: L("الخصائص", "Propriétés", "Properties"),
                    active: rightPanelOpen,
                    fn: () => { setNavMode("select"); setRightPanelOpen((v) => !v); } },
                ] as const).map(({ id, icon: Icon, label, active, fn }) => (
                  <button key={id} type="button" aria-label={t3(label)} aria-pressed={active}
                    title={t3(label)} onClick={fn}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl active:scale-95 ${active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}>
                    <Icon size={20} aria-hidden />
                  </button>
                ))}
                <span className="mx-1 border-t border-white/15" aria-hidden />
                <button type="button" disabled={undoStack.length === 0} onClick={undoShapes}
                  aria-label={t3(L("تراجع", "Annuler", "Undo"))}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 active:scale-95 disabled:opacity-40">
                  <Undo2 size={20} aria-hidden />
                </button>
                <button type="button" disabled={redoStack.length === 0} onClick={redoShapes}
                  aria-label={t3(L("إعادة", "Rétablir", "Redo"))}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 active:scale-95 disabled:opacity-40">
                  <Redo2 size={20} aria-hidden />
                </button>
              </nav>
              {/* Small floating add: import another file without
                  covering the drawing. */}
              {!busy && (
                <button type="button" aria-haspopup="menu" aria-expanded={importMenuOpen}
                  aria-label={t3(L("إضافة ملف آخر", "Ajouter un autre fichier", "Add another file"))}
                  onClick={() => setImportMenuOpen((v) => !v)}
                  className="absolute end-4 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--shadow-pop)] ring-1 ring-white/30 active:scale-95"
                  style={{ bottom: "calc(env(safe-area-inset-bottom) + 132px)" }}
                  onPointerDown={(e) => e.stopPropagation()}>
                  <Plus size={26} strokeWidth={2.6} aria-hidden />
                </button>
              )}
              {leftPanelOpen && (
              <LeftWorkspacePanel
                open={leftPanelOpen}
                onClose={closeLeftPanel}
                layers={workspaceLayers}
                currentLayer={currentLayer}
                onSelectLayer={setCurrentLayer}
                onToggleLayer={toggleWorkspaceLayer}
                objects={workspaceObjects.objects}
                objectTotal={workspaceObjects.total}
                selectedIndex={selectionKind === "entity" ? selectedEntityIndex : null}
                onSelectObject={selectWorkspaceObject}
                files={workspaceFiles}
                onOpenFile={openWorkspaceFile}
              />
              )}
              {rightPanelOpen && (
              <RightPropertiesPanel
                open={rightPanelOpen}
                onClose={closeRightPanel}
                title={t3(L("الخصائص", "Propriétés", "Properties"))}
              >
                {selectionKind === "entity" && selectedEntity ? (
                  <div className="space-y-3 text-sm">
                    <p className="font-black">{entityKindLabel(selectedEntity)}
                      <span className="num ms-2 text-xs text-white/50">#{selectedEntityIndex !== null ? selectedEntityIndex + 1 : ""}</span>
                    </p>
                    <p className="num text-white/80">
                      E {fmt(entityAnchor(selectedEntity).e, dec)} · N {fmt(entityAnchor(selectedEntity).n, dec)}
                    </p>
                    {entityDimensions(selectedEntity).map((d) => (
                      <p key={d.label} className="num flex justify-between text-white/80">
                        <span>{d.label}</span><span>{fmt(d.value, dec)}</span>
                      </p>
                    ))}
                    {selectedEntityMove && (
                      <p className="num text-white/80">ΔE {fmt(selectedEntityMove.de, 2)} · ΔN {fmt(selectedEntityMove.dn, 2)}</p>
                    )}
                    <label className="block">
                      <span className="mb-1 block text-xs font-bold text-white/60">{t3(L("الطبقة", "Calque", "Layer"))}</span>
                      <select aria-label={t3(L("الطبقة", "Calque", "Layer"))}
                        value={isDeletedEntity(selectedEntity) ? (selectedEntityOverride?.layer ?? rawShownEntities[selectedEntityIndex ?? 0]?.layer ?? "0") : selectedEntity.layer}
                        onChange={(e) => setSelectedOverride({ layer: e.target.value })}
                        className="h-11 w-full rounded-xl border border-white/20 bg-black px-2 text-white">
                        {[...new Set([...drawing.layers.map((l) => l.name), ...customLayers])].map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="flex-1 text-xs font-bold text-white/60">{t3(L("اللون", "Couleur", "Color"))}</span>
                      <input type="color" aria-label={t3(L("اللون", "Couleur", "Color"))}
                        value={selectedEntity.trueColor ?? "#f5c400"}
                        onChange={(e) => setSelectedOverride({ trueColor: e.target.value })}
                        className="h-10 w-16 rounded-lg bg-black" />
                    </label>
                    {selectedEntity.kind === "text" && (
                      <label className="block">
                        <span className="mb-1 block text-xs font-bold text-white/60">{t3(L("النص", "Texte", "Text"))}</span>
                        <input aria-label={t3(L("النص", "Texte", "Text"))} value={selectedEntity.text}
                          onChange={(e) => setSelectedOverride({ text: e.target.value })}
                          className="h-11 w-full rounded-xl border border-white/20 bg-black px-2 text-white" />
                      </label>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => setMoveEntityMode(true)}
                        className="rounded-full bg-white/10 px-3 py-2 text-xs font-bold active:scale-95">
                        {t3(L("نقل بالسحب", "Déplacer", "Move by drag"))}
                      </button>
                      {selectedEntityMove && (
                        <button type="button" onClick={resetSelectedEntityMove}
                          className="rounded-full bg-white/10 px-3 py-2 text-xs font-bold active:scale-95">
                          {t3(L("إعادة لمكانه", "Remettre en place", "Reset position"))}
                        </button>
                      )}
                      {isDeletedEntity(selectedEntity) ? (
                        <button type="button" onClick={restoreSelectedEntity}
                          className="rounded-full bg-[var(--accent)] px-3 py-2 text-xs font-black text-[var(--on-accent)] active:scale-95">
                          {t3(L("استعادة", "Restaurer", "Restore"))}
                        </button>
                      ) : (
                        <button type="button" onClick={deleteSelectedEntity}
                          className="rounded-full bg-[#dc2626] px-3 py-2 text-xs font-black text-white active:scale-95">
                          {t3(L("حذف العنصر", "Supprimer l'entité", "Delete entity"))}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-white/50">
                      {t3(L("التعديلات طبقة فوق الملف الأصلي الذي لا يُمسّ، وتظهر في DXF المعدّل المصدَّر.", "Modifications en surcouche ; fichier d'origine intact, export DXF modifié inclus.", "Edits are an overlay; original file untouched, included in edited DXF export."))}
                    </p>
                  </div>
                ) : selectionKind === "shape" && selectedShape ? (
                  <div className="space-y-3 text-sm">
                    <p className="font-black">{selectedShape.kind}</p>
                    <label className="block">
                      <span className="mb-1 block text-xs font-bold text-white/60">{t3(L("الطبقة", "Calque", "Layer"))}</span>
                      <select aria-label={t3(L("الطبقة", "Calque", "Layer"))} value={selectedShape.layer ?? currentLayer}
                        onChange={(e) => commitShapes(shapes.map((sh) => sh.id === selectedShape.id ? { ...sh, layer: e.target.value } : sh))}
                        className="h-11 w-full rounded-xl border border-white/20 bg-black px-2 text-white">
                        {[...new Set([...drawing.layers.map((l) => l.name), ...customLayers])].map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="flex-1 text-xs font-bold text-white/60">{t3(L("اللون", "Couleur", "Color"))}</span>
                      <input type="color" aria-label={t3(L("اللون", "Couleur", "Color"))}
                        value={selectedShape.color ?? markupColor}
                        onChange={(e) => commitShapes(shapes.map((sh) => sh.id === selectedShape.id ? { ...sh, color: e.target.value } : sh))}
                        className="h-10 w-16 rounded-lg bg-black" />
                    </label>
                    {selectedShape.text !== undefined && (
                      <label className="block">
                        <span className="mb-1 block text-xs font-bold text-white/60">{t3(L("النص", "Texte", "Text"))}</span>
                        <input aria-label={t3(L("النص", "Texte", "Text"))} value={selectedShape.text}
                          onChange={(e) => commitShapes(shapes.map((sh) => sh.id === selectedShape.id ? { ...sh, text: e.target.value } : sh))}
                          className="h-11 w-full rounded-xl border border-white/20 bg-black px-2 text-white" />
                      </label>
                    )}
                    <button type="button" onClick={() => editAction("delete")}
                      className="rounded-full bg-[#dc2626] px-3 py-2 text-xs font-black text-white active:scale-95">
                      {t3(L("حذف", "Supprimer", "Delete"))}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm text-white/80">
                    <p className="num font-bold text-white">{fileName}</p>
                    <p className="num">{drawing.totalEntities} {t3(L("عنصر", "entités", "entities"))} · {drawing.layers.length} {t("الطبقات")}{unitsLabel ? ` · ${unitsLabel}` : ""}</p>
                    <p>{t3(L("اضغط أي خط أو نص أو عنصر في الرسم لتحديد خصائصه وتعديلها.", "Touchez une entité du dessin pour ses propriétés.", "Tap any line, text or entity in the drawing for its properties."))}</p>
                  </div>
                )}
              </RightPropertiesPanel>
              )}
              {/* FastView-style bottom tabs + horizontal sub-tool strip,
                  overlaying the canvas; panels expand upward over it. */}
              <div className="absolute inset-x-0 bottom-0 z-30 bg-[#111] text-white" onPointerDown={(e) => e.stopPropagation()}>
                {panel && (
                  <div role="dialog" aria-label={t3(L("أدوات", "Outils", "Tools"))}
                    className="max-h-56 overflow-y-auto border-t border-white/10 px-2 py-2">
                    {panel === "survey" ? (
                      <div>
                        <div className="flex gap-1.5 overflow-x-auto pb-2">
                          {([
                            { id: "dist", icon: Ruler },
                            { id: "area", icon: Shapes },
                            { id: "intersect", icon: Crosshair },
                            { id: "pointFrom", icon: Navigation },
                            { id: "stakeout", icon: MapPin },
                          ] as const).map(({ id, icon: Icon }) => (
                            <button key={id} type="button" aria-pressed={surveyTool === id}
                              onClick={() => {
                                setSurveyTool(id); setSurveyPts([]); setSurveySaved(false);
                                setDrawKind(null); setMeasureMode("none"); setInsertKind(null);
                              }}
                              className={`flex shrink-0 flex-col items-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-bold active:scale-95 ${surveyTool === id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}>
                              <Icon size={21} aria-hidden />{surveyToolLabel(id)}
                            </button>
                          ))}
                        </div>
                        {surveyTool === "pointFrom" && (
                          <div className="flex flex-wrap items-center gap-2 pb-2 text-xs font-bold">
                            <label className="flex items-center gap-1">
                              {t3(L("المسافة (م)", "Distance (m)", "Distance (m)"))}
                              <input type="number" inputMode="decimal" dir="ltr" value={surveyDist}
                                aria-label={t3(L("المسافة (م)", "Distance (m)", "Distance (m)"))}
                                onChange={(e) => { setSurveyDist(e.target.value); setSurveySaved(false); }}
                                className="num h-10 w-24 rounded-xl border border-white/20 bg-black px-2 text-white" />
                            </label>
                            <label className="flex items-center gap-1">
                              {t3(L("الاتجاه °", "Gisement °", "Bearing °"))}
                              <input type="number" inputMode="decimal" dir="ltr" value={surveyBearing}
                                aria-label={t3(L("الاتجاه بالدرجات", "Gisement en degrés", "Bearing in degrees"))}
                                onChange={(e) => { setSurveyBearing(e.target.value); setSurveySaved(false); }}
                                className="num h-10 w-24 rounded-xl border border-white/20 bg-black px-2 text-white" />
                            </label>
                          </div>
                        )}
                        <p className="pb-1 text-xs font-bold text-white/70" role="status">
                          {surveyTool
                            ? `${surveyToolLabel(surveyTool)} · ${surveyPts.length}/${SURVEY_MIN_POINTS[surveyTool]}+ ${t3(L("نقطة — انقر على المخطط، الالتقاط يعمل", "points — touchez le plan, accrochage actif", "points — tap the drawing, snapping is on"))}`
                            : t3(L("اختر حساباً ثم انقر نقاطه على المخطط", "Choisissez un calcul puis touchez ses points", "Pick a calculation, then tap its points on the drawing"))}
                          {surveyTool === "stakeout" && surveyPts.length >= 2
                            ? ` · ${t3(L("المحطة S ثم الخلفية BS ثم الأهداف", "Station S, arrière BS, puis cibles", "Station S, backsight BS, then targets"))}`
                            : ""}
                        </p>
                        {surveyResult ? (
                          <div className="rounded-xl bg-white/10 px-3 py-2">
                            {surveyRows(surveyResult).map(([label, value]) => (
                              <p key={label} className="num flex items-baseline justify-between gap-3 py-0.5 text-sm">
                                <span className="font-bold text-white/70">{label}</span>
                                <span className="font-black text-[var(--accent)]">{value}</span>
                              </p>
                            ))}
                          </div>
                        ) : surveyTool && surveyPts.length >= SURVEY_MIN_POINTS[surveyTool] ? (
                          <p className="text-sm font-bold text-amber-300" role="status">
                            {t3(L("لا حل: الخطان متوازيان أو المدخلات ناقصة", "Pas de solution : lignes parallèles ou entrées manquantes", "No solution: parallel lines or missing inputs"))}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap gap-1.5 pt-2">
                          <button type="button" disabled={!surveyResult || saveSurvey.isPending || surveySaved}
                            onClick={() => saveSurvey.mutate()}
                            className="flex h-10 items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 text-xs font-black text-[var(--on-accent)] active:scale-95 disabled:opacity-50">
                            {surveySaved ? <Check size={15} aria-hidden /> : <Save size={15} aria-hidden />}
                            {surveySaved
                              ? t3(L("حُفظ في التقارير", "Enregistré", "Saved to Reports"))
                              : t3(L("حفظ في تقرير", "Enregistrer", "Save report"))}
                          </button>
                          <button type="button" disabled={surveyPts.length === 0}
                            onClick={() => { setSurveyPts(surveyPts.slice(0, -1)); setSurveySaved(false); }}
                            className="flex h-10 items-center gap-1 rounded-full bg-white/10 px-3.5 text-xs font-black active:scale-95 disabled:opacity-50">
                            <Undo2 size={15} aria-hidden />
                            {t3(L("تراجع عن نقطة", "Retirer un point", "Undo point"))}
                          </button>
                          <button type="button" disabled={surveyPts.length === 0}
                            onClick={() => { setSurveyPts([]); setSurveySaved(false); }}
                            className="flex h-10 items-center gap-1 rounded-full bg-white/10 px-3.5 text-xs font-black active:scale-95 disabled:opacity-50">
                            <Eraser size={15} aria-hidden />
                            {t3(L("مسح", "Effacer", "Clear"))}
                          </button>
                        </div>
                      </div>
                    ) : panel === "insert" ? (
                      <div>
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {([
                            { id: "insertNorth", icon: Compass, label: L("سهم الشمال", "Flèche nord", "North arrow") },
                            { id: "insertScale", icon: Ruler, label: L("مقياس رسم", "Échelle graphique", "Scale bar") },
                            { id: "insertBenchmark", icon: Triangle, label: L("بنش مارك", "Repère", "Benchmark") },
                            { id: "insertMarker", icon: MapPin, label: L("علامة نقطة", "Marqueur", "Point marker") },
                            { id: "insertLabel", icon: Tag, label: L("وسم نصي", "Étiquette", "Text label") },
                            { id: "insertTable", icon: Table, label: L("جدول", "Tableau", "Table") },
                          ] as const).map(({ id, icon: Icon, label }) => (
                            <button key={id} type="button" aria-pressed={insertKind === id}
                              onClick={() => {
                                setInsertKind(id); setDrawKind(null);
                                setMeasureMode("none"); setSurveyTool(null);
                                setToolMsg(t3(L("انقر موضع العنصر على المخطط", "Touchez l'emplacement sur le plan", "Tap where the element goes on the drawing")));
                              }}
                              className={`flex shrink-0 flex-col items-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-bold active:scale-95 ${insertKind === id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}>
                              <Icon size={21} aria-hidden />{t3(label)}
                            </button>
                          ))}
                        </div>
                        <p className="pt-1 text-xs text-white/60">
                          {t3(L(
                            "العنصر يُحفظ على الجهاز، يُسحب ويُحذف من التحرير، ويخرج في DXF المعدّل.",
                            "Élément enregistré sur l'appareil, déplaçable/supprimable, exporté dans le DXF modifié.",
                            "Saved on device, drag/delete in Edit, and included in the edited DXF export.",
                          ))}
                        </p>
                      </div>
                    ) : panel === "layer" ? (
                      <div>
                        <div className="flex gap-1.5 overflow-x-auto pb-2">
                          {([
                            { op: "new", label: L("طبقة جديدة", "Nouveau calque", "New layer") },
                            { op: "list", label: L("قائمة الطبقات", "Liste des calques", "Layers List") },
                            { op: "off", label: L("إطفاء الطبقة", "Éteindre", "Layer Off") },
                            { op: "offOthers", label: L("إطفاء الباقي", "Éteindre les autres", "Off Other layers") },
                            { op: "previous", label: L("الطبقة السابقة", "Calque précédent", "Layer Previous") },
                            { op: "allOn", label: L("تشغيل الكل", "Tout allumer", "Turn All Layers On") },
                            { op: "makeCurrent", label: L("جعلها الحالية", "Rendre courant", "Make Layer Current") },
                          ] as const).map(({ op, label }) => (
                            <button key={op} type="button"
                              onClick={() => { if (op !== "list") layerAction(op); }}
                              className="flex shrink-0 flex-col items-center gap-1 rounded-xl bg-white/10 px-3 py-2.5 text-[11px] font-bold active:scale-95">
                              <Layers size={20} aria-hidden />{t3(label)}
                            </button>
                          ))}
                        </div>
                        <p className="num pb-1 text-xs font-bold text-[var(--accent)]">
                          {t3(L("الحالية", "Courant", "Current"))}: {currentLayer}
                        </p>
                        <div className="relative mb-2">
                          <Search size={16} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-white/50" />
                          <input aria-label={t("بحث في الطبقات والنصوص")} value={layerQuery}
                            onChange={(e) => { setLayerQuery(e.target.value); if (!e.target.value.trim()) setHighlightText(null); }}
                            placeholder={t("ابحث عن طبقة أو نص في المخطط…")}
                            className="h-11 w-full rounded-xl border border-white/20 bg-black ps-9 pe-3 text-sm text-white" />
                        </div>
                        {textMatches.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {textMatches.map((m, i) => (
                              <button key={i} type="button"
                                onClick={() => {
                                  setHighlightText({ e: m.e, n: m.n, text: m.text });
                                  setView((v) => ({ cx: m.e, cy: m.n, w: Math.min(v.w, fitView(drawing, aspectRef.current).w / 3) }));
                                }}
                                className="num rounded-full bg-[var(--accent)] px-2.5 py-1.5 text-xs font-bold text-[var(--on-accent)] active:scale-95">
                                {m.text}
                              </button>
                            ))}
                          </div>
                        )}
                        <ul className="divide-y divide-white/10">
                          {[...visibleLayers.map((l) => ({ name: l.name, count: l.count })),
                            ...customLayers.filter((n) => n.toLowerCase().includes(layerQuery.trim().toLowerCase()))
                              .map((name) => ({ name, count: shapes.filter((sh) => sh.layer === name).length }))].map((layer) => {
                            const isHidden = hidden.has(layer.name);
                            return (
                              <li key={layer.name} className="flex items-center gap-1.5 py-1">
                                <span className="h-3.5 w-3.5 shrink-0 rounded" style={{ background: layerColor.get(layer.name) ?? markupColor }} aria-hidden />
                                <button type="button" onClick={() => setCurrentLayer(layer.name)}
                                  className={`num min-w-0 flex-1 truncate text-start text-sm font-semibold ${isHidden ? "line-through opacity-50" : ""} ${currentLayer === layer.name ? "text-[var(--accent)]" : ""}`}>
                                  {layer.name}
                                </button>
                                <span className="num text-xs text-white/50">{layer.count}</span>
                                <button type="button" aria-label={`${t("عزل الطبقة")} ${layer.name}`}
                                  onClick={() => { setPrevHidden(new Set(hidden)); setHidden(new Set(drawing.layers.map((l) => l.name).filter((name) => name !== layer.name))); }}
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                                  <Focus size={16} aria-hidden />
                                </button>
                                <button type="button" aria-label={`${t("إظهار أو إخفاء الطبقة")} ${layer.name}`} aria-pressed={!isHidden}
                                  onClick={() => setHidden((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(layer.name)) next.delete(layer.name); else next.add(layer.name);
                                    return next;
                                  })}
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
                                  {isHidden ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : panel === "color" ? (
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 pb-2">
                          <span className="h-8 w-8 rounded-lg ring-2 ring-white" style={{ background: markupColor }} aria-hidden />
                          <span className="num text-sm font-bold">{colorMode === "color" ? `ACI ${aciValue}` : colorMode === "byLayer" ? "ByLayer" : "ByBlock"}</span>
                          {(["byLayer", "byBlock"] as const).map((mode) => (
                            <button key={mode} type="button" aria-pressed={colorMode === mode}
                              onClick={() => setColorMode(mode)}
                              className={`rounded-full px-3 py-2 text-xs font-bold active:scale-95 ${colorMode === mode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10"}`}>
                              {mode === "byLayer" ? "ByLayer" : "ByBlock"}
                            </button>
                          ))}
                          <label className="flex items-center gap-1 text-xs font-bold">
                            ACI
                            <input type="number" min={1} max={255} dir="ltr" value={aciValue}
                              aria-label="ACI 1-255"
                              onChange={(e) => {
                                const v = Math.min(255, Math.max(1, Math.round(Number(e.target.value) || 1)));
                                setAciValue(v); setColorMode("color");
                                setMarkupColor(ACI_COLORS[v] ?? `hsl(${(v * 47) % 360} 85% 55%)`);
                              }}
                              className="num h-10 w-20 rounded-xl border border-white/20 bg-black px-2 text-white" />
                          </label>
                        </div>
                        <div className="grid grid-cols-9 gap-1.5">
                          {Array.from({ length: 36 }, (_, i) => i + 1).map((v) => {
                            const c = ACI_COLORS[v] ?? `hsl(${(v * 47) % 360} 85% 55%)`;
                            return (
                              <button key={v} type="button" aria-label={`ACI ${v}`} aria-pressed={aciValue === v && colorMode === "color"}
                                onClick={() => { setAciValue(v); setMarkupColor(c); setColorMode("color"); }}
                                className={`h-9 rounded-lg active:scale-95 ${aciValue === v && colorMode === "color" ? "ring-2 ring-white" : "ring-1 ring-white/20"}`}
                                style={{ background: c }} />
                            );
                          })}
                        </div>
                        <p className="pt-1.5 text-xs text-white/60">
                          {t3(L("يطبَّق على الرسم والتعليق الجديد", "S'applique au nouveau dessin", "Applies to new markup/annotation"))}
                        </p>
                      </div>
                    ) : (
                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {(panel === "annotation" ? [
                          { id: "sketch", icon: PenTool, label: L("رسم حر", "Croquis", "Sketch"), fn: () => { setDrawKind("sketch"); setMeasureMode("none"); } },
                          { id: "arrow", icon: ArrowUpRight, label: L("سهم", "Flèche", "Arrow"), fn: () => { setDrawKind("arrow"); setMeasureMode("none"); } },
                          { id: "text", icon: Type, label: L("نص", "Texte", "Text"), fn: () => { setDrawKind("text"); setMeasureMode("none"); } },
                          { id: "revcloud", icon: Cloud, label: L("سحابة مراجعة", "Nuage", "Revcloud"), fn: () => { setDrawKind("revcloud"); setMeasureMode("none"); } },
                          { id: "recording", icon: Mic, label: L("تسجيل", "Enregistrement", "Recording"), fn: () => { setDrawKind("recording"); setMeasureMode("none"); setToolMsg(recording ? "" : t3(L("اضغط موضعاً على المخطط لبدء التسجيل", "Touchez le plan pour enregistrer", "Tap the drawing to start recording"))); } },
                          { id: "image", icon: ImageIcon, label: L("صورة", "Image", "Image"), fn: () => { setDrawKind("image"); setMeasureMode("none"); } },
                          { id: "leader", icon: CornerUpRight, label: L("قائد", "Repère", "Leader"), fn: () => { setDrawKind("leader"); setMeasureMode("none"); } },
                          { id: "line", icon: Minus, label: L("خط", "Ligne", "Line"), fn: () => { setDrawKind("line"); setMeasureMode("none"); } },
                          { id: "rect", icon: Square, label: L("مستطيل", "Rectangle", "Rectangle"), fn: () => { setDrawKind("rect"); setMeasureMode("none"); } },
                          { id: "ellipse", icon: Circle, label: L("قطع ناقص", "Ellipse", "Ellipse"), fn: () => { setDrawKind("ellipse"); setMeasureMode("none"); } },
                          { id: "note", icon: StickyNote, label: L("ملاحظة", "Note", "Note"), fn: () => { setMeasureMode("note"); setDrawKind(null); setPendingPin(null); } },
                        ] : panel === "draw" ? [
                          { id: "polyline", icon: Waypoints, label: L("متعدد", "Polyligne", "Polyline"), fn: () => { setDrawKind("polyline"); setMeasureMode("none"); } },
                          { id: "line", icon: Minus, label: L("خط", "Ligne", "Line"), fn: () => { setDrawKind("line"); setMeasureMode("none"); } },
                          { id: "text", icon: Type, label: L("نص", "Texte", "Text"), fn: () => { setDrawKind("text"); setMeasureMode("none"); } },
                          { id: "circle", icon: Circle, label: L("دائرة", "Cercle", "Circle"), fn: () => { setDrawKind("circle"); setMeasureMode("none"); } },
                          { id: "arc", icon: Spline, label: L("قوس", "Arc", "Arc"), fn: () => { setDrawKind("arc"); setMeasureMode("none"); } },
                          { id: "rect", icon: Square, label: L("مستطيل", "Rectangle", "Rectangle"), fn: () => { setDrawKind("rect"); setMeasureMode("none"); } },
                          { id: "ellipse", icon: CircleDot, label: L("قطع ناقص", "Ellipse", "Ellipse"), fn: () => { setDrawKind("ellipse"); setMeasureMode("none"); } },
                          { id: "sketch", icon: PenTool, label: L("رسم حر", "Croquis", "Sketch"), fn: () => { setDrawKind("sketch"); setMeasureMode("none"); } },
                          { id: "smartpen", icon: AudioLines, label: L("قلم ذكي", "Stylo intelligent", "Smart Pen"), fn: () => { setDrawKind("smartpen"); setMeasureMode("none"); } },
                          { id: "multileader", icon: CornerUpRight, label: L("قائد متعدد", "Repère multiple", "Multileader"), fn: () => { setDrawKind("multileader"); setMeasureMode("none"); } },
                          { id: "revcloud", icon: Cloud, label: L("سحابة", "Nuage", "Revcloud"), fn: () => { setDrawKind("revcloud"); setMeasureMode("none"); } },
                          { id: "divide", icon: Hash, label: L("تقسيم", "Diviser", "Divide"), fn: () => advancedEdit("divide") },
                          { id: "point", icon: MapPin, label: L("نقطة", "Point", "Point"), fn: () => { setDrawKind("point"); setMeasureMode("none"); } },
                          { id: "polygon", icon: Pentagon, label: L("مضلع", "Polygone", "Polygon"), fn: () => { setDrawKind("polygon"); setMeasureMode("none"); } },
                        ] : panel === "edit" ? [
                          { id: "moveEntity", icon: Move, label: L("نقل عنصر", "Déplacer entité", "Move entity"), fn: () => { setMoveEntityMode(true); setDrawKind(null); setMeasureMode("none"); setToolMsg(t3(L("اضغط خطاً أو نصاً أو أي عنصر واسحبه لنقله", "Touchez une ligne/un texte/une entité et glissez pour la déplacer", "Tap a line, text or any entity and drag to move it"))); } },
                          { id: "trim", icon: Scissors, label: L("قص", "Ajuster", "Trim"), fn: () => advancedEdit("trim") },
                          { id: "extend", icon: Expand, label: L("تمديد", "Prolonger", "Extend"), fn: () => advancedEdit("extend") },
                          { id: "offset", icon: Slash, label: L("إزاحة", "Décalage", "Offset"), fn: () => advancedEdit("offset") },
                          { id: "fillet", icon: Slice, label: L("تدوير زاوية", "Congé", "Fillet"), fn: () => advancedEdit("fillet") },
                          { id: "chamfer", icon: Slice, label: L("شطف", "Chanfrein", "Chamfer"), fn: () => advancedEdit("chamfer") },
                          { id: "move", icon: Move, label: L("نقل", "Déplacer", "Move"), fn: () => editAction("move") },
                          { id: "copy", icon: Copy, label: L("نسخ", "Copier", "Copy"), fn: () => editAction("copy") },
                          { id: "rotate", icon: RotateCw, label: L("تدوير", "Pivoter", "Rotate"), fn: () => editAction("rotate") },
                          { id: "scale", icon: Scaling, label: L("تحجيم", "Échelle", "Scale"), fn: () => editAction("scale") },
                          { id: "mirror", icon: FlipHorizontal2, label: L("مرآة", "Miroir", "Mirror"), fn: () => editAction("mirror") },
                          { id: "delete", icon: Trash2, label: L("حذف", "Supprimer", "Delete"), fn: () => editAction("delete") },
                        ] : panel === "measure" ? [
                          { id: "distance", icon: Ruler, label: L("مسافة", "Distance", "Distance"), fn: () => { setMeasureMode("distance"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "continuous", icon: Waypoints, label: L("مستمر", "Continu", "Continuous"), fn: () => { setMeasureMode("continuous"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "polygon", icon: Shapes, label: L("مساحة", "Surface", "Area"), fn: () => { setMeasureMode("polygon"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "facade", icon: Square, label: L("واجهة", "Façade", "Facade"), fn: () => { setMeasureMode("facade"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "coord", icon: Crosshair, label: L("نقطة ID", "Point ID", "ID Point"), fn: () => { setMeasureMode("coord"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "arcLength", icon: Spline, label: L("طول قوس", "Longueur d'arc", "Arc Length"), fn: () => { setMeasureMode("arcLength"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "entity", icon: Shapes, label: L("عنصر", "Entité", "Entity"), fn: () => { setMeasureMode("entity"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "angle", icon: Triangle, label: L("زاوية", "Angle", "Angle"), fn: () => { setMeasureMode("angle"); setMeasurePts([]); setDrawKind(null); } },
                          { id: "scaleCal", icon: Gauge, label: L("مقياس", "Échelle", "Scale"), fn: () => { setMeasureMode("scaleCal"); setMeasurePts([]); setDrawKind(null); setToolMsg(t3(L("انقر نقطتين ثم اضبط المقياس من النتيجة", "Deux points, puis réglez l'échelle", "Tap two points, then set scale from the result"))); } },
                          { id: "result", icon: List, label: L("نتيجة", "Résultat", "Result"), fn: () => { if (measureLabel) setMeasureResults((prev) => [measureLabel, ...prev].slice(0, 50)); setToolMsg(measureLabel || t3(L("لا نتيجة بعد", "Aucun résultat", "No result yet"))); } },
                          { id: "count", icon: Hash, label: L("عدد النتائج", "Nombre", "Result count"), fn: () => setToolMsg(`${measureResults.length + pinnedMeasurements.length}`) },
                          { id: "precision", icon: Gauge, label: L("الدقة", "Précision", "Precision"), fn: () => { const next = (precision + 1) % 5; setPrecision(next); setToolMsg(`${t3(L("الدقة", "Précision", "Precision"))}: ${next}`); } },
                        ] : [
                          { id: "dimension", icon: Ruler, label: L("محاذاة", "Alignée", "Aligned"), fn: () => { setDrawKind("dimension"); setMeasureMode("none"); } },
                          { id: "dimLinear", icon: Baseline, label: L("خطي", "Linéaire", "Linear"), fn: () => { setDrawKind("dimLinear"); setMeasureMode("none"); } },
                          { id: "dimAngular", icon: Triangle, label: L("زاوي", "Angulaire", "Angular"), fn: () => { setDrawKind("dimAngular"); setMeasureMode("none"); } },
                          { id: "dimRadius", icon: Radius, label: L("نصف قطر", "Rayon", "Radius"), fn: () => { setDrawKind("dimRadius"); setMeasureMode("none"); } },
                          { id: "dimDiameter", icon: Diameter, label: L("قطر", "Diamètre", "Diameter"), fn: () => { setDrawKind("dimDiameter"); setMeasureMode("none"); } },
                          { id: "dimArc", icon: Spline, label: L("طول قوس", "Longueur d'arc", "Arc Length"), fn: () => { setDrawKind("dimArc"); setMeasureMode("none"); } },
                        ]).map(({ id, icon: Icon, label, fn }) => {
                          const active = drawKind === id || measureMode === id
                            || (id === "moveEntity" && moveEntityMode);
                          return (
                            <button key={id} type="button" aria-pressed={active}
                              onClick={() => { if (id !== "moveEntity") setMoveEntityMode(false); setSurveyTool(null); setInsertKind(null); fn(); setDraftPts([]); }}
                              className={`flex shrink-0 flex-col items-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-bold active:scale-95 ${active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}>
                              <Icon size={21} aria-hidden />{t3(label)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {panel === "edit" && shapes.length > 0 && (
                      <div className="flex gap-1.5 overflow-x-auto pt-2">
                        {shapes.map((sh, i) => (
                          <button key={sh.id} type="button" aria-pressed={selectedShape?.id === sh.id}
                            onClick={() => { setSelectedShapeId(sh.id); setSelectionKind("shape"); }}
                            className={`num shrink-0 rounded-full px-2.5 py-1.5 text-xs font-bold active:scale-95 ${selectedShape?.id === sh.id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10"}`}>
                            {i + 1} {sh.kind}
                          </button>
                        ))}
                      </div>
                    )}
                    {panel === "edit" && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 text-xs font-bold">
                        <span className="min-w-0 flex-1 text-white/80">
                          {selectedEntity && selectionKind === "entity"
                            ? `${entityKindLabel(selectedEntity)} · ${selectedEntity.layer}`
                              + (selectedEntity.kind === "text" ? ` · ${selectedEntity.text}` : "")
                              + (selectedEntityMove
                                ? ` · ΔE ${fmt(selectedEntityMove.de, 2)} ΔN ${fmt(selectedEntityMove.dn, 2)}`
                                : "")
                            : t3(L("اسحب أي خط أو نص أو عنصر لنقله", "Glissez une ligne/un texte/une entité pour la déplacer", "Drag any line, text or entity to move it"))}
                        </span>
                        {selectedEntityMove && selectionKind === "entity" && (
                          <button type="button" onClick={resetSelectedEntityMove}
                            className="shrink-0 rounded-full bg-white/10 px-2.5 py-1.5 active:scale-95">
                            {t3(L("إعادة لمكانه", "Remettre en place", "Reset position"))}
                          </button>
                        )}
                        {Object.keys(entityMoves).length > 0 && (
                          <button type="button" onClick={exportEditedDxf}
                            className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1.5 text-[var(--on-accent)] active:scale-95">
                            <FileDown size={14} aria-hidden />
                            {t3(L("تصدير DXF المعدّل", "Exporter DXF modifié", "Export edited DXF"))}
                          </button>
                        )}
                      </div>
                    )}
                    {panel === "annotation" && (
                      <div className="space-y-2 pt-2">
                        {shapes.filter((sh) => sh.kind === "recording" && sh.audio).map((sh) => (
                          <div key={sh.id} className="flex items-center gap-2">
                            <Mic size={16} aria-hidden className="shrink-0 text-red-400" />
                            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                            <audio controls src={sh.audio} className="h-9 min-w-0 flex-1" />
                          </div>
                        ))}
                        {pins.length > 0 && (
                          <button type="button" disabled={saveNotesToLibrary.isPending}
                            onClick={() => saveNotesToLibrary.mutate()}
                            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 py-2.5 text-sm font-bold active:scale-95 disabled:opacity-60">
                            <Save size={16} aria-hidden /> {t("حفظ الملاحظات في المكتبة مع الملف")}
                          </button>
                        )}
                        {notesMsg && <p role="status" className="text-sm font-bold text-green-400">{notesMsg}</p>}
                      </div>
                    )}
                    {panel === "measure" && measureResults.length > 0 && (
                      <ul className="num max-h-20 overflow-y-auto pt-2 text-xs font-bold text-[var(--accent)]">
                        {measureResults.map((r, i) => <li key={i}>{i + 1}. {r}</li>)}
                      </ul>
                    )}
                    {panel === "annotation" && pins.length > 0 && (
                      <ul className="max-h-24 overflow-y-auto pt-2">
                        {pins.map((pin) => (
                          <li key={pin.id} className="flex items-center gap-2 py-1 text-sm">
                            <MapPin size={15} aria-hidden className="shrink-0 text-red-400" />
                            <span className="min-w-0 flex-1 truncate">{pin.text}</span>
                            <button type="button" aria-label={`${t("حذف الملاحظة")} ${pin.text}`}
                              onClick={() => setPins((prev) => prev.filter((x) => x.id !== pin.id))}
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 active:scale-95">
                              <Trash2 size={15} aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {readPoint && (
                  <div role="status" className="mx-2 mb-2 rounded-2xl bg-[var(--surface)] px-3 py-2.5 text-[var(--ink)] shadow-lg ring-1 ring-[var(--border)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="num min-w-0 flex-1 text-sm font-black" dir="ltr">
                        X={formatCoordinate(readPoint.x, coordPrecision)}
                        {" · "}
                        Y={formatCoordinate(readPoint.y, coordPrecision)}
                        {readPoint.snapKind && (
                          <span className="ms-2 rounded-full bg-[var(--success)]/15 px-2 py-0.5 text-xs font-bold text-[var(--success)]">
                            {readPoint.snapKind}
                          </span>
                        )}
                      </p>
                      <button type="button"
                        onClick={() => void copyCoordinateText(formatCoordinatePair(readPoint, coordPrecision))}
                        aria-label={t3(L("نسخ الإحداثيات", "Copier les coordonnées", "Copy coordinates"))}
                        className="flex h-10 items-center gap-1.5 rounded-full bg-[var(--navy-2)] px-3 text-sm font-bold text-[var(--on-navy)] active:scale-95">
                        {readCopied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
                        {readCopied
                          ? t3(L("تم النسخ", "Copié", "Copied"))
                          : t3(L("نسخ", "Copier", "Copy"))}
                      </button>
                      <button type="button"
                        disabled={readPoints.length >= 500}
                        onClick={() => setReadPoints((prev) => [...prev.slice(-499), readPoint])}
                        className="flex h-10 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-sm font-black text-[var(--on-accent)] active:scale-95 disabled:opacity-50">
                        <Plus size={16} aria-hidden />
                        {t3(L("أضف للقائمة", "Ajouter à la liste", "Add to list"))}
                        <span className="num">({readPoints.length})</span>
                      </button>
                      <button type="button" onClick={() => setReadPoint(null)}
                        aria-label={t3(L("إغلاق", "Fermer", "Close"))}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface-alt)] active:scale-95">
                        <XIcon size={17} aria-hidden />
                      </button>
                    </div>
                  </div>
                )}
                {readListOpen && (
                  <div className="mx-2 mb-2 rounded-2xl bg-[var(--surface)] px-3 py-2.5 text-[var(--ink)] shadow-lg ring-1 ring-[var(--border)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="flex-1 text-sm font-black">
                        {t3(L("النقاط المقروءة", "Points lus", "Read points"))}
                        <span className="num ms-1 text-xs text-[var(--dim)]">{readPoints.length}</span>
                      </h3>
                      <button type="button" disabled={readPoints.length === 0}
                        onClick={exportReadPointsCsv}
                        className="flex h-10 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-sm font-black text-[var(--on-accent)] active:scale-95 disabled:opacity-50">
                        <FileDown size={16} aria-hidden /> CSV
                      </button>
                      <button type="button" disabled={readPoints.length === 0}
                        onClick={() => setReadPoints([])}
                        className="flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95 disabled:opacity-50">
                        <Eraser size={16} aria-hidden />
                        {t3(L("مسح", "Effacer", "Clear"))}
                      </button>
                    </div>
                    {readPoints.length === 0 ? (
                      <p className="pt-1 text-sm text-[var(--dim)]">
                        {t3(L("فعّل مؤشر قراءة الإحداثيات وانقر نقطة ثم «أضف للقائمة».", "Activez le curseur de coordonnées, touchez un point, puis « Ajouter à la liste ».", "Enable the Coordinate Cursor, tap a point, then Add to list."))}
                      </p>
                    ) : (
                      <ul className="num max-h-36 divide-y divide-[var(--border)] overflow-y-auto pt-1" dir="ltr">
                        {readPoints.map((p, i) => (
                          <li key={i} className="flex items-center gap-2 py-1 text-sm font-semibold">
                            <span className="w-10 shrink-0 font-black">P{i + 1}</span>
                            <span className="min-w-0 flex-1 truncate">
                              X={formatCoordinate(p.x, coordPrecision)} · Y={formatCoordinate(p.y, coordPrecision)}
                              {p.snapKind ? ` · ${p.snapKind}` : ""}
                            </span>
                            <button type="button"
                              aria-label={`${t3(L("حذف النقطة", "Supprimer le point", "Delete point"))} P${i + 1}`}
                              onClick={() => setReadPoints((prev) => prev.filter((_, j) => j !== i))}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                              <Trash2 size={15} aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {/* Fixed coordinate bar: live X/Y in drawing
                    coordinates, painted via refs (see
                    paintCoordinateCursor), precision + read list. */}
                <div className="flex items-center gap-2 border-t border-white/10 bg-[#0d1013] px-3 py-1.5 text-white"
                  role="status" aria-label={t3(L("مؤشر قراءة الإحداثيات", "Curseur de coordonnées", "Coordinate Cursor"))}>
                  <Crosshair size={15} aria-hidden className={coordCursorActive ? "shrink-0 text-[var(--accent)]" : "shrink-0 text-white/50"} />
                  <p className="num min-w-0 flex-1 truncate text-[13px] font-black" dir="ltr">
                    X: <span ref={coordXRef} className="text-[var(--accent)]">—</span>
                    {" · "}
                    Y: <span ref={coordYRef} className="text-[var(--accent)]">—</span>
                    {" "}
                    <span ref={coordSnapRef} className="text-xs font-bold text-green-400" />
                  </p>
                  <label className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-white/60">
                    {t3(L("الدقة", "Précision", "Precision"))}
                    <select
                      aria-label={t3(L("الدقة العشرية للإحداثيات", "Précision décimale des coordonnées", "Coordinate decimal precision"))}
                      value={coordPrecision}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        if (isCoordPrecision(next)) setCoordPrecision(next);
                      }}
                      className="num h-9 rounded-lg border border-white/20 bg-black px-1.5 text-white">
                      {COORD_PRECISIONS.map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" aria-pressed={readListOpen}
                    onClick={() => setReadListOpen((v) => !v)}
                    aria-label={t3(L("قائمة النقاط المقروءة", "Liste des points lus", "Read points list"))}
                    className={`flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-black active:scale-95 ${readListOpen ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-white/10 text-white"}`}>
                    <List size={15} aria-hidden />
                    <span className="num">{readPoints.length}</span>
                  </button>
                </div>
                <WorkspaceStatusBar
                  coords={`X ${formatCoordinate(picking?.e ?? view.cx, coordPrecision)} · Y ${formatCoordinate(picking?.n ?? view.cy, coordPrecision)}`}
                  tool={coordCursorActive
                    ? t3(L("مؤشر قراءة الإحداثيات", "Curseur de coordonnées", "Coordinate Cursor"))
                    : moveEntityMode
                    ? t3(L("نقل عنصر", "Déplacer entité", "Move entity"))
                    : surveyTool ? surveyToolLabel(surveyTool)
                    : insertKind ?? drawKind ?? (measureMode !== "none" ? measureMode : panel ?? (navMode === "pan"
                      ? t3(L("تحريك العرض", "Déplacer la vue", "Pan"))
                      : navMode === "zoom"
                        ? t3(L("تكبير بالنقر", "Zoom au toucher", "Zoom"))
                        : t3(L("تحديد", "Sélection", "Select"))))}
                  document={`${space} · ${visibleCount}/${drawing.totalEntities}`}
                  progressPct={parsePct}
                  busy={busy}
                />
                <nav aria-label={t3(L("أدوات المخطط", "Outils du plan", "Plan tools"))}
                  className="flex overflow-x-auto border-t border-white/10"
                  style={{
                    paddingBottom: "env(safe-area-inset-bottom)",
                    paddingLeft: "env(safe-area-inset-left)",
                    paddingRight: "env(safe-area-inset-right)",
                  }}>
                  {([
                    { key: "annotation", icon: StickyNote, label: L("تعليق", "Annotation", "Annotation") },
                    { key: "draw", icon: PenTool, label: L("رسم", "Dessin", "Draw") },
                    { key: "edit", icon: Move, label: L("تحرير", "Édition", "Edit") },
                    { key: "layer", icon: Layers, label: L("طبقة", "Calque", "Layer") },
                    { key: "measure", icon: Ruler, label: L("قياس", "Mesure", "Measure") },
                    { key: "survey", icon: Calculator, label: L("حساب مساحي", "Calcul topo", "Survey") },
                    { key: "insert", icon: Compass, label: L("إدراج", "Insérer", "Insert") },
                    { key: "dimension", icon: Baseline, label: L("أبعاد", "Cotation", "Dimension") },
                    { key: "color", icon: Palette, label: L("لون", "Couleur", "Color") },
                  ] as const).map(({ key, icon: Icon, label }) => (
                    <button key={key} type="button" aria-pressed={panel === key}
                      onClick={() => { setCoordCursorActive(false); setPanel(panel === key ? null : key); }}
                      className={`flex min-w-[72px] flex-1 flex-col items-center gap-0.5 px-2 py-2 text-[11px] font-bold active:scale-95 ${panel === key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-white"}`}>
                      <Icon size={21} aria-hidden />{t3(label)}
                    </button>
                  ))}
                </nav>
              </div>
              {((measureMode !== "none" && (!hideMeasure || readoutPoint)) || pendingPin
                || pinnedMeasurements.length > 0 || pins.length > 0
                || measurePts.some((p) => p.snapKind)) && (
              <div className="absolute inset-x-3 z-20 max-h-[45%] space-y-3 overflow-y-auto"
                style={{ bottom: "calc(env(safe-area-inset-bottom) + 70px)" }}
                onPointerDown={(e) => e.stopPropagation()}>
              {measureMode !== "none" && !hideMeasure && (
                <div className="rounded-2xl bg-[var(--surface)] px-4 py-3 shadow-lg ring-1 ring-[var(--border)]" role="status">
                  {measureDistance ? (
                    <div>
                      <ResultRow label={`${t("المسافة المقاسة")} (${prefs.lengthUnit})`} value={fmt(convertLength(measureDistance.distance, prefs.lengthUnit), dec)} strong />
                      <ResultRow label={t("الاتجاه — Gisement")} value={formatDMS(measureDistance.bearingDeg)} strong />
                      <ResultRow label={`ΔE / ΔN (${prefs.lengthUnit})`} value={`${fmt(convertLength(measureDistance.dE, prefs.lengthUnit), dec)} / ${fmt(convertLength(measureDistance.dN, prefs.lengthUnit), dec)}`} />
                    </div>
                  ) : measurePolygon ? (
                    <div>
                      <ResultRow label={`${t("المساحة المقاسة")} (${t(AREA_UNIT_LABEL[prefs.areaUnit])})`} value={fmt(convertArea(measurePolygon.area, prefs.areaUnit), prefs.areaUnit === "ha" ? 4 : 2)} strong />
                      <ResultRow label={t("المساحة (هكتار)")} value={fmt(measurePolygon.area / 10000, 4)} />
                      <ResultRow label={`${t("المحيط")} (${prefs.lengthUnit})`} value={fmt(convertLength(measurePolygon.perimeter, prefs.lengthUnit), dec)} />
                    </div>
                  ) : measureAngle ? (
                    <div>
                      <ResultRow label={t("الزاوية المقاسة")} value={formatDMS(measureAngle.deg)} strong />
                      <ResultRow label={`${t("طولا الضلعين")} (${prefs.lengthUnit})`}
                        value={`${fmt(convertLength(measureAngle.arm1, prefs.lengthUnit), dec)} / ${fmt(convertLength(measureAngle.arm2, prefs.lengthUnit), dec)}`} />
                    </div>
                  ) : extraMeasure ? (
                    <p className="num text-base font-black">{extraMeasure}</p>
                  ) : measureCoord ? (
                    <div>
                      <ResultRow label="E" value={fmt(measureCoord.e, dec)} strong />
                      <ResultRow label="N" value={fmt(measureCoord.n, dec)} strong />
                      {measureCoord.snapKind && (
                        <ResultRow label={t("الالتقاط:")} value={measureCoord.snapKind} />
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--dim)]">
                      {measureMode === "distance"
                        ? t("انقر نقطتين على المخطط لقياس المسافة والاتجاه بينهما. النقاط الخضراء ملتقطة على عناصر الرسم.")
                        : measureMode === "angle"
                          ? t("انقر ثلاث نقاط: طرف الضلع الأول، ثم رأس الزاوية، ثم طرف الضلع الثاني.")
                          : measureMode === "coord"
                            ? t("انقر أي نقطة على المخطط لقراءة إحداثياتها E وN مع الالتقاط على عناصر الرسم.")
                            : measureMode === "note"
                              ? t("انقر موضعاً على المخطط ثم اكتب ملاحظتك، وستثبت كدبوس على المخطط.")
                              : t("انقر رؤوس المضلع بالترتيب لقياس مساحته ومحيطه. النقاط الخضراء ملتقطة على عناصر الرسم.")}
                    </p>
                  )}
                  {hasMeasureResult && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={saveMeasure.isPending || measureSaved}
                        onClick={() => saveMeasure.mutate()}
                        className="flex h-11 items-center gap-1 rounded-full bg-[var(--navy-2)] px-4 font-bold text-[var(--on-navy)] active:scale-95 disabled:opacity-60"
                      >
                        {measureSaved ? <Check size={18} aria-hidden /> : <Save size={18} aria-hidden />}
                        {measureSaved ? t("حُفظ في التقارير") : t("حفظ القياس في تقرير")}
                      </button>
                      {measureMode === "scaleCal" && measurePts.length === 2 && (
                        <button type="button"
                          onClick={() => {
                            const drawn = Math.hypot(measurePts[1]!.e - measurePts[0]!.e, measurePts[1]!.n - measurePts[0]!.n);
                            askPrompt(t3(L("المسافة الحقيقية (م)", "Distance réelle (m)", "Real distance (m)")), "", "decimal", (raw) => {
                              const real = Number(raw);
                              if (raw && real > 0 && drawn > 0) {
                                setScaleFactor(real / drawn);
                                setToolMsg(`×${fmt(real / drawn, 4)}`);
                              }
                            });
                          }}
                          className="flex h-11 items-center gap-1 rounded-full bg-[#0B5D3B] px-4 font-bold text-white active:scale-95">
                          <Gauge size={18} aria-hidden />
                          {t3(L("ضبط المقياس", "Régler l'échelle", "Set scale"))}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={pinMeasurement}
                        aria-label={t3(L("تثبيت القياس على المخطط", "Épingler la mesure sur le plan", "Pin measurement on drawing"))}
                        className="flex h-11 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
                      >
                        <MapPin size={18} aria-hidden />
                        {t3(L("تثبيت القياس على المخطط", "Épingler la mesure", "Pin measurement"))}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {measureMode !== "none" && readoutPoint && (
                <div className="rounded-2xl bg-[var(--surface)] p-3 shadow-lg ring-1 ring-[var(--border)]" role="status">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="flex-1 font-bold">
                      {t3(L("قراءة الإحداثيات", "Lecture des coordonnées", "Coordinate readout"))}
                      {readoutPoint.snapKind && (
                        <span className="num ms-2 rounded-full bg-[var(--success)]/15 px-2 py-0.5 text-xs font-bold text-[var(--success)]">
                          {readoutPoint.snapKind}
                        </span>
                      )}
                    </h3>
                    <label className="flex items-center gap-1.5 text-sm font-bold">
                      UTM
                      <input type="number" min={1} max={60} dir="ltr" value={utmZone}
                        aria-label={t3(L("منطقة UTM للقراءة", "Zone UTM de lecture", "Readout UTM zone"))}
                        onChange={(e) => setUtmZone(Math.min(60, Math.max(1, Math.round(Number(e.target.value) || 31))))}
                        className="num h-11 w-20 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-left" />
                      N
                    </label>
                  </div>
                  <p className="num mt-1 font-bold">
                    E={fmt(readoutPoint.e, dec)} · N={fmt(readoutPoint.n, dec)}
                  </p>
                  {readout ? (
                    <>
                      <p className="num font-semibold text-[var(--dim)]">
                        Lat {readout.lat.toFixed(7)} · Lon {readout.lon.toFixed(7)}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void copyReadout()}
                          aria-label={t3(L("نسخ الإحداثيات UTM وLat/Lon", "Copier UTM et Lat/Lon", "Copy UTM and Lat/Lon coordinates"))}
                          className="flex h-11 items-center gap-1.5 rounded-full bg-[var(--navy-2)] px-4 font-bold text-[var(--on-navy)] active:scale-95">
                          <Copy size={17} aria-hidden />
                          {coordCopied
                            ? t3(L("تم النسخ", "Copié", "Copied"))
                            : t3(L("نسخ UTM + Lat/Lon", "Copier UTM + Lat/Lon", "Copy UTM + Lat/Lon"))}
                        </button>
                        <a href={readout.mapsUrl} target="_blank" rel="noreferrer"
                          aria-label={t3(L("فتح النقطة في خرائط Google", "Ouvrir le point dans Google Maps", "Open point in Google Maps"))}
                          className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95">
                          <Share2 size={17} aria-hidden />
                          Google Maps
                        </a>
                      </div>
                    </>
                  ) : (
                    <p className="mt-1 text-sm font-semibold text-[var(--danger)]">
                      {t3(L(
                        "هذه الإحداثيات ليست UTM معقولة لهذه المنطقة، فلا أعرض Lat/Lon وهمياً. تحقق من منطقة UTM أو نظام المخطط.",
                        "Coordonnées UTM invraisemblables pour cette zone; pas de Lat/Lon fictif. Vérifiez la zone UTM ou le système du plan.",
                        "These coordinates are not plausible UTM for this zone, so no fake Lat/Lon is shown. Check the UTM zone or drawing system.",
                      ))}
                    </p>
                  )}
                </div>
              )}
              {measurePts.some((p) => p.snapKind) && (
                <p className="w-fit rounded-full bg-[var(--surface)]/95 px-3 py-1 text-xs font-semibold text-[var(--success)] shadow ring-1 ring-[var(--border)]">
                  {t("الالتقاط:")}{" "}
                  <span className="num">{measurePts.map((p) => p.snapKind ?? "—").join(" · ")}</span>
                </p>
              )}
              {pendingPin && (
                <div className="rounded-2xl bg-[var(--surface)] p-3 shadow-lg ring-1 ring-[var(--border)]">
                  <p className="num text-sm font-semibold text-[var(--dim)]">
                    E={fmt(pendingPin.e, dec)} · N={fmt(pendingPin.n, dec)}
                  </p>
                  <div className="mt-1 flex gap-2">
                    <input
                      aria-label={t("نص الملاحظة")}
                      value={noteText}
                      maxLength={200}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder={t("اكتب الملاحظة… مثال: حدّ يحتاج تحقق")}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      disabled={!noteText.trim()}
                      onClick={() => {
                        setPins((prev) => [...prev, {
                          id: `${Date.now()}-${prev.length}`,
                          e: pendingPin.e, n: pendingPin.n,
                          text: noteText.trim(), at: new Date().toISOString(),
                        }]);
                        setPendingPin(null);
                        setNoteText("");
                      }}
                      className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95 disabled:opacity-50"
                    >
                      <MapPin size={18} aria-hidden /> {t("تثبيت")}
                    </button>
                    <button
                      type="button"
                      aria-label={t("إلغاء الملاحظة")}
                      onClick={() => { setPendingPin(null); setNoteText(""); }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95"
                    >
                      <XIcon size={19} aria-hidden />
                    </button>
                  </div>
                </div>
              )}
              {pinnedMeasurements.length > 0 && (
                <div className="rounded-2xl bg-[var(--surface)] p-3 shadow-lg ring-1 ring-[var(--border)]">
                  <h3 className="font-bold">
                    {t3(L("قياسات مثبتة على المخطط", "Mesures épinglées sur le plan", "Pinned measurements"))}
                    {" "}(<span className="num">{pinnedMeasurements.length}</span>)
                  </h3>
                  <ul className="mt-1 divide-y divide-[var(--border)]">
                    {!hideMeasure && pinnedMeasurements.map((pinned) => (
                      <li key={pinned.id} className="flex items-center gap-2 py-1.5">
                        <Ruler size={17} aria-hidden className="shrink-0 text-[#b45309]" />
                        <span className="min-w-0 flex-1">
                          <span className="num block truncate font-semibold">{pinned.label}</span>
                          <span className="num block text-xs text-[var(--dim)]">
                            {pinned.mode} · {pinned.points.length} pts
                            {pinned.points[0] ? ` · E=${fmt(pinned.points[0].e, dec)} N=${fmt(pinned.points[0].n, dec)}` : ""}
                          </span>
                        </span>
                        <button type="button"
                          aria-label={t3(L(`حذف قياس مثبت ${pinned.label}`, `Supprimer la mesure ${pinned.label}`, `Delete pinned measurement ${pinned.label}`))}
                          onClick={() => setPinnedMeasurements((prev) => prev.filter((x) => x.id !== pinned.id))}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                          <Trash2 size={18} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    {t3(L(
                      "تُحفظ مع هذا الملف على الجهاز، وفي سجل المكتبة إن كان الملف محفوظاً فيها.",
                      "Enregistrées avec ce fichier sur l'appareil, et dans la bibliothèque si le fichier y est.",
                      "Saved with this file on-device, and on the library record when the file is saved there.",
                    ))}
                  </p>
                </div>
              )}
              {pins.length > 0 && (
                <div className="rounded-2xl bg-[var(--surface)] p-3 shadow-lg ring-1 ring-[var(--border)]">
                  <h3 className="font-bold">
                    {t("ملاحظات على المخطط")} (<span className="num">{pins.length}</span>)
                  </h3>
                  <ul className="mt-1 divide-y divide-[var(--border)]">
                    {!hideAnnotations && pins.map((pin) => (
                      <li key={pin.id} className="flex items-center gap-2 py-1.5">
                        <MapPin size={17} aria-hidden className="shrink-0 text-[var(--danger)]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{pin.text}</span>
                          <span className="num block text-xs text-[var(--dim)]">
                            E={fmt(pin.e, dec)} · N={fmt(pin.n, dec)}
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`${t("حذف الملاحظة")} ${pin.text}`}
                          onClick={() => setPins((prev) => prev.filter((x) => x.id !== pin.id))}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95"
                        >
                          <Trash2 size={18} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={saveNotesToLibrary.isPending}
                    onClick={() => saveNotesToLibrary.mutate()}
                    className="mt-2 flex h-11 items-center gap-1 rounded-full px-4 font-bold ring-1 ring-[var(--border)] active:scale-95 disabled:opacity-60"
                  >
                    <Save size={18} aria-hidden /> {t("حفظ الملاحظات في المكتبة مع الملف")}
                  </button>
                  {notesMsg && (
                    <p role="status" className="mt-1 text-sm font-bold text-[var(--success)]">{notesMsg}</p>
                  )}
                </div>
              )}
              </div>
              )}
            </Card>

            <Card className={`${showDetails ? "" : "hidden"} order-2 mx-4 mt-4 shrink-0`}>
              <div className="flex flex-wrap gap-2 text-sm font-semibold">
                <span className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5 ring-1 ring-[var(--border)]">
                  <span className="num">
                    {drawing.truncated > 0
                      ? `${drawing.entities.length} / ${drawing.totalEntities}`
                      : drawing.entities.length}
                  </span>{" "}
                  {t("عنصر رسم")}
                </span>
                <span className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5 ring-1 ring-[var(--border)]">
                  <span className="num">{drawing.layers.length}</span> {t("طبقة")}
                </span>
                <span className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5 ring-1 ring-[var(--border)]">
                  {t("الوحدة")}: {unitsLabel ? t(unitsLabel) : drawing.units !== null ? `$INSUNITS=${drawing.units}` : t("غير مذكورة في الملف")}
                </span>
              </div>
              <h3 className="mb-1 mt-3 font-bold">{t("عناصر الملف حسب النوع")}</h3>
              <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
                {Object.entries(drawing.typeCounts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([type, count]) => (
                    <span key={type} className="num rounded-full bg-[var(--surface-alt)] px-2.5 py-1 ring-1 ring-[var(--border)]">
                      {type} × {count}
                    </span>
                  ))}
              </div>
              {drawing.bounds && (
                <div className="mt-2">
                  <h3 className="mb-1 font-bold">{t("حدود المخطط")}</h3>
                  <ResultRow label="E min / max" value={`${fmt(drawing.bounds.minE, dec)} … ${fmt(drawing.bounds.maxE, dec)}`} />
                  <ResultRow label="N min / max" value={`${fmt(drawing.bounds.minN, dec)} … ${fmt(drawing.bounds.maxN, dec)}`} />
                </div>
              )}
              {drawing.unsupported > 0 && (
                <p className="mt-2 flex items-start gap-1 text-sm text-[var(--dim)]">
                  <AlertTriangle size={15} aria-hidden className="mt-1 shrink-0" />
                  <span>
                    <span className="num">{drawing.unsupported}</span> {t("عناصر غير مدعومة تم تجاهلها")}:{" "}
                    <span className="num">
                      {Object.entries(drawing.unsupportedTypes).map(([type, count]) => `${type} ×${count}`).join("، ")}
                    </span>
                  </span>
                </p>
              )}
              {drawing.truncated > 0 && (
                <p className="mt-2 flex items-start gap-1 text-sm font-semibold text-[var(--danger)]">
                  <AlertTriangle size={15} aria-hidden className="mt-1 shrink-0" />
                  <span>
                    {tk(
                      "الملف كبير: عُرضت أول {shown} عنصر من {total} لحماية الأداء، لكن النقاط وملخص الطبقات مستخرجة من الملف كله.",
                      { shown: drawing.entities.length, total: drawing.totalEntities },
                    )}
                  </span>
                </p>
              )}
              {drawing.pointsTruncated > 0 && (
                <p className="mt-2 flex items-start gap-1 text-sm font-semibold text-[var(--danger)]">
                  <AlertTriangle size={15} aria-hidden className="mt-1 shrink-0" />
                  <span>
                    {tk(
                      "جُمعت أول {cap} نقطة فقط؛ بقي {rest} نقطة لم تُجمع.",
                      { cap: drawing.collectedPoints.length, rest: drawing.pointsTruncated },
                    )}
                  </span>
                </p>
              )}
            </Card>

            <Card className={`${showDetails ? "" : "hidden"} order-2 mx-4 mt-4 shrink-0`}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <Layers size={22} aria-hidden /> {t("الطبقات")}
                </h2>
                {hidden.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setHidden(new Set())}
                    className="rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
                  >
                    {t("إظهار كل الطبقات")}
                  </button>
                )}
              </div>
              <div className="mb-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setHidden(new Set(drawing.layers.map((l) => l.name)))}
                  className="flex h-11 items-center gap-1 rounded-full px-4 font-bold ring-1 ring-[var(--border)] active:scale-95"
                >
                  <Snowflake size={18} aria-hidden /> {t("تجميد كل الطبقات")}
                </button>
                <button
                  type="button"
                  onClick={() => setHidden(new Set())}
                  className="flex h-11 items-center gap-1 rounded-full px-4 font-bold ring-1 ring-[var(--border)] active:scale-95"
                >
                  <Sun size={18} aria-hidden /> {t("إذابة كل الطبقات")}
                </button>
                <button
                  type="button"
                  onClick={() => setHidden((prev) => new Set(
                    drawing.layers.map((l) => l.name).filter((name) => !prev.has(name)),
                  ))}
                  className="flex h-11 items-center gap-1 rounded-full px-4 font-bold ring-1 ring-[var(--border)] active:scale-95"
                >
                  <ArrowRightLeft size={18} aria-hidden /> {t("عكس الإظهار")}
                </button>
                <span className="flex items-center text-sm font-semibold text-[var(--dim)]">
                  {tk("الظاهرة: {shown} من {total}", {
                    shown: drawing.layers.length - hidden.size,
                    total: drawing.layers.length,
                  })}
                </span>
              </div>
              <div className="relative mb-2">
                <Search size={18} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
                <input
                  aria-label={t("بحث في الطبقات والنصوص")}
                  value={layerQuery}
                  onChange={(e) => {
                    setLayerQuery(e.target.value);
                    if (!e.target.value.trim()) setHighlightText(null);
                  }}
                  placeholder={t("ابحث عن طبقة أو نص في المخطط…")}
                  className={`${inputClass} ps-10`}
                />
              </div>
              {textMatches.length > 0 && (
                <div className="mb-2">
                  <h3 className="mb-1 text-sm font-bold text-[var(--dim)]">{t("نصوص مطابقة — انقر للانتقال إليها")}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {textMatches.map((m, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setHighlightText({ e: m.e, n: m.n, text: m.text });
                          setView((v) => ({ cx: m.e, cy: m.n, w: Math.min(v.w, fitView(drawing).w / 3) }));
                        }}
                        className="num rounded-full bg-[var(--accent)]/15 px-3 py-2 text-sm font-bold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/40 active:scale-95"
                      >
                        {m.text}
                      </button>
                    ))}
                  </div>
                  {!hideMeasure && pinnedMeasurements.map((pinned) => (
                    <g key={pinned.id}>
                      {pinned.mode === "polygon" && pinned.points.length >= 3 ? (
                        <polygon
                          points={pinned.points.map((pt) => `${pt.e},${-pt.n}`).join(" ")}
                          fill="#b4530922" stroke="#b45309" strokeWidth={view.w / 180}
                          strokeLinejoin="round"
                        />
                      ) : pinned.points.length >= 2 ? (
                        <polyline
                          points={pinned.points.map((pt) => `${pt.e},${-pt.n}`).join(" ")}
                          fill="none" stroke="#b45309" strokeWidth={view.w / 180}
                          strokeLinejoin="round"
                        />
                      ) : null}
                      {pinned.points.map((pt, i) => (
                        <circle key={i} cx={pt.e} cy={-pt.n} r={view.w / 95}
                          fill="#b45309" stroke="#ffffff" strokeWidth={view.w / 420} />
                      ))}
                      {pinned.points[0] && (
                        <text
                          x={pinned.points[0].e + view.w / 55}
                          y={-pinned.points[0].n - view.w / 55}
                          fontSize={view.w / 34} fontWeight={800} fill="#92400e"
                          stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke"
                        >
                          {pinned.label}
                        </text>
                      )}
                    </g>
                  ))}
                  {picking && (
                    <g>
                      <circle cx={picking.e} cy={-picking.n} r={view.w / 55}
                        fill="none" stroke={picking.snapped ? "#16a34a" : "#b45309"}
                        strokeWidth={view.w / 260} />
                      <line x1={picking.e - view.w / 30} y1={-picking.n}
                        x2={picking.e + view.w / 30} y2={-picking.n}
                        stroke={picking.snapped ? "#16a34a" : "#b45309"} strokeWidth={view.w / 320} />
                      <line x1={picking.e} y1={-picking.n - view.w / 30}
                        x2={picking.e} y2={-picking.n + view.w / 30}
                        stroke={picking.snapped ? "#16a34a" : "#b45309"} strokeWidth={view.w / 320} />
                      {picking.snapKind && (
                        <text x={picking.e + view.w / 42} y={-picking.n - view.w / 42}
                          fontSize={view.w / 30} fontWeight={800} fill="#16a34a"
                          stroke="#ffffff" strokeWidth={view.w / 500} paintOrder="stroke">
                          {picking.snapKind}
                        </text>
                      )}
                    </g>
                  )}
                  {highlightText && (
                    <button
                      type="button"
                      onClick={() => setHighlightText(null)}
                      className="mt-2 flex h-11 items-center gap-1 rounded-full px-4 font-bold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95"
                    >
                      <XIcon size={17} aria-hidden /> {t("إزالة تمييز النص")}
                      <span className="num">{highlightText.text}</span>
                    </button>
                  )}
                </div>
              )}
              <ul className="divide-y divide-[var(--border)]">
                {visibleLayers.map((layer) => {
                  const isHidden = hidden.has(layer.name);
                  return (
                    <li key={layer.name} className="flex items-center gap-2 py-1">
                      <span
                        className="h-4 w-4 shrink-0 rounded"
                        style={{ background: layerColor.get(layer.name) }}
                        aria-hidden
                      />
                      <span className={`num min-w-0 flex-1 truncate font-semibold ${isHidden ? "text-[var(--dim)] line-through" : ""}`}>
                        {layer.name}
                      </span>
                      <span className="num text-sm text-[var(--dim)]">
                        {layer.totalCount > layer.count
                          ? `${layer.count} / ${layer.totalCount}`
                          : layer.count}
                      </span>
                      <button
                        type="button"
                        aria-label={`${t("عزل الطبقة")} ${layer.name}`}
                        onClick={() => setHidden(new Set(
                          drawing.layers.map((l) => l.name).filter((name) => name !== layer.name),
                        ))}
                        className="flex h-11 items-center gap-1 rounded-full px-3 font-bold ring-1 ring-[var(--border)] active:scale-95"
                      >
                        <Focus size={17} aria-hidden /> {t("عزل")}
                      </button>
                      <button
                        type="button"
                        aria-label={`${t("إظهار أو إخفاء الطبقة")} ${layer.name}`}
                        aria-pressed={!isHidden}
                        onClick={() => setHidden((prev) => {
                          const next = new Set(prev);
                          if (next.has(layer.name)) next.delete(layer.name);
                          else next.add(layer.name);
                          return next;
                        })}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95"
                      >
                        {isHidden ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {visibleLayers.length === 0 && (
                <p className="py-2 text-sm text-[var(--dim)]">{t("لا طبقة تطابق البحث.")}</p>
              )}
            </Card>

            <Card className={`${showDetails ? "" : "hidden"} order-2 mx-4 mt-4 shrink-0`}>
              <h2 className="text-lg font-bold">
                {t("النقاط المستخرجة")} (<span className="num">{points.length}</span>)
              </h2>
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={includeVertices}
                  onChange={(e) => setIncludeVertices(e.target.checked)}
                  aria-label={t("تضمين رؤوس المضلعات والخطوط")}
                  className="h-6 w-6 shrink-0 accent-[#F5C400]"
                />
                <span className="font-semibold">{t("تضمين رؤوس المضلعات والخطوط")}</span>
              </label>
              {points.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  {t("لا نقاط في هذا الملف. فعّل تضمين رؤوس المضلعات لاستخراج رؤوسها.")}
                </p>
              ) : (
                <>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-start text-[var(--dim)]">
                          <th className="py-1.5 pe-2 text-start font-semibold">{t("الاسم")}</th>
                          {(prefs.coordOrder === "EN" ? ["E", "N"] : ["N", "E"]).map((axis) => (
                            <th key={axis} className="num py-1.5 pe-2 text-start font-semibold">{axis}</th>
                          ))}
                          <th className="num py-1.5 pe-2 text-start font-semibold">Z</th>
                          <th className="hidden py-1.5 text-start font-semibold sm:table-cell">{t("المصدر")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {points.slice(0, 200).map((p) => (
                          <tr key={p.name} className="border-b border-[var(--border)]/60 last:border-0">
                            <td className="num py-1.5 pe-2 font-bold">{p.name}</td>
                            {(prefs.coordOrder === "EN" ? [p.e, p.n] : [p.n, p.e]).map((v, vi) => (
                              <td key={vi} className="num py-1.5 pe-2">{fmt(v, dec)}</td>
                            ))}
                            <td className="num py-1.5 pe-2">{p.z !== null ? fmt(p.z, dec) : "—"}</td>
                            <td className="hidden py-1.5 text-[var(--dim)] sm:table-cell">
                              {p.source === "point" ? t("نقطة DXF") : t("رأس مضلع")}
                              <span className="num"> • {p.layer}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {points.length > 200 && (
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      {t("تظهر أول 200 نقطة فقط في الجدول — الاستيراد والتصدير يشملان الكل.")}
                    </p>
                  )}
                  <div className="mt-3">
                    <GhostButton onClick={exportCsv}>
                      <Download size={18} aria-hidden /> {t("تصدير النقاط CSV")}
                    </GhostButton>
                  </div>

                  <h3 className="mb-2 mt-5 font-bold">{t("استيراد إلى مشروع")}</h3>
                  <div className="space-y-3">
                    <Field label={t("مشروع موجود")}>
                      <select
                        aria-label={t("مشروع موجود")}
                        value={projectId}
                        onChange={(e) => setProjectId(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">{t("مشروع جديد")}</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </Field>
                    {!projectId && (
                      <Field label={t("أو مشروع جديد باسم")}>
                        <input
                          {...FIELDS.importPoints.newProjectName}
                          aria-label={t("اسم المشروع الجديد")}
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          className={inputClass}
                        />
                      </Field>
                    )}
                    <ErrorText>{importError}</ErrorText>
                    <PrimaryButton onClick={submitImport} disabled={importMutation.isPending}>
                      {t("استيراد النقاط")} (<span className="num">{Math.min(points.length, 5000)}</span>)
                    </PrimaryButton>
                    {imported && (
                      <p role="status" className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-[var(--success)]">
                        <Check size={18} aria-hidden />
                        {t("تم استيراد")} <span className="num">{imported.count}</span> {t("نقطة")}
                        <button
                          type="button"
                          onClick={() => onOpenProject(imported.projectId)}
                          className="min-h-0 font-bold underline"
                        >
                          {t("فتح المشروع")}
                        </button>
                      </p>
                    )}
                  </div>
                </>
              )}
            </Card>

            {showDetails && <div className="order-2 mx-4 mb-8 mt-4 shrink-0">{exportCard}</div>}

            <GhostButton onClick={() => { setDrawing(null); setFileName(""); setError(""); setConverted(null); setSavedToLibrary(false); }}>
              {t("فتح ملف آخر")}
            </GhostButton>
          </>
        )}
      </div>
      {importMenuOpen && !busy && (
        <>
          <button type="button" aria-label={t("إلغاء")}
            onClick={() => setImportMenuOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-black/35" />
          <div role="menu" aria-label={t3(L("إضافة ملف", "Ajouter un fichier", "Add file"))}
            className="fixed end-4 z-40 w-60 overflow-hidden rounded-3xl bg-[#111] p-1.5 text-white shadow-2xl ring-1 ring-white/20"
            style={{ bottom: drawing
              ? "calc(env(safe-area-inset-bottom) + 192px)"
              : "calc(env(safe-area-inset-bottom) + 96px)" }}>
            {([
              { ext: "DWG", icon: FolderOpen, label: L("استيراد DWG", "Importer DWG", "Import DWG"),
                fn: () => dwgInputRef.current?.click() },
              { ext: "DXF", icon: Shapes, label: L("استيراد DXF", "Importer DXF", "Import DXF"),
                fn: () => dxfInputRef.current?.click() },
              { ext: "PDF", icon: FileText, label: L("استيراد PDF", "Importer PDF", "Import PDF"),
                fn: () => pdfInputRef.current?.click() },
            ] as const).map(({ ext, icon: Icon, label, fn }) => (
              <button key={ext} type="button" role="menuitem"
                onClick={() => { setImportMenuOpen(false); fn(); }}
                className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 text-start font-black active:bg-white/10">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
                  <Icon size={20} aria-hidden />
                </span>
                <span className="flex-1">{t3(label)}</span>
                <span className="num text-xs font-bold text-white/50">{ext}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {!drawing && !busy && (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={importMenuOpen}
          aria-label={t3(L("إضافة ملف DWG أو DXF أو PDF", "Ajouter un fichier DWG, DXF ou PDF", "Add a DWG, DXF or PDF file"))}
          onClick={() => setImportMenuOpen((v) => !v)}
          className="fixed end-4 z-40 flex min-h-16 cursor-pointer items-center gap-3 rounded-full bg-[var(--navy)] py-2 pe-5 ps-2 text-[var(--on-navy)] shadow-[var(--shadow-pop)] ring-1 ring-white/25 transition active:scale-95"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 20px)" }}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
            <Plus size={30} strokeWidth={2.6} aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block text-base font-black">
              {t3(L("إضافة ملف", "Ajouter un fichier", "Add file"))}
            </span>
            <span className="num block text-xs font-bold text-white/80">DWG · DXF · PDF</span>
          </span>
        </button>
      )}
      {promptReq && (
        <PromptDialog
          request={promptReq}
          okLabel={t3(L("تأكيد", "Confirmer", "Confirm"))}
          cancelLabel={t("إلغاء")}
        />
      )}
      {/* Hidden video feeding Picture-in-Picture where supported. */}
      <video ref={pipVideoRef} muted playsInline className="hidden" aria-hidden />
      {bubble && (
        <div
          role="button" tabIndex={0}
          aria-label={t3(L("فقاعة المخطط — انقر لإعادة الفتح", "Bulle du plan — touchez pour rouvrir", "Drawing bubble — tap to reopen"))}
          className="fixed z-[70] w-40 touch-none overflow-hidden rounded-2xl bg-black shadow-2xl ring-2 ring-[var(--accent)]"
          style={{ left: bubble.x, top: bubble.y }}
          onPointerDown={(e) => {
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
            bubbleDragRef.current = {
              dx: e.clientX - bubble.x, dy: e.clientY - bubble.y, moved: false,
            };
          }}
          onPointerMove={(e) => {
            const drag = bubbleDragRef.current;
            if (!drag) return;
            const next = clampBubblePos(
              e.clientX - drag.dx, e.clientY - drag.dy,
              160, 140, window.innerWidth, window.innerHeight,
            );
            if (Math.hypot(next.x - bubble.x, next.y - bubble.y) > 4) drag.moved = true;
            setBubble({ ...bubble, ...next });
          }}
          onPointerUp={() => {
            const drag = bubbleDragRef.current;
            bubbleDragRef.current = null;
            if (drag && !drag.moved) setBubble(null);
          }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setBubble(null); }}
        >
          {bubble.img
            ? <img src={bubble.img} alt="" className="block h-[104px] w-full object-cover" draggable={false} />
            : <div className="flex h-[104px] items-center justify-center text-white"><PictureInPicture2 size={28} aria-hidden /></div>}
          <p className="num truncate px-2 py-1 text-[11px] font-bold text-white">{fileName}</p>
        </div>
      )}
    </div>
  );
}
