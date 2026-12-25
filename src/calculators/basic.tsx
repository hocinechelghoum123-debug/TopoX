// Split from Calculators.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { Calculator, Plus, Trash2 } from "lucide-react";
import { useT } from "../i18n";
import { AREA_UNIT_LABEL, convertArea, distanceBearing, dmsToDecimal, fmt, isValidDMS, formatAngle, formatDMS, levelHI, parseNum, pointFrom, polygonArea, slope, type AngleUnit, type Prefs, type State } from "../lib";
import { Card, ErrorText, Field, ResultRow } from "../ui";
import { FormulaBox, NumField, StepsBox } from "./shared";
import type { BarFn } from "./types";

export function DistanceBearingCalc({ header, dec, unit, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [e1, setE1] = useState(""); const [n1, setN1] = useState("");
  const [e2, setE2] = useState(""); const [n2, setN2] = useState("");
  const v = [e1, n1, e2, n2].map(parseNum);
  const valid = v.every(Number.isFinite);
  const r = valid ? distanceBearing(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0) : null;
  const set = (fn: (s: string) => void) => (s: string) => { fn(s); touch(); };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <h2 className="mb-3 font-bold text-[var(--text)]">{t("النقطة الأولى")}</h2>
          <div className="grid grid-cols-2 gap-3">
            <NumField label="E1 (m)" value={e1} onChange={set(setE1)} />
            <NumField label="N1 (m)" value={n1} onChange={set(setN1)} />
          </div>
          <h2 className="mb-3 mt-5 font-bold text-[var(--text)]">{t("النقطة الثانية")}</h2>
          <div className="grid grid-cols-2 gap-3">
            <NumField label="E2 (m)" value={e2} onChange={set(setE2)} />
            <NumField label="N2 (m)" value={n2} onChange={set(setN2)} />
          </div>
          <div className="mt-4"><FormulaBox>{"D = √(ΔE² + ΔN²)   •   Gisement = atan2(ΔE, ΔN)"}</FormulaBox></div>
        </Card>
        {r && r.distance === 0 && <ErrorText>{t("النقطتان متطابقتان: المسافة صفر والاتجاه غير معرّف.")}</ErrorText>}
        {r && r.distance > 0 && (
          <Card>
            <ResultRow label={`${t("المسافة الأفقية")} ${luLabel}`} value={L(r.distance)} strong />
            <ResultRow label={t("الاتجاه — Gisement")} value={formatAngle(r.bearingDeg, unit)} strong />
            <ResultRow label={unit === "dms" ? t("الاتجاه بالدرجات العشرية") : t("الاتجاه DMS")} value={unit === "dms" ? `${fmt(r.bearingDeg, 6)}°` : formatDMS(r.bearingDeg)} />
            <ResultRow label={`ΔE ${luLabel}`} value={L(r.dE)} />
            <ResultRow label={`ΔN ${luLabel}`} value={L(r.dN)} />
            <div className="pt-2"><StepsBox steps={[
              `ΔE = ${fmt(v[2] ?? 0, dec)} − ${fmt(v[0] ?? 0, dec)} = ${fmt(r.dE, dec)} m`,
              `ΔN = ${fmt(v[3] ?? 0, dec)} − ${fmt(v[1] ?? 0, dec)} = ${fmt(r.dN, dec)} m`,
              `D = √(${fmt(r.dE, dec)}² + ${fmt(r.dN, dec)}²) = ${fmt(r.distance, dec)} m`,
              `G = atan2(ΔE, ΔN) = ${formatDMS(r.bearingDeg)}`,
            ]} /></div>
          </Card>
        )}
        {bar(valid && r !== null && r.distance > 0, () => ({
          type: "distance-bearing",
          title: t(`المسافة والاتجاه — ${r ? fmt(r.distance, dec) : ""} m`),
          inputs: { "E1 (m)": v[0] ?? 0, "N1 (m)": v[1] ?? 0, "E2 (m)": v[2] ?? 0, "N2 (m)": v[3] ?? 0 },
          results: r ? {
            [t("المسافة الأفقية (m)")]: Number(fmt(r.distance, dec).replace(/,/g, "")),
            [t("الاتجاه (gisement)")]: formatDMS(r.bearingDeg),
            [t("الاتجاه بالدرجات")]: Number(r.bearingDeg.toFixed(6)),
            "ΔE (m)": Number(r.dE.toFixed(dec)), "ΔN (m)": Number(r.dN.toFixed(dec)),
          } : {},
        }))}
      </div>
    </div>
  );
}

