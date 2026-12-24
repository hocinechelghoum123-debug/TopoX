// تسوية المضلع المساحي — closed polygon adjustment from observed
// interior angles (DMS or decimal) + distances, following the
// Enhanced Traverse Adjustment sheet: equal angular correction,
// bearing propagation, Bowditch (compass rule) linear correction.

import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check, Download, FileSpreadsheet, FolderInput, Plus, RotateCcw,
  Sparkles, Trash2,
} from "lucide-react";
import { api } from "./api";

import { FIELDS } from "./shared/state";
import { useT } from "./i18n";
import {
  adjustPolygonTraverse, decimalToDMS, downloadText, dmsToDecimal, fmt,
  formatDMS, norm360, parseNum,
  type PolygonTraverseResult, type State,
} from "./lib";
import { parseTraverseFile } from "./traverseImport";
import { downloadXlsx } from "./export/xlsx";
import { Card, ErrorText, Field, ResultRow, inputClass, numInputClass } from "./ui";

export type SavePayload = {
  type: string;
  title: string;
  inputs: Record<string, string | number | undefined>;
  results: Record<string, string | number | undefined>;
};
export type BarFn = (valid: boolean, payload: () => SavePayload) => ReactNode;

interface StationRow {
  id: number;
  name: string;
  d: string;
  m: string;
  s: string;
  decimal: string;
  distance: string;
}

const blankStation = (id: number, name: string): StationRow => ({
  id, name, d: "", m: "", s: "", decimal: "", distance: "",
});
const blankStations = (count: number, fromId = 1): StationRow[] =>
  Array.from({ length: count }, (_, i) => blankStation(fromId + i, `P${i + 1}`));

function qualityLabel(denominator: number): string {
  if (!Number.isFinite(denominator)) return "إغلاق تام";
  if (denominator >= 10000) return "ممتازة";
  if (denominator >= 5000) return "جيدة";
  if (denominator >= 2000) return "مقبولة";
  return "ضعيفة — أعد القياس";
}

