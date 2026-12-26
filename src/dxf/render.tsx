// DXF preview rendering on Canvas 2D (was one SVG node per entity).
//
// Why canvas: a converted Covadis DWG renders up to 30,000 entities,
// each polyline carrying hundreds of points. As SVG that is 30k DOM
// nodes with multi-megabyte `points` attributes — and the magnifier
// rendered them a second time. On iPhone WebKit that layer can simply
// never paint: the preview frame appears, the drawing is blank, and
// nothing errors. Canvas draws the same entities into one element,
// culls off-viewport geometry, decimates points closer than a pixel,
// uses pixel-based stroke widths (never sub-pixel at UTM scale), and
// can count its own painted pixels so the screen can auto-diagnose a
// blank frame (fit-all + show-all-layers + thicker strokes) instead
// of showing silence. That pixel readback (getImageData over the
// whole canvas) forces a GPU/CPU sync, so it runs on the FIRST draw
// of a drawing only (plus the blank-recovery redraw) — never on
// pan/zoom/resize, where it was pure jank on every gesture frame.
import { memo, useEffect, useRef } from "react";
import {
  dashForLinetype, type DxfEntity, type EntityBbox,
} from "../dxf";
import type { Prefs } from "../lib";

export const ACI_COLORS: Record<number, string> = {
  1: "#dc2626", 2: "#ca8a04", 3: "#16a34a", 4: "#0891b2", 5: "#2563eb",
  6: "#c026d3", 7: "#334155", 8: "#64748b", 9: "#94a3b8",
};

export interface DxfView { cx: number; cy: number; w: number }

export interface DrawStats {
  /** Entities actually drawn (visible layer + intersecting viewport). */
  drawn: number;
  /** Entities skipped: hidden layer or outside the viewport. */
  culled: number;
  /**
   * Sampled non-background pixels after drawing (0 = blank frame),
   * or null when this draw was not sampled. Sampling is first-draw
   * diagnosis only (see `diagnosePainted`), so pan/zoom/resize draws
   * report null — unknown, NOT blank.
   */
  paintedPixels: number | null;
}

export interface DxfCanvasProps {
  entities: DxfEntity[];
  bboxes: EntityBbox[];
  view: DxfView;
  /** width / height of the canvas box (4/3 preview, 1 magnifier). */
  aspect: number;
  hidden: Set<string>;
  layerColor: Map<string, string>;
  layerLinetype: Map<string, string | null>;
  prefs: Prefs;
  /** Stroke-width multiplier (blank-preview recovery raises it). */
  strokeBoost?: number;
  ariaLabel: string;
  className?: string;
  onDrawn?: (stats: DrawStats) => void;
  /**
   * Ask for the painted-pixel diagnosis on the next draw. The screen
   * sets this only while a blank check is pending (first draw after
   * a file opens, and the blank-recovery redraw); every other draw
   * skips getImageData entirely. Even when set, sampling happens at
   * most once per (entities, strokeBoost) pair, so a ResizeObserver
   * echo or a gesture frame before the parent re-renders cannot
   * re-trigger the readback. The magnifier never sets it.
   */
  diagnosePainted?: boolean;
  /** FastView-style black CAD canvas (vivid colours) vs white. */
  dark?: boolean;
  /** Entity index skipped here because the selection overlay is
   * drawing it translated while the user drags it. */
  excludeIndex?: number | null;
}

const BG = "#fdfefe";
const BG_DARK = "#000000";

/**
 * CAD plans are drawn for a black background: white, yellow, cyan and
 * other light true colours are common and near-invisible on the light
 * preview — a silent blank drawing. Darken anything too light while
 * preserving its hue (yellow stays yellow, just readable).
 */
export function vividOnBlack(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const v = Number.parseInt(m[1] ?? "0", 16);
  const r = (v >> 16) & 0xff, g = (v >> 8) & 0xff, b = v & 0xff;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum >= 0.32) return color;
  const f = 0.55 / Math.max(lum, 0.02);
  const ch = (c: number) => Math.round(Math.min(255, c * f + 30)).toString(16).padStart(2, "0");
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

export function visibleColor(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const v = Number.parseInt(m[1] ?? "0", 16);
  const r = (v >> 16) & 0xff;
  const g = (v >> 8) & 0xff;
  const b = v & 0xff;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance <= 0.55) return color;
  const factor = 0.42 / luminance;
  const channel = (c: number) =>
    Math.round(Math.min(255, c * factor)).toString(16).padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function entityColor(
  entity: DxfEntity, layerColor: Map<string, string>, dark = false,
): string {
  const raw = 
    entity.trueColor
    || (entity.color !== null && entity.color !== 256 && ACI_COLORS[entity.color])
    || layerColor.get(entity.layer)
    || (dark ? "#e2e8f0" : "#334155");
  return dark ? vividOnBlack(raw) : visibleColor(raw);
}

