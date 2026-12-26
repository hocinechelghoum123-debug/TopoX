// Professional CAD workspace chrome: left navigator (layers /
// object tree / project files), right properties panel, bottom
// status bar. Dark CAD theme, collapsible drawers on mobile,
// fixed side panels on desktop (lg+). Pure presentation: all state
// and operations live in DxfScreen; nothing here fakes an edit.
import { memo, useState, type ReactNode } from "react";
import { Eye, EyeOff, FolderOpen, Layers, ListTree, X } from "lucide-react";
import { L, useTri } from "../field/tri";

export interface WorkspaceLayer { name: string; count: number; color: string; hidden: boolean }
export interface WorkspaceObject { index: number; label: string; layer: string }
export interface WorkspaceFile { name: string; meta: string; current: boolean }

// No backdrop-blur: blurring a full-height drawer over a live CAD
// canvas forces iOS WebKit to re-composite the canvas every frame
// and is a known tab-kill contributor on large drawings.
const panelCls =
  "absolute z-40 flex flex-col bg-[#14181d] text-white shadow-2xl ring-1 ring-white/15";

export const LeftWorkspacePanel = memo(function LeftWorkspacePanel(props: {
  open: boolean;
  onClose: () => void;
  layers: WorkspaceLayer[];
  currentLayer: string;
  onSelectLayer: (name: string) => void;
  onToggleLayer: (name: string) => void;
  objects: WorkspaceObject[];
  objectTotal: number;
  selectedIndex: number | null;
  onSelectObject: (index: number) => void;
  files: WorkspaceFile[];
  onOpenFile: (name: string) => void;
}) {
  const t3 = useTri();
  // Windowed lists: rendering 300 object rows (plus every layer) as
  // DOM on a phone that is already holding a 30k-entity drawing and
  // the WASM heap is exactly the memory spike that gets the tab
  // killed. Render a page at a time; "show more" widens it.
  const [objectShown, setObjectShown] = useState(60);
  const [layerShown, setLayerShown] = useState(80);
  if (!props.open) return null;
  return (
    <aside
      aria-label={t3(L("لوحة الطبقات والعناصر", "Calques et objets", "Layers and objects"))}
      className={`${panelCls} inset-y-0 start-0 w-[min(82vw,300px)] lg:w-[280px]`}
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 56px)", paddingBottom: "calc(env(safe-area-inset-bottom) + 64px)" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <Layers size={17} aria-hidden className="text-[var(--accent)]" />
        <h2 className="flex-1 text-sm font-black">{t3(L("الطبقات", "Calques", "Layers"))}</h2>
        <button type="button" onClick={props.onClose} aria-label={t3(L("إغلاق", "Fermer", "Close"))}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 active:scale-95">
          <X size={16} aria-hidden />
        </button>
      </div>
      <ul className="max-h-[38%] divide-y divide-white/8 overflow-y-auto px-2">
        {props.layers.slice(0, layerShown).map((layer) => (
          <li key={layer.name} className="flex items-center gap-1.5 py-1">
            <span className="h-3.5 w-3.5 shrink-0 rounded" style={{ background: layer.color }} aria-hidden />
            <button type="button" onClick={() => props.onSelectLayer(layer.name)}
              className={`num min-w-0 flex-1 truncate text-start text-sm font-semibold ${layer.hidden ? "line-through opacity-50" : ""} ${props.currentLayer === layer.name ? "text-[var(--accent)]" : ""}`}>
              {layer.name}
            </button>
            <span className="num text-xs text-white/50">{layer.count}</span>
            <button type="button" aria-pressed={!layer.hidden}
              aria-label={`${t3(L("إظهار أو إخفاء الطبقة", "Afficher/masquer le calque", "Show/hide layer"))} ${layer.name}`}
              onClick={() => props.onToggleLayer(layer.name)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
              {layer.hidden ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </li>
        ))}
        {props.layers.length > layerShown && (
          <li>
            <button type="button" onClick={() => setLayerShown((n) => n + 80)}
              className="w-full rounded-lg px-2 py-2 text-start text-sm font-bold text-[var(--accent)] active:scale-[0.99]">
              {t3(L("عرض المزيد من الطبقات", "Afficher plus de calques", "Show more layers"))}
              <span className="num ms-1 text-xs text-white/50">{layerShown}/{props.layers.length}</span>
            </button>
          </li>
        )}
      </ul>
      <div className="flex items-center gap-2 px-3 pb-1 pt-3">
        <ListTree size={17} aria-hidden className="text-[var(--accent)]" />
        <h2 className="flex-1 text-sm font-black">
          {t3(L("العناصر", "Objets", "Objects"))}
          <span className="num ms-1 text-xs font-bold text-white/50">{props.objectTotal}</span>
        </h2>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-white/8 overflow-y-auto px-2">
        {props.objects.slice(0, objectShown).map((obj) => (
          <li key={obj.index} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 37px" }}>
            <button type="button" aria-pressed={props.selectedIndex === obj.index}
              onClick={() => props.onSelectObject(obj.index)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-sm active:scale-[0.99] ${props.selectedIndex === obj.index ? "bg-[var(--accent)] font-black text-[var(--on-accent)]" : ""}`}>
              <span className="num shrink-0 text-xs opacity-60">#{obj.index + 1}</span>
              <span className="min-w-0 flex-1 truncate">{obj.label}</span>
              <span className="num shrink-0 truncate text-xs opacity-60">{obj.layer}</span>
            </button>
          </li>
        ))}
        {props.objects.length > objectShown && (
          <li>
            <button type="button" onClick={() => setObjectShown((n) => n + 60)}
              className="w-full rounded-lg px-2 py-2 text-start text-sm font-bold text-[var(--accent)] active:scale-[0.99]">
              {t3(L("عرض المزيد من العناصر", "Afficher plus d'objets", "Show more objects"))}
              <span className="num ms-1 text-xs text-white/50">{objectShown}/{props.objects.length}</span>
            </button>
          </li>
        )}
        {props.objectTotal > props.objects.length && objectShown >= props.objects.length && (
          <li className="px-2 py-2 text-xs text-white/50">
            {t3(L("تُعرض أول العناصر فقط؛ اضغط عنصراً في الرسم لتحديده", "Premiers objets seulement ; touchez le dessin pour sélectionner", "Showing first objects only; tap the drawing to select"))}
          </li>
        )}
      </ul>
      <div className="flex items-center gap-2 px-3 pb-1 pt-3">
        <FolderOpen size={17} aria-hidden className="text-[var(--accent)]" />
        <h2 className="text-sm font-black">{t3(L("ملفات المشروع", "Fichiers du projet", "Project files"))}</h2>
      </div>
      <ul className="max-h-[26%] divide-y divide-white/8 overflow-y-auto px-2 pb-2">
        {props.files.map((file) => (
          <li key={file.name}>
            <button type="button" disabled={file.current} onClick={() => props.onOpenFile(file.name)}
              className={`w-full rounded-lg px-2 py-2 text-start active:scale-[0.99] disabled:opacity-100 ${file.current ? "bg-white/10" : ""}`}>
              <span className="num block truncate text-sm font-bold">{file.name}</span>
              <span className="num block text-xs text-white/50">{file.meta}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
});

export const RightPropertiesPanel = memo(function RightPropertiesPanel(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const t3 = useTri();
  if (!props.open) return null;
  return (
    <aside
      aria-label={t3(L("خصائص العنصر", "Propriétés", "Properties"))}
      className={`${panelCls} inset-x-0 bottom-0 max-h-[52%] rounded-t-3xl lg:inset-x-auto lg:inset-y-0 lg:end-0 lg:max-h-none lg:w-[300px] lg:rounded-none`}
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 64px)" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 px-3 py-2 lg:pt-[calc(env(safe-area-inset-top)+60px)]">
        <h2 className="min-w-0 flex-1 truncate text-sm font-black">{props.title}</h2>
        <button type="button" onClick={props.onClose} aria-label={t3(L("إغلاق", "Fermer", "Close"))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">{props.children}</div>
    </aside>
  );
});

export const WorkspaceStatusBar = memo(function WorkspaceStatusBar(props: {
  coords: string;
  tool: string;
  document: string;
  progressPct: number | null;
  busy: boolean;
}) {
  return (
    <div role="status" className="num flex items-center gap-3 overflow-x-auto whitespace-nowrap border-t border-white/10 bg-[#0d1013] px-3 py-1.5 text-[11px] font-bold text-white/80">
      <span className="text-[var(--accent)]">{props.coords}</span>
      <span className="min-w-0 flex-1 truncate">{props.tool}</span>
      <span className="shrink-0">{props.document}</span>
      {props.busy && (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-white/15">
            {props.progressPct !== null
              ? <span className="block h-full bg-[var(--accent)]" style={{ width: `${props.progressPct}%` }} />
              : <span className="progress-slide block h-full w-1/3 bg-[var(--accent)]" />}
          </span>
          {props.progressPct !== null ? `${props.progressPct}%` : "…"}
        </span>
      )}
    </div>
  );
});