function SmallToggle<T extends string>({
  value, onChange, options, ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  ariaLabel: string;
}) {
  const { t } = useT();
  return (
    <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={t(ariaLabel)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-xl px-3 py-2.5 text-sm font-bold ring-1 transition active:scale-[0.98] ${
            value === o.value
              ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
              : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"
          }`}
        >
          {t(o.label)}
        </button>
      ))}
    </div>
  );
}

function NumInput({
  label, value, onChange, placeholder = "0",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      <input
        inputMode="decimal"
        dir="ltr"
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={numInputClass}
      />
    </Field>
  );
}

/** Parse a DMS triple; blank M/S count as 0, D must be present. */
function parseDms(d: string, m: string, s: string): number {
  const dv = parseNum(d);
  const mv = m.trim() === "" ? 0 : parseNum(m);
  const sv = s.trim() === "" ? 0 : parseNum(s);
  if (![dv, mv, sv].every(Number.isFinite)) return NaN;
  if (dv < 0 || mv < 0 || mv >= 60 || sv < 0 || sv >= 60) return NaN;
  return dmsToDecimal(dv, mv, sv);
}

function splitDecimal(deg: number): { d: string; m: string; s: string } {
  if (!Number.isFinite(deg)) return { d: "", m: "", s: "" };
  const { deg: dd, min, sec } = decimalToDMS(deg);
  return { d: String(dd), m: String(min), s: String(Number(sec.toFixed(2))) };
}

export function PolygonTraverseCalc({
  state, dec, bar, touch,
}: {
  state: State;
  dec: number;
  bar: BarFn;
  touch: () => void;
}) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [stations, setStations] = useState<StationRow[]>(() => blankStations(5));
  const [nextId, setNextId] = useState(6);
  const [angleMode, setAngleMode] = useState<"dms" | "decimal">("dms");
  const [bearingMode, setBearingMode] = useState<"dms" | "decimal">("dms");
  const [bd, setBd] = useState("");
  const [bm, setBm] = useState("");
  const [bs, setBs] = useState("");
  const [bDecimal, setBDecimal] = useState("");
  const [startE, setStartE] = useState("1000");
  const [startN, setStartN] = useState("1000");
  const [side, setSide] = useState<"left" | "right">("left");
  const [importMsg, setImportMsg] = useState("");
  const [importError, setImportError] = useState("");
  const [projectId, setProjectId] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [projectMsg, setProjectMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const updateStation = (id: number, patch: Partial<StationRow>) => {
    setStations((prev) => prev.map((st) => (st.id === id ? { ...st, ...patch } : st)));
    touch();
  };

  const switchAngleMode = (mode: "dms" | "decimal") => {
    if (mode === angleMode) return;
    setStations((prev) => prev.map((st) => {
      if (mode === "decimal") {
        const v = parseDms(st.d, st.m, st.s);
        return { ...st, decimal: Number.isFinite(v) ? String(Number(v.toFixed(6))) : st.decimal };
      }
      const v = parseNum(st.decimal);
      return Number.isFinite(v) ? { ...st, ...splitDecimal(v) } : st;
    }));
    setAngleMode(mode);
    touch();
  };

  const switchBearingMode = (mode: "dms" | "decimal") => {
    if (mode === bearingMode) return;
    if (mode === "decimal") {
      const v = parseDms(bd, bm, bs);
      if (Number.isFinite(v)) setBDecimal(String(Number(v.toFixed(6))));
    } else {
      const v = parseNum(bDecimal);
      if (Number.isFinite(v)) {
        const parts = splitDecimal(v);
        setBd(parts.d); setBm(parts.m); setBs(parts.s);
      }
    }
    setBearingMode(mode);
    touch();
  };

  const loadExample = () => {
    const rows: StationRow[] = [
      { id: 1, name: "P1", d: "90", m: "0", s: "36", decimal: "90.01", distance: "100" },
      { id: 2, name: "P2", d: "90", m: "0", s: "0", decimal: "90", distance: "100" },
      { id: 3, name: "P3", d: "90", m: "0", s: "0", decimal: "90", distance: "100" },
      { id: 4, name: "P4", d: "90", m: "0", s: "0", decimal: "90", distance: "100" },
    ];
    setStations(rows);
    setNextId(5);
    setAngleMode("dms");
    setBearingMode("dms");
    setBd("90"); setBm("0"); setBs("0"); setBDecimal("90");
    setStartE("1000"); setStartN("1000");
    setSide("left");
    setImportMsg("");
    setImportError("");
    touch();
  };

  const clearAll = () => {
    setStations(blankStations(5));
    setNextId(6);
    setBd(""); setBm(""); setBs(""); setBDecimal("");
    setStartE("1000"); setStartN("1000");
    setImportMsg("");
    setImportError("");
    touch();
  };

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportMsg("");
    setImportError("");
    try {
      const imported = await parseTraverseFile(file);
      setStations(imported.stations.map((st, i) => ({ id: i + 1, ...st })));
      setNextId(imported.stations.length + 1);
      const hasDms = imported.stations.some((st) => st.d !== "" || st.m !== "" || st.s !== "");
      setAngleMode(hasDms ? "dms" : "decimal");
      if (imported.initialBearingDeg !== null) {
        const parts = splitDecimal(norm360(imported.initialBearingDeg));
        setBd(parts.d); setBm(parts.m); setBs(parts.s);
        setBDecimal(String(imported.initialBearingDeg));
        setBearingMode("dms");
      }
      if (imported.startE !== null) setStartE(String(imported.startE));
      if (imported.startN !== null) setStartN(String(imported.startN));
      setImportMsg(
        `${t("تم استيراد")} ${imported.stations.length} ${t("محطة من الملف. راجع القيم ثم احفظ التقرير.")}`,
      );
      touch();
    } catch (e) {
      setImportError(e instanceof Error ? t(e.message) : t("تعذّر استيراد الملف."));
    }
  };

  // ---- validation + computation (live, like the sheet) ----
  const errors: string[] = [];
  const bearing = bearingMode === "dms" ? parseDms(bd, bm, bs) : parseNum(bDecimal);
  const bearingEntered = bearingMode === "dms"
    ? [bd, bm, bs].some((x) => x.trim() !== "")
    : bDecimal.trim() !== "";
  if (bearingEntered && (!Number.isFinite(bearing) || bearing < 0 || bearing > 360)) {
    errors.push("الانحراف الابتدائي يجب أن يكون بين 0 و360 درجة، والدقائق والثواني أقل من 60.");
  }
  const se = parseNum(startE);
  const sn = parseNum(startN);
  if ((startE.trim() !== "" && !Number.isFinite(se)) || (startN.trim() !== "" && !Number.isFinite(sn))) {
    errors.push("إحداثيات البداية E/N يجب أن تكون أرقاماً صحيحة.");
  }
  const parsedStations = stations.map((st) => ({
    name: st.name.trim(),
    angle: angleMode === "dms" ? parseDms(st.d, st.m, st.s) : parseNum(st.decimal),
    distance: parseNum(st.distance),
  }));
  parsedStations.forEach((st, i) => {
    const raw = stations[i];
    const angleEntered = angleMode === "dms"
      ? [raw?.d, raw?.m, raw?.s].some((x) => (x ?? "").trim() !== "")
      : (raw?.decimal ?? "").trim() !== "";
    if (angleEntered && (!Number.isFinite(st.angle) || st.angle <= 0 || st.angle >= 360)) {
      errors.push(`${t("زاوية المحطة")} ${st.name || `P${i + 1}`} ${t("يجب أن تكون أكبر من 0 وأصغر من 360 درجة، والدقائق والثواني أقل من 60.")}`);
    }
    if ((raw?.distance ?? "").trim() !== "" && (!Number.isFinite(st.distance) || st.distance <= 0)) {
      errors.push(`${t("مسافة المحطة")} ${st.name || `P${i + 1}`} ${t("يجب أن تكون أكبر من صفر.")}`);
    }
    if (!st.name) errors.push(`${t("اسم المحطة")} ${i + 1} ${t("مطلوب.")}`);
  });
  const complete = stations.length >= 3
    && Number.isFinite(bearing) && bearing >= 0 && bearing <= 360
    && Number.isFinite(se) && Number.isFinite(sn)
    && parsedStations.every((st) => st.name !== ""
      && Number.isFinite(st.angle) && st.angle > 0 && st.angle < 360
      && Number.isFinite(st.distance) && st.distance > 0);
  const result: PolygonTraverseResult | null = complete
    ? adjustPolygonTraverse(
      { e: se, n: sn },
      norm360(bearing),
      parsedStations.map((st) => ({
        name: st.name,
        observedAngleDeg: st.angle,
        distanceToNext: st.distance,
      })),
      side,
    )
    : null;
  const hasInput = bearingEntered
    || stations.some((st) => [st.d, st.m, st.s, st.decimal, st.distance]
      .some((x) => x.trim() !== ""));

  const precisionText = result
    ? Number.isFinite(result.precisionDenominator)
      ? `1 : ${fmt(result.precisionDenominator, 0)}`
      : t("إغلاق تام")
    : "";

  const tableHeaders = [
    "المحطة", "الزاوية المرصودة", "الزاوية المصححة", "الانحراف",
    "المسافة (m)", "ΔN", "ΔE", "Corr N", "Corr E",
    "ΔN المصحح", "ΔE المصحح", "الإحداثي N", "الإحداثي E",
  ];
  const tableRows = result ? result.rows.map((r) => [
    r.name,
    `${formatDMS(r.observedAngleDeg)} (${fmt(r.observedAngleDeg, 6)}°)`,
    `${formatDMS(r.correctedAngleDeg)} (${fmt(r.correctedAngleDeg, 6)}°)`,
    `${formatDMS(r.bearingDeg)} (${fmt(r.bearingDeg, 6)}°)`,
    fmt(r.distanceToNext, dec),
    fmt(r.dN, dec), fmt(r.dE, dec),
    fmt(r.corrN, dec), fmt(r.corrE, dec),
    fmt(r.adjustedDN, dec), fmt(r.adjustedDE, dec),
    fmt(r.n, dec), fmt(r.e, dec),
  ]) : [];
  const tableTotals = result ? [
    t("المجاميع"),
    `${formatDMS(result.observedAngleSumDeg)} (${fmt(result.observedAngleSumDeg, 6)}°)`,
    `${formatDMS(result.correctedAngleSumDeg)} (${fmt(result.correctedAngleSumDeg, 6)}°)`,
    "—",
    fmt(result.totalDistance, dec),
    fmt(result.sumDN, dec), fmt(result.sumDE, dec),
    fmt(result.sumCorrN, dec), fmt(result.sumCorrE, dec),
    fmt(result.sumAdjustedDN, dec), fmt(result.sumAdjustedDE, dec),
    "—", "—",
  ] : [];

  const exportCsv = () => {
    if (!result) return;
    const esc = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      "station,observed_deg,corrected_deg,bearing_deg,distance_m,dN,dE,corrN,corrE,adj_dN,adj_dE,N,E",
      ...result.rows.map((r) => [
        r.name, r.observedAngleDeg, r.correctedAngleDeg, r.bearingDeg,
        r.distanceToNext, r.dN, r.dE, r.corrN, r.corrE,
        r.adjustedDN, r.adjustedDE, r.n, r.e,
      ].map(esc).join(",")),
      ["TOTAL", result.observedAngleSumDeg, result.correctedAngleSumDeg, "",
        result.totalDistance, result.sumDN, result.sumDE, result.sumCorrN,
        result.sumCorrE, result.sumAdjustedDN, result.sumAdjustedDE, "", "",
      ].map(esc).join(","),
      "",
      `angular_misclosure_arcsec,${result.angularMisclosureArcsec}`,
      `correction_per_angle_arcsec,${result.correctionPerAngleArcsec}`,
      `linear_misclosure_m,${result.linearMisclosure}`,
      `relative_precision,${Number.isFinite(result.precisionDenominator) ? `1:${result.precisionDenominator}` : "perfect"}`,
    ];
    downloadText("traverse-adjustment.csv", `\uFEFF${lines.join("\n")}`, "text/csv;charset=utf-8");
  };

  const importToProject = useMutation({
    mutationFn: () => api.importPoints({
      projectId: projectId ? Number(projectId) : null,
      newProjectName: projectId ? null : newProjectName.trim() || null,
      points: (result?.rows ?? []).map((r) => ({
        name: r.name.slice(0, 40),
        e: Number(r.e.toFixed(dec)),
        n: Number(r.n.toFixed(dec)),
        z: null,
      })),
    }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setProjectMsg(`${t("تم استيراد")} ${res.count} ${t("نقطة معدّلة إلى المشروع.")}`);
    },
    onError: (e) => {
      setProjectMsg(e instanceof Error ? t(e.message) : t("تعذّر الاستيراد إلى المشروع."));
    },
  });

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          {t("أدخل الزاوية الداخلية المرصودة عند كل محطة والمسافة إلى المحطة التالية (الأخيرة تعود إلى الأولى)، مع الانحراف الابتدائي وإحداثيات البداية. تُصحَّح الزوايا بالتساوي، ثم يوزَّع خطأ الإغلاق الخطي بطريقة Bowditch بنسبة الأطوال.")}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 rounded-xl bg-[var(--navy)] px-4 py-2.5 font-bold text-[var(--on-navy)] active:scale-95"
          >
            <FileSpreadsheet size={18} aria-hidden />
            {t("استيراد XLSX / CSV")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,.txt"
            aria-label={t("استيراد ملف تسوية XLSX أو CSV")}
            className="hidden"
            onChange={(e) => {
              void onImportFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={loadExample}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
          >
            <Sparkles size={18} aria-hidden />
            {t("مثال مربع للتجربة")}
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95"
          >
            <RotateCcw size={18} aria-hidden />
            {t("تفريغ")}
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">
          {t("يقبل قالب Enhanced Traverse Adjustment نفسه (المحطة، D، M، S، الانحراف، المسافة، N/E) أو CSV بالأعمدة station,D,M,S,distance,bearing,startE,startN. يبقى الملف على جهازك.")}
        </p>
        {importMsg && (
          <p role="status" className="mt-2 flex items-center gap-2 rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold text-[var(--success)] ring-1 ring-[var(--border)]">
            <Check size={18} aria-hidden /> {importMsg}
          </p>
        )}
        {importError && <div className="mt-2"><ErrorText>{importError}</ErrorText></div>}
      </Card>

      <Card>
        <h2 className="mb-3 font-bold text-[var(--text)]">{t("الانطلاق")}</h2>
        <div className="space-y-4">
          <div>
            <span className="mb-1 block text-sm font-semibold">{t("صيغة إدخال الزوايا")}</span>
            <SmallToggle
              ariaLabel="صيغة إدخال الزوايا"
              value={angleMode}
              onChange={switchAngleMode}
              options={[
                { value: "dms", label: "DMS — درجة دقيقة ثانية" },
                { value: "decimal", label: "درجات عشرية" },
              ]}
            />
          </div>
          <div>
            <span className="mb-1 block text-sm font-semibold">{t("اتجاه سير المضلع")}</span>
            <SmallToggle
              ariaLabel="اتجاه سير المضلع"
              value={side}
              onChange={(v) => { setSide(v); touch(); }}
              options={[
                { value: "left", label: "الزوايا يسار المسار (صيغة الملف)" },
                { value: "right", label: "الزوايا يمين المسار" },
              ]}
            />
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t("يسار المسار يعني السير عكس عقارب الساعة حول المضلع، وهي صيغة ملف Excel: الانحراف التالي = السابق + الزاوية المصححة + 180°.")}
            </p>
          </div>
          <div>
            <span className="mb-1 block text-sm font-semibold">{t("الانحراف الابتدائي من المحطة الأولى إلى الثانية")}</span>
            <SmallToggle
              ariaLabel="صيغة الانحراف الابتدائي"
              value={bearingMode}
              onChange={switchBearingMode}
              options={[
                { value: "dms", label: "DMS" },
                { value: "decimal", label: "عشري (°)" },
              ]}
            />
            {bearingMode === "dms" ? (
              <div className="mt-2 grid grid-cols-3 gap-2">
                <NumInput label={t("درجة °")} value={bd} onChange={(v) => { setBd(v); touch(); }} />
                <NumInput label={t("دقيقة ′")} value={bm} onChange={(v) => { setBm(v); touch(); }} />
                <NumInput label={t("ثانية ″")} value={bs} onChange={(v) => { setBs(v); touch(); }} />
              </div>
            ) : (
              <div className="mt-2">
                <NumInput
                  label={t("الانحراف الابتدائي (°)")}
                  value={bDecimal}
                  onChange={(v) => { setBDecimal(v); touch(); }}
                />
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumInput label={t("بداية E (m)")} value={startE} onChange={(v) => { setStartE(v); touch(); }} />
            <NumInput label={t("بداية N (m)")} value={startN} onChange={(v) => { setStartN(v); touch(); }} />
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-bold text-[var(--text)]">
            {t("المحطات")} · <span className="num">{stations.length}</span>
          </h2>
          <span className="text-xs text-[var(--dim)]">{t("من 3 إلى 50 محطة")}</span>
        </div>
        <div className="space-y-3">
          {stations.map((st, i) => (
            <div key={st.id} className="rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
              <div className="mb-2 flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field label={`${t("المحطة")} ${i + 1}`}>
                    <input
                      aria-label={`${t("اسم المحطة")} ${i + 1}`}
                      value={st.name}
                      {...FIELDS.importPoints.points.name}
                      onChange={(e) => updateStation(st.id, { name: e.target.value })}
                      className={`${inputClass} num`}
                    />
                  </Field>
                </div>
                <button
                  type="button"
                  aria-label={`${t("حذف المحطة")} ${st.name || i + 1}`}
                  disabled={stations.length <= 3}
                  onClick={() => {
                    setStations((prev) => prev.filter((x) => x.id !== st.id));
                    touch();
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 disabled:opacity-30"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
              {angleMode === "dms" ? (
                <div className="grid grid-cols-3 gap-2">
                  <NumInput label="D °" value={st.d} onChange={(v) => updateStation(st.id, { d: v })} />
                  <NumInput label="M ′" value={st.m} onChange={(v) => updateStation(st.id, { m: v })} />
                  <NumInput label="S ″" value={st.s} onChange={(v) => updateStation(st.id, { s: v })} />
                </div>
              ) : (
                <NumInput
                  label={t("الزاوية الداخلية المرصودة (°)")}
                  value={st.decimal}
                  onChange={(v) => updateStation(st.id, { decimal: v })}
                />
              )}
              <div className="mt-2">
                <NumInput
                  label={i === stations.length - 1
                    ? t("المسافة إلى المحطة الأولى — ضلع الإغلاق (m)")
                    : t("المسافة إلى المحطة التالية (m)")}
                  value={st.distance}
                  onChange={(v) => updateStation(st.id, { distance: v })}
                />
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          disabled={stations.length >= 50}
          onClick={() => {
            setStations((prev) => [...prev, blankStation(nextId, `P${prev.length + 1}`)]);
            setNextId(nextId + 1);
            touch();
          }}
          className="mt-3 flex items-center gap-1 rounded-full px-4 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-95 disabled:opacity-40"
        >
          <Plus size={18} aria-hidden /> {t("إضافة محطة")}
        </button>
        {hasInput && errors.length > 0 && (
          <div className="mt-3 space-y-2">
            {errors.slice(0, 6).map((e) => <ErrorText key={e}>{t(e)}</ErrorText>)}
          </div>
        )}
      </Card>

      {result && (
        <>
          <Card>
            <h2 className="mb-1 font-bold text-[var(--text)]">{t("ملخص الإغلاق")}</h2>
            <ResultRow
              label={t("مجموع الزوايا المرصودة")}
              value={`${formatDMS(result.observedAngleSumDeg)} (${fmt(result.observedAngleSumDeg, 6)}°)`}
            />
            <ResultRow
              label={t("المجموع النظري (n−2)×180°")}
              value={`${fmt(result.theoreticalAngleSumDeg, 3)}°`}
            />
            <ResultRow
              label={t("خطأ الإغلاق الزاوي")}
              value={`${fmt(result.angularMisclosureDeg, 6)}° = ${fmt(result.angularMisclosureArcsec, 2)}″`}
              strong
            />
            <ResultRow
              label={t("تصحيح كل زاوية")}
              value={`${fmt(result.correctionPerAngleArcsec, 2)}″`}
            />
            <ResultRow label={t("مجموع المسافات (المحيط) (m)")} value={fmt(result.totalDistance, dec)} />
            <ResultRow label="ΣΔN (m)" value={fmt(result.sumDN, dec)} />
            <ResultRow label="ΣΔE (m)" value={fmt(result.sumDE, dec)} />
            <ResultRow
              label={t("خطأ الإغلاق الخطي (m)")}
              value={fmt(result.linearMisclosure, dec)}
              strong
            />
            <ResultRow
              label={t("الدقة النسبية")}
              value={`${precisionText} · ${t(qualityLabel(result.precisionDenominator))}`}
              strong
            />
            <p className="mt-2 text-xs text-[var(--dim)]">
              {t("حكم الجودة إرشادي فقط: 1:10000 فأكثر ممتازة، 1:5000 جيدة، 1:2000 مقبولة، ودونها ضعيفة. المرجع الحقيقي هو دفتر الشروط أو طبيعة العمل.")}
            </p>
          </Card>

          <Card>
            <h2 className="mb-2 font-bold text-[var(--text)]">{t("رسم المضلع المعدّل")}</h2>
            <TraversePlot result={result} />
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)]">
              <span className="flex items-center gap-1">
                <span className="inline-block h-1 w-6 rounded bg-[#0E7A4F]" /> {t("المضلع المعدّل")}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-0 w-6 border-t-2 border-dashed border-slate-400" /> {t("قبل التسوية")}
              </span>
              {result.linearMisclosure > 1e-9 && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-1 w-6 rounded bg-[#DC2626]" /> {t("متجه خطأ الإغلاق")}
                </span>
              )}
            </div>
          </Card>

          <Card className="p-0">
            <h2 className="px-4 pb-1 pt-4 font-bold text-[var(--text)]">{t("جدول التسوية الكامل")}</h2>
            <p className="px-4 pb-2 text-xs text-[var(--dim)]">{t("مرّر الجدول أفقياً؛ عمود المحطة ثابت.")}</p>
            <div dir="ltr" className="overflow-x-auto pb-2">
              <table className="min-w-[1180px] border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--navy)] text-[var(--on-navy)]">
                    {tableHeaders.map((h, i) => (
                      <th
                        key={h}
                        className={`whitespace-nowrap px-2 py-2 text-left font-bold ${
                          i === 0 ? "sticky left-0 z-10 bg-[var(--navy)]" : ""
                        }`}
                      >
                        {t(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row, i) => (
                    <tr key={i} className={i % 2 ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)]"}>
                      {row.map((cell, j) => (
                        <td
                          key={j}
                          className={`num whitespace-nowrap px-2 py-2 ${
                            j === 0
                              ? `sticky left-0 z-10 font-bold ${i % 2 ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)]"}`
                              : ""
                          } ${j >= 11 ? "font-semibold" : ""}`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-[#FFF6D6] font-bold text-[#10231A]">
                    {tableTotals.map((cell, j) => (
                      <td
                        key={j}
                        className={`num whitespace-nowrap px-2 py-2 ${
                          j === 0 ? "sticky left-0 z-10 bg-[#FFF6D6]" : ""
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 font-bold text-[var(--text)]">{t("تصدير واستيراد النقاط المعدّلة")}</h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={exportCsv}
                className="flex items-center justify-center gap-2 rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-[var(--on-navy)] active:scale-[0.98]"
              >
                <Download size={19} aria-hidden />
                CSV
              </button>
              <button
                type="button"
                aria-label={t("تنزيل جدول التسوية Excel")}
                onClick={() => {
                  if (!result) return;
                  downloadXlsx("topox-traverse-adjustment.xlsx", [{
                    name: t("جدول التسوية"),
                    rtl: false,
                    colWidths: [14, 18, 18, 18, 16, 16, 16, 14, 14, 16, 16, 18, 18],
                    rows: [
                      ["Station", "Observed angle (deg)", "Corrected angle (deg)",
                        "Bearing (deg)", "Distance (m)", "dN (m)", "dE (m)",
                        "Corr N (m)", "Corr E (m)", "Adj dN (m)", "Adj dE (m)",
                        "N (m)", "E (m)"],
                      ...result.rows.map((r) => [
                        r.name, r.observedAngleDeg, r.correctedAngleDeg,
                        r.bearingDeg, r.distanceToNext, r.dN, r.dE,
                        r.corrN, r.corrE, r.adjustedDN, r.adjustedDE, r.n, r.e,
                      ]),
                      [{ value: "TOTAL", bold: true },
                        result.observedAngleSumDeg, result.correctedAngleSumDeg,
                        "", result.totalDistance, result.sumDN, result.sumDE,
                        result.sumCorrN, result.sumCorrE,
                        result.sumAdjustedDN, result.sumAdjustedDE, "", ""],
                      [],
                      [t("خطأ الإغلاق الزاوي (″)"), result.angularMisclosureArcsec],
                      [t("تصحيح كل زاوية (″)"), result.correctionPerAngleArcsec],
                      [t("خطأ الإغلاق الخطي (m)"), result.linearMisclosure],
                      [t("الدقة النسبية"),
                        Number.isFinite(result.precisionDenominator)
                          ? `1:${Math.round(result.precisionDenominator)}`
                          : t("إغلاق تام")],
                    ],
                  }]);
                }}
                className="flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 font-bold text-[var(--on-accent)] active:scale-[0.98]"
              >
                <FileSpreadsheet size={19} aria-hidden />
                Excel
              </button>
            </div>
            <div className="mt-4 space-y-2">
              <Field label={t("استيراد الإحداثيات المعدّلة إلى مشروع")}>
                <select
                  aria-label={t("اختيار مشروع لاستيراد النقاط المعدّلة")}
                  value={projectId}
                  onChange={(e) => { setProjectId(e.target.value); setProjectMsg(""); }}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-[var(--text)]"
                >
                  <option value="">{t("مشروع جديد…")}</option>
                  {state.projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>
              {!projectId && (
                <Field label={t("اسم المشروع الجديد")}>
                  <input
                    aria-label={t("اسم المشروع الجديد للنقاط المعدّلة")}
                    value={newProjectName}
                    {...FIELDS.importPoints.newProjectName}
                    placeholder={t("مضلع معدّل")}
                    onChange={(e) => { setNewProjectName(e.target.value); setProjectMsg(""); }}
                    className={inputClass}
                  />
                </Field>
              )}
              <button
                type="button"
                disabled={importToProject.isPending || (!projectId && !newProjectName.trim())}
                onClick={() => importToProject.mutate()}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold ring-1 ring-[var(--navy)] active:scale-[0.98] disabled:opacity-40"
              >
                <FolderInput size={19} aria-hidden />
                {t("استيراد النقاط إلى المشروع")}
              </button>
              {projectMsg && (
                <p role="status" className="rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold ring-1 ring-[var(--border)]">
                  {projectMsg}
                </p>
              )}
            </div>
          </Card>
        </>
      )}

      {bar(result !== null, () => ({
        type: "traverse-polygon",
        title: `${t("تسوية مضلع")} — ${result?.stationCount ?? 0} ${t("محطات")} — ${t("دقة")} ${precisionText}`,
        inputs: {
          [t("عدد المحطات")]: result?.stationCount ?? 0,
          [t("اتجاه سير المضلع")]: t(side === "left" ? "الزوايا يسار المسار (صيغة الملف)" : "الزوايا يمين المسار"),
          [t("الانحراف الابتدائي")]: formatDMS(norm360(bearing)),
          [t("بداية E (m)")]: se,
          [t("بداية N (m)")]: sn,
          ...Object.fromEntries((result?.rows ?? []).flatMap((r) => [
            [`${r.name} — ${t("الزاوية المرصودة")}`, formatDMS(r.observedAngleDeg)],
            [`${r.name} — ${t("المسافة (m)")}`, Number(r.distanceToNext.toFixed(dec))],
          ])),
        },
        results: result ? {
          [t("خطأ الإغلاق الزاوي (″)")]: Number(result.angularMisclosureArcsec.toFixed(2)),
          [t("تصحيح كل زاوية (″)")]: Number(result.correctionPerAngleArcsec.toFixed(2)),
          [t("مجموع المسافات (m)")]: Number(result.totalDistance.toFixed(dec)),
          "ΣΔN (m)": Number(result.sumDN.toFixed(dec)),
          "ΣΔE (m)": Number(result.sumDE.toFixed(dec)),
          [t("خطأ الإغلاق الخطي (m)")]: Number(result.linearMisclosure.toFixed(dec)),
          [t("الدقة النسبية")]: `${precisionText} · ${t(qualityLabel(result.precisionDenominator))}`,
          ...Object.fromEntries(result.rows.flatMap((r) => [
            [`${r.name} E (m)`, Number(r.e.toFixed(dec))],
            [`${r.name} N (m)`, Number(r.n.toFixed(dec))],
          ])),
          __traverseTable: JSON.stringify({
            headers: tableHeaders,
            rows: tableRows,
            totals: tableTotals,
          }),
        } : {},
      }))}
    </div>
  );
}

function TraversePlot({ result }: { result: PolygonTraverseResult }) {
  const { t } = useT();
  const W = 360;
  const H = 300;
  const PAD = 34;
  const adjusted = result.rows.map((r) => ({ e: r.e, n: r.n, name: r.name }));
  const raw = [
    ...result.rows.map((r) => ({ e: r.rawE, n: r.rawN })),
    result.rawClosing,
  ];
  const all = [...adjusted, ...raw];
  const minE = Math.min(...all.map((p) => p.e));
  const maxE = Math.max(...all.map((p) => p.e));
  const minN = Math.min(...all.map((p) => p.n));
  const maxN = Math.max(...all.map((p) => p.n));
  const spanE = Math.max(maxE - minE, 1e-6);
  const spanN = Math.max(maxN - minN, 1e-6);
  const scale = Math.min((W - PAD * 2) / spanE, (H - PAD * 2) / spanN);
  const ox = (W - spanE * scale) / 2;
  const oy = (H - spanN * scale) / 2;
  const X = (e: number) => ox + (e - minE) * scale;
  const Y = (n: number) => H - oy - (n - minN) * scale;
  const adjPts = adjusted.map((p) => `${X(p.e)},${Y(p.n)}`).join(" ");
  const rawPts = raw.map((p) => `${X(p.e)},${Y(p.n)}`).join(" ");
  const start = adjusted[0] ?? { e: minE, n: minN, name: "" };
  const showMisclosure = result.linearMisclosure > 1e-9;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={t("رسم المضلع المعدّل مع أسماء المحطات وسهم الشمال")}
      className="w-full rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]"
    >
      <polygon points={adjPts} fill="#F5C400" fillOpacity="0.16" stroke="none" />
      <polyline
        points={rawPts}
        fill="none"
        stroke="#94A3B8"
        strokeWidth="1.6"
        strokeDasharray="5 4"
        strokeLinejoin="round"
      />
      <polygon
        points={adjPts}
        fill="none"
        stroke="#0E7A4F"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      {showMisclosure && (
        <g>
          <line
            x1={X(start.e)} y1={Y(start.n)}
            x2={X(result.rawClosing.e)} y2={Y(result.rawClosing.n)}
            stroke="#DC2626" strokeWidth="2.4"
          />
          <circle
            cx={X(result.rawClosing.e)} cy={Y(result.rawClosing.n)} r="4.5"
            fill="#DC2626" stroke="#fff" strokeWidth="1.6"
          />
        </g>
      )}
      {adjusted.map((p, i) => (
        <g key={`${p.name}-${i}`}>
          <circle cx={X(p.e)} cy={Y(p.n)} r="5" fill="#F5C400" stroke="#0B5D3B" strokeWidth="2" />
          <text
            x={X(p.e) + (i % 2 ? -8 : 8)}
            y={Y(p.n) - 8}
            textAnchor={i % 2 ? "end" : "start"}
            fontSize="11"
            fontWeight="700"
            fill="var(--text)"
          >
            {p.name}
          </text>
        </g>
      ))}
      <g transform={`translate(${W - 26},16)`}>
        <polygon points="0,-11 5,4 0,0 -5,4" fill="#0B5D3B" />
        <text x="0" y="17" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--text)">
          N
        </text>
      </g>
    </svg>
  );
}
