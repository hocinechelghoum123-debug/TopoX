// رسم سريع — quick field sketch: pen canvas, saved as stroke JSON.

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Eraser, PenLine, Save, Undo2 } from "lucide-react";
import { api } from "./api";
import { useT } from "./i18n";

import { FIELDS } from "./shared/state";
import { formatDateTime, type Sketch as SketchRow } from "./lib";
import { Card, DeleteButton, EmptyState, ExampleBadge, Field, PrimaryButton, ScreenHeader, inputClass } from "./ui";

export interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}

export const SKETCH_W = 360;
export const SKETCH_H = 280;

export function parseStrokes(json: string): Stroke[] {
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.flatMap((s) => {
      if (!s || typeof s !== "object") return [];
      const o = s as Record<string, unknown>;
      const points = Array.isArray(o.points)
        ? o.points.flatMap((p) =>
            Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number"
              ? [[p[0], p[1]] as [number, number]]
              : [],
          )
        : [];
      return points.length
        ? [{ color: typeof o.color === "string" ? o.color : "#0B5D3B", width: typeof o.width === "number" ? o.width : 3, points }]
        : [];
    });
  } catch {
    return [];
  }
}

export function SketchPreview({ strokesJson, className = "" }: { strokesJson: string; className?: string }) {
  const { t } = useT();
  const strokes = parseStrokes(strokesJson);
  return (
    <svg
      viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`}
      className={className}
      role="img"
      aria-label={t("معاينة الكروكي")}
      style={{ background: "#fdfefe" }}
    >
      {Array.from({ length: 11 }, (_, i) => (
        <line key={`v${i}`} x1={i * 36} y1={0} x2={i * 36} y2={SKETCH_H} stroke="#DDEEE2" strokeWidth={1} />
      ))}
      {Array.from({ length: 9 }, (_, i) => (
        <line key={`h${i}`} x1={0} y1={i * 35} x2={SKETCH_W} y2={i * 35} stroke="#DDEEE2" strokeWidth={1} />
      ))}
      {strokes.map((s, i) => (
        <polyline
          key={i}
          points={s.points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={s.color}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

const COLORS = ["#0B5D3B", "#F5C400", "#DC2626", "#15803D", "#2563EB"];
const WIDTHS = [2, 3.5, 6];

export function SketchScreen({
  sketches, initial, onBack, initialView = "editor",
}: {
  sketches: SketchRow[];
  initial: SketchRow | null;
  onBack: () => void;
  /** "list" opens straight on «كل الكروكيات» (bottom-bar menu). */
  initialView?: "editor" | "list";
}) {
  const { t, lang } = useT();
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["state"] });
  const [view, setView] = useState<"editor" | "list">(initialView);
  const [editingId, setEditingId] = useState<number | null>(initial?.id ?? null);
  const [name, setName] = useState(initial?.name ?? "");
  const [strokes, setStrokes] = useState<Stroke[]>(initial ? parseStrokes(initial.strokesJson) : []);
  const [color, setColor] = useState(COLORS[0] ?? "#0B5D3B");
  const [width, setWidth] = useState(WIDTHS[1] ?? 3.5);
  const [saved, setSaved] = useState(false);
  const [nameError, setNameError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<Stroke | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.saveSketch({ id: editingId, name: name.trim(), strokesJson: JSON.stringify(strokes) }),
    onSuccess: ({ id }) => {
      setEditingId(id);
      setSaved(true);
      invalidate();
    },
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteSketch({ id }),
    onSuccess: (_data, id) => {
      if (id === editingId) {
        setEditingId(null);
        setName("");
        setStrokes([]);
      }
      invalidate();
    },
    onError: () => {},
  });

  // Redraw whenever strokes change.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scale = canvas.width / SKETCH_W;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fdfefe";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#DDEEE2";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      ctx.beginPath(); ctx.moveTo(i * 36 * scale, 0); ctx.lineTo(i * 36 * scale, canvas.height); ctx.stroke();
    }
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath(); ctx.moveTo(0, i * 35 * scale); ctx.lineTo(canvas.width, i * 35 * scale); ctx.stroke();
    }
    for (const s of strokes) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width * scale;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      s.points.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x * scale, y * scale);
        else ctx.lineTo(x * scale, y * scale);
      });
      if (s.points.length === 1) {
        const p = s.points[0];
        if (p) ctx.lineTo(p[0] * scale + 0.1, p[1] * scale + 0.1);
      }
      ctx.stroke();
    }
  }, [strokes]);

  const toSketchCoords = (e: React.PointerEvent): [number, number] => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return [
      Math.min(SKETCH_W, Math.max(0, ((e.clientX - rect.left) / rect.width) * SKETCH_W)),
      Math.min(SKETCH_H, Math.max(0, ((e.clientY - rect.top) / rect.height) * SKETCH_H)),
    ];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    const stroke: Stroke = { color, width, points: [toSketchCoords(e)] };
    drawingRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
    setSaved(false);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const current = drawingRef.current;
    if (!current) return;
    const p = toSketchCoords(e);
    const last = current.points[current.points.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return;
    current.points = [...current.points, p];
    setStrokes((prev) => [...prev.slice(0, -1), { ...current }]);
  };
  const onPointerUp = () => {
    drawingRef.current = null;
  };

  const openSketch = (sk: SketchRow) => {
    setEditingId(sk.id);
    setName(sk.name);
    setStrokes(parseStrokes(sk.strokesJson));
    setSaved(false);
    setView("editor");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const newSketch = () => {
    setEditingId(null);
    setName("");
    setStrokes([]);
    setSaved(false);
    setView("editor");
  };

  const handleSave = () => {
    if (!name.trim()) {
      setNameError(t("اكتب اسماً للكروكي قبل الحفظ، مثل: حدود القطعة الشمالية."));
      return;
    }
    setNameError("");
    save.mutate();
  };

  const savedList = (showHeading: boolean) => (
    <>
      {showHeading && (
        <h2 className="pt-2 text-lg font-bold text-[var(--text)]">{t("الكروكيات المحفوظة")}</h2>
      )}
      {sketches.length === 0 ? (
        <EmptyState title={t("لا كروكيات بعد")} body={t("ارسم أول كروكي ميداني واحفظه، وسيظهر هنا وفي الصفحة الرئيسية تحت «تابع من حيث توقفت».")} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {sketches.map((sk) => (
            <Card key={sk.id} className="!p-3">
              <button type="button" onClick={() => openSketch(sk)} className="block w-full text-start" aria-label={t(`فتح كروكي ${sk.name}`)}>
                <SketchPreview strokesJson={sk.strokesJson} className="aspect-[360/280] w-full rounded-lg ring-1 ring-[var(--border)]" />
                <span className="mt-2 flex items-center gap-2 font-bold text-[var(--text)]">
                  {sk.name}
                  {sk.isExample && <ExampleBadge />}
                </span>
                <span className="block text-sm text-[var(--dim)]">{formatDateTime(lang, sk.updatedAt)}</span>
              </button>
              <div className="mt-2 flex justify-end">
                <DeleteButton small label={t(`حذف كروكي ${sk.name}`)} onDelete={() => remove.mutate(sk.id)} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );

  // «كل الكروكيات» from the bottom-bar menu: list first, tap to edit.
  if (view === "list") {
    return (
      <div>
        <ScreenHeader
          title={t("كل الكروكيات")}
          subtitle={t("كروكي ميداني — Croquis")}
          onBack={onBack}
          action={
            <button
              type="button"
              onClick={newSketch}
              className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] active:scale-95"
            >
              <PenLine size={18} aria-hidden />
              {t("كروكي جديد")}
            </button>
          }
        />
        <div className="space-y-4">{savedList(false)}</div>
      </div>
    );
  }

  return (
    <div>
      <ScreenHeader
        title={t("رسم سريع")}
        subtitle={t("كروكي ميداني — Croquis")}
        onBack={onBack}
        action={
          <button
            type="button"
            onClick={newSketch}
            className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 font-semibold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <PenLine size={18} aria-hidden />
            {t("جديد")}
          </button>
        }
      />
      <div className="space-y-4">
        <Card className="!p-3">
          <canvas
            ref={canvasRef}
            width={SKETCH_W * 2}
            height={SKETCH_H * 2}
            aria-label={t("لوحة الرسم — ارسم بإصبعك أو القلم")}
            className="aspect-[360/280] w-full touch-none rounded-xl ring-1 ring-[var(--border)]"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--dim)]">{t("اللون:")}</span>
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={t(`لون القلم ${c}`)}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={`h-11 w-11 rounded-full ring-2 ring-offset-2 ring-offset-[var(--surface)] ${color === c ? "ring-[var(--accent)]" : "ring-transparent"}`}
                style={{ background: c }}
              />
            ))}
            <span className="ms-2 text-sm font-semibold text-[var(--dim)]">{t("السمك:")}</span>
            {WIDTHS.map((w, i) => (
              <button
                key={w}
                type="button"
                aria-label={t(`سمك القلم ${[t("رفيع"), t("متوسط"), t("سميك")][i] ?? w}`)}
                aria-pressed={width === w}
                onClick={() => setWidth(w)}
                className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 ${
                  width === w ? "bg-[var(--accent)]/20 ring-[var(--accent)]" : "ring-[var(--border)]"
                }`}
              >
                <span className="rounded-full bg-[var(--text)]" style={{ width: w * 2.2, height: w * 2.2 }} />
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => { setStrokes((prev) => prev.slice(0, -1)); setSaved(false); }}
              disabled={strokes.length === 0}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-[var(--text)] ring-1 ring-[var(--border)] disabled:opacity-40"
            >
              <Undo2 size={18} aria-hidden /> {t("تراجع")}
            </button>
            <button
              type="button"
              onClick={() => { setStrokes([]); setSaved(false); }}
              disabled={strokes.length === 0}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-40"
            >
              <Eraser size={18} aria-hidden /> {t("مسح الكل")}
            </button>
          </div>
        </Card>

        <Card>
          <Field label={t("اسم الكروكي")}>
            <input
              {...FIELDS.saveSketch.name}
              aria-label={t("اسم الكروكي")}
              value={name}
              onChange={(e) => { setName(e.target.value); setSaved(false); }}
              placeholder={t("مثال: حدود القطعة — الجهة الشمالية")}
              className={inputClass}
            />
          </Field>
          {nameError && <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">{nameError}</p>}
          <div className="mt-3">
            <PrimaryButton onClick={handleSave} disabled={save.isPending || strokes.length === 0}>
              <Save size={20} aria-hidden />
              {editingId ? t("حفظ التعديلات") : t("حفظ الكروكي")}
            </PrimaryButton>
          </div>
          {saved && (
            <p role="status" className="mt-2 flex items-center justify-center gap-2 text-sm font-semibold text-[var(--success)]">
              <Check size={18} aria-hidden /> {t("تم حفظ الكروكي.")}
            </p>
          )}
          {save.isError && <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">{t("تعذّر الحفظ، حاول مرة أخرى.")}</p>}
          {strokes.length === 0 && <p className="mt-2 text-center text-sm text-[var(--dim)]">{t("ارسم شيئاً على اللوحة أولاً، ثم احفظه باسم.")}</p>}
        </Card>

        {savedList(true)}
      </div>
    </div>
  );
}