export function PointFromCalc({ header, dec, unit, bar, touch }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void;
}) {
  const { t } = useT();
  const [e, setE] = useState(""); const [n, setN] = useState("");
  const [dist, setDist] = useState("");
  const [bearing, setBearing] = useState("");
  const [bd, setBd] = useState(""); const [bm, setBm] = useState(""); const [bs, setBs] = useState("");
  const bearingDeg = unit === "dms"
    ? (isValidDMS(parseNum(bd), parseNum(bm), parseNum(bs)) ? dmsToDecimal(parseNum(bd), parseNum(bm), parseNum(bs)) : NaN)
    : parseNum(bearing);
  const v = [e, n, dist].map(parseNum);
  const valid = v.every(Number.isFinite) && Number.isFinite(bearingDeg) && (v[2] ?? -1) >= 0;
  const r = valid ? pointFrom(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, bearingDeg) : null;
  const set = (fn: (s: string) => void) => (s: string) => { fn(s); touch(); };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <h2 className="mb-3 font-bold text-[var(--text)]">{t("نقطة الانطلاق")}</h2>
          <div className="grid grid-cols-2 gap-3">
            <NumField label="E (m)" value={e} onChange={set(setE)} />
            <NumField label="N (m)" value={n} onChange={set(setN)} />
          </div>
          <div className="mt-4 grid gap-3">
            <NumField label={t("المسافة الأفقية (m)")} value={dist} onChange={set(setDist)} />
            {unit === "dms" ? (
              <div>
                <span className="mb-1 block text-sm font-semibold text-[var(--text)]">{t("الاتجاه — Gisement (DMS)")}</span>
                <div className="grid grid-cols-3 gap-2">
                  <NumField label={t("درجة °")} value={bd} onChange={set(setBd)} />
                  <NumField label={t("دقيقة ′")} value={bm} onChange={set(setBm)} />
                  <NumField label={t("ثانية ″")} value={bs} onChange={set(setBs)} />
                </div>
              </div>
            ) : (
              <NumField label={t("الاتجاه — Gisement (درجات عشرية)")} value={bearing} onChange={set(setBearing)} />
            )}
          </div>
          <div className="mt-4"><FormulaBox>{"E₂ = E₁ + D·sin(G)   •   N₂ = N₁ + D·cos(G)"}</FormulaBox></div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={t("E الجديدة (m)")} value={fmt(r.e, dec)} strong />
            <ResultRow label={t("N الجديدة (m)")} value={fmt(r.n, dec)} strong />
            <ResultRow label={t("الاتجاه المستعمل")} value={formatAngle(((bearingDeg % 360) + 360) % 360, unit)} />
            <div className="pt-2"><StepsBox steps={[
              `ΔE = D·sin(G) = ${fmt(v[2] ?? 0, dec)} × sin(${fmt(((bearingDeg % 360) + 360) % 360, 4)}°) = ${fmt(r.e - (v[0] ?? 0), dec)} m`,
              `ΔN = D·cos(G) = ${fmt(v[2] ?? 0, dec)} × cos(${fmt(((bearingDeg % 360) + 360) % 360, 4)}°) = ${fmt(r.n - (v[1] ?? 0), dec)} m`,
              `E₂ = ${fmt(v[0] ?? 0, dec)} + ${fmt(r.e - (v[0] ?? 0), dec)} = ${fmt(r.e, dec)} m`,
              `N₂ = ${fmt(v[1] ?? 0, dec)} + ${fmt(r.n - (v[1] ?? 0), dec)} = ${fmt(r.n, dec)} m`,
            ]} /></div>
          </Card>
        )}
        {bar(valid && r !== null, () => ({
          type: "point-from",
          title: t(`نقطة من نقطة — ${fmt(v[2] ?? 0, dec)} m باتجاه ${formatDMS(((bearingDeg % 360) + 360) % 360)}`),
          inputs: { "E (m)": v[0] ?? 0, "N (m)": v[1] ?? 0, [t("المسافة (m)")]: v[2] ?? 0, [t("الاتجاه")]: formatDMS(((bearingDeg % 360) + 360) % 360) },
          results: r ? { [t("E الجديدة (m)")]: Number(r.e.toFixed(dec)), [t("N الجديدة (m)")]: Number(r.n.toFixed(dec)) } : {},
        }))}
      </div>
    </div>
  );
}

