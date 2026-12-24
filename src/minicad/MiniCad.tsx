// Mini CAD — original TOPOX field drawing editor: draw / edit / measure /
// annotate / layers / notes on a grid canvas, DXF + PNG export, save to
// library or project points. Inspired by field CAD workflows; own design.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Copy, Crosshair, Download, Eraser, Eye, EyeOff, FlipHorizontal2, Layers,
  LocateFixed, Maximize, Move, PenLine, Plus, Redo2, RotateCw, Ruler,
  Save, Scaling, Trash2, Type, Undo2, X,
} from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { downloadText, fmt, latLonToUtm, type State } from "../lib";
import { textToBase64 } from "../shared/files";
import { Card, GhostButton, PrimaryButton, ScreenHeader, inputClass } from "../ui";
import { tri, type Tri } from "../kit/ExtraCalcs";

interface Pt { x: number; y: number; }
type Kind = "point" | "line" | "polyline" | "polygon" | "rect" | "circle" | "arc" | "text" | "note";
interface Ent { id: number; kind: Kind; pts: Pt[]; r?: number; text?: string; layer: string; }
interface Layer { name: string; color: string; visible: boolean; }

const L = (ar: string, fr: string, en: string): Tri => [ar, fr, en];
const DEFAULT_LAYERS: Layer[] = [
  { name: "DRAW", color: "#0e7a4f", visible: true },
  { name: "POINTS", color: "#b45309", visible: true },
  { name: "TEXT", color: "#1d4ed8", visible: true },
  { name: "NOTES", color: "#be123c", visible: true },
];
type Group = "pick" | "draw" | "edit" | "measure" | "annotate" | "layers" | "notes";
type Tool = "pick" | Kind | "move" | "measure-dist" | "measure-area" | "measure-angle" | "coord";

const GROUPS: { key: Group; label: Tri }[] = [
  { key: "pick", label: L("التقاط", "Pointer", "Pick") },
  { key: "draw", label: L("رسم", "Dessin", "Draw") },
  { key: "edit", label: L("تحرير", "Édition", "Edit") },
  { key: "measure", label: L("قياس", "Mesure", "Measure") },
  { key: "annotate", label: L("تعليق", "Annotation", "Annotate") },
  { key: "layers", label: L("طبقات", "Calques", "Layers") },
  { key: "notes", label: L("ملاحظات", "Notes", "Notes") },
];
const DRAW_TOOLS: { key: Tool; label: Tri }[] = [
  { key: "point", label: L("نقطة", "Point", "Point") },
  { key: "line", label: L("خط", "Ligne", "Line") },
  { key: "polyline", label: L("خط متعدد", "Polyligne", "Polyline") },
  { key: "polygon", label: L("مضلع", "Polygone", "Polygon") },
  { key: "rect", label: L("مستطيل", "Rectangle", "Rect") },
  { key: "circle", label: L("دائرة", "Cercle", "Circle") },
  { key: "arc", label: L("قوس", "Arc", "Arc") },
  { key: "text", label: L("نص", "Texte", "Text") },
  { key: "note", label: L("دبوس ملاحظة", "Note épinglée", "Note pin") },
];

