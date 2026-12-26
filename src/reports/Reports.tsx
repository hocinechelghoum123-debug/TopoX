// التقارير — saved calculation reports: search, tool filter, examples
// toggle, grid/list, long-press multi-select with bulk print/delete, and
// a clean A4 report sheet for PDF/print export.

import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check, Download, Eye, EyeOff, FileSpreadsheet, FileText, LayoutGrid,
  List, Lock, Printer, Square, CheckSquare, Trash2, X,
} from "lucide-react";
import { api } from "../api";
import { useT, type Lang } from "../i18n";
import {
  CALC_LABELS, REPORT_SOURCE_LABELS, downloadText, fmt, formatDate, formatDateTime,
  localizeDigits, mergePrefs, num, proFeaturesLocked, reportTool,
  type Calculation, type State,
} from "../lib";
import {
  AddButton, DeleteButton, EmptyState, ErrorText, ExampleBadge, GhostButton,
  PrimaryButton, ScreenHeader, SearchBox,
} from "../ui";
import { usePrefs } from "../prefs";
import { TopoxLogo, TAGLINE_KEY } from "../brand/Logo";
import { downloadReportsPdf, type PdfReport } from "../export/pdf";
import { downloadXlsx, type XlsxCell } from "../export/xlsx";
import { SurveyGlyph, type SurveyGlyphKind } from "../HomeArt";
import { printProfile } from "../field/FieldPanels";
import { L, useTri } from "../field/tri";

const TYPE_GLYPHS: Record<string, SurveyGlyphKind> = {
  "level-hi": "level",
  "point-from": "point",
  "distance-bearing": "bearing",
  area: "area",
  "setup-check": "setup",
  slope: "slope",
  "area-report": "area",
  "survey-report": "survey",
  "quantities-report": "quantities",
  benchmarks: "benchmark",
  "site-notes": "notebook",
  "equipment-receipt": "equipment",
  traverse: "traverse",
  "traverse-polygon": "traverse",
  angle: "angle",
  "intersect-bb": "intersect",
  "intersect-dd": "intersect",
  "free-station": "station",
  stakeout: "stakeout",
  curve: "curve",
  earthwork: "earthwork",
  utm: "utm",
  "dxf-measure": "bearing",
};

const METHOD_NOTES: Record<string, string> = {
  "level-hi": "الطريقة: ارتفاع الجهاز HI = منسوب النقطة المرجعية + قراءة الخلفية، ومنسوب كل نقطة = HI − قراءتها الأمامية.",
  "distance-bearing": "الطريقة: المسافة من فيثاغورس على فرقي الإحداثيات، والاتجاه (gisement) مقاس باتجاه عقارب الساعة من الشمال.",
  "point-from": "الطريقة: ΔE = المسافة × sin(الاتجاه)، وΔN = المسافة × cos(الاتجاه)، وتُضافان إلى إحداثيات النقطة المعلومة.",
  area: "الطريقة: الشريطية (Shoelace) على إحداثيات الأركان مرتبة حول القطعة، والمحيط مجموع أطوال الأضلاع.",
  "area-report": "الطريقة: الشريطية (Shoelace) على إحداثيات الأركان مرتبة حول القطعة، والمحيط مجموع أطوال الأضلاع.",
  slope: "الطريقة: الميل % = فرق المنسوب ÷ المسافة الأفقية × 100.",
  "setup-check": "الطريقة: مقارنة المسافة والاتجاه والمنسوب المقاسة إلى نقطة التوجيه الخلفي مع قيمها المعلومة؛ الفروق الصغيرة تعني تمركزاً صالحاً.",
  "survey-report": "الطريقة: رفع ميداني من نقاط ارتكاز معلومة، مع إغلاق وتحقق قبل تسليم المخطط والملفات.",
  "quantities-report": "الطريقة: كل بند = الكمية × سعر الوحدة بالدينار، والمجموع جمع مبالغ البنود.",
  benchmarks: "نقاط تحكم مثبتة في الموقع تُستعمل مرجعاً للرفع والتوقيع؛ تحقق من ثباتها قبل كل عمل.",
  "site-notes": "ملاحظات ميدانية مسجلة يوم العمل: الحاضرون، حالة الحدود، والمهام التالية.",
  "equipment-receipt": "وصل تسليم يثبت الأجهزة المسلّمة وحالتها وموعد معايرتها عند التسليم.",
  traverse: "الطريقة: تعديل Bowditch (قاعدة البوصلة) بتوزيع خطأ الإغلاق بنسبة أطوال الأضلاع.",
  "dxf-measure": "الطريقة: قياس مباشر على عناصر المخطط مع الالتقاط على النقاط والخطوط (END/MID/CEN/INT)، والإحداثيات كما في الملف.",
  "traverse-polygon": "الطريقة: تصحيح الزوايا الداخلية بالتساوي بمقدار −خطأ الإغلاق الزاوي ÷ عدد المحطات، انتشار الانحرافات، ثم تعديل Bowditch بتوزيع خطأ الإغلاق الخطي بنسبة أطوال الأضلاع.",
};