export function AreaCalc({ header, dec, state, bar, touch, L, luLabel, prefs }: {
  header: React.ReactNode; dec: number; state: State; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string; prefs: Prefs;
}) {
  const { t } = useT();
  const [rows, setRows] = useState<{ e: string; n: string }[]>([
    { e: "", n: "" }, { e: "", n: "" }, { e: "", n: "" }, { e: "", n: "" },
  ]);
  const [projectId, setProjectId] = useState("");
  const pts = rows.map((r) => ({ e: parseNum(r.e), n: parseNum(r.n) }));
  const valid = pts.length >= 3 && pts.every((p) => Number.isFinite(p.e) && Number.isFinite(p.n));
  const r = valid ? polygonArea(pts) : null;
  const update = (i: number, key: "e" | "n", value: string) => {
    setRows(rows.map((row, j) => (j === i ? { ...row, [key]: value } : row)));
    touch();
  };
  const loadProject = () => {
    const pid = Number(projectId);
    const projectPoints = state.points.filter((p) => p.projectId === pid);
    if (projectPoints.length >= 3) {
      setRows(projectPoints.map((p) => ({ e: String(p.e), n: String(p.n) })));
      touch();
    }
  };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <p className="mb-3 text-sm text-[var(--dim)]">
            {t("أدخل نقاط المضلع بالترتيب حول الحدود (مع عقارب الساعة أو عكسها). تُغلق الحلقة تلقائياً.")}
          </p>
          {state.projects.length > 0 && (
            <div className="mb-4 flex gap-2">
              <select
                aria-label={t("اختيار مشروع لاستيراد نقاطه")}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-[var(--text)]"
              >
                <option value="">{t("استيراد نقاط مشروع…")}</option>
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={loadProject}
                disabled={!projectId}
                className="shrink-0 rounded-xl bg-[var(--navy)] px-4 font-bold text-[var(--on-navy)] disabled:opacity-40"
              >
                {t("استيراد")}
              </button>
            </div>
          )}
          <div className="space-y-2">
            {rows.map((row, i) => (
              <div key={i} className="flex items-end gap-2">
                <span className="num w-8 shrink-0 pb-3 text-center font-bold text-[var(--dim)]">P{i + 1}</span>
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <NumField label={`E${i + 1} (m)`} value={row.e} onChange={(v) => update(i, "e", v)} />
                  <NumField label={`N${i + 1} (m)`} value={row.n} onChange={(v) => update(i, "n", v)} />
                </div>
                <button
                  type="button"
                  aria-label={t(`حذف النقطة ${i + 1}`)}
                  disabled={rows.length <= 3}
                  onClick={() => { setRows(rows.filter((_, j) => j !== i)); touch(); }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-30"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => { setRows([...rows, { e: "", n: "" }]); touch(); }}
            className="mt-3 flex items-center gap-1 rounded-full px-4 py-2.5 font-bold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <Plus size={18} aria-hidden /> {t("إضافة نقطة")}
          </button>
          <div className="mt-4"><FormulaBox>{"2S = |Σ(Eᵢ·Nᵢ₊₁ − Eᵢ₊₁·Nᵢ)|"}</FormulaBox></div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={`${t("المساحة")} (${t(AREA_UNIT_LABEL[prefs.areaUnit])})`} value={fmt(convertArea(r.area, prefs.areaUnit), prefs.areaUnit === "ha" ? 4 : 2)} strong />
            <ResultRow label={t("المساحة (هكتار)")} value={fmt(r.area / 10000, 4)} />
            <ResultRow label={t("المساحة (آر)")} value={fmt(r.area / 100, 2)} />
            <ResultRow label={`${t("المحيط")} ${luLabel}`} value={L(r.perimeter)} />
            <ResultRow label={t("عدد النقاط")} value={String(pts.length)} />
            <div className="pt-2"><StepsBox steps={[
              `Σ(Eᵢ·Nᵢ₊₁ − Eᵢ₊₁·Nᵢ) = ${fmt(r.twiceArea, 2)} m²`,
              `S = |${fmt(r.twiceArea, 2)}| / 2 = ${fmt(r.area, 2)} m²`,
              `P = Σ√(ΔE² + ΔN²) = ${fmt(r.perimeter, dec)} m`,
            ]} /></div>
          </Card>
        )}
        {bar(valid && r !== null, () => ({
          type: "area",
          title: t(`مساحة مضلع (${pts.length} نقاط) — ${r ? fmt(r.area, 2) : ""} m²`),
          inputs: Object.fromEntries(pts.flatMap((p, i) => [[`E${i + 1}`, p.e], [`N${i + 1}`, p.n]])),
          results: r ? {
            [t("المساحة (m²)")]: Number(r.area.toFixed(2)),
            [t("المساحة (هكتار)")]: Number((r.area / 10000).toFixed(4)),
            [t("المحيط (m)")]: Number(r.perimeter.toFixed(dec)),
          } : {},
        }))}
      </div>
    </div>
  );
}

export function SlopeCalc({ header, dec, unit, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [z1, setZ1] = useState(""); const [z2, setZ2] = useState(""); const [dist, setDist] = useState("");
  const v = [z1, z2, dist].map(parseNum);
  const valid = v.every(Number.isFinite) && (v[2] ?? 0) > 0;
  const r = valid ? slope(v[0] ?? 0, v[1] ?? 0, v[2] ?? 1) : null;
  const set = (fn: (s: string) => void) => (s: string) => { fn(s); touch(); };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="grid gap-3">
            <NumField label={t("المنسوب الأول Z1 (m)")} value={z1} onChange={set(setZ1)} />
            <NumField label={t("المنسوب الثاني Z2 (m)")} value={z2} onChange={set(setZ2)} />
            <NumField label={t("المسافة الأفقية بينهما (m)")} value={dist} onChange={set(setDist)} />
          </div>
          <div className="mt-4"><FormulaBox>{"Pente % = (Z₂ − Z₁) / D × 100"}</FormulaBox></div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={`${t("فرق المنسوب ΔZ")} ${luLabel}`} value={L(r.rise)} strong />
            <ResultRow label={t("الميل (%)")} value={`${fmt(r.percent, 2)} %`} strong />
            <ResultRow label={t("زاوية الميل")} value={formatAngle(r.degrees, unit)} />
            <ResultRow label={t("النسبة")} value={t(r.ratioText)} />
            <ResultRow label={t("المسافة المائلة (m)")} value={fmt(Math.hypot(v[2] ?? 0, r.rise), dec)} />
            <div className="pt-2"><StepsBox steps={[
              `ΔZ = ${fmt(v[1] ?? 0, dec)} − ${fmt(v[0] ?? 0, dec)} = ${fmt(r.rise, dec)} m`,
              `Pente = ΔZ / D × 100 = ${fmt(r.rise, dec)} / ${fmt(v[2] ?? 0, dec)} × 100 = ${fmt(r.percent, 2)} %`,
              `α = atan(ΔZ / D) = ${formatDMS(Math.abs(r.degrees))}`,
            ]} /></div>
            <p className="pt-2 text-sm text-[var(--dim)]">
              {r.rise > 0 ? t("صعود من النقطة الأولى إلى الثانية.") : r.rise < 0 ? t("نزول من النقطة الأولى إلى الثانية.") : t("النقطتان على نفس المنسوب.")}
            </p>
          </Card>
        )}
        {bar(valid && r !== null, () => ({
          type: "slope",
          title: t(`ميل — ${r ? fmt(r.percent, 2) : ""} %`),
          inputs: { "Z1 (m)": v[0] ?? 0, "Z2 (m)": v[1] ?? 0, [t("المسافة الأفقية (m)")]: v[2] ?? 0 },
          results: r ? {
            "ΔZ (m)": Number(r.rise.toFixed(dec)),
            [t("الميل (%)")]: Number(r.percent.toFixed(2)),
            [t("زاوية الميل")]: formatDMS(r.degrees),
            [t("النسبة")]: r.ratioText,
          } : {},
        }))}
      </div>
    </div>
  );
}