let nextId = 1;
const centroid = (e: Ent): Pt => {
  const pts = e.kind === "rect" && e.pts.length === 2
    ? [{ x: (e.pts[0]!.x + e.pts[1]!.x) / 2, y: (e.pts[0]!.y + e.pts[1]!.y) / 2 }] : e.pts;
  return { x: pts.reduce((a, p) => a + p.x, 0) / Math.max(1, pts.length),
    y: pts.reduce((a, p) => a + p.y, 0) / Math.max(1, pts.length) };
};
function transform(e: Ent, fn: (p: Pt) => Pt): Ent {
  return { ...e, pts: e.pts.map(fn), r: e.r !== undefined
    ? Math.abs(fn({ x: (e.pts[0]?.x ?? 0) + e.r, y: e.pts[0]?.y ?? 0 }).x - fn(e.pts[0] ?? { x: 0, y: 0 }).x) : undefined };
}
export function entitiesToDxf(ents: Ent[], layers: Layer[]): string {
  const out: string[] = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", String(layers.length)];
  for (const l of layers) out.push("0", "LAYER", "2", l.name, "70", "0", "62", "7", "6", "Continuous");
  out.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
  const pair = (c: number, v: string | number) => { out.push(String(c), String(v)); };
  for (const e of ents) {
    const p0 = e.pts[0]; if (!p0) continue;
    if (e.kind === "point" || e.kind === "note") {
      pair(0, "POINT"); pair(8, e.layer); pair(10, p0.x); pair(20, p0.y); pair(30, 0);
      if (e.text) { pair(0, "TEXT"); pair(8, e.layer); pair(10, p0.x); pair(20, p0.y); pair(40, 1.2); pair(1, e.text); }
    } else if (e.kind === "line" && e.pts[1]) {
      pair(0, "LINE"); pair(8, e.layer);
      pair(10, p0.x); pair(20, p0.y); pair(30, 0);
      pair(11, e.pts[1].x); pair(21, e.pts[1].y); pair(31, 0);
    } else if (e.kind === "circle" || e.kind === "arc") {
      pair(0, e.kind === "circle" ? "CIRCLE" : "ARC"); pair(8, e.layer);
      pair(10, p0.x); pair(20, p0.y); pair(30, 0); pair(40, e.r ?? 1);
      if (e.kind === "arc") { pair(50, 0); pair(51, 180); }
    } else if (e.kind === "text") {
      pair(0, "TEXT"); pair(8, e.layer); pair(10, p0.x); pair(20, p0.y); pair(40, 1.5); pair(1, e.text ?? "");
    } else {
      const pts = e.kind === "rect" && e.pts[1]
        ? [p0, { x: e.pts[1].x, y: p0.y }, e.pts[1], { x: p0.x, y: e.pts[1].y }] : e.pts;
      pair(0, "LWPOLYLINE"); pair(8, e.layer); pair(90, pts.length);
      pair(70, e.kind === "polygon" || e.kind === "rect" ? 1 : 0);
      for (const p of pts) { pair(10, p.x); pair(20, p.y); }
    }
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n");
}

export function MiniCad({ state, onBack }: { state: State; onBack: () => void }) {
  const { lang } = useT();
  const t3 = (x: Tri) => tri(lang, x);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ents, setEnts] = useState<Ent[]>(() => {
    try {
      const raw = localStorage.getItem("topox-minicad");
      if (raw) { const parsed = JSON.parse(raw) as Ent[]; nextId = Math.max(1, ...parsed.map((e) => e.id + 1)); return parsed; }
    } catch { /* fresh */ }
    return [];
  });
  const [layers, setLayers] = useState<Layer[]>(DEFAULT_LAYERS);
  const [group, setGroup] = useState<Group>("draw");
  const [tool, setTool] = useState<Tool>("line");
  const [draft, setDraft] = useState<Pt[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<Pt>({ x: 0, y: 0 });
  const [view, setView] = useState({ cx: 25, cy: 25, scale: 6 });
  const [snap, setSnap] = useState(true);
  const [ortho, setOrtho] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [measure, setMeasure] = useState<Pt[]>([]);
  const [status, setStatus] = useState("");
  const [projectId, setProjectId] = useState<number | "">(state.projects[0]?.id ?? "");
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const dragRef = useRef<{ startX: number; startY: number; moved: boolean; mode: "pan" | "move" | "none"; orig?: Ent } | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    try { localStorage.setItem("topox-minicad", JSON.stringify(ents)); } catch { /* full */ }
  }, [ents]);

  const commit = (next: Ent[]) => {
    undoRef.current.push(JSON.stringify(ents)); redoRef.current = [];
    setEnts(next);
  };
  const undo = () => {
    const prev = undoRef.current.pop(); if (!prev) return;
    redoRef.current.push(JSON.stringify(ents)); setEnts(JSON.parse(prev) as Ent[]);
  };
  const redo = () => {
    const next = redoRef.current.pop(); if (!next) return;
    undoRef.current.push(JSON.stringify(ents)); setEnts(JSON.parse(next) as Ent[]);
  };

  const layerColor = (name: string) => layers.find((l) => l.name === name)?.color ?? "#0e7a4f";
  const layerVisible = (name: string) => layers.find((l) => l.name === name)?.visible ?? true;
  const activeLayer = tool === "point" ? "POINTS" : tool === "text" || tool === "coord" ? "TEXT"
    : tool === "note" ? "NOTES" : "DRAW";

  // ----- canvas rendering -----
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth; const h = canvas.clientHeight;
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = document.documentElement.dataset.theme === "night"
      || (document.documentElement.dataset.theme !== "day"
        && window.matchMedia("(prefers-color-scheme: dark)").matches);
    ctx.fillStyle = dark ? "#0a1d12" : "#fbfefb"; ctx.fillRect(0, 0, w, h);
    const X = (p: Pt) => w / 2 + (p.x - view.cx) * view.scale;
    const Y = (p: Pt) => h / 2 - (p.y - view.cy) * view.scale;
    // grid: minor 5u, major 25u (adaptive)
    const step = view.scale > 20 ? 1 : view.scale > 4 ? 5 : 25;
    ctx.lineWidth = 1;
    for (let gx = Math.floor((view.cx - w / 2 / view.scale) / step) * step;
      gx < view.cx + w / 2 / view.scale; gx += step) {
      ctx.strokeStyle = gx % (step * 5) === 0 ? (dark ? "#1e4030" : "#cfe0d4") : (dark ? "#12291b" : "#e7f0e9");
      ctx.beginPath(); ctx.moveTo(X({ x: gx, y: 0 }), 0); ctx.lineTo(X({ x: gx, y: 0 }), h); ctx.stroke();
    }
    for (let gy = Math.floor((view.cy - h / 2 / view.scale) / step) * step;
      gy < view.cy + h / 2 / view.scale; gy += step) {
      ctx.strokeStyle = gy % (step * 5) === 0 ? (dark ? "#1e4030" : "#cfe0d4") : (dark ? "#12291b" : "#e7f0e9");
      ctx.beginPath(); ctx.moveTo(0, Y({ x: 0, y: gy })); ctx.lineTo(w, Y({ x: 0, y: gy })); ctx.stroke();
    }
    const drawEnt = (e: Ent, draftMode = false) => {
      ctx.strokeStyle = e.id === selected ? "#f5c400" : layerColor(e.layer);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = e.id === selected ? 3 : 2;
      if (draftMode) ctx.setLineDash([6, 4]); else ctx.setLineDash([]);
      const p0 = e.pts[0]; if (!p0) return;
      if (e.kind === "point" || e.kind === "note") {
        ctx.beginPath(); ctx.arc(X(p0), Y(p0), 5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(X(p0) - 9, Y(p0)); ctx.lineTo(X(p0) + 9, Y(p0));
        ctx.moveTo(X(p0), Y(p0) - 9); ctx.lineTo(X(p0), Y(p0) + 9); ctx.stroke();
        if (e.text) { ctx.font = "bold 12px sans-serif"; ctx.fillText(e.text, X(p0) + 10, Y(p0) - 8); }
      } else if (e.kind === "circle" || e.kind === "arc") {
        ctx.beginPath();
        ctx.arc(X(p0), Y(p0), Math.abs((e.r ?? 1) * view.scale), 0,
          e.kind === "circle" ? Math.PI * 2 : Math.PI, e.kind === "arc");
        ctx.stroke();
        ctx.beginPath(); ctx.arc(X(p0), Y(p0), 3, 0, Math.PI * 2); ctx.fill();
      } else if (e.kind === "text") {
        ctx.font = "bold 14px sans-serif"; ctx.fillText(e.text ?? "", X(p0), Y(p0));
      } else {
        const pts = e.kind === "rect" && e.pts[1]
          ? [p0, { x: e.pts[1].x, y: p0.y }, e.pts[1], { x: p0.x, y: e.pts[1].y }] : e.pts;
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(X(p), Y(p)) : ctx.lineTo(X(p), Y(p))));
        if (e.kind === "polygon" || e.kind === "rect") ctx.closePath();
        ctx.stroke();
        for (const p of pts) { ctx.beginPath(); ctx.arc(X(p), Y(p), 3, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.setLineDash([]);
    };
    for (const e of ents) if (layerVisible(e.layer)) drawEnt(e);
    if (draft.length > 0) {
      drawEnt({ id: -1, kind: tool === "rect" ? "rect" : tool === "polygon" ? "polygon" : "polyline",
        pts: [...draft, cursor], layer: activeLayer }, true);
    }
    if (measure.length > 0) {
      ctx.strokeStyle = "#be123c"; ctx.fillStyle = "#be123c"; ctx.lineWidth = 2;
      ctx.beginPath();
      measure.forEach((p, i) => (i === 0 ? ctx.moveTo(X(p), Y(p)) : ctx.lineTo(X(p), Y(p))));
      ctx.stroke();
      for (const p of measure) { ctx.beginPath(); ctx.arc(X(p), Y(p), 4, 0, Math.PI * 2); ctx.fill(); }
    }
    // pick crosshair
    ctx.strokeStyle = dark ? "#ffd21f" : "#b45309"; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(X(cursor) - 16, Y(cursor)); ctx.lineTo(X(cursor) + 16, Y(cursor));
    ctx.moveTo(X(cursor), Y(cursor) - 16); ctx.lineTo(X(cursor), Y(cursor) + 16);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(X(cursor), Y(cursor), 7, 0, Math.PI * 2); ctx.stroke();
    // north arrow
    ctx.fillStyle = dark ? "#eaf5ec" : "#10231a";
    ctx.font = "bold 13px sans-serif"; ctx.fillText("N ↑", w - 44, 22);
  }, [ents, layers, draft, cursor, view, selected, measure, tool, activeLayer]);

  const toWorld = (ev: React.PointerEvent): Pt => {
    const rect = canvasRef.current!.getBoundingClientRect();
    let x = view.cx + (ev.clientX - rect.left - rect.width / 2) / view.scale;
    let y = view.cy - (ev.clientY - rect.top - rect.height / 2) / view.scale;
    if (snap) { x = Math.round(x); y = Math.round(y); }
    const last = draft[draft.length - 1];
    if (ortho && last) {
      if (Math.abs(x - last.x) > Math.abs(y - last.y)) y = last.y; else x = last.x;
    }
    return { x, y };
  };

  const finishDraft = (pts: Pt[]) => {
    if (tool === "line" && pts.length >= 2) commit([...ents, { id: nextId++, kind: "line", pts: pts.slice(0, 2), layer: activeLayer }]);
    else if (tool === "rect" && pts.length >= 2) commit([...ents, { id: nextId++, kind: "rect", pts: pts.slice(0, 2), layer: activeLayer }]);
    else if ((tool === "circle" || tool === "arc") && pts.length >= 2) {
      const r = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      commit([...ents, { id: nextId++, kind: tool, pts: [pts[0]!], r, layer: activeLayer }]);
    } else if (tool === "polyline" && pts.length >= 2) commit([...ents, { id: nextId++, kind: "polyline", pts, layer: activeLayer }]);
    else if (tool === "polygon" && pts.length >= 3) commit([...ents, { id: nextId++, kind: "polygon", pts, layer: activeLayer }]);
    setDraft([]);
  };

  const hitTest = (p: Pt): Ent | null => {
    const tol = 14 / view.scale;
    let best: Ent | null = null; let bestD = Infinity;
    for (const e of ents) {
      if (!layerVisible(e.layer)) continue;
      for (const q of e.pts) {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      if ((e.kind === "circle" || e.kind === "arc") && e.pts[0]) {
        const d = Math.abs(Math.hypot(e.pts[0].x - p.x, e.pts[0].y - p.y) - (e.r ?? 0));
        if (d < bestD) { bestD = d; best = e; }
      }
    }
    return bestD <= Math.max(tol, 1.5) ? best : null;
  };

  const onTap = (p: Pt) => {
    if (tool === "pick" || group === "edit") {
      const hit = hitTest(p);
      setSelected(hit?.id ?? null);
      return;
    }
    if (tool.startsWith("measure")) { setMeasure((m) => [...m, p]); return; }
    if (tool === "point") {
      const n = ents.filter((e) => e.kind === "point").length + 1;
      commit([...ents, { id: nextId++, kind: "point", pts: [p], text: `P${n}`, layer: "POINTS" }]);
      return;
    }
    if (tool === "text" || tool === "note") {
      const label = textInput.trim() || (tool === "note" ? "Note" : "Text");
      commit([...ents, { id: nextId++, kind: tool, pts: [p], text: label, layer: activeLayer }]);
      return;
    }
    if (tool === "coord") {
      commit([...ents, { id: nextId++, kind: "text", pts: [p],
        text: `E=${fmt(p.x, 3)} N=${fmt(p.y, 3)}`, layer: "TEXT" }]);
      return;
    }
    const next = [...draft, p];
    if (tool === "line" || tool === "rect" || tool === "circle" || tool === "arc") {
      if (next.length >= 2) finishDraft(next); else setDraft(next);
    } else setDraft(next);
  };

  const measureResult = useMemo(() => {
    if (tool === "measure-dist" && measure.length >= 2) {
      let total = 0;
      for (let i = 1; i < measure.length; i++) total += Math.hypot(measure[i]!.x - measure[i - 1]!.x, measure[i]!.y - measure[i - 1]!.y);
      return `${t3(L("المسافة", "Distance", "Distance"))} = ${fmt(total, 3)} m`;
    }
    if (tool === "measure-area" && measure.length >= 3) {
      let a = 0;
      measure.forEach((p, i) => { const q = measure[(i + 1) % measure.length]!; a += p.x * q.y - q.x * p.y; });
      return `${t3(L("المساحة", "Surface", "Area"))} = ${fmt(Math.abs(a) / 2, 3)} m²`;
    }
    if (tool === "measure-angle" && measure.length >= 3) {
      const [a, b, c] = [measure[0]!, measure[1]!, measure[2]!];
      const v1 = Math.atan2(a.y - b.y, a.x - b.x); const v2 = Math.atan2(c.y - b.y, c.x - b.x);
      let deg = Math.abs(((v2 - v1) * 180) / Math.PI) % 360;
      if (deg > 180) deg = 360 - deg;
      return `${t3(L("الزاوية", "Angle", "Angle"))} = ${fmt(deg, 3)}°`;
    }
    return "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, tool, lang]);

  const sel = ents.find((e) => e.id === selected) ?? null;
  const editSelected = (fn: (e: Ent) => Ent | null) => {
    if (!sel) return;
    const out = fn(sel);
    commit(out ? ents.map((e) => (e.id === sel.id ? out : e)) : ents.filter((e) => e.id !== sel.id));
    if (!out) setSelected(null);
  };

  const fit = () => {
    if (ents.length === 0) { setView({ cx: 25, cy: 25, scale: 6 }); return; }
    const pts = ents.flatMap((e) => e.pts);
    const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
    const w = Math.max(10, Math.max(...xs) - Math.min(...xs));
    const h = Math.max(10, Math.max(...ys) - Math.min(...ys));
    const rect = canvasRef.current?.getBoundingClientRect();
    const scale = Math.min((rect?.width ?? 360) / (w * 1.3), (rect?.height ?? 420) / (h * 1.3));
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2,
      scale: Math.max(0.05, Math.min(60, scale)) });
  };

  const saveLibrary = useMutation({
    mutationFn: (kind: "dxf" | "png") => {
      if (kind === "dxf") {
        return api.uploadLibraryFile({ folder: "points", kind: "DXF", name: "topox-minicad.dxf",
          mimeType: "application/dxf", dataBase64: textToBase64(entitiesToDxf(ents, layers)) });
      }
      const dataUrl = canvasRef.current?.toDataURL("image/png") ?? "";
      return api.uploadLibraryFile({ folder: "images", kind: "PNG", name: "topox-minicad.png",
        mimeType: "image/png", dataBase64: dataUrl.split(",")[1] ?? "" });
    },
    onSuccess: () => { setStatus(t3(L("حُفظ في المكتبة ✓", "Enregistré dans la bibliothèque ✓", "Saved to library ✓")));
      void queryClient.invalidateQueries({ queryKey: ["state"] }); },
    onError: () => setStatus(t3(L("تعذّر الحفظ في المكتبة", "Échec d'enregistrement", "Library save failed"))),
  });
  const savePoints = useMutation({
    mutationFn: () => {
      const pts = ents.filter((e) => e.kind === "point").map((e, i) => ({
        name: (e.text ?? `P${i + 1}`).slice(0, 40), e: e.pts[0]?.x ?? 0, n: e.pts[0]?.y ?? 0,
        z: null, code: "CAD", layer: e.layer,
      }));
      return api.importPoints({ projectId: projectId === "" ? null : projectId,
        newProjectName: projectId === "" ? "Mini CAD" : null, points: pts });
    },
    onSuccess: (r) => { setStatus(`${t3(L("حُفظت النقاط في المشروع", "Points enregistrés", "Points saved"))}: ${r.count}`);
      void queryClient.invalidateQueries({ queryKey: ["state"] }); },
    onError: () => setStatus(t3(L("تعذّر حفظ النقاط", "Échec", "Point save failed"))),
  });

  const gpsPoint = () => {
    if (!navigator.geolocation) { setStatus("GPS ✗"); return; }
    navigator.geolocation.getCurrentPosition((pos) => {
      const utm = latLonToUtm(pos.coords.latitude, pos.coords.longitude, 31);
      const p = { x: Math.round(utm.easting), y: Math.round(utm.northing) };
      const n = ents.filter((e) => e.kind === "point").length + 1;
      commit([...ents, { id: nextId++, kind: "point", pts: [p], text: `GPS${n}`, layer: "POINTS" }]);
      setView({ cx: p.x, cy: p.y, scale: 2 });
      setStatus(`GPS UTM31 E=${fmt(utm.easting, 1)} N=${fmt(utm.northing, 1)} ±${fmt(pos.coords.accuracy, 0)}m`);
    }, () => setStatus(t3(L("تعذّر تحديد الموقع", "Position indisponible", "Location unavailable"))),
    { enableHighAccuracy: true, timeout: 15000 });
  };

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-2 text-sm font-bold ring-1 transition active:scale-95 ${
      active ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
        : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"}`;
  const iconBtn = "flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] shadow-sm ring-1 ring-[var(--border)] active:scale-95 disabled:opacity-40";

  return (
    <div className="space-y-3">
      <ScreenHeader title="Mini CAD" subtitle={t3(L("محرر رسم ميداني — TOPOX", "Éditeur de dessin terrain — TOPOX", "Field drawing editor — TOPOX"))} onBack={onBack} />
      <div className="flex items-center gap-2" dir="ltr">
        <button type="button" aria-label="Undo" className={iconBtn} onClick={undo}><Undo2 size={19} aria-hidden /></button>
        <button type="button" aria-label="Redo" className={iconBtn} onClick={redo}><Redo2 size={19} aria-hidden /></button>
        <button type="button" aria-label={t3(L("ملاءمة العرض", "Tout afficher", "Fit view"))} className={iconBtn} onClick={fit}><Maximize size={19} aria-hidden /></button>
        <button type="button" aria-label="Zoom in" className={iconBtn}
          onClick={() => setView((v) => ({ ...v, scale: Math.min(80, v.scale * 1.35) }))}><Plus size={19} aria-hidden /></button>
        <button type="button" aria-label="Zoom out" className={iconBtn}
          onClick={() => setView((v) => ({ ...v, scale: Math.max(0.03, v.scale / 1.35) }))}><span className="text-xl font-bold">−</span></button>
        <button type="button" aria-label="GPS" className={iconBtn} onClick={gpsPoint}><LocateFixed size={19} aria-hidden /></button>
        <span className="num ms-auto rounded-full bg-[var(--surface)] px-3 py-2 text-sm font-bold ring-1 ring-[var(--border)]">
          X {fmt(cursor.x, 2)} · Y {fmt(cursor.y, 2)}
        </span>
      </div>

      <div className="relative overflow-hidden rounded-[var(--radius)] ring-1 ring-[var(--border)]">
        <canvas ref={canvasRef} className="block h-[52dvh] w-full touch-none"
          aria-label={t3(L("لوحة رسم Mini CAD", "Canevas Mini CAD", "Mini CAD canvas"))}
          onPointerDown={(ev) => {
            (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
            const p = toWorld(ev); setCursor(p);
            dragRef.current = { startX: ev.clientX, startY: ev.clientY, moved: false,
              mode: tool === "move" && sel ? "move" : tool === "pick" ? "pan" : "none",
              orig: sel ?? undefined };
          }}
          onPointerMove={(ev) => {
            const p = toWorld(ev); setCursor(p);
            const drag = dragRef.current; if (!drag) return;
            const dx = ev.clientX - drag.startX; const dy = ev.clientY - drag.startY;
            if (Math.hypot(dx, dy) > 6) drag.moved = true;
            if (!drag.moved) return;
            if (drag.mode === "pan") {
              setView((v) => ({ ...v, cx: v.cx - dx / v.scale, cy: v.cy + dy / v.scale }));
              drag.startX = ev.clientX; drag.startY = ev.clientY;
            } else if (drag.mode === "move" && drag.orig) {
              const orig = drag.orig;
              const wx = dx / view.scale; const wy = -dy / view.scale;
              setEnts((list) => list.map((e) => e.id === orig.id
                ? { ...orig, pts: orig.pts.map((q) => ({ x: q.x + wx, y: q.y + wy })) } : e));
            }
          }}
          onPointerUp={(ev) => {
            const drag = dragRef.current; dragRef.current = null;
            if (drag?.mode === "move" && drag.moved) {
              undoRef.current.push(JSON.stringify(ents.map((e) => e.id === drag.orig?.id ? drag.orig : e)));
              return;
            }
            if (!drag?.moved) onTap(toWorld(ev));
          }}
        />
        {(draft.length > 0 || measure.length > 0) && (
          <div className="absolute bottom-2 start-2 flex gap-2">
            {draft.length > 0 && (tool === "polyline" || tool === "polygon") && (
              <button type="button" className="rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] shadow"
                onClick={() => finishDraft(draft)}>
                {t3(L("إنهاء", "Terminer", "Finish"))} ({draft.length})
              </button>
            )}
            <button type="button" aria-label="ESC"
              className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-3 py-2 font-bold ring-1 ring-[var(--border)]"
              onClick={() => { setDraft([]); setMeasure([]); }}>
              <X size={16} aria-hidden /> ESC
            </button>
          </div>
        )}
        {measureResult && (
          <p role="status" className="num absolute top-2 start-2 rounded-full bg-[var(--navy)] px-3 py-1.5 font-bold text-[var(--on-navy)]">
            {measureResult}
          </p>
        )}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Mini CAD tools">
        {GROUPS.map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={group === g.key} className={chip(group === g.key)}
            onClick={() => {
              setGroup(g.key); setDraft([]); setMeasure([]);
              if (g.key === "pick") setTool("pick");
              if (g.key === "draw") setTool("line");
              if (g.key === "edit") setTool("pick");
              if (g.key === "measure") setTool("measure-dist");
              if (g.key === "annotate") setTool("text");
              if (g.key === "notes") setTool("note");
            }}>
            {t3(g.label)}
          </button>
        ))}
      </div>

      {group === "draw" && (
        <div className="flex flex-wrap gap-2">
          {DRAW_TOOLS.map((d) => (
            <button key={d.key} type="button" className={chip(tool === d.key)}
              onClick={() => { setTool(d.key); setDraft([]); }}>{t3(d.label)}</button>
          ))}
        </div>
      )}
      {group === "measure" && (
        <div className="flex flex-wrap gap-2">
          {([["measure-dist", L("مسافة", "Distance", "Distance")],
            ["measure-area", L("مساحة", "Surface", "Area")],
            ["measure-angle", L("زاوية", "Angle", "Angle")]] as [Tool, Tri][]).map(([k, label]) => (
            <button key={k} type="button" className={chip(tool === k)}
              onClick={() => { setTool(k); setMeasure([]); }}>
              <Ruler size={15} aria-hidden className="me-1 inline" />{t3(label)}
            </button>
          ))}
        </div>
      )}
      {group === "annotate" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(tool === "text")} onClick={() => setTool("text")}>
            <Type size={15} aria-hidden className="me-1 inline" />{t3(L("نص", "Texte", "Text"))}
          </button>
          <button type="button" className={chip(tool === "coord")} onClick={() => setTool("coord")}>
            <Crosshair size={15} aria-hidden className="me-1 inline" />{t3(L("إحداثيات E/N", "Coordonnées E/N", "E/N coordinate"))}
          </button>
        </div>
      )}
      {(tool === "text" || tool === "note") && (
        <input aria-label={t3(L("نص التعليق", "Texte d'annotation", "Annotation text"))} value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder={t3(L("اكتب النص ثم المس موضعه على اللوحة…", "Écrivez puis touchez l'emplacement…", "Type, then tap its place…"))}
          className={inputClass} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={chip(snap)} aria-pressed={snap} onClick={() => setSnap((s) => !s)}>Snap 1m</button>
        <button type="button" className={chip(ortho)} aria-pressed={ortho} onClick={() => setOrtho((s) => !s)}>Ortho</button>
        <span className="text-sm text-[var(--dim)]">
          {ents.length} {t3(L("عنصر", "éléments", "entities"))} · {t3(L("حفظ تلقائي على الجهاز", "Sauvegarde auto sur l'appareil", "Auto-saved on device"))}
        </span>
      </div>

      {group === "edit" && (
        <Card className="space-y-3">
          <p className="font-bold">{sel
            ? `${t3(L("المحدد", "Sélection", "Selected"))}: ${sel.kind} · ${sel.layer}${sel.text ? ` · ${sel.text}` : ""}`
            : t3(L("المس عنصراً لتحديده", "Touchez un élément pour le sélectionner", "Tap an entity to select it"))}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(tool === "move")} disabled={!sel}
              onClick={() => setTool("move")}><Move size={15} aria-hidden className="me-1 inline" />{t3(L("نقل بالسحب", "Déplacer", "Move (drag)"))}</button>
            <button type="button" className={chip(false)} disabled={!sel} onClick={() => {
              if (!sel) return;
              const copy = { ...sel, id: nextId++, pts: sel.pts.map((p) => ({ x: p.x + 5, y: p.y + 5 })) };
              commit([...ents, copy]); setSelected(copy.id);
            }}><Copy size={15} aria-hidden className="me-1 inline" />{t3(L("نسخ", "Copier", "Copy"))}</button>
            <button type="button" className={chip(false)} disabled={!sel} onClick={() => editSelected((e) => {
              const c = centroid(e); const a = (15 * Math.PI) / 180;
              return transform(e, (p) => ({ x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
                y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a) }));
            })}><RotateCw size={15} aria-hidden className="me-1 inline" />15°</button>
            <button type="button" className={chip(false)} disabled={!sel} onClick={() => editSelected((e) => {
              const c = centroid(e);
              return transform(e, (p) => ({ x: c.x + (p.x - c.x) * 1.2, y: c.y + (p.y - c.y) * 1.2 }));
            })}><Scaling size={15} aria-hidden className="me-1 inline" />×1.2</button>
            <button type="button" className={chip(false)} disabled={!sel} onClick={() => editSelected((e) => {
              const c = centroid(e);
              return transform(e, (p) => ({ x: c.x + (p.x - c.x) / 1.2, y: c.y + (p.y - c.y) / 1.2 }));
            })}><Scaling size={15} aria-hidden className="me-1 inline" />÷1.2</button>
            <button type="button" className={chip(false)} disabled={!sel} onClick={() => editSelected((e) => {
              const c = centroid(e);
              return transform(e, (p) => ({ x: 2 * c.x - p.x, y: p.y }));
            })}><FlipHorizontal2 size={15} aria-hidden className="me-1 inline" />{t3(L("مرآة", "Miroir", "Mirror"))}</button>
            <button type="button" className={chip(false)} disabled={!sel}
              onClick={() => editSelected(() => null)}>
              <Trash2 size={15} aria-hidden className="me-1 inline" />{t3(L("حذف", "Supprimer", "Delete"))}</button>
          </div>
        </Card>
      )}

      {group === "layers" && (
        <Card className="space-y-2">
          <p className="flex items-center gap-2 font-bold"><Layers size={18} aria-hidden />{t3(L("الطبقات", "Calques", "Layers"))}</p>
          {layers.map((l) => (
            <div key={l.name} className="flex items-center gap-3">
              <span className="h-4 w-4 rounded" style={{ background: l.color }} aria-hidden />
              <span className="num font-bold">{l.name}</span>
              <span className="text-sm text-[var(--dim)]">{ents.filter((e) => e.layer === l.name).length}</span>
              <button type="button" className="ms-auto flex h-10 w-10 items-center justify-center rounded-full ring-1 ring-[var(--border)]"
                aria-label={`${l.name} ${l.visible ? "hide" : "show"}`}
                onClick={() => setLayers((ls) => ls.map((x) => x.name === l.name ? { ...x, visible: !x.visible } : x))}>
                {l.visible ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
              </button>
            </div>
          ))}
        </Card>
      )}

      {group === "notes" && (
        <Card className="space-y-2">
          <p className="font-bold">{t3(L("دبابيس الملاحظات", "Notes épinglées", "Note pins"))}</p>
          {ents.filter((e) => e.kind === "note").length === 0
            ? <p className="text-sm text-[var(--dim)]">{t3(L("اكتب ملاحظة ثم المس موضعها.", "Écrivez une note puis touchez son emplacement.", "Type a note, then tap its place."))}</p>
            : ents.filter((e) => e.kind === "note").map((e) => (
              <p key={e.id} className="flex items-center gap-2 text-sm">
                <PenLine size={15} aria-hidden /> {e.text}
                <span className="num text-[var(--dim)]">X {fmt(e.pts[0]?.x ?? 0, 1)} · Y {fmt(e.pts[0]?.y ?? 0, 1)}</span>
              </p>
            ))}
        </Card>
      )}

      <Card className="space-y-3">
        <p className="font-bold">{t3(L("حفظ وتصدير", "Enregistrer et exporter", "Save & export"))}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <GhostButton onClick={() => downloadText("topox-minicad.dxf", entitiesToDxf(ents, layers), "application/dxf")}>
            <Download size={18} aria-hidden /> DXF
          </GhostButton>
          <GhostButton onClick={() => {
            const url = canvasRef.current?.toDataURL("image/png");
            if (!url) return;
            const a = document.createElement("a"); a.href = url; a.download = "topox-minicad.png"; a.click();
          }}><Download size={18} aria-hidden /> PNG</GhostButton>
          <GhostButton onClick={() => saveLibrary.mutate("dxf")} disabled={saveLibrary.isPending || ents.length === 0}>
            <Save size={18} aria-hidden /> {t3(L("DXF إلى المكتبة", "DXF vers bibliothèque", "DXF to library"))}
          </GhostButton>
          <GhostButton onClick={() => saveLibrary.mutate("png")} disabled={saveLibrary.isPending}>
            <Save size={18} aria-hidden /> {t3(L("PNG إلى المكتبة", "PNG vers bibliothèque", "PNG to library"))}
          </GhostButton>
        </div>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">
            {t3(L("حفظ النقاط في مشروع", "Enregistrer les points dans un projet", "Save points to project"))}
          </span>
          <select aria-label={t3(L("المشروع", "Projet", "Project"))} value={projectId}
            onChange={(e) => setProjectId(e.target.value === "" ? "" : Number(e.target.value))}
            className={inputClass}>
            <option value="">{t3(L("مشروع جديد: Mini CAD", "Nouveau projet : Mini CAD", "New project: Mini CAD"))}</option>
            {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <PrimaryButton onClick={() => savePoints.mutate()}
          disabled={savePoints.isPending || ents.every((e) => e.kind !== "point")}>
          <Save size={19} aria-hidden />
          {t3(L("حفظ نقاط الرسم في المشروع", "Enregistrer les points dessinés", "Save drawn points to project"))}
        </PrimaryButton>
        <GhostButton onClick={() => { commit([]); setSelected(null); setDraft([]); }}>
          <Eraser size={18} aria-hidden /> {t3(L("مسح اللوحة", "Effacer le canevas", "Clear canvas"))}
        </GhostButton>
        {status && <p role="status" className="text-sm font-semibold text-[var(--success)]">{status}</p>}
      </Card>
    </div>
  );
}