/**
 * Backing-store DPR cap by drawing weight. A full-screen canvas at
 * DPR 3 (iPhone Pro) is ~9x the CSS pixels; even DPR 2 is 4x, and
 * every pan/zoom frame re-rasterises up to 30k entities into it
 * while the WASM heap and entity arrays are also resident — the
 * combination iOS Safari answers with "A problem repeatedly
 * occurred". Dense drawings trade a little sharpness for staying
 * alive; small drawings keep full retina.
 */
export function canvasDpr(entityCount: number, deviceDpr: number): number {
  // Huge drawings: DPR 1 — the backing store is pure memory on iOS.
  const cap = entityCount > 12000 ? 1 : entityCount > 6000 ? 1.25 : 2;
  return Math.min(cap, deviceDpr || 1);
}

export const DxfCanvas = memo(function DxfCanvas({
  entities, bboxes, view, aspect, hidden, layerColor, layerLinetype,
  prefs, strokeBoost = 1, ariaLabel, className, onDrawn, dark = false,
  excludeIndex = null, diagnosePainted = false,
}: DxfCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDrawnRef = useRef(onDrawn);
  onDrawnRef.current = onDrawn;
  // Read via ref, not the effect deps: toggling the diagnosis request
  // must not itself redraw; the draw that matters (new drawing, or
  // the recovery view/boost change) is already triggered by its own
  // dep change and picks the current flag up here.
  const diagnoseRef = useRef(diagnosePainted);
  diagnoseRef.current = diagnosePainted;
  // One-shot guard: the (entities, strokeBoost) pair last sampled.
  // A new file (new entities array) or the blank recovery (boost
  // 1 -> 3) is a new pair and samples again; pan/zoom/resize of the
  // same drawing never does.
  const sampledRef = useRef<{ entities: DxfEntity[]; strokeBoost: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW === 0 || cssH === 0) return;
      const dpr = canvasDpr(entities.length, window.devicePixelRatio || 1);
      const pxW = Math.round(cssW * dpr);
      const pxH = Math.round(cssH * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = dark ? BG_DARK : BG;
      ctx.fillRect(0, 0, pxW, pxH);

      const viewH = view.w / aspect;
      const minE = view.cx - view.w / 2;
      const maxN = view.cy + viewH / 2;
      const scale = pxW / view.w; // device px per world unit
      const X = (e: number) => (e - minE) * scale;
      const Y = (n: number) => (maxN - n) * scale;
      const rect = {
        minE, maxE: view.cx + view.w / 2,
        minN: view.cy - viewH / 2, maxN,
      };
      // Pixel-based stroke: at least ~1.4 device px whatever the
      // coordinate scale (UTM metres or millimetres alike).
      const strokePx = Math.max(1.4 * dpr, (pxW / 220)) * strokeBoost;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      let drawn = 0;
      let culled = 0;
      for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        const box = bboxes[i];
        if (!entity || !box || i === excludeIndex || hidden.has(entity.layer)
          || box.maxE < rect.minE || box.minE > rect.maxE
          || box.maxN < rect.minN || box.minN > rect.maxN) {
          culled += 1;
          continue;
        }
        const color = entityColor(entity, layerColor, dark);
        const linetype = entity.linetype && entity.linetype.toUpperCase() !== "BYLAYER"
          ? entity.linetype
          : layerLinetype.get(entity.layer) ?? null;
        const dash = dashForLinetype(linetype, view.w / 90);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = strokePx;
        ctx.setLineDash(
          dash ? dash.split(" ").map((v) => Number.parseFloat(v) * scale) : [],
        );

        if (entity.kind === "polyline" || entity.kind === "image") {
          const pts = entity.pts;
          if (pts.length === 0) { culled += 1; continue; }
          ctx.beginPath();
          let lastX = Number.NaN;
          let lastY = Number.NaN;
          let started = false;
          for (const p of pts) {
            const x = X(p.e);
            const y = Y(p.n);
            // Decimate: vertices closer than ~0.8 device px add cost,
            // not shape (contours can carry thousands per entity).
            if (started && Math.abs(x - lastX) < 0.8 && Math.abs(y - lastY) < 0.8) {
              continue;
            }
            if (!started) { ctx.moveTo(x, y); started = true; }
            else ctx.lineTo(x, y);
            lastX = x;
            lastY = y;
          }
          const closed = entity.kind === "image" || entity.closed;
          if (closed) {
            ctx.closePath();
            ctx.globalAlpha = entity.kind === "polyline" && entity.filled ? 0.2 : 0.09;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          ctx.stroke();
          if (entity.kind === "image") {
            const a = pts[0];
            const c = pts[2];
            if (a && c) {
              ctx.beginPath();
              ctx.moveTo(X(a.e), Y(a.n));
              ctx.lineTo(X(c.e), Y(c.n));
              ctx.stroke();
            }
            if (a) {
              ctx.font = `700 ${Math.max(10 * dpr, pxW / 40)}px sans-serif`;
              ctx.fillText("IMAGE", X(a.e), Y(a.n));
            }
          }
        } else if (entity.kind === "point") {
          const sizeScale = prefs.pointSize === "S" ? 0.7
            : prefs.pointSize === "L" ? 1.5 : 1;
          const r = Math.max(2.2 * dpr, pxW / 130) * sizeScale * strokeBoost;
          const x = X(entity.e);
          const y = Y(entity.n);
          ctx.setLineDash([]);
          if (prefs.pointSymbol === "circle") {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          } else if (prefs.pointSymbol === "triangle") {
            ctx.beginPath();
            ctx.moveTo(x, y - r * 1.3);
            ctx.lineTo(x - r * 1.2, y + r);
            ctx.lineTo(x + r * 1.2, y + r);
            ctx.closePath();
            ctx.fill();
          } else if (prefs.pointSymbol === "square") {
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
          } else {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.moveTo(x - r * 1.7, y);
            ctx.lineTo(x + r * 1.7, y);
            ctx.moveTo(x, y - r * 1.7);
            ctx.lineTo(x, y + r * 1.7);
            ctx.stroke();
          }
        } else if (entity.kind === "circle") {
          ctx.beginPath();
          ctx.arc(X(entity.e), Y(entity.n), Math.abs(entity.r * scale), 0, Math.PI * 2);
          ctx.stroke();
        } else if (entity.kind === "arc") {
          // Canvas angles run clockwise (Y down); plan angles CCW.
          const start = (-entity.start * Math.PI) / 180;
          const end = (-entity.end * Math.PI) / 180;
          ctx.beginPath();
          ctx.arc(X(entity.e), Y(entity.n), Math.abs(entity.r * scale), start, end, true);
          ctx.stroke();
        } else {
          // text
          const fontPx = Math.min(
            Math.max(entity.height * scale, pxW / 55), pxW / 10,
          );
          ctx.setLineDash([]);
          ctx.font = `600 ${fontPx}px sans-serif`;
          ctx.textAlign = entity.halign === 1 ? "center"
            : entity.halign === 2 ? "end" : "start";
          ctx.textBaseline = "alphabetic";
          if (entity.rotation) {
            ctx.save();
            ctx.translate(X(entity.e), Y(entity.n));
            ctx.rotate((-entity.rotation * Math.PI) / 180);
            ctx.fillText(entity.text, 0, 0);
            ctx.restore();
          } else {
            ctx.fillText(entity.text, X(entity.e), Y(entity.n));
          }
        }
        drawn += 1;
      }
      ctx.setLineDash([]);

      // Count painted pixels (sampled) so a blank frame is detected
      // by the screen, not just by the user's eyes — FIRST DRAW ONLY:
      // getImageData readback of the full canvas on every pan/zoom
      // frame stalls the gesture on iPhone WebKit, and the diagnosis
      // only ever acts on the first draw after a load (and on the
      // recovery redraw, whose strokeBoost change re-arms it).
      let paintedPixels: number | null = null;
      const sampled = sampledRef.current;
      if (diagnoseRef.current
        && !(sampled && sampled.entities === entities
          && sampled.strokeBoost === strokeBoost)) {
        sampledRef.current = { entities, strokeBoost };
        paintedPixels = 0;
        try {
          const data = ctx.getImageData(0, 0, pxW, pxH).data;
          const step = 4 * 7; // every 7th pixel
          for (let i = 0; i < data.length; i += step) {
            const r = data[i] ?? 253;
            const g = data[i + 1] ?? 254;
            const b = data[i + 2] ?? 254;
            const bg = dark ? 0 : 253;
            if (Math.abs(r - bg) > 12 || Math.abs(g - (dark ? 0 : 254)) > 12 || Math.abs(b - (dark ? 0 : 254)) > 12) {
              paintedPixels += 1;
            }
          }
        } catch {
          paintedPixels = drawn > 0 ? 1 : 0;
        }
      }
      onDrawnRef.current?.({ drawn, culled, paintedPixels });
    };
    draw();
    // ResizeObserver fires once immediately on observe(): without a
    // size guard that redraws the whole drawing a second time on
    // mount and on every effect re-run — pure memory/CPU spike.
    let lastW = canvas.clientWidth;
    let lastH = canvas.clientHeight;
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (canvas.clientWidth === lastW && canvas.clientHeight === lastH) return;
          lastW = canvas.clientWidth;
          lastH = canvas.clientHeight;
          draw();
        })
      : null;
    if (observer) observer.observe(canvas);
    return () => observer?.disconnect();
  }, [entities, bboxes, view, aspect, hidden, layerColor, layerLinetype, prefs, strokeBoost, dark, excludeIndex]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={ariaLabel}
      className={className}
      style={{ background: dark ? BG_DARK : BG }}
    />
  );
});
