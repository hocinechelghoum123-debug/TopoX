// Split from Calculators.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useT } from "../i18n";
import { distanceBearing, fmt, formatDMS, norm360, parseNum, traverseBowditch, type AngleUnit, type State } from "../lib";
import { Card, ResultRow } from "../ui";
import { PolygonTraverseCalc } from "../Traverse";
import { AngleField, DataTable, FormulaBox, MethodNote, NumField, PointFields, Toggle, fin } from "./shared";
import type { BarFn } from "./types";

export function TraverseCalc({ header, state, dec, unit, bar, touch, L, luLabel }: {
  header: React.ReactNode; state: State; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const [mode, setMode] = useState<"polygon" | "legacy">("polygon");
  return (
    <div>
      {header}
      <div className="mb-4">
        <Toggle
          ariaLabel="طريقة تسوية المضلع"
          value={mode}
          onChange={(m) => { setMode(m); touch(); }}
          options={[
            { value: "polygon", label: "زوايا داخلية + مسافات" },
            { value: "legacy", label: "الطريقة السابقة" },
          ]}
        />
      </div>
      {mode === "polygon" ? (
        <PolygonTraverseCalc state={state} dec={dec} bar={bar} touch={touch} />
      ) : (
        <LegacyTraverseCalc dec={dec} unit={unit} bar={bar} touch={touch} L={L} luLabel={luLabel} />
      )}
    </div>
  );
}


interface LegRow { id: number; bearing: number; distance: string }

function LegacyTraverseCalc({ dec, unit, bar, touch, L, luLabel }: {
  dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [mode, setMode] = useState<"legs" | "points">("legs");
  const [se, setSe] = useState(""); const [sn, setSn] = useState("");
  const [closedLoop, setClosedLoop] = useState(true);
  const [ee, setEe] = useState(""); const [en, setEn] = useState("");
  const [legs, setLegs] = useState<LegRow[]>([
    { id: 1, bearing: NaN, distance: "" },
    { id: 2, bearing: NaN, distance: "" },
    { id: 3, bearing: NaN, distance: "" },
    { id: 4, bearing: NaN, distance: "" },
  ]);
  const [nextId, setNextId] = useState(5);
  const [pts, setPts] = useState<{ e: string; n: string }[]>([
    { e: "", n: "" }, { e: "", n: "" }, { e: "", n: "" }, { e: "", n: "" }, { e: "", n: "" },
  ]);

  const startV = [se, sn].map(parseNum);
  const endV = closedLoop ? startV : [ee, en].map(parseNum);
  let ready = false;
  let legsData: { bearingDeg: number; distance: number }[] = [];
  let start = { e: startV[0] ?? 0, n: startV[1] ?? 0 };
  let knownEnd = { e: endV[0] ?? 0, n: endV[1] ?? 0 };
  if (mode === "legs") {
    ready = fin(...startV, ...endV)
      && legs.length >= 2
      && legs.every((l) => Number.isFinite(l.bearing) && parseNum(l.distance) > 0);
    legsData = legs.map((l) => ({ bearingDeg: l.bearing, distance: parseNum(l.distance) }));
  } else {
    const parsed = pts.map((p) => ({ e: parseNum(p.e), n: parseNum(p.n) }));
    ready = pts.length >= 3 && parsed.every((p) => fin(p.e, p.n));
    if (ready) {
      start = parsed[0] ?? start;
      knownEnd = parsed[0] ?? knownEnd;
      legsData = parsed.slice(1).map((p, i) => {
        const prev = parsed[i] ?? p;
        const r = distanceBearing(prev.e, prev.n, p.e, p.n);
        return { bearingDeg: r.bearingDeg, distance: r.distance };
      });
      ready = legsData.every((l) => l.distance > 0);
    }
  }
  const r = ready ? traverseBowditch(start, knownEnd, legsData) : null;

  return (
      <div className="space-y-4">
        <Toggle
          ariaLabel="طريقة إدخال المضلع"
          value={mode}
          onChange={(m) => { setMode(m); touch(); }}
          options={[
            { value: "legs", label: "أضلاع: اتجاه + مسافة" },
            { value: "points", label: "نقاط مقاسة" },
          ]}
        />
        <Card>
          {mode === "legs" ? (
            <div className="space-y-5">
              <PointFields title="نقطة البداية" e={se} n={sn} setE={setSe} setN={setSn} touch={touch} />
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={closedLoop}
                  onChange={(e) => { setClosedLoop(e.target.checked); touch(); }}
                  aria-label={t("مضلع مغلق يعود لنقطة البداية")}
                  className="h-6 w-6 shrink-0 accent-[#F5C400]"
                />
                <span className="font-semibold">{t("مضلع مغلق يعود لنقطة البداية")}</span>
              </label>
              {!closedLoop && (
                <PointFields title="نقطة النهاية المعلومة" e={ee} n={en} setE={setEe} setN={setEn} touch={touch} />
              )}
              <div className="space-y-4">
                {legs.map((leg, i) => (
                  <div key={leg.id} className="rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-bold">{t(`الضلع ${i + 1}`)}</span>
                      <button
                        type="button"
                        aria-label={t(`حذف الضلع ${i + 1}`)}
                        disabled={legs.length <= 2}
                        onClick={() => { setLegs(legs.filter((l) => l.id !== leg.id)); touch(); }}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-30"
                      >
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </div>
                    <div className="space-y-3">
                      <AngleField
                        label={t(`اتجاه الضلع ${i + 1} — Gisement`)}
                        unit={unit}
                        touch={touch}
                        onChange={(deg) => setLegs((prev) => prev.map((l) => (l.id === leg.id ? { ...l, bearing: deg } : l)))}
                      />
                      <NumField
                        label={t(`مسافة الضلع ${i + 1} (m)`)}
                        value={leg.distance}
                        onChange={(x) => {
                          setLegs((prev) => prev.map((l) => (l.id === leg.id ? { ...l, distance: x } : l)));
                          touch();
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => { setLegs([...legs, { id: nextId, bearing: NaN, distance: "" }]); setNextId(nextId + 1); touch(); }}
                className="flex items-center gap-1 rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
              >
                <Plus size={18} aria-hidden /> {t("إضافة ضلع")}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <MethodNote>
                أدخل نقاط المضلع المقاسة بالترتيب، واجعل آخر نقطة هي رصد الإغلاق على نقطة البداية نفسها.
                الفرق بينها وبين البداية هو خطأ الإغلاق.
              </MethodNote>
              {pts.map((p, i) => (
                <div key={i} className="flex items-end gap-2">
                  <span className="num w-8 shrink-0 pb-3 text-center font-bold text-[var(--dim)]">S{i}</span>
                  <div className="grid flex-1 grid-cols-2 gap-2">
                    <NumField label={`E${i} (m)`} value={p.e} onChange={(x) => { setPts(pts.map((q, j) => (j === i ? { ...q, e: x } : q))); touch(); }} />
                    <NumField label={`N${i} (m)`} value={p.n} onChange={(x) => { setPts(pts.map((q, j) => (j === i ? { ...q, n: x } : q))); touch(); }} />
                  </div>
                  <button
                    type="button"
                    aria-label={t(`حذف النقطة ${i}`)}
                    disabled={pts.length <= 3}
                    onClick={() => { setPts(pts.filter((_, j) => j !== i)); touch(); }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-30"
                  >
                    <Trash2 size={18} aria-hidden />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => { setPts([...pts, { e: "", n: "" }]); touch(); }}
                className="flex items-center gap-1 rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
              >
                <Plus size={18} aria-hidden /> {t("إضافة نقطة")}
              </button>
            </div>
          )}
          <div className="mt-4 space-y-2">
            <FormulaBox>{"Bowditch: corrᵢ = −misclosure × (Lᵢ / ΣL)"}</FormulaBox>
            <MethodNote>
              تعديل Bowditch (قاعدة البوصلة): يوزَّع خطأ الإغلاق على النقاط بنسبة طول الأضلاع المقطوعة.
              الدقة النسبية 1:X كلما كبر X كان المضلع أدق.
            </MethodNote>
          </div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={`${t("خطأ الإغلاق ΔE")} ${luLabel}`} value={L(r.misclosureE)} />
            <ResultRow label={`${t("خطأ الإغلاق ΔN")} ${luLabel}`} value={L(r.misclosureN)} />
            <ResultRow label={`${t("خطأ الإغلاق الخطي")} ${luLabel}`} value={L(r.linearMisclosure)} strong />
            <ResultRow label={`${t("الطول الكلي للمضلع")} ${luLabel}`} value={L(r.totalLength)} />
            <ResultRow
              label={t("الدقة النسبية")}
              value={Number.isFinite(r.precisionDenominator) ? `1 : ${fmt(r.precisionDenominator, 0)}` : t("إغلاق تام")}
              strong
            />
            <h3 className="mb-1 mt-4 font-bold">{t("الإحداثيات المعدّلة (Bowditch)")}</h3>
            <DataTable
              head={["النقطة", "E (m)", "N (m)"]}
              rows={r.adjusted.map((p, i) => [`S${i}`, fmt(p.e, dec), fmt(p.n, dec)])}
            />
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "traverse",
          title: t(`مضلع Bowditch — دقة ${r && Number.isFinite(r.precisionDenominator) ? `1:${fmt(r.precisionDenominator, 0)}` : ""}`),
          inputs: {
            [t("البداية E (m)")]: start.e, [t("البداية N (m)")]: start.n,
            ...Object.fromEntries(legsData.flatMap((l, i) => [
              [t(`اتجاه الضلع ${i + 1}`), formatDMS(norm360(l.bearingDeg))],
              [t(`مسافة الضلع ${i + 1} (m)`), Number(l.distance.toFixed(dec))],
            ])),
          },
          results: r ? {
            [t("خطأ الإغلاق ΔE (m)")]: Number(r.misclosureE.toFixed(dec)),
            [t("خطأ الإغلاق ΔN (m)")]: Number(r.misclosureN.toFixed(dec)),
            [t("خطأ الإغلاق الخطي (m)")]: Number(r.linearMisclosure.toFixed(dec)),
            [t("الدقة النسبية")]: Number.isFinite(r.precisionDenominator) ? `1:${Math.round(r.precisionDenominator)}` : t("إغلاق تام"),
            ...Object.fromEntries(r.adjusted.flatMap((p, i) => [
              [`S${i} E (m)`, Number(p.e.toFixed(dec))],
              [`S${i} N (m)`, Number(p.n.toFixed(dec))],
            ])),
          } : {},
        }))}
      </div>
  );
}

// ---------- 5. Stakeout (implantation) ----------