export function LevelCalc({ header, dec, bar, touch }: {
  header: React.ReactNode; dec: number; bar: BarFn; touch: () => void;
}) {
  const { t } = useT();
  const [rl, setRl] = useState(""); const [bs, setBs] = useState("");
  const [rows, setRows] = useState<{ label: string; fs: string }[]>([{ label: t("نقطة 1"), fs: "" }]);
  const rlV = parseNum(rl); const bsV = parseNum(bs);
  const fsVals = rows.map((r) => parseNum(r.fs));
  const valid = Number.isFinite(rlV) && Number.isFinite(bsV) && fsVals.length > 0 && fsVals.every(Number.isFinite);
  const r = valid ? levelHI(rlV, bsV, fsVals) : null;
  const set = (fn: (s: string) => void) => (s: string) => { fn(s); touch(); };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="grid gap-3">
            <NumField label={t("منسوب النقطة المرجعية RL (m)")} value={rl} onChange={set(setRl)} />
            <NumField label={t("القراءة الخلفية — Lecture arrière BS (m)")} value={bs} onChange={set(setBs)} />
          </div>
          <h2 className="mb-2 mt-5 font-bold text-[var(--text)]">{t("القراءات الأمامية — Lectures avant FS")}</h2>
          <div className="space-y-2">
            {rows.map((row, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label={t(`اسم النقطة ${i + 1}`)}>
                    <input
                      aria-label={t(`اسم النقطة ${i + 1}`)}
                      value={row.label}
                      onChange={(e) => { setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x))); touch(); }}
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </Field>
                </div>
                <div className="w-32 shrink-0">
                  <NumField label="FS (m)" value={row.fs} onChange={(v) => { setRows(rows.map((x, j) => (j === i ? { ...x, fs: v } : x))); touch(); }} />
                </div>
                <button
                  type="button"
                  aria-label={t(`حذف القراءة ${i + 1}`)}
                  disabled={rows.length <= 1}
                  onClick={() => { setRows(rows.filter((_, j) => j !== i)); touch(); }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-30"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => { setRows([...rows, { label: t(`نقطة ${rows.length + 1}`), fs: "" }]); touch(); }}
            className="mt-3 flex items-center gap-1 rounded-full px-4 py-2.5 font-bold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <Plus size={18} aria-hidden /> {t("إضافة قراءة")}
          </button>
          <div className="mt-4"><FormulaBox>{"HI = RL + BS   •   RL(point) = HI − FS"}</FormulaBox></div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={t("ارتفاع الجهاز HI (m)")} value={fmt(r.hi, dec)} strong />
            {rows.map((row, i) => (
              <ResultRow key={i} label={t(`منسوب ${row.label || t(`نقطة ${i + 1}`)} (m)`)} value={fmt(r.levels[i] ?? NaN, dec)} />
            ))}
            <div className="pt-2"><StepsBox steps={[
              `HI = RL + BS = ${fmt(rlV, dec)} + ${fmt(bsV, dec)} = ${fmt(r.hi, dec)} m`,
              ...rows.map((row, i) => `RL(${row.label || i + 1}) = HI − FS = ${fmt(r.hi, dec)} − ${fmt(fsVals[i] ?? 0, dec)} = ${fmt(r.levels[i] ?? NaN, dec)} m`),
            ]} /></div>
          </Card>
        )}
        {bar(valid && r !== null, () => ({
          type: "level-hi",
          title: t(`ميزانية HI — ${r ? fmt(r.hi, dec) : ""} m`),
          inputs: {
            [t("RL المرجعي (m)")]: rlV, "BS (m)": bsV,
            ...Object.fromEntries(rows.map((row, i) => [`FS ${row.label || i + 1} (m)`, fsVals[i] ?? 0])),
          },
          results: r ? {
            "HI (m)": Number(r.hi.toFixed(dec)),
            ...Object.fromEntries(rows.map((row, i) => [t(`منسوب ${row.label || i + 1} (m)`), Number((r.levels[i] ?? 0).toFixed(dec))])),
          } : {},
        }))}
      </div>
    </div>
  );
}