interface TraverseTableData {
  headers: string[];
  rows: string[][];
  totals: string[];
}

function traverseTable(calc: Calculation): TraverseTableData | null {
  const raw = calc.results.__traverseTable;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as TraverseTableData;
    if (!Array.isArray(parsed.headers) || !Array.isArray(parsed.rows)) return null;
    return {
      headers: parsed.headers.map(String),
      rows: parsed.rows.map((r) => (Array.isArray(r) ? r.map(String) : [])),
      totals: Array.isArray(parsed.totals) ? parsed.totals.map(String) : [],
    };
  } catch {
    return null;
  }
}

export function valueText(v: unknown): string {
  if (typeof v === "number") return fmt(v, Number.isInteger(v) ? 0 : 3);
  return localizeDigits(String(v ?? "—"));
}

function ReportIcon({ type }: { type: string }) {
  return (
    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl">
      <SurveyGlyph kind={TYPE_GLYPHS[type] ?? "report"} />
    </span>
  );
}

function PdfChip() {
  return (
    <span className="num shrink-0 rounded-md bg-teal-50 px-2 py-1 text-xs font-bold text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-800">
      PDF
    </span>
  );
}

/** Clean A4-style sheet; prints on white whatever the app theme is. */
export function ReportSheet({
  calc, projectName, clientName, companyName, logoUrl, monochrome,
}: {
  calc: Calculation; projectName?: string; clientName?: string;
  companyName?: string; logoUrl?: string | null; monochrome?: boolean;
}) {
  const { t, lang } = useT();
  const method = METHOD_NOTES[calc.type];
  const travTable = traverseTable(calc);
  const resultEntries = Object.entries(calc.results)
    .filter(([k]) => k !== "__traverseTable");
  const rows = (entries: [string, unknown][], strong: boolean) => (
    <table className="w-full border-collapse text-[15px]">
      <tbody>
        {entries.map(([k, v]) => (
          <tr key={k} className="border-b border-slate-200 last:border-0">
            <td className="py-2 pe-3 align-top text-slate-500">{t(k)}</td>
            <td className={`num py-2 text-end align-top ${strong ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>
              {t(valueText(v))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <article className={`print-sheet mx-auto w-full max-w-[820px] rounded-[var(--radius)] bg-white p-5 text-slate-900 shadow-sm ring-1 ring-[var(--border)] sm:p-8 ${monochrome ? "grayscale" : ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b-4 border-[#F5C400] pb-4">
        <div className="flex items-center gap-3">
          {logoUrl ? (
            <img src={logoUrl} alt={companyName?.trim() || "TOPOX"}
              className="h-[46px] w-[46px] rounded-xl object-contain ring-1 ring-slate-200" />
          ) : (
            <TopoxLogo size={46} label="TOPOX" />
          )}
          <div>
            {companyName?.trim() ? (
              <p className="text-xl font-bold leading-snug text-[#0B5D3B]">{companyName.trim()}</p>
            ) : (
              <p dir="ltr" className="text-xl font-bold tracking-[0.14em] text-[#0B5D3B]">
                TOP<span className="text-[#D9A800]">O</span>X
                {lang === "ar" && <span dir="rtl" className="ms-2 text-sm font-bold tracking-normal text-slate-500">· مسّاحي</span>}
              </p>
            )}
            <p className="text-sm text-slate-500">{t(TAGLINE_KEY)}</p>
          </div>
        </div>
        <div className="text-end text-sm text-slate-500">
          <p className="font-bold text-slate-800">{t(CALC_LABELS[calc.type] ?? calc.type)}</p>
          <p>{formatDateTime(lang, calc.createdAt)}</p>
          <p className="num">#{calc.id}</p>
        </div>
      </header>
      <h2 className="mt-4 flex flex-wrap items-center gap-2 text-[22px] font-bold leading-snug text-[#0B5D3B]">
        {t(calc.title)}
        {calc.isExample && <ExampleBadge />}
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        {t(REPORT_SOURCE_LABELS[reportTool(calc.type)] ?? "حقيبة المساح")} · {formatDateTime(lang, calc.createdAt)}
      </p>
      {(projectName || clientName) && (
        <p className="mt-1 text-sm font-semibold text-slate-700">
          {projectName && <>{t("المشروع:")} {projectName}</>}
          {projectName && clientName && " • "}
          {clientName && <>{t("العميل:")} {clientName}</>}
        </p>
      )}
      {Object.keys(calc.inputs).length > 0 && (
        <>
          <h3 className="mb-1 mt-5 font-bold text-[#0B5D3B]">{t("المدخلات")}</h3>
          {rows(Object.entries(calc.inputs), false)}
        </>
      )}
      {resultEntries.length > 0 && (
        <>
          <h3 className="mb-1 mt-5 font-bold text-[#0B5D3B]">{t("النتائج")}</h3>
          {rows(resultEntries, true)}
        </>
      )}
      {travTable && (
        <>
          <h3 className="mb-1 mt-5 font-bold text-[#0B5D3B]">{t("جدول التسوية الكامل")}</h3>
          <div dir="ltr" className="overflow-x-auto">
            <table className="w-full border-collapse text-[10px] leading-tight print:text-[7.5px]">
              <thead>
                <tr className="bg-[#0B5D3B] text-white">
                  {travTable.headers.map((h) => (
                    <th key={h} className="whitespace-nowrap border border-[#0B5D3B] px-1 py-1 text-left font-bold">
                      {t(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {travTable.rows.map((row, i) => (
                  <tr key={i} className={i % 2 ? "bg-slate-50" : "bg-white"}>
                    {row.map((cell, j) => (
                      <td key={j} className={`num whitespace-nowrap border border-slate-200 px-1 py-1 ${j === 0 ? "font-bold" : ""}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
                {travTable.totals.length > 0 && (
                  <tr className="bg-[#FFF6D6] font-bold">
                    {travTable.totals.map((cell, j) => (
                      <td key={j} className="num whitespace-nowrap border border-slate-200 px-1 py-1">
                        {j === 0 ? t(cell) : cell}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      {method && (
        <p className="mt-5 rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-600 ring-1 ring-slate-200">
          {t(method)}
        </p>
      )}
      <div className="mt-8">
        <p className="text-sm text-slate-500">{t("التوقيع")}</p>
        <div className="mt-8 w-52 border-t border-slate-400" />
      </div>
      <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-400">
        <span>{companyName?.trim() || t("TOPOX — تقرير مولّد من التطبيق")}</span>
        <span className="num">TOPOX · v2.0</span>
      </footer>
    </article>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Standalone printable HTML (opens in a browser → print / save as PDF). */
export function downloadReportsHtml(
  calcs: Calculation[], t: (s: string) => string, lang: Lang,
): void {
  const sheets = calcs.map((calc) => {
    const table = (entries: [string, unknown][]) => entries.map(([k, v]) =>
      `<tr><td>${escapeHtml(t(k))}</td><td class="v">${escapeHtml(t(valueText(v)))}</td></tr>`).join("");
    const method = METHOD_NOTES[calc.type];
    const travTable = traverseTable(calc);
    const resultEntries = Object.entries(calc.results)
      .filter(([k]) => k !== "__traverseTable");
    const travHtml = travTable ? `<h2>${escapeHtml(t("جدول التسوية الكامل"))}</h2>
      <div class="wide"><table class="trav"><thead><tr>${travTable.headers.map((h) => `<th>${escapeHtml(t(h))}</th>`).join("")}</tr></thead>
      <tbody>${travTable.rows.map((row) => `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}
      ${travTable.totals.length ? `<tr class="tot">${travTable.totals.map((c, j) => `<td>${escapeHtml(j === 0 ? t(c) : c)}</td>`).join("")}</tr>` : ""}
      </tbody></table></div>` : "";
    return `<section class="sheet">
      <header><div><strong>TOPOX</strong><br><small>${escapeHtml(t(TAGLINE_KEY))}</small></div>
      <div class="end"><strong>${escapeHtml(t(CALC_LABELS[calc.type] ?? calc.type))}</strong><br>${escapeHtml(formatDateTime(lang, calc.createdAt))}<br>#${calc.id}</div></header>
      <h1>${escapeHtml(t(calc.title))}${calc.isExample ? ` <span class="badge">${escapeHtml(t("مثال تدريبي"))}</span>` : ""}</h1>
      <h2>${escapeHtml(t("المدخلات"))}</h2><table>${table(Object.entries(calc.inputs))}</table>
      <h2>${escapeHtml(t("النتائج"))}</h2><table>${table(resultEntries)}</table>${travHtml}
      ${method ? `<p class="method">${escapeHtml(t(method))}</p>` : ""}
      <footer>${escapeHtml(t("TOPOX — تقرير مولّد من التطبيق"))} · TOPOX v2.0</footer>
    </section>`;
  }).join("\n");
  const html = `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8">
<title>${escapeHtml(t("التقارير"))} — TOPOX</title>
<style>
body{font-family:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;background:#edf4ee;color:#10231a;margin:0;padding:16px}
.sheet{background:#fff;max-width:820px;margin:0 auto 16px;padding:28px;border-radius:12px}
header{display:flex;justify-content:space-between;border-bottom:4px solid #F5C400;padding-bottom:12px}
header strong{color:#0B5D3B;font-size:20px}.end{text-align:end;color:#4d6357}
h1{color:#0B5D3B;font-size:22px}h2{color:#0B5D3B;font-size:17px;margin:20px 0 4px}
table{width:100%;border-collapse:collapse}td{padding:8px 4px;border-bottom:1px solid #cfe0d4;color:#3d5546}
td.v{text-align:end;font-weight:700;color:#10231a;direction:ltr;unicode-bidi:isolate}
.badge{background:#FFF6D6;color:#7C6200;border-radius:999px;padding:2px 10px;font-size:12px}
.wide{overflow-x:auto}table.trav{font-size:10px}table.trav th{background:#0B5D3B;color:#fff;text-align:left;padding:4px;white-space:nowrap}table.trav td{padding:4px;white-space:nowrap;direction:ltr;text-align:left}table.trav tr.tot td{background:#FFF6D6;font-weight:700}
.method{background:#f3f8f3;border:1px solid #cfe0d4;border-radius:10px;padding:12px;color:#3d5546}
footer{margin-top:24px;border-top:1px solid #cfe0d4;padding-top:10px;color:#7d9687;font-size:12px}
@page{size:A4;margin:14mm}@media print{body{background:#fff;padding:0}.sheet{box-shadow:none;page-break-inside:avoid}}
</style></head><body>${sheets}</body></html>`;
  downloadText(
    calcs.length === 1 ? `report-${calcs[0]?.id}.html` : `reports-${calcs.length}.html`,
    html, "text/html;charset=utf-8",
  );
}


/** Project + client names for a report (when linked). */
export function reportContext(state: State, calc: Calculation) {
  const project = calc.projectId
    ? state.projects.find((p) => p.id === calc.projectId)
    : undefined;
  const client = project?.clientId
    ? state.clients.find((c) => c.id === project.clientId)
    : undefined;
  return {
    projectName: project?.name,
    clientName: client?.name ?? (project?.client || undefined),
  };
}

/** Build the branded A4 PDF model for one report. */
export function pdfReportOf(
  state: State, calc: Calculation, t: (s: string) => string, lang: Lang,
): PdfReport {
  const { projectName, clientName } = reportContext(state, calc);
  const travTable = traverseTable(calc);
  const method = METHOD_NOTES[calc.type];
  const meta: [string, string][] = [
    [t("نوع التقرير"), t(CALC_LABELS[calc.type] ?? calc.type)],
    [t("التاريخ"), formatDateTime(lang, calc.createdAt)],
    [t("رقم التقرير"), `#${calc.id}`],
  ];
  if (projectName) meta.push([t("المشروع"), projectName]);
  if (clientName) meta.push([t("العميل"), clientName]);
  if (calc.isExample) meta.push([t("الحالة"), t("مثال تدريبي")]);
  const sections: PdfReport["sections"] = [];
  const inputs = Object.entries(calc.inputs);
  if (inputs.length > 0) {
    sections.push({
      heading: t("المدخلات"),
      rows: inputs.map(([k, v]) => [t(k), t(valueText(v))] as [string, string]),
    });
  }
  const results = Object.entries(calc.results).filter(([k]) => k !== "__traverseTable");
  if (results.length > 0) {
    sections.push({
      heading: t("النتائج"),
      rows: results.map(([k, v]) => [t(k), t(valueText(v))] as [string, string]),
    });
  }
  if (travTable) {
    sections.push({
      heading: t("جدول التسوية الكامل"),
      table: {
        headers: travTable.headers.map((h) => t(h)),
        rows: travTable.rows,
        totals: travTable.totals.map((c, j) => (j === 0 ? t(c) : c)),
      },
    });
  }
  if (method) sections.push({ note: t(method) });
  return {
    title: t(calc.title),
    subtitle: t(TAGLINE_KEY),
    meta,
    sections,
    signatureLabel: t("التوقيع"),
    footerText: state.settings.companyName?.trim()
      || t("TOPOX — تقرير مولّد من التطبيق"),
    rtl: lang === "ar",
    print: printProfile(state),
  };
}

/** Excel export: one sheet per report + a traverse table sheet when present. */
export function downloadReportsXlsx(
  state: State, calcs: Calculation[], t: (s: string) => string, lang: Lang,
): void {
  const cell = (v: unknown): XlsxCell =>
    typeof v === "number" ? v : t(valueText(v));
  const sheets = calcs.flatMap((calc) => {
    const { projectName, clientName } = reportContext(state, calc);
    const rows: XlsxCell[][] = [
      [{ value: "TOPOX", bold: true }, t(calc.title)],
      [t("نوع التقرير"), t(CALC_LABELS[calc.type] ?? calc.type)],
      [t("التاريخ"), formatDateTime(lang, calc.createdAt)],
      [t("رقم التقرير"), calc.id],
    ];
    if (projectName) rows.push([t("المشروع"), projectName]);
    if (clientName) rows.push([t("العميل"), clientName]);
    rows.push([]);
    rows.push([{ value: t("المدخلات"), bold: true }, { value: t("القيمة"), bold: true }]);
    for (const [k, v] of Object.entries(calc.inputs)) rows.push([t(k), cell(v)]);
    rows.push([]);
    rows.push([{ value: t("النتائج"), bold: true }, { value: t("القيمة"), bold: true }]);
    for (const [k, v] of Object.entries(calc.results)) {
      if (k === "__traverseTable") continue;
      rows.push([t(k), cell(v)]);
    }
    const out = [{
      name: `${calc.id}-${t(CALC_LABELS[calc.type] ?? calc.type)}`,
      rtl: lang === "ar",
      headerRow: -1,
      colWidths: [44, 34],
      rows,
    }];
    const travTable = traverseTable(calc);
    if (travTable) {
      const numCell = (v: string): XlsxCell => {
        const n = Number(v.replace(/,/g, ""));
        return v.trim() !== "" && Number.isFinite(n) && /^[\d.,+-]+$/.test(v.trim()) ? n : v;
      };
      out.push({
        name: `${calc.id}-${t("جدول التسوية")}`,
        rtl: false,
        headerRow: 0,
        colWidths: travTable.headers.map((_, i) => (i === 0 ? 14 : 16)),
        rows: [
          travTable.headers.map((h) => t(h)),
          ...travTable.rows.map((r) => r.map(numCell)),
          ...(travTable.totals.length
            ? [travTable.totals.map((c, j) => (j === 0 ? { value: t(c), bold: true } : numCell(c)))]
            : []),
        ],
      });
    }
    return out;
  });
  downloadXlsx(
    calcs.length === 1 ? `topox-report-${calcs[0]?.id}.xlsx` : `topox-reports-${calcs.length}.xlsx`,
    sheets,
  );
}

export function ReportsScreen({
  state, onBack, onOpen, onNewCalc,
}: {
  state: State;
  onBack: () => void;
  onOpen: (id: number) => void;
  onNewCalc: () => void;
}) {
  const { t, lang } = useT();
  const queryClient = useQueryClient();
  const { prefs, update } = usePrefs(state);
  const [query, setQuery] = useState("");
  const [tool, setTool] = useState("all");
  const [examplesOnly, setExamplesOnly] = useState(false);
  const [view, setView] = useState<"list" | "grid">("list");
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [bulkPrint, setBulkPrint] = useState(false);
  const [error, setError] = useState("");
  const pressTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["state"] });
  const bulkDelete = useMutation({
    mutationFn: (ids: number[]) => api.deleteCalculations({ ids }),
    onSuccess: () => {
      invalidate();
      setSelected(new Set());
      setSelectMode(false);
      setConfirmDelete(false);
    },
    onError: () => setError(t("تعذّر الحذف، حاول مرة أخرى.")),
  });

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.calculations.filter((c) => {
      if (examplesOnly && !c.isExample) return false;
      if (!examplesOnly && prefs.hideExamples && c.isExample) return false;
      if (tool !== "all" && reportTool(c.type) !== tool) return false;
      if (!q) return true;
      const hay = [
        c.title, t(c.title), CALC_LABELS[c.type] ?? c.type,
        t(CALC_LABELS[c.type] ?? c.type), String(c.id),
        REPORT_SOURCE_LABELS[reportTool(c.type)] ?? "",
      ].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [state.calculations, query, tool, examplesOnly, prefs.hideExamples, t]);

  const selectedCalcs = state.calculations.filter((c) => selected.has(c.id));

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
    setConfirmDelete(false);
  };
  const startPress = (id: number) => {
    if (selectMode) return;
    pressTimer.current = window.setTimeout(() => {
      suppressClick.current = true;
      setSelectMode(true);
      setSelected(new Set([id]));
      if (navigator.vibrate) navigator.vibrate(30);
    }, 550);
  };
  const cancelPress = () => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  if (bulkPrint && selectedCalcs.length > 0) {
    return (
      <div className="pt-2">
        <ScreenHeader
          title={`${t("طباعة التقارير")} · ${num(selectedCalcs.length)}`}
          subtitle={t("معاينة A4 نظيفة — اطبعها أو احفظها PDF من متصفحك")}
          onBack={() => setBulkPrint(false)}
        />
        <div className="space-y-4">
          <div className="no-print grid grid-cols-2 gap-2">
            <PrimaryButton
              onClick={() => void downloadReportsPdf(
                `topox-reports-${selectedCalcs.length}.pdf`,
                selectedCalcs.map((c) => pdfReportOf(state, c, t, lang)),
              )}
            >
              <Download size={20} aria-hidden /> {t("تنزيل PDF")}
            </PrimaryButton>
            <GhostButton onClick={() => downloadReportsXlsx(state, selectedCalcs, t, lang)}>
              <FileSpreadsheet size={20} aria-hidden /> {t("تنزيل Excel")}
            </GhostButton>
            <GhostButton onClick={() => window.print()}>
              <Printer size={20} aria-hidden /> {t("طباعة")}
            </GhostButton>
            <GhostButton onClick={() => downloadReportsHtml(selectedCalcs, t, lang)}>
              <Download size={20} aria-hidden /> {t("تنزيل HTML للطباعة")}
            </GhostButton>
          </div>
          {selectedCalcs.map((c) => (
            <ReportSheet key={c.id} calc={c} {...reportContext(state, c)}
              companyName={state.settings.companyName}
              logoUrl={state.settings.companyLogoUrl}
              monochrome={prefs.printMonochrome} />
          ))}
        </div>
      </div>
    );
  }

  const row = (c: Calculation) => {
    const isSel = selected.has(c.id);
    const inner = (
      <>
        <ReportIcon type={c.type} />
        <span className="min-w-0 flex-1 leading-snug">
          <span className="flex flex-wrap items-center gap-2">
            {c.isExample && (
              <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold leading-tight text-[var(--on-accent)]">
                {t("مثال")}
              </span>
            )}
            <span className="text-[15px] font-bold leading-snug">{t(c.title)}</span>
          </span>
          <span className="mt-0.5 block text-[13px] leading-snug text-[var(--dim)]">
            {t(REPORT_SOURCE_LABELS[reportTool(c.type)] ?? "حقيبة المساح")} · {formatDate(lang, c.createdAt)}
          </span>
          <span className="block text-xs leading-snug text-[var(--dim)]">
            {t(CALC_LABELS[c.type] ?? c.type)} · <span className="num">#{c.id}</span>
          </span>
        </span>
        {selectMode ? (
          isSel
            ? <CheckSquare size={26} aria-hidden className="shrink-0 text-[var(--accent-ink)]" />
            : <Square size={26} aria-hidden className="shrink-0 text-[var(--dim)]" />
        ) : <PdfChip />}
      </>
    );
    const cls = `flex w-full items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] p-3.5 text-start shadow-sm ring-1 transition active:scale-[0.99] ${
      isSel ? "ring-2 ring-[var(--accent)]" : "ring-[var(--border)]"
    } ${view === "grid" ? "h-full flex-col !items-start" : ""}`;
    return (
      <button
        key={c.id}
        type="button"
        aria-label={selectMode ? t(`اختيار تقرير ${t(c.title)}`) : t(`فتح تقرير ${t(c.title)}`)}
        aria-pressed={selectMode ? isSel : undefined}
        className={cls}
        onPointerDown={() => startPress(c.id)}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (suppressClick.current) { suppressClick.current = false; return; }
          if (selectMode) toggleSelect(c.id);
          else onOpen(c.id);
        }}
      >
        {inner}
      </button>
    );
  };

  return (
    <div className="pt-2">
      <ScreenHeader
        title={`${t("التقارير")} · ${num(state.calculations.length)}`}
        subtitle={t("حساباتك المحفوظة")}
        onBack={onBack}
        action={<AddButton label={t("حساب جديد")} onClick={onNewCalc} />}
      />
      <div className="space-y-3">
        <SearchBox
          value={query}
          onChange={setQuery}
          label={t("ابحث عن تقرير (الاسم، العمل، الرقم)")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-full bg-[var(--surface)] py-1 pe-2 ps-3 ring-1 ring-[var(--border)]">
            <span className="text-sm font-bold">{t("الأداة")}</span>
            <select
              aria-label={t("تصفية حسب الأداة")}
              value={tool}
              onChange={(e) => setTool(e.target.value)}
              className="min-h-11 rounded-full bg-[var(--surface-alt)] px-2 font-semibold outline-none"
            >
              <option value="all">{t("كل الأدوات")}</option>
              <option value="calculators">{t("حقيبة المساح")}</option>
              <option value="quantities">{t("الكميات والمواد")}</option>
              <option value="benchmarks">{t("البنش مارك")}</option>
              <option value="site-notes">{t("ملاحظات الموقع")}</option>
              <option value="equipment">{t("الأجهزة والمعدات")}</option>
              <option value="survey">{t("تقرير رفع")}</option>
            </select>
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-[var(--surface)] px-3 ring-1 ring-[var(--border)]">
            <input
              type="checkbox"
              checked={examplesOnly}
              onChange={(e) => setExamplesOnly(e.target.checked)}
              aria-label={t("إظهار الأمثلة فقط")}
              className="h-5 w-5 accent-[#F5C400]"
            />
            <span className="text-sm font-bold">{t("إظهار الأمثلة فقط")}</span>
          </label>
          <span className="ms-auto flex gap-1" role="group" aria-label={t("طريقة العرض")}>
            <button
              type="button" aria-label={t("عرض قائمة")} aria-pressed={view === "list"}
              onClick={() => setView("list")}
              className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 active:scale-95 ${view === "list" ? "bg-[var(--navy)] text-[var(--accent)] ring-[var(--navy)]" : "bg-[var(--surface)] ring-[var(--border)]"}`}
            >
              <List size={20} aria-hidden />
            </button>
            <button
              type="button" aria-label={t("عرض شبكة")} aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
              className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 active:scale-95 ${view === "grid" ? "bg-[var(--navy)] text-[var(--accent)] ring-[var(--navy)]" : "bg-[var(--surface)] ring-[var(--border)]"}`}
            >
              <LayoutGrid size={20} aria-hidden />
            </button>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p data-hint className="text-sm text-[var(--dim)]">
            {t("الضغطة المطوّلة = اختيار عدة تقارير")}
          </p>
          {!selectMode ? (
            <button
              type="button"
              onClick={() => setSelectMode(true)}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 font-bold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/60 active:scale-95"
            >
              <CheckSquare size={18} aria-hidden /> {t("اختيار عدة")}
            </button>
          ) : (
            <button
              type="button"
              onClick={exitSelect}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 font-bold ring-1 ring-[var(--border)] active:scale-95"
            >
              <X size={18} aria-hidden /> {t("إلغاء الاختيار")}
            </button>
          )}
        </div>

        <ErrorText>{error}</ErrorText>

        {state.calculations.length === 0 ? (
          <EmptyState
            title={t("لا تقارير بعد")}
            body={t("افتح حقيبة المساح، احسب مسافة أو مساحة أو ميلاً، ثم اضغط «حفظ في التقارير» وستجد النتيجة هنا.")}
            actionLabel={t("حقيبة المساح")}
            onAction={onNewCalc}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            title={t("لا تقارير تطابق البحث")}
            body={t("جرّب كلمة أقصر، أو غيّر الأداة، أو أظهر الأمثلة من الأسفل.")}
          />
        ) : view === "grid" ? (
          <div className="grid grid-cols-2 gap-3">{visible.map(row)}</div>
        ) : (
          <div className="space-y-2.5">{visible.map(row)}</div>
        )}

        <div className="flex justify-center pt-1">
          <button
            type="button"
            aria-pressed={prefs.hideExamples}
            onClick={() => update({ hideExamples: !prefs.hideExamples })}
            className="flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold text-[var(--dim)] active:scale-95"
          >
            {prefs.hideExamples ? <Eye size={19} aria-hidden /> : <EyeOff size={19} aria-hidden />}
            {prefs.hideExamples ? t("إظهار الأمثلة") : t("إخفاء الأمثلة")}
          </button>
        </div>
      </div>

      {selectMode && (
        <div className="no-print fixed inset-x-3 bottom-safe-offset-32 z-40 mx-auto max-w-3xl rounded-[22px] bg-[var(--navy)] p-3 text-[var(--on-navy)] shadow-[0_12px_36px_rgba(11,93,59,0.35)]">
          {confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 font-bold">
                {t(`حذف ${selected.size} تقرير نهائياً؟`)}
              </p>
              <button
                type="button"
                disabled={bulkDelete.isPending}
                onClick={() => bulkDelete.mutate([...selected])}
                className="min-h-11 rounded-full bg-[var(--danger)] px-5 font-bold text-white active:scale-95 disabled:opacity-50"
              >
                {t("تأكيد الحذف")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 rounded-full bg-white/10 px-5 font-bold active:scale-95"
              >
                {t("إلغاء")}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex items-center gap-2 font-bold">
                <Check size={19} aria-hidden className="text-[var(--accent)]" />
                {num(selected.size)} {t("تقرير مختار")}
              </p>
              <span className="ms-auto flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => void downloadReportsPdf(
                    `topox-reports-${selectedCalcs.length}.pdf`,
                    selectedCalcs.map((c) => pdfReportOf(state, c, t, lang)),
                  )}
                  className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95 disabled:opacity-40"
                >
                  <Download size={18} aria-hidden /> PDF
                </button>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => downloadReportsXlsx(state, selectedCalcs, t, lang)}
                  className="flex min-h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 font-bold active:scale-95 disabled:opacity-40"
                >
                  <FileSpreadsheet size={18} aria-hidden /> Excel
                </button>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => setBulkPrint(true)}
                  className="flex min-h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 font-bold active:scale-95 disabled:opacity-40"
                >
                  <Printer size={18} aria-hidden /> {t("معاينة / طباعة")}
                </button>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => setConfirmDelete(true)}
                  className="flex min-h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 font-bold text-red-300 active:scale-95 disabled:opacity-40"
                >
                  <Trash2 size={18} aria-hidden /> {t("حذف")}
                </button>
                <button
                  type="button"
                  onClick={exitSelect}
                  aria-label={t("إلغاء الاختيار")}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 active:scale-95"
                >
                  <X size={19} aria-hidden />
                </button>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ReportDetail({
  state, id, onBack, onSubscription,
}: {
  state: State;
  id: number;
  onBack: () => void;
  onSubscription: () => void;
}) {
  const { t, lang } = useT();
  const t3 = useTri();
  const queryClient = useQueryClient();
  const calc: Calculation | undefined = state.calculations.find((c) => c.id === id);
  const remove = useMutation({
    mutationFn: () => api.deleteCalculation({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      onBack();
    },
    onError: () => {},
  });
  if (!calc) {
    return (
      <div className="pt-2">
        <ScreenHeader title={t("التقرير")} onBack={onBack} />
        <EmptyState title={t("التقرير غير موجود")} body={t("ربما حُذف.")} actionLabel={t("التقارير")} onAction={onBack} />
      </div>
    );
  }
  const locked = proFeaturesLocked(state.settings.subscription);
  const exportText = () => {
    const lines = [
      `TOPOX — ${t("تقرير")}: ${t(CALC_LABELS[calc.type] ?? calc.type)}`,
      t(calc.title),
      t(`التاريخ: ${formatDateTime(lang, calc.createdAt)}`),
      "",
      t("المدخلات:"),
      ...Object.entries(calc.inputs).map(([k, v]) => `  ${t(k)}: ${t(valueText(v))}`),
      "",
      t("النتائج:"),
      ...Object.entries(calc.results).map(([k, v]) => `  ${t(k)}: ${t(valueText(v))}`),
    ];
    const method = METHOD_NOTES[calc.type];
    if (method) lines.push("", t(method));
    downloadText(`report-${calc.id}.txt`, lines.join("\n"));
  };
  return (
    <div className="pt-2">
      <ScreenHeader
        title={t(CALC_LABELS[calc.type] ?? calc.type)}
        subtitle={formatDateTime(lang, calc.createdAt)}
        onBack={onBack}
      />
      <div className="space-y-4">
        <ReportSheet calc={calc} {...reportContext(state, calc)}
          companyName={state.settings.companyName}
          logoUrl={state.settings.companyLogoUrl}
          monochrome={mergePrefs(state.settings.prefs).printMonochrome} />
        <div className="no-print space-y-2">
          {locked ? (
            <PrimaryButton onClick={onSubscription}>
              <Lock size={20} aria-hidden /> {t("تصدير PDF / طباعة")} — Pro
            </PrimaryButton>
          ) : (
            <>
              <PrimaryButton
                onClick={() => void downloadReportsPdf(
                  `topox-report-${calc.id}.pdf`,
                  [pdfReportOf(state, calc, t, lang)],
                )}
              >
                <Download size={20} aria-hidden /> {t("تنزيل PDF")}
              </PrimaryButton>
              <div className="grid grid-cols-2 gap-2">
                <GhostButton onClick={() => downloadReportsXlsx(state, [calc], t, lang)}>
                  <FileSpreadsheet size={19} aria-hidden /> {t("تنزيل Excel")}
                </GhostButton>
                <GhostButton onClick={() => window.print()}>
                  <Printer size={19} aria-hidden /> {t("طباعة")}
                </GhostButton>
                <GhostButton onClick={() => downloadReportsHtml([calc], t, lang)}>
                  <FileText size={19} aria-hidden /> {t("تنزيل HTML للطباعة")}
                </GhostButton>
                <GhostButton onClick={exportText}>
                  <Download size={19} aria-hidden /> {t("تنزيل التقرير (نص)")}
                </GhostButton>
              </div>
            </>
          )}
          <p data-hint className="text-center text-sm text-[var(--dim)]">
            {t3(L(
              `ملف PDF يُولّد على جهازك بقالب الطباعة الذكية (${mergePrefs(state.settings.prefs).printPaper}${state.settings.companyName?.trim() ? ` · ${state.settings.companyName.trim()}` : " · TOPOX"})، وExcel بأرقام حقيقية قابلة للحساب.`,
              `PDF généré sur l'appareil avec le modèle d'impression (${mergePrefs(state.settings.prefs).printPaper}), Excel avec de vrais nombres.`,
              `PDF generated on-device with your Smart Print template (${mergePrefs(state.settings.prefs).printPaper}), Excel with real numbers.`,
            ))}
          </p>
          <div className="flex justify-start pt-1">
            <DeleteButton label={t(`حذف تقرير ${t(calc.title)}`)} onDelete={() => remove.mutate()} />
          </div>
        </div>
      </div>
    </div>
  );
}

