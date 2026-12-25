// Split from Calculators.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useT } from "../i18n";
import { circularCurve, earthworkVolumes, fmt, formatAngle, formatDMS, freeStation, intersectBearingBearing, intersectDistanceDistance, latLonToUtm, norm360, parseNum, stakeout, utmCentralMeridian, utmToLatLon, utmZoneForLongitude, type AngleUnit, type State } from "../lib";
import { Card, ErrorText, Field, ResultRow } from "../ui";
import { AngleField, DataTable, FormulaBox, MethodNote, NumField, PointFields, StepsBox, Toggle, fin } from "./shared";
import type { BarFn } from "./types";

export function IntersectBBCalc({ header, dec, unit, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [ae, setAe] = useState(""); const [an, setAn] = useState("");
  const [be, setBe] = useState(""); const [bn, setBn] = useState("");
  const [brgA, setBrgA] = useState(NaN);
  const [brgB, setBrgB] = useState(NaN);
  const v = [ae, an, be, bn].map(parseNum);
  const ready = fin(...v, brgA, brgB);
  const r = ready
    ? intersectBearingBearing({ e: v[0] ?? 0, n: v[1] ?? 0 }, brgA, { e: v[2] ?? 0, n: v[3] ?? 0 }, brgB)
    : null;
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="space-y-5">
            <PointFields title="المحطة A" e={ae} n={an} setE={setAe} setN={setAn} touch={touch} />
            <AngleField label={t("الاتجاه من A إلى النقطة — Gisement A")} unit={unit} onChange={setBrgA} touch={touch} />
            <PointFields title="المحطة B" e={be} n={bn} setE={setBe} setN={setBn} touch={touch} />
            <AngleField label={t("الاتجاه من B إلى النقطة — Gisement B")} unit={unit} onChange={setBrgB} touch={touch} />
          </div>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"P = A + t·(sin Gᴀ, cos Gᴀ) = B + s·(sin Gʙ, cos Gʙ)"}</FormulaBox>
            <MethodNote>تقاطع شعاعين معلومي الاتجاه من محطتين معلومتين. كلما اقتربت زاوية التقاطع من 90° كانت النقطة أدق.</MethodNote>
          </div>
        </Card>
        {ready && !r && <ErrorText>{t("الاتجاهان متوازيان تقريباً، لا توجد نقطة تقاطع. تحقق من الاتجاهين.")}</ErrorText>}
        {r && (
          <Card>
            <ResultRow label={t("E النقطة (m)")} value={fmt(r.point.e, dec)} strong />
            <ResultRow label={t("N النقطة (m)")} value={fmt(r.point.n, dec)} strong />
            <ResultRow label={`${t("المسافة من A")} ${luLabel}`} value={L(r.distA)} />
            <ResultRow label={`${t("المسافة من B")} ${luLabel}`} value={L(r.distB)} />
            <ResultRow label={t("زاوية التقاطع")} value={formatAngle(r.intersectionAngleDeg, unit)} />
            {(r.intersectionAngleDeg < 30 || r.intersectionAngleDeg > 150) && (
              <p className="pt-2 text-sm font-semibold text-[var(--danger)]">
                {t("تنبيه: زاوية التقاطع ضعيفة (قريبة من 0 أو 180 درجة) — النقطة غير موثوقة، غيّر المحطات.")}
              </p>
            )}
            <div className="pt-2"><StepsBox steps={[
              `t = ${fmt(r.distA, dec)} m (A → P)`,
              `s = ${fmt(r.distB, dec)} m (B → P)`,
              `E = ${fmt(v[0] ?? 0, dec)} + t·sin(Gᴀ) = ${fmt(r.point.e, dec)} m`,
              `N = ${fmt(v[1] ?? 0, dec)} + t·cos(Gᴀ) = ${fmt(r.point.n, dec)} m`,
            ]} /></div>
            {(r.distA < 0 || r.distB < 0) && (
              <p className="pt-2 text-sm font-semibold text-[var(--danger)]">
                {t("تنبيه: النقطة تقع خلف إحدى المحطتين بالنسبة لاتجاهها — تحقق من الاتجاهات.")}
              </p>
            )}
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "intersect-bb",
          title: t("تقاطع اتجاه × اتجاه"),
          inputs: {
            "A E (m)": v[0] ?? 0, "A N (m)": v[1] ?? 0, [t("اتجاه A")]: formatDMS(norm360(brgA)),
            "B E (m)": v[2] ?? 0, "B N (m)": v[3] ?? 0, [t("اتجاه B")]: formatDMS(norm360(brgB)),
          },
          results: r ? {
            "E (m)": Number(r.point.e.toFixed(dec)), "N (m)": Number(r.point.n.toFixed(dec)),
            [t("المسافة من A (m)")]: Number(r.distA.toFixed(dec)),
            [t("المسافة من B (m)")]: Number(r.distB.toFixed(dec)),
          } : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 2. Intersection distance × distance ----------

export function IntersectDDCalc({ header, dec, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [ae, setAe] = useState(""); const [an, setAn] = useState("");
  const [be, setBe] = useState(""); const [bn, setBn] = useState("");
  const [da, setDa] = useState(""); const [db, setDb] = useState("");
  const [side, setSide] = useState<"left" | "right">("left");
  const v = [ae, an, be, bn, da, db].map(parseNum);
  const ready = fin(...v) && (v[4] ?? -1) >= 0 && (v[5] ?? -1) >= 0;
  const r = ready
    ? intersectDistanceDistance({ e: v[0] ?? 0, n: v[1] ?? 0 }, v[4] ?? 0, { e: v[2] ?? 0, n: v[3] ?? 0 }, v[5] ?? 0, side)
    : null;
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="space-y-5">
            <PointFields title="المحطة A" e={ae} n={an} setE={setAe} setN={setAn} touch={touch} />
            <NumField label={t("المسافة من A إلى النقطة (m)")} value={da} onChange={(x) => { setDa(x); touch(); }} />
            <PointFields title="المحطة B" e={be} n={bn} setE={setBe} setN={setBn} touch={touch} />
            <NumField label={t("المسافة من B إلى النقطة (m)")} value={db} onChange={(x) => { setDb(x); touch(); }} />
            <div>
              <span className="mb-1 block text-sm font-semibold">{t("جهة النقطة بالنسبة للخط A ← B")}</span>
              <Toggle
                ariaLabel="جهة النقطة"
                value={side}
                onChange={(s) => { setSide(s); touch(); }}
                options={[
                  { value: "left", label: "يسار A ← B" },
                  { value: "right", label: "يمين A ← B" },
                ]}
              />
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"x = (dᴀ² − dʙ² + D²) / 2D   •   h = √(dᴀ² − x²)"}</FormulaBox>
            <MethodNote>تقاطع دائرتين: يوجد حلان متناظران حول الخط A–B، اختر الجهة الصحيحة حسب موقع النقطة في الميدان.</MethodNote>
          </div>
        </Card>
        {ready && !r && (
          <ErrorText>{t("الدائرتان لا تتقاطعان: المسافتان أصغر أو أكبر من أن تلتقيا حول المسافة بين المحطتين. تحقق من القيم.")}</ErrorText>
        )}
        {r && (
          <Card>
            <ResultRow label={t("E النقطة (m)")} value={fmt(r.point.e, dec)} strong />
            <ResultRow label={t("N النقطة (m)")} value={fmt(r.point.n, dec)} strong />
            <ResultRow label={`${t("المسافة بين المحطتين A–B")} ${luLabel}`} value={L(r.baseDistance)} />
            <ResultRow label={`${t("بعد النقطة عن الخط A–B")} ${luLabel}`} value={L(r.height)} />
            <ResultRow label={t("الحل الآخر E / N (m)")} value={`${fmt(r.other.e, dec)} / ${fmt(r.other.n, dec)}`} />
            <div className="pt-2"><StepsBox steps={[
              `D(A–B) = ${fmt(r.baseDistance, dec)} m`,
              `x = (dᴀ² − dʙ² + D²) / 2D = ${fmt(((v[4] ?? 0) ** 2 - (v[5] ?? 0) ** 2 + r.baseDistance ** 2) / (2 * r.baseDistance), dec)} m`,
              `h = √(dᴀ² − x²) = ${fmt(r.height, dec)} m`,
            ]} /></div>
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "intersect-dd",
          title: t("تقاطع مسافة × مسافة"),
          inputs: {
            "A E (m)": v[0] ?? 0, "A N (m)": v[1] ?? 0, [t("مسافة A (m)")]: v[4] ?? 0,
            "B E (m)": v[2] ?? 0, "B N (m)": v[3] ?? 0, [t("مسافة B (m)")]: v[5] ?? 0,
            [t("الجهة")]: t(side === "left" ? "يسار" : "يمين"),
          },
          results: r ? {
            "E (m)": Number(r.point.e.toFixed(dec)), "N (m)": Number(r.point.n.toFixed(dec)),
            [t("المسافة A–B (m)")]: Number(r.baseDistance.toFixed(dec)),
          } : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 3. Free station (station libre) ----------

export function FreeStationCalc({ header, dec, unit, bar, touch }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void;
}) {
  const { t } = useT();
  const [ae, setAe] = useState(""); const [an, setAn] = useState("");
  const [be, setBe] = useState(""); const [bn, setBn] = useState("");
  const [dsa, setDsa] = useState(""); const [dsb, setDsb] = useState("");
  const [dirA, setDirA] = useState(NaN);
  const [dirB, setDirB] = useState(NaN);
  const [side, setSide] = useState<"left" | "right">("left");
  const v = [ae, an, be, bn, dsa, dsb].map(parseNum);
  const ready = fin(...v, dirA, dirB) && (v[4] ?? 0) > 0 && (v[5] ?? 0) > 0;
  const r = ready
    ? freeStation(
        { e: v[0] ?? 0, n: v[1] ?? 0 }, { e: v[2] ?? 0, n: v[3] ?? 0 },
        v[4] ?? 0, v[5] ?? 0, dirA, dirB, side,
      )
    : null;
  const residualSec = r ? r.residualB * 3600 : 0;
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="space-y-5">
            <PointFields title="النقطة المعلومة A" e={ae} n={an} setE={setAe} setN={setAn} touch={touch} />
            <PointFields title="النقطة المعلومة B" e={be} n={bn} setE={setBe} setN={setBn} touch={touch} />
            <div className="grid grid-cols-2 gap-3">
              <NumField label={t("المسافة المقاسة إلى A (m)")} value={dsa} onChange={(x) => { setDsa(x); touch(); }} />
              <NumField label={t("المسافة المقاسة إلى B (m)")} value={dsb} onChange={(x) => { setDsb(x); touch(); }} />
            </div>
            <AngleField label={t("الاتجاه المقاس إلى A (قراءة الجهاز)")} unit={unit} onChange={setDirA} touch={touch} />
            <AngleField label={t("الاتجاه المقاس إلى B (قراءة الجهاز)")} unit={unit} onChange={setDirB} touch={touch} />
            <div>
              <span className="mb-1 block text-sm font-semibold">{t("جهة المحطة بالنسبة للخط A ← B")}</span>
              <Toggle
                ariaLabel="جهة المحطة"
                value={side}
                onChange={(s) => { setSide(s); touch(); }}
                options={[
                  { value: "left", label: "يسار A ← B" },
                  { value: "right", label: "يمين A ← B" },
                ]}
              />
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"S = intersect(dSA, dSB)   •   V0 = G(S→A) − dir(A)"}</FormulaBox>
            <MethodNote>
              محطة حرة من نقطتين: الموقع من تقاطع المسافتين المقاستين، والتوجيه V0 من النقطة A.
              الاتجاه المقاس إلى B يعطي باقي تحقق مستقلاً — إذا تجاوز نحو 30 ثانية قوسية، أعد القياس قبل العمل.
            </MethodNote>
          </div>
        </Card>
        {ready && !r && (
          <ErrorText>{t("المسافتان المقاستان لا تلتقيان حول المسافة بين A وB. تحقق من المسافات وإحداثيات النقطتين.")}</ErrorText>
        )}
        {r && (
          <Card>
            <ResultRow label={t("E المحطة الحرة (m)")} value={fmt(r.station.e, dec)} strong />
            <ResultRow label={t("N المحطة الحرة (m)")} value={fmt(r.station.n, dec)} strong />
            <ResultRow label={t("ثابت التوجيه V0")} value={formatAngle(r.orientationCorrection, unit)} strong />
            <ResultRow label={t("الاتجاه الحقيقي إلى A")} value={formatAngle(r.bearingToA, unit)} />
            <ResultRow label={t("الاتجاه الحقيقي إلى B")} value={formatAngle(r.bearingToB, unit)} />
            <ResultRow label={t("الزاوية A–S–B")} value={formatAngle(r.angleASB, unit)} />
            <ResultRow label={t("باقي التحقق على B (ثانية قوسية ″)")} value={fmt(residualSec, 1)} />
            <p className={`pt-2 text-sm font-semibold ${Math.abs(residualSec) <= 30 ? "text-[var(--success)]" : "text-[var(--danger)]"}`}>
              {Math.abs(residualSec) <= 30
                ? t("باقي التحقق صغير: التمركز مقبول.")
                : t("باقي التحقق كبير: أعد قياس الاتجاهات والمسافات قبل الاعتماد على هذه المحطة.")}
            </p>
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "free-station",
          title: t("محطة حرة — Station libre"),
          inputs: {
            "A E (m)": v[0] ?? 0, "A N (m)": v[1] ?? 0, "B E (m)": v[2] ?? 0, "B N (m)": v[3] ?? 0,
            [t("مسافة إلى A (m)")]: v[4] ?? 0, [t("مسافة إلى B (m)")]: v[5] ?? 0,
            [t("اتجاه مقاس A")]: formatDMS(norm360(dirA)), [t("اتجاه مقاس B")]: formatDMS(norm360(dirB)),
          },
          results: r ? {
            [t("E المحطة (m)")]: Number(r.station.e.toFixed(dec)),
            [t("N المحطة (m)")]: Number(r.station.n.toFixed(dec)),
            "V0": formatDMS(r.orientationCorrection),
            [t("باقي التحقق B (″)")]: Number(residualSec.toFixed(1)),
          } : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 4. Traverse closure + Bowditch ----------


export function StakeoutCalc({ header, dec, unit, state, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; state: State; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [se, setSe] = useState(""); const [sn, setSn] = useState("");
  const [be, setBe] = useState(""); const [bn, setBn] = useState("");
  const [rows, setRows] = useState<{ name: string; e: string; n: string }[]>([
    { name: "P1", e: "", n: "" },
  ]);
  const [projectId, setProjectId] = useState("");
  const sv = [se, sn, be, bn].map(parseNum);
  const targets = rows.map((r) => ({ name: r.name.trim() || "P", e: parseNum(r.e), n: parseNum(r.n) }));
  const ready = fin(...sv) && targets.length > 0 && targets.every((x) => fin(x.e, x.n))
    && Math.hypot((sv[2] ?? 0) - (sv[0] ?? 0), (sv[3] ?? 0) - (sv[1] ?? 0)) > 0;
  const r = ready
    ? stakeout({ e: sv[0] ?? 0, n: sv[1] ?? 0 }, { e: sv[2] ?? 0, n: sv[3] ?? 0 }, targets)
    : null;
  const loadProject = () => {
    const projectPoints = state.points.filter((p) => p.projectId === Number(projectId));
    if (projectPoints.length > 0) {
      setRows(projectPoints.map((p) => ({ name: p.name, e: String(p.e), n: String(p.n) })));
      touch();
    }
  };
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <div className="space-y-5">
            <PointFields title="المحطة المحتلة (Station)" e={se} n={sn} setE={setSe} setN={setSn} touch={touch} />
            <PointFields title="نقطة التوجيه الخلفي (Référence)" e={be} n={bn} setE={setBe} setN={setBn} touch={touch} />
          </div>
          <h2 className="mb-2 mt-5 font-bold">{t("النقاط المراد توقيعها")}</h2>
          {state.projects.length > 0 && (
            <div className="mb-3 flex gap-2">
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
                <div className="w-20 shrink-0">
                  <Field label={t("الاسم")}>
                    <input
                      aria-label={t(`اسم نقطة التوقيع ${i + 1}`)}
                      value={row.name}
                      onChange={(e) => { setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))); touch(); }}
                      className="num w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </Field>
                </div>
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <NumField label="E (m)" value={row.e} onChange={(x) => { setRows(rows.map((q, j) => (j === i ? { ...q, e: x } : q))); touch(); }} />
                  <NumField label="N (m)" value={row.n} onChange={(x) => { setRows(rows.map((q, j) => (j === i ? { ...q, n: x } : q))); touch(); }} />
                </div>
                <button
                  type="button"
                  aria-label={t(`حذف نقطة التوقيع ${i + 1}`)}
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
            onClick={() => { setRows([...rows, { name: `P${rows.length + 1}`, e: "", n: "" }]); touch(); }}
            className="mt-3 flex items-center gap-1 rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
          >
            <Plus size={18} aria-hidden /> {t("إضافة نقطة")}
          </button>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"angle = G(station→point) − G(station→référence)"}</FormulaBox>
            <MethodNote>
              صفّر الجهاز على نقطة التوجيه الخلفي، ثم أدره بالزاوية المعروضة (باتجاه عقارب الساعة)
              وقس المسافة الأفقية لتثبيت كل نقطة.
            </MethodNote>
          </div>
        </Card>
        {r && (
          <Card>
            <ResultRow label={t("اتجاه التوجيه الخلفي")} value={formatAngle(r.backsightBearing, unit)} />
            <ResultRow label={`${t("مسافة التوجيه الخلفي")} ${luLabel}`} value={L(r.backsightDistance)} />
            <h3 className="mb-1 mt-4 font-bold">{t("عناصر التوقيع")}</h3>
            <DataTable
              head={["النقطة", "المسافة (m)", "الزاوية من التوجيه", "الاتجاه"]}
              rows={r.rows.map((x) => [
                x.name, fmt(x.distance, dec),
                formatAngle(x.angleFromBacksight, unit), formatAngle(x.bearingDeg, unit),
              ])}
            />
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "stakeout",
          title: t(`توقيع ${targets.length} نقطة`),
          inputs: {
            [t("المحطة E (m)")]: sv[0] ?? 0, [t("المحطة N (m)")]: sv[1] ?? 0,
            [t("التوجيه E (m)")]: sv[2] ?? 0, [t("التوجيه N (m)")]: sv[3] ?? 0,
          },
          results: r ? Object.fromEntries(r.rows.flatMap((x) => [
            [`${x.name} — ${t("المسافة (m)")}`, Number(x.distance.toFixed(dec))],
            [`${x.name} — ${t("الزاوية من التوجيه")}`, formatDMS(x.angleFromBacksight)],
            [`${x.name} — ${t("الاتجاه")}`, formatDMS(x.bearingDeg)],
          ])) : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 6. Circular curve ----------

export function CurveCalc({ header, dec, unit, bar, touch, L, luLabel }: {
  header: React.ReactNode; dec: number; unit: AngleUnit; bar: BarFn; touch: () => void; L: (meters: number) => string; luLabel: string;
}) {
  const { t } = useT();
  const [radius, setRadius] = useState("");
  const [mode, setMode] = useState<"angle" | "chord">("angle");
  const [delta, setDelta] = useState(NaN);
  const [chordIn, setChordIn] = useState("");
  const radiusV = parseNum(radius);
  const chordV = parseNum(chordIn);
  const deflection = mode === "angle"
    ? delta
    : (radiusV > 0 && chordV > 0 && chordV <= 2 * radiusV
        ? (2 * Math.asin(chordV / (2 * radiusV)) * 180) / Math.PI
        : NaN);
  const ready = radiusV > 0 && Number.isFinite(deflection) && deflection > 0 && deflection < 180;
  const r = ready ? circularCurve(radiusV, deflection) : null;
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Toggle
          ariaLabel="معطى المنحنى"
          value={mode}
          onChange={(m) => { setMode(m); touch(); }}
          options={[
            { value: "angle", label: "زاوية الانحراف Δ" },
            { value: "chord", label: "الوتر الطويل" },
          ]}
        />
        <Card>
          <div className="space-y-4">
            <NumField label={t("نصف القطر R (m)")} value={radius} onChange={(x) => { setRadius(x); touch(); }} />
            {mode === "angle" ? (
              <AngleField label={t("زاوية الانحراف المركزية Δ")} unit={unit} onChange={setDelta} touch={touch} />
            ) : (
              <NumField label={t("الوتر الطويل بين نقطتي التماس (m)")} value={chordIn} onChange={(x) => { setChordIn(x); touch(); }} />
            )}
          </div>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"T = R·tan(Δ/2)  •  C = 2R·sin(Δ/2)  •  L = R·Δ(rad)"}</FormulaBox>
            <MethodNote>عناصر منحنى دائري بسيط: طول المماس، الوتر، طول القوس، المسافة الخارجية وسهم المنحنى.</MethodNote>
          </div>
        </Card>
        {mode === "chord" && radiusV > 0 && chordV > 2 * radiusV && (
          <ErrorText>{t("الوتر لا يمكن أن يكون أطول من قطر الدائرة (2R).")}</ErrorText>
        )}
        {mode === "angle" && Number.isFinite(delta) && (delta <= 0 || delta >= 180) && (
          <ErrorText>{t("زاوية الانحراف يجب أن تكون بين 0 و180 درجة.")}</ErrorText>
        )}
        {r && (
          <Card>
            <ResultRow label={t("زاوية الانحراف Δ")} value={formatAngle(r.deflectionDeg, unit)} />
            <ResultRow label={`${t("طول المماس T")} ${luLabel}`} value={L(r.tangent)} strong />
            <ResultRow label={`${t("الوتر الطويل C")} ${luLabel}`} value={L(r.chord)} strong />
            <ResultRow label={`${t("طول القوس L")} ${luLabel}`} value={L(r.arcLength)} strong />
            <ResultRow label={`${t("المسافة الخارجية E")} ${luLabel}`} value={L(r.external)} />
            <ResultRow label={`${t("سهم المنحنى M")} ${luLabel}`} value={L(r.midOrdinate)} />
            <ResultRow label={t("درجة المنحنى لقوس 20 m")} value={formatAngle(r.degreeOfCurve20m, unit)} />
            <div className="pt-2"><StepsBox steps={[
              `Δ/2 = ${formatDMS(r.deflectionDeg / 2)}`,
              `T = R·tan(Δ/2) = ${fmt(radiusV, dec)} × tan(Δ/2) = ${fmt(r.tangent, dec)} m`,
              `C = 2R·sin(Δ/2) = ${fmt(r.chord, dec)} m`,
              `L = R·Δ(rad) = ${fmt(radiusV, dec)} × ${fmt((r.deflectionDeg * Math.PI) / 180, 6)} = ${fmt(r.arcLength, dec)} m`,
            ]} /></div>
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "curve",
          title: t(`منحنى R=${fmt(radiusV, dec)} m`),
          inputs: { "R (m)": radiusV, "Δ": formatDMS(deflection) },
          results: r ? {
            [t("المماس T (m)")]: Number(r.tangent.toFixed(dec)),
            [t("الوتر C (m)")]: Number(r.chord.toFixed(dec)),
            [t("القوس L (m)")]: Number(r.arcLength.toFixed(dec)),
            [t("المسافة الخارجية E (m)")]: Number(r.external.toFixed(dec)),
            [t("السهم M (m)")]: Number(r.midOrdinate.toFixed(dec)),
          } : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 7. Earthwork volumes ----------

export function EarthworkCalc({ header, dec, bar, touch }: {
  header: React.ReactNode; dec: number; bar: BarFn; touch: () => void;
}) {
  const { t } = useT();
  const [rows, setRows] = useState<{ chainage: string; area: string }[]>([
    { chainage: "0", area: "" },
    { chainage: "20", area: "" },
    { chainage: "40", area: "" },
  ]);
  const sections = rows.map((r) => ({ chainage: parseNum(r.chainage), area: parseNum(r.area) }));
  const increasing = sections.every((s, i) => i === 0 || s.chainage > (sections[i - 1]?.chainage ?? -Infinity));
  const ready = sections.length >= 2 && sections.every((s) => fin(s.chainage, s.area)) && increasing;
  const r = ready ? earthworkVolumes(sections) : null;
  return (
    <div>
      {header}
      <div className="space-y-4">
        <Card>
          <MethodNote>
            مساحة المقطع بإشارة: موجبة للحفر (déblai) وسالبة للردم (remblai).
            عند تغيّر الإشارة بين مقطعين يُحسب موضع الصفر وتُفصل الحجوم.
          </MethodNote>
          <div className="mt-3 space-y-2">
            {rows.map((row, i) => (
              <div key={i} className="flex items-end gap-2">
                <span className="num w-8 shrink-0 pb-3 text-center font-bold text-[var(--dim)]">{i + 1}</span>
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <NumField
                    label={t("المسافة على المحور (m)")}
                    value={row.chainage}
                    onChange={(x) => { setRows(rows.map((q, j) => (j === i ? { ...q, chainage: x } : q))); touch(); }}
                  />
                  <NumField
                    label={t("مساحة المقطع ± (m²)")}
                    value={row.area}
                    onChange={(x) => { setRows(rows.map((q, j) => (j === i ? { ...q, area: x } : q))); touch(); }}
                  />
                </div>
                <button
                  type="button"
                  aria-label={t(`حذف المقطع ${i + 1}`)}
                  disabled={rows.length <= 2}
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
            onClick={() => {
              const last = parseNum(rows[rows.length - 1]?.chainage ?? "");
              setRows([...rows, { chainage: Number.isFinite(last) ? String(last + 20) : "", area: "" }]);
              touch();
            }}
            className="mt-3 flex items-center gap-1 rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
          >
            <Plus size={18} aria-hidden /> {t("إضافة مقطع")}
          </button>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"V = (A₁ + A₂) / 2 × L"}</FormulaBox>
            <MethodNote>طريقة متوسط مساحتي المقطعين المتتاليين (average end area)، وهي الطريقة المعتادة لحساب حجوم التسوية والطرق.</MethodNote>
          </div>
        </Card>
        {!increasing && sections.every((s) => Number.isFinite(s.chainage)) && (
          <ErrorText>{t("المسافات على المحور يجب أن تتزايد من مقطع إلى آخر.")}</ErrorText>
        )}
        {r && (
          <Card>
            <ResultRow label={t("حجم الحفر الكلي (m³)")} value={fmt(r.cutVolume, 2)} strong />
            <ResultRow label={t("حجم الردم الكلي (m³)")} value={fmt(r.fillVolume, 2)} strong />
            <ResultRow label={t("الصافي: حفر − ردم (m³)")} value={fmt(r.netVolume, 2)} />
            <p className="pt-1 text-sm text-[var(--dim)]">
              {r.netVolume > 0
                ? t("فائض حفر: توجد أتربة زائدة للنقل أو التخزين.")
                : r.netVolume < 0
                  ? t("عجز: تحتاج أتربة إضافية للردم.")
                  : t("توازن تام بين الحفر والردم.")}
            </p>
            <h3 className="mb-1 mt-4 font-bold">{t("الحجوم بين المقاطع")}</h3>
            <DataTable
              head={["من (m)", "إلى (m)", "حفر (m³)", "ردم (m³)"]}
              rows={r.segments.map((s) => [fmt(s.from, dec), fmt(s.to, dec), fmt(s.cut, 2), fmt(s.fill, 2)])}
            />
          </Card>
        )}
        {bar(ready && r !== null, () => ({
          type: "earthwork",
          title: t(`حجوم أتربة — حفر ${r ? fmt(r.cutVolume, 1) : ""} m³`),
          inputs: Object.fromEntries(sections.map((s, i) => [
            t(`مقطع ${i + 1}: ${fmt(s.chainage, dec)} m`),
            `${fmt(s.area, 2)} m²`,
          ])),
          results: r ? {
            [t("حجم الحفر (m³)")]: Number(r.cutVolume.toFixed(2)),
            [t("حجم الردم (m³)")]: Number(r.fillVolume.toFixed(2)),
            [t("الصافي (m³)")]: Number(r.netVolume.toFixed(2)),
          } : {},
        }))}
      </div>
    </div>
  );
}

// ---------- 8. UTM ↔ lat/lon (WGS84) ----------

export function UtmCalc({ header, dec, bar, touch }: {
  header: React.ReactNode; dec: number; bar: BarFn; touch: () => void;
}) {
  const { t } = useT();
  const [mode, setMode] = useState<"ll2utm" | "utm2ll">("ll2utm");
  const [zone, setZone] = useState("31");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [east, setEast] = useState("");
  const [north, setNorth] = useState("");
  const [hemisphere, setHemisphere] = useState<"N" | "S">("N");
  const zoneV = Math.trunc(parseNum(zone));
  const zoneOk = Number.isFinite(zoneV) && zoneV >= 1 && zoneV <= 60;
  const latV = parseNum(lat);
  const lonV = parseNum(lon);
  const eastV = parseNum(east);
  const northV = parseNum(north);

  const forward = mode === "ll2utm" && zoneOk && fin(latV, lonV)
    && latV >= -80 && latV <= 84 && lonV >= -180 && lonV <= 180
    ? latLonToUtm(latV, lonV, zoneV)
    : null;
  const utmRangeOk = eastV >= 100000 && eastV <= 900000 && northV >= 0 && northV <= 10000000;
  const inverseRaw = mode === "utm2ll" && zoneOk && fin(eastV, northV) && utmRangeOk
    ? utmToLatLon(zoneV, hemisphere, eastV, northV)
    : null;
  const inverse = inverseRaw && inverseRaw.lat >= -80 && inverseRaw.lat <= 84
    && inverseRaw.lon >= -180 && inverseRaw.lon <= 180 ? inverseRaw : null;
  const inverseForward = inverse ? latLonToUtm(inverse.lat, inverse.lon, zoneV) : null;
  const ready = mode === "ll2utm" ? forward !== null : inverse !== null;

  return (
    <div>
      {header}
      <div className="space-y-4">
        <Toggle
          ariaLabel="اتجاه التحويل"
          value={mode}
          onChange={(m) => { setMode(m); touch(); }}
          options={[
            { value: "ll2utm", label: "خطوط طول وعرض ← UTM" },
            { value: "utm2ll", label: "UTM ← خطوط طول وعرض" },
          ]}
        />
        <Card>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <NumField label={t("منطقة UTM (1–60)")} value={zone} onChange={(x) => { setZone(x); touch(); }} />
              {mode === "utm2ll" ? (
                <div>
                  <span className="mb-1 block text-sm font-semibold">{t("نصف الكرة")}</span>
                  <Toggle
                    ariaLabel="نصف الكرة"
                    value={hemisphere}
                    onChange={(h) => { setHemisphere(h); touch(); }}
                    options={[
                      { value: "N", label: "شمال N" },
                      { value: "S", label: "جنوب S" },
                    ]}
                  />
                </div>
              ) : (
                <div className="flex items-end pb-1 text-sm text-[var(--dim)]">
                  {zoneOk && <span>{t("خط الطول المركزي")}: <span className="num font-bold">{utmCentralMeridian(zoneV)}°</span></span>}
                </div>
              )}
            </div>
            {mode === "ll2utm" ? (
              <div className="grid grid-cols-2 gap-3">
                <NumField label={t("خط العرض (°)")} value={lat} onChange={(x) => { setLat(x); touch(); }} />
                <NumField label={t("خط الطول (°)")} value={lon} onChange={(x) => { setLon(x); touch(); }} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <NumField label="Easting E (m)" value={east} onChange={(x) => { setEast(x); touch(); }} />
                <NumField label="Northing N (m)" value={north} onChange={(x) => { setNorth(x); touch(); }} />
              </div>
            )}
            {mode === "ll2utm" && Number.isFinite(lonV) && lonV >= -180 && lonV <= 180 && (
              <p className="text-sm text-[var(--dim)]">
                {t("المنطقة المناسبة لخط الطول هذا")}:{" "}
                <span className="num font-bold text-[var(--text)]">{utmZoneForLongitude(lonV)}</span>
                {" — "}{t("المدية في المنطقة 31N (خط طول مركزي 3° شرقاً).")}
              </p>
            )}
          </div>
          <div className="mt-4 space-y-2">
            <FormulaBox>{"UTM / WGS84 — k₀ = 0.9996, false E = 500 000 m"}</FormulaBox>
            <MethodNote>
              التحويل على إهليج WGS84 (نظام GPS). الإحداثيات المحلية القديمة (مثل Nord Sahara)
              تختلف عنه بعشرات إلى مئات الأمتار، فلا تخلط بين النظامين في نفس المشروع.
            </MethodNote>
          </div>
        </Card>
        {mode === "ll2utm" && fin(latV, lonV) && !forward && (
          <ErrorText>{t("خط العرض يجب أن يكون بين ‎-80‎ و84، وخط الطول بين ‎-180‎ و180، والمنطقة بين 1 و60.")}</ErrorText>
        )}
        {mode === "utm2ll" && fin(eastV, northV) && !inverse && (
          <ErrorText>{t("قيم UTM خارج النطاق الصحيح: E بين 100000 و900000، وN بين 0 و10000000.")}</ErrorText>
        )}
        {forward && (
          <Card>
            <ResultRow label={t("المنطقة")} value={`${forward.zone}${forward.hemisphere}`} strong />
            <ResultRow label="Easting E (m)" value={fmt(forward.easting, dec)} strong />
            <ResultRow label="Northing N (m)" value={fmt(forward.northing, dec)} strong />
            <ResultRow label={t("تقارب خطوط الطول γ")} value={formatDMS(forward.convergenceDeg)} />
            <ResultRow label={t("معامل القياس k")} value={fmt(forward.scaleFactor, 6)} />
          </Card>
        )}
        {inverse && (
          <Card>
            <ResultRow label={t("خط العرض (°)")} value={fmt(inverse.lat, 8)} strong />
            <ResultRow label={t("خط الطول (°)")} value={fmt(inverse.lon, 8)} strong />
            <ResultRow label={t("خط العرض DMS")} value={`${formatDMS(Math.abs(inverse.lat))} ${inverse.lat >= 0 ? "N" : "S"}`} />
            <ResultRow label={t("خط الطول DMS")} value={`${formatDMS(Math.abs(inverse.lon))} ${inverse.lon >= 0 ? "E" : "W"}`} />
            {inverseForward && (
              <ResultRow label={t("تقارب خطوط الطول γ")} value={formatDMS(inverseForward.convergenceDeg)} />
            )}
          </Card>
        )}
        {bar(ready, () => ({
          type: "utm",
          title: t(mode === "ll2utm" ? `UTM منطقة ${zoneV}` : `خطوط طول وعرض من UTM ${zoneV}${hemisphere}`),
          inputs: mode === "ll2utm"
            ? { [t("خط العرض (°)")]: latV, [t("خط الطول (°)")]: lonV, [t("المنطقة")]: zoneV }
            : { "E (m)": eastV, "N (m)": northV, [t("المنطقة")]: `${zoneV}${hemisphere}` },
          results: forward
            ? {
                "Easting E (m)": Number(forward.easting.toFixed(dec)),
                "Northing N (m)": Number(forward.northing.toFixed(dec)),
                [t("المنطقة")]: `${forward.zone}${forward.hemisphere}`,
                "γ": formatDMS(forward.convergenceDeg),
              }
            : inverse
              ? {
                  [t("خط العرض (°)")]: Number(inverse.lat.toFixed(8)),
                  [t("خط الطول (°)")]: Number(inverse.lon.toFixed(8)),
                }
              : {},
        }))}
      </div>
    </div>
  );
}