export function AngleCalc({ header, bar, touch }: { header: React.ReactNode; bar: BarFn; touch: () => void }) {
  const { t } = useT();
  const [mode, setMode] = useState<"dms-to-dec" | "dec-to-dms">("dms-to-dec");
  const [d, setD] = useState(""); const [m, setM] = useState(""); const [s, setS] = useState("");
  const [decVal, setDecVal] = useState("");
  const decimal = mode === "dms-to-dec"
    ? (isValidDMS(parseNum(d), parseNum(m), parseNum(s)) ? dmsToDecimal(parseNum(d), parseNum(m), parseNum(s)) : NaN)
    : parseNum(decVal);
  const valid = Number.isFinite(decimal);
  const set = (fn: (v: string) => void) => (v: string) => { fn(v); touch(); };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={t("اتجاه التحويل")}>
          {([
            ["dms-to-dec", t("DMS ← عشرية")],
            ["dec-to-dms", t("عشرية ← DMS")],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => { setMode(value); touch(); }}
              className={`rounded-xl px-3 py-3 font-bold ring-1 transition active:scale-[0.98] ${
                mode === value
                  ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
                  : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <Card>
          {mode === "dms-to-dec" ? (
            <div className="grid grid-cols-3 gap-2">
              <NumField label={t("درجة °")} value={d} onChange={set(setD)} />
              <NumField label={t("دقيقة ′")} value={m} onChange={set(setM)} />
              <NumField label={t("ثانية ″")} value={s} onChange={set(setS)} />
            </div>
          ) : (
            <NumField label={t("الزاوية بالدرجات العشرية °")} value={decVal} onChange={set(setDecVal)} />
          )}
          <div className="mt-4"><FormulaBox>{"° = D + M/60 + S/3600   •   gon = ° × 200/180"}</FormulaBox></div>
        </Card>
        {valid && (
          <Card>
            <ResultRow label="DMS" value={formatDMS(decimal)} strong />
            <ResultRow label={t("درجات عشرية °")} value={fmt(decimal, 6)} strong />
            <ResultRow label={t("غراد — gon / grade")} value={fmt((decimal * 200) / 180, 6)} />
            <ResultRow label={t("راديان — rad")} value={fmt((decimal * Math.PI) / 180, 6)} />
            <div className="pt-2"><StepsBox steps={mode === "dms-to-dec" ? [
              `° = ${d} + ${m}/60 + ${s}/3600 = ${fmt(decimal, 6)}°`,
              `gon = ${fmt(decimal, 6)} × 200/180 = ${fmt((decimal * 200) / 180, 6)}`,
              `rad = ${fmt(decimal, 6)} × π/180 = ${fmt((decimal * Math.PI) / 180, 6)}`,
            ] : [
              `DMS = ${formatDMS(decimal)}`,
              `gon = ${fmt(decimal, 6)} × 200/180 = ${fmt((decimal * 200) / 180, 6)}`,
              `rad = ${fmt(decimal, 6)} × π/180 = ${fmt((decimal * Math.PI) / 180, 6)}`,
            ]} /></div>
          </Card>
        )}
        {bar(valid, () => ({
          type: "angle",
          title: t(`تحويل زاوية — ${formatDMS(decimal)}`),
          inputs: mode === "dms-to-dec"
            ? { [t("درجة")]: parseNum(d), [t("دقيقة")]: parseNum(m), [t("ثانية")]: parseNum(s) }
            : { [t("درجات عشرية")]: decimal },
          results: {
            "DMS": formatDMS(decimal),
            [t("درجات عشرية")]: Number(decimal.toFixed(6)),
            [t("غراد (gon)")]: Number(((decimal * 200) / 180).toFixed(6)),
            [t("راديان")]: Number(((decimal * Math.PI) / 180).toFixed(6)),
          },
        }))}
        <p className="flex items-center justify-center gap-2 text-center text-sm text-[var(--dim)]">
          <Calculator size={16} aria-hidden />
          {t("وحدة عرض الزوايا الافتراضية تُغيَّر من الإعدادات.")}
        </p>
      </div>
    </div>
  );
}

// ---------- Shared pieces for the COGO calculators ----------

/** Angle input honouring the DMS/decimal setting; reports degrees (NaN when incomplete). */
