// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Copy, Download, FileSpreadsheet, History, ImagePlus, MapPin, Paperclip, Pencil, Plus, Satellite, Users } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { STATUS_LABELS, downloadText, fmt, formatDate, formatDateTime, mergePrefs, parseNum, pointsCsv, todayStr, type Client, type Note, type Project, type State } from "../lib";
import { AddButton, Card, DeleteButton, EmptyState, ErrorText, ExampleBadge, Field, Modal, PrimaryButton, ScreenHeader, inputClass, numInputClass } from "../ui";
import { generatePointsDxf } from "../dxf";
import { NoteForm } from "../notes/Notes";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";
import { downloadXlsx } from "../export/xlsx";
import { formatBytes, prepareUpload } from "../shared/files";
import { BenchmarksPanel, SiteNotesPanel } from "../field/FieldPanels";
import { PointsImportPanel } from "../field/PointsTransfer";
import { formatPointText, pointsToKml, type PointOrder } from "../field/fieldTools";
import { L, useTri } from "../field/tri";
import {
  ExpensesPanel, ProgressBar, ProjectManagePanel, ProjectReportPanel,
  deadlineLabel,
} from "./ProjectPanels";
import { effectiveProgress } from "./projectLogic";

const EVENT_LABELS: Record<string, string> = {
  created: "أُنشئ المشروع",
  updated: "عُدّل المشروع",
  "status-changed": "تغيّرت الحالة",
  "point-added": "أُضيفت نقطة",
  "points-imported": "استُوردت نقاط",
  "report-saved": "حُفظ تقرير",
  "attachment-added": "أُضيف مرفق",
  "attachment-deleted": "حُذف مرفق",
  "benchmark-added": "أُضيفت نقطة ارتكاز",
  "expense-added": "أُضيف مصروف",
};

export function StatusBadge({ status }: { status: Project["status"] }) {
  const { t } = useT();
  const cls = status === "active"
    ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
    : status === "done"
      ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200"
      : "bg-yellow-200 text-yellow-900 dark:bg-yellow-900/40 dark:text-yellow-200";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{t(STATUS_LABELS[status])}</span>;
}

export function ProjectCard({ project, state, onOpen }: { project: Project; state: State; onOpen: () => void }) {
  const { t, lang } = useT();
  const pointCount = state.points.filter((pt) => pt.projectId === project.id).length;
  const place = [project.commune, project.wilaya].filter(Boolean).join(t("، "));
  const progress = effectiveProgress(project);
  const dl = deadlineLabel(project, lang);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card-premium lift block h-full w-full rounded-[var(--radius-lg)] bg-[var(--surface)] p-4 text-start ring-1 ring-[var(--border)] active:scale-[0.99] sm:p-5"
      aria-label={t(`فتح مشروع ${project.name}`)}
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-bold leading-snug">{project.name}</span>
        <StatusBadge status={project.status} />
        {project.isExample && <ExampleBadge />}
      </span>
      <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-[var(--dim)]">
        {place && (
          <span className="flex items-center gap-1"><MapPin size={15} aria-hidden />{place}</span>
        )}
        {project.client && <span>{t("الزبون:")} {project.client}</span>}
        {project.date && <span>{formatDate(lang, project.date)}</span>}
        <span>{pointCount} {t("نقطة")}</span>
        {(project.crs || project.utmZone) && (
          <span className="num">{project.crs ?? `UTM ${project.utmZone}N`}{project.datum ? ` · ${project.datum}` : ""}</span>
        )}
        {dl && (
          <span className={dl.tone === "red"
            ? "font-bold text-red-700 dark:text-red-300"
            : dl.tone === "amber"
              ? "font-bold text-amber-700 dark:text-amber-300" : ""}>
            {dl.text}
          </span>
        )}
      </span>
      {(progress > 0 || project.deadline) && (
        <span className="mt-2.5 flex items-center gap-2.5">
          <span className="min-w-0 flex-1"><ProgressBar value={progress} /></span>
          <span className="num shrink-0 text-sm font-bold">{progress}%</span>
        </span>
      )}
    </button>
  );
}

export function ProjectForm({
  project, clients = [], onClose, onSaved,
}: {
  project: Project | null;
  clients?: Client[];
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const { t } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [name, setName] = useState(project?.name ?? "");
  const [wilaya, setWilaya] = useState(project?.wilaya ?? t("المدية"));
  const [commune, setCommune] = useState(project?.commune ?? "");
  const [client, setClient] = useState(project?.client ?? "");
  const [clientId, setClientId] = useState<string>(
    project?.clientId ? String(project.clientId) : "");
  const [date, setDate] = useState(project?.date ?? todayStr());
  const [status, setStatus] = useState<Project["status"]>(project?.status ?? "active");
  const [crs, setCrs] = useState(project?.crs ?? "");
  const [datum, setDatum] = useState(project?.datum ?? "");
  const [utmZone, setUtmZone] = useState(project?.utmZone ? String(project.utmZone) : "");
  const [deadline, setDeadline] = useState(project?.deadline ?? "");
  const [location, setLocation] = useState(project?.location ?? "");
  const [lat, setLat] = useState(project?.lat != null ? String(project.lat) : "");
  const [lon, setLon] = useState(project?.lon != null ? String(project.lon) : "");
  const [progress, setProgress] = useState(project?.progress != null ? String(project.progress) : "");
  const [budget, setBudget] = useState(project?.budget != null ? String(project.budget) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveProject({
      id: project?.id ?? null, name: name.trim(), wilaya, commune,
      client: clientId ? "" : client,
      clientId: clientId ? Number(clientId) : null,
      date, status,
      crs: crs.trim() || null, datum: datum.trim() || null,
      utmZone: utmZone.trim() ? Math.round(parseNum(utmZone)) : null,
      deadline: deadline || null,
      location: location.trim() || null,
      lat: lat.trim() ? parseNum(lat) : null,
      lon: lon.trim() ? parseNum(lon) : null,
      progress: progress.trim() ? parseNum(progress) : null,
      budget: budget.trim() ? parseNum(budget) : null,
    }),
    onSuccess: ({ id }) => { invalidate(); onSaved(id); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  const submit = () => {
    if (!name.trim()) { setError(t("اسم المشروع مطلوب.")); return; }
    if ((lat.trim() && !lon.trim()) || (!lat.trim() && lon.trim())
      || (lat.trim() && (parseNum(lat) < -90 || parseNum(lat) > 90))
      || (lon.trim() && (parseNum(lon) < -180 || parseNum(lon) > 180))) {
      setError(t3(L(
        "الإحداثيات الجغرافية: أدخل خط العرض (-90..90) وخط الطول (-180..180) معاً أو اتركهما فارغين.",
        "Coordonnées : latitude (-90..90) et longitude (-180..180) ensemble, ou laissez vide.",
        "Coordinates: enter latitude (-90..90) and longitude (-180..180) together, or leave both empty.")));
      return;
    }
    if (budget.trim() && !(parseNum(budget) > 0)) {
      setError(t3(L(
        "المبلغ المتفق عليه يجب أن يكون أكبر من صفر أو فارغاً.",
        "Le montant convenu doit être supérieur à zéro ou vide.",
        "Agreed amount must be greater than zero or empty.")));
      return;
    }
    setError("");
    save.mutate();
  };
  return (
    <Modal title={project ? t("تعديل المشروع") : t("مشروع جديد")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <Field label={t("اسم المشروع *")}>
          <input {...FIELDS.saveProject.name} aria-label={t("اسم المشروع")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: رفع قطعة أرض — حي الجامعة")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("الولاية")}>
            <input {...FIELDS.saveProject.wilaya} aria-label={t("الولاية")} value={wilaya} onChange={(e) => setWilaya(e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("البلدية")}>
            <input {...FIELDS.saveProject.commune} aria-label={t("البلدية")} value={commune} onChange={(e) => setCommune(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label={t("العميل")}>
          <select
            aria-label={t("عميل المشروع")}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className={inputClass}
          >
            <option value="">{t("بدون عميل مرتبط — اكتب الاسم أسفله")}</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}{c.company ? ` — ${c.company}` : ""}
              </option>
            ))}
          </select>
        </Field>
        {!clientId && (
          <Field label={t("اسم الزبون (نص حر، اختياري)")} hint={t("أو أضف العميل من قسم «العملاء» لربط مشاريعه به.")}>
            <input {...FIELDS.saveProject.client} aria-label={t("الزبون")} value={client} onChange={(e) => setClient(e.target.value)} className={inputClass} />
          </Field>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label={t("نظام الإحداثيات (CRS) اختياري")}>
            <input {...FIELDS.saveProject.crs} aria-label={t("نظام الإحداثيات")} value={crs} onChange={(e) => setCrs(e.target.value)} placeholder="UTM 31N" className={`${inputClass} num`} />
          </Field>
          <Field label={t("المرجع الجيوديسي (Datum)")}>
            <input {...FIELDS.saveProject.datum} aria-label={t("المرجع الجيوديسي (Datum)")} value={datum} onChange={(e) => setDatum(e.target.value)} placeholder="WGS84" className={`${inputClass} num`} />
          </Field>
          <Field label={t("منطقة UTM")}>
            <input inputMode="numeric" dir="ltr" aria-label={t("منطقة UTM")} value={utmZone} onChange={(e) => setUtmZone(e.target.value)} placeholder="31" className={numInputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("التاريخ")}>
            <input type="date" aria-label={t("تاريخ المشروع")} value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} num`} />
          </Field>
          <Field label={t("الحالة")}>
            <select aria-label={t("حالة المشروع")} value={status} onChange={(e) => setStatus(e.target.value as Project["status"])} className={inputClass}>
              <option value="active">{t("جارٍ")}</option>
              <option value="paused">{t("متوقف مؤقتاً")}</option>
              <option value="done">{t("منتهٍ")}</option>
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t3(L("أجل التسليم", "Échéance de livraison", "Deadline"))}>
            <input type="date" aria-label={t3(L("أجل تسليم المشروع", "Échéance du projet", "Project deadline"))} value={deadline} onChange={(e) => setDeadline(e.target.value)} className={`${inputClass} num`} />
          </Field>
          <Field label={t3(L("المبلغ المتفق عليه (دج)", "Montant convenu (DA)", "Agreed amount (DA)"))}>
            <input inputMode="decimal" dir="ltr" aria-label={t3(L("المبلغ المتفق عليه", "Montant convenu", "Agreed amount"))} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="50000" className={numInputClass} />
          </Field>
        </div>
        <Field label={t3(L("الموقع بالتفصيل", "Lieu détaillé", "Detailed location"))}>
          <input aria-label={t3(L("موقع المشروع بالتفصيل", "Lieu détaillé du projet", "Detailed project location"))} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t3(L("مثال: حي الجامعة، قرب الطريق الوطني 1", "Ex. : cité universitaire, près de la RN1", "E.g. university district, near RN1"))} className={inputClass} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={t3(L("خط العرض", "Latitude", "Latitude"))}>
            <input inputMode="decimal" dir="ltr" aria-label={t3(L("خط عرض المشروع", "Latitude du projet", "Project latitude"))} value={lat} onChange={(e) => setLat(e.target.value)} placeholder="36.264" className={numInputClass} />
          </Field>
          <Field label={t3(L("خط الطول", "Longitude", "Longitude"))}>
            <input inputMode="decimal" dir="ltr" aria-label={t3(L("خط طول المشروع", "Longitude du projet", "Project longitude"))} value={lon} onChange={(e) => setLon(e.target.value)} placeholder="2.753" className={numInputClass} />
          </Field>
          <Field label={t3(L("التقدم %", "Avancement %", "Progress %"))}>
            <input inputMode="numeric" dir="ltr" aria-label={t3(L("نسبة تقدم المشروع", "Avancement du projet", "Project progress"))} value={progress} onChange={(e) => setProgress(e.target.value)} placeholder="0" className={numInputClass} />
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>
          {project ? t("حفظ التعديلات") : t("إنشاء المشروع")}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

function PointSymbol({ symbol, size }: { symbol: "cross" | "circle" | "triangle" | "square"; size: "S" | "M" | "L" }) {
  const px = size === "S" ? 16 : size === "L" ? 26 : 20;
  const c = px / 2;
  const r = px / 3.2;
  return (
    <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} aria-hidden className="shrink-0 text-[var(--accent-ink)]">
      {symbol === "cross" && (
        <g stroke="currentColor" strokeWidth="1.8">
          <circle cx={c} cy={c} r={r} fill="none" />
          <line x1={c - r * 1.7} y1={c} x2={c + r * 1.7} y2={c} />
          <line x1={c} y1={c - r * 1.7} x2={c} y2={c + r * 1.7} />
        </g>
      )}
      {symbol === "circle" && <circle cx={c} cy={c} r={r} fill="currentColor" />}
      {symbol === "triangle" && (
        <polygon points={`${c},${c - r * 1.3} ${c - r * 1.2},${c + r} ${c + r * 1.2},${c + r}`} fill="currentColor" />
      )}
      {symbol === "square" && <rect x={c - r} y={c - r} width={r * 2} height={r * 2} fill="currentColor" />}
    </svg>
  );
}

// ---------------- Project detail ----------------

export function ProjectDetail({ state, id, go }: { state: State; id: number; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const [txtOrder, setTxtOrder] = useState<PointOrder>("PENZ");
  const invalidate = useInvalidate();
  const project = state.projects.find((p) => p.id === id);
  const [editing, setEditing] = useState(false);
  const [noteForm, setNoteForm] = useState<Note | "new" | null>(null);
  const [pName, setPName] = useState("");
  const [pE, setPE] = useState(""); const [pN, setPN] = useState(""); const [pZ, setPZ] = useState(""); const [pCode, setPCode] = useState("");
  const [pointError, setPointError] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [attachError, setAttachError] = useState("");
  const [attaching, setAttaching] = useState(false);
  const dec = state.settings.coordDecimals;
  const prefs = mergePrefs(state.settings.prefs);

  const deleteProject = useMutation({
    mutationFn: () => api.deleteProject({ id }),
    onSuccess: () => { invalidate(); go({ kind: "home" }); },
    onError: () => {},
  });
  const addPoint = useMutation({
    mutationFn: () => api.addPoint({
      projectId: id, name: pName.trim(),
      e: parseNum(pE), n: parseNum(pN),
      z: pZ.trim() ? parseNum(pZ) : null,
      code: pCode.trim() || null, source: "manual",
    }),
    onSuccess: () => {
      invalidate();
      setPName(""); setPE(""); setPN(""); setPZ(""); setPCode("");
    },
    onError: () => setPointError(t("تعذّرت إضافة النقطة، حاول مرة أخرى.")),
  });
  const uploadAttachment = useMutation({
    mutationFn: async (file: File) => {
      const prepared = await prepareUpload(file);
      return api.uploadAttachment({ projectId: id, ...prepared });
    },
    onSuccess: () => { invalidate(); setAttachError(""); },
    onError: (e) => setAttachError(
      e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
        ? t(e.message)
        : t("تعذّر رفع المرفق. تحقق من الاتصال وحجم الملف (الحد 8 MB) ثم حاول مرة أخرى.")),
    onSettled: () => setAttaching(false),
  });
  const deleteAttachment = useMutation({
    mutationFn: (attachmentId: number) => api.deleteAttachment({ id: attachmentId }),
    onSuccess: invalidate,
    onError: () => setAttachError(t("تعذّر حذف المرفق، حاول مرة أخرى.")),
  });
  const deletePoint = useMutation({
    mutationFn: (pointId: number) => api.deletePoint({ id: pointId }),
    onSuccess: invalidate,
    onError: () => {},
  });

  if (!project) {
    return (
      <div className="pt-2">
        <ScreenHeader title={t("المشروع")} onBack={() => go({ kind: "projects" })} />
        <EmptyState title={t("المشروع غير موجود")} body={t("ربما حُذف. عد إلى قائمة المشاريع.")} actionLabel={t("المشاريع")} onAction={() => go({ kind: "home" })} />
      </div>
    );
  }

  const points = state.points.filter((p) => p.projectId === id);
  const notes = state.notes.filter((n) => n.projectId === id);
  const attachments = state.attachments.filter((a) => a.projectId === id);
  const events = state.projectEvents.filter((e) => e.projectId === id);
  const linkedClient = project.clientId
    ? state.clients.find((c) => c.id === project.clientId)
    : undefined;
  const place = [project.commune, project.wilaya].filter(Boolean).join(t("، "));

  const submitPoint = () => {
    if (!pName.trim()) { setPointError(t("اسم النقطة مطلوب، مثل P1 أو B1.")); return; }
    if (!Number.isFinite(parseNum(pE)) || !Number.isFinite(parseNum(pN))) {
      setPointError(t("أدخل E و N بأرقام صحيحة، مثل 512340.125"));
      return;
    }
    if (pZ.trim() && !Number.isFinite(parseNum(pZ))) {
      setPointError(t("Z يجب أن يكون رقماً، أو اتركه فارغاً."));
      return;
    }
    setPointError("");
    addPoint.mutate();
  };

  return (
    <div className="pt-2">
      <ScreenHeader
        title={project.name}
        subtitle={[place, project.client && t(`الزبون: ${project.client}`), project.date && formatDate(lang, project.date), project.crs, project.datum, project.utmZone ? `UTM ${project.utmZone}N` : null].filter(Boolean).join(" • ")}
        onBack={() => go({ kind: "projects" })}
        action={
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t("تعديل المشروع")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <Pencil size={20} aria-hidden />
          </button>
        }
      />
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={project.status} />
          {project.isExample && <ExampleBadge />}
          <span className="text-sm text-[var(--dim)]">{points.length} {t("نقطة")} • {notes.length} {t("ملاحظة")}</span>
          {linkedClient && (
            <button
              type="button"
              onClick={() => go({ kind: "client", id: linkedClient.id })}
              aria-label={t(`فتح عميل ${linkedClient.name}`)}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--navy)] px-3.5 font-bold text-[var(--on-navy)] active:scale-95"
            >
              <Users size={16} aria-hidden /> {linkedClient.name}
            </button>
          )}
        </div>

        <ProjectManagePanel state={state} project={project} />

        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="whitespace-nowrap text-lg font-bold">{t("النقاط — Points (E / N / Z)")}</h2>
            <span className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={points.length === 0}
                aria-label={t("تصدير النقاط CSV")}
                onClick={() => downloadText(`${project.name}-points.csv`, pointsCsv(points), "text/csv;charset=utf-8")}
                className="flex items-center gap-1 rounded-full bg-[var(--navy)] px-4 py-2 font-bold text-[var(--on-navy)] disabled:opacity-40 active:scale-95"
              >
                <Download size={17} aria-hidden /> CSV
              </button>
              <button
                type="button"
                disabled={points.length === 0}
                aria-label={t("تصدير النقاط DXF")}
                onClick={() => downloadText(
                  `${project.name}.dxf`,
                  generatePointsDxf(points.map((p) => ({ name: p.name, e: p.e, n: p.n, z: p.z })), { closedBoundary: false }),
                  "application/dxf;charset=utf-8",
                )}
                className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-40 active:scale-95"
              >
                <Download size={17} aria-hidden /> DXF
              </button>
              <button
                type="button"
                disabled={points.length === 0}
                aria-label={t("تصدير النقاط Excel")}
                onClick={() => downloadXlsx(`${project.name}-points.xlsx`, [{
                  name: t("النقاط"),
                  rtl: lang === "ar",
                  colWidths: [16, 18, 18, 14, 14, 18, 14, 14],
                  rows: [
                    ["Name", "E (m)", "N (m)", "Z (m)", "Code", "Layer", "Source", "Accuracy (m)"],
                    ...points.map((pt) => [
                      pt.name, pt.e, pt.n, pt.z, pt.code ?? "", pt.layer ?? "",
                      pt.source ?? "", pt.accuracy,
                    ]),
                  ],
                }])}
                className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 font-bold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/60 disabled:opacity-40 active:scale-95"
              >
                <FileSpreadsheet size={17} aria-hidden /> Excel
              </button>
              <select
                aria-label={t3(L("ترتيب أعمدة TXT", "Ordre des colonnes TXT", "TXT column order"))}
                value={txtOrder}
                onChange={(e) => setTxtOrder(e.target.value as PointOrder)}
                className="num min-h-11 rounded-full bg-[var(--surface)] px-3 font-bold ring-1 ring-[var(--border)]"
              >
                <option value="PENZ">P E N Z</option>
                <option value="PNEZ">P N E Z</option>
                <option value="ENZ">E N Z</option>
                <option value="NEZ">N E Z</option>
              </select>
              <button
                type="button"
                disabled={points.length === 0}
                aria-label={t3(L("تصدير النقاط TXT", "Exporter les points en TXT", "Export points as TXT"))}
                onClick={() => downloadText(
                  `${project.name}-points.txt`,
                  formatPointText(points, txtOrder, dec),
                  "text/plain;charset=utf-8",
                )}
                className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 font-bold ring-1 ring-[var(--border)] disabled:opacity-40 active:scale-95"
              >
                <Download size={17} aria-hidden /> TXT
              </button>
              <button
                type="button"
                disabled={points.length === 0}
                aria-label={t3(L("تصدير النقاط KML", "Exporter les points en KML", "Export points as KML"))}
                onClick={() => downloadText(
                  `${project.name}-points.kml`,
                  pointsToKml(points, project.utmZone ?? 31, project.name),
                  "application/vnd.google-earth.kml+xml;charset=utf-8",
                )}
                className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 font-bold ring-1 ring-[var(--border)] disabled:opacity-40 active:scale-95"
              >
                <Download size={17} aria-hidden /> KML
              </button>
            </span>
          </div>
          {points.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">{t("لا نقاط بعد. أضف أول نقطة من النموذج أسفله، ثم صدّرها CSV إلى Covadis أو AutoCAD.")}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {points.map((p) => {
                const coordText = prefs.coordOrder === "EN"
                  ? `E ${fmt(p.e, dec)} • N ${fmt(p.n, dec)}`
                  : `N ${fmt(p.n, dec)} • E ${fmt(p.e, dec)}`;
                const copyPoint = async () => {
                  const text = prefs.copyTemplate
                    .replaceAll("{name}", p.name)
                    .replaceAll("{E}", fmt(p.e, dec))
                    .replaceAll("{N}", fmt(p.n, dec))
                    .replaceAll("{Z}", p.z !== null ? fmt(p.z, dec) : "");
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
                  setCopiedId(p.id);
                  window.setTimeout(() => setCopiedId(null), 2000);
                };
                return (
                  <li key={p.id} className="flex items-center gap-2 py-2.5">
                    <span className="flex shrink-0 items-center gap-1.5">
                      <PointSymbol symbol={prefs.pointSymbol} size={prefs.pointSize} />
                      <span className="num font-bold">{p.name}</span>
                      {p.code && <span className="num rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)] ring-1 ring-[var(--border)]">{p.code}</span>}
                    </span>
                    <span className="num min-w-0 flex-1 text-sm">
                      {coordText}
                      {p.z !== null && <> • Z {fmt(p.z, dec)}</>}
                      {p.description ? <span className="block truncate font-sans text-[var(--dim)]">{p.description}</span> : null}
                    </span>
                    <button
                      type="button"
                      aria-label={t(`نسخ النقطة ${p.name}`)}
                      onClick={() => void copyPoint()}
                      className="flex h-11 shrink-0 items-center gap-1 rounded-full px-3 font-semibold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/50 active:scale-95"
                    >
                      <Copy size={16} aria-hidden />
                      {copiedId === p.id ? t("تم النسخ") : t("نسخ")}
                    </button>
                    <DeleteButton small label={t(`حذف النقطة ${p.name}`)} onDelete={() => deletePoint.mutate(p.id)} />
                  </li>
                );
              })}
            </ul>
          )}
          <form
            className="mt-4 border-t border-[var(--border)] pt-4"
            onSubmit={(e) => { e.preventDefault(); submitPoint(); }}
          >
            <h3 className="mb-2 font-bold">{t("إضافة نقطة")}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label={t("الاسم")}>
                <input {...FIELDS.addPoint.name} aria-label={t("اسم النقطة")} value={pName} onChange={(e) => setPName(e.target.value)} placeholder="P5" className={`${inputClass} num`} />
              </Field>
              <Field label="E (m)">
                <input inputMode="decimal" dir="ltr" aria-label={t("إحداثي E")} value={pE} onChange={(e) => setPE(e.target.value)} placeholder="512340.125" className={numInputClass} />
              </Field>
              <Field label="N (m)">
                <input inputMode="decimal" dir="ltr" aria-label={t("إحداثي N")} value={pN} onChange={(e) => setPN(e.target.value)} placeholder="4056789.440" className={numInputClass} />
              </Field>
              <Field label={t("Z (m) اختياري")}>
                <input inputMode="decimal" dir="ltr" aria-label={t("المنسوب Z")} value={pZ} onChange={(e) => setPZ(e.target.value)} placeholder="912.350" className={numInputClass} />
              </Field>
              <Field label={t("رمز النقطة (Code) اختياري")}>
                <input {...FIELDS.addPoint.code} aria-label={t("رمز النقطة")} value={pCode} onChange={(e) => setPCode(e.target.value)} placeholder="BM / TP / LIM" className={`${inputClass} num`} />
              </Field>
            </div>
            <div className="mt-3 space-y-2">
              <ErrorText>{pointError}</ErrorText>
              <PrimaryButton type="submit" disabled={addPoint.isPending}>
                <Plus size={20} aria-hidden /> {t("إضافة النقطة")}
              </PrimaryButton>
            </div>
          </form>
        </Card>

        <button
          type="button"
          onClick={() => go({ kind: "field", projectId: project.id })}
          aria-label={t3(L("الرفع الميداني GPS لهذا المشروع", "Levé terrain GPS de ce projet", "Field GPS for this project"))}
          className="flex w-full items-center gap-3 card-premium lift rounded-[var(--radius-lg)] bg-[var(--navy)] p-3.5 text-start text-[var(--on-navy)] active:scale-[0.99] sm:p-4"
          style={{ borderBottom: "4px solid #F5C400" }}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[var(--accent)]">
            <Satellite size={26} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold leading-snug">
              {t3(L("الرفع الميداني GPS", "Levé terrain GPS", "Field surveying GPS"))}
            </span>
            <span className="mt-0.5 block text-sm leading-relaxed text-[var(--on-navy)]/80">
              {t3(L(
                "التقط نقاطاً بموقع جهازك الحقيقي داخل هذا المشروع، حتى دون تغطية",
                "Capturez des points avec la position réelle de l'appareil dans ce projet, même sans réseau",
                "Capture points with your real device position into this project, even with no coverage",
              ))}
            </span>
          </span>
        </button>

        <PointsImportPanel state={state} project={project} />

        <BenchmarksPanel state={state} project={project} />

        <SiteNotesPanel state={state} projectId={project.id} />

        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t("ملاحظات المشروع")}</h2>
            <AddButton label={t("ملاحظة")} onClick={() => setNoteForm("new")} />
          </div>
          {notes.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">{t("لا ملاحظات مرتبطة بهذا المشروع بعد.")}</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => setNoteForm(n)}
                    className="block w-full rounded-xl bg-[var(--surface-alt)] p-3 text-start ring-1 ring-[var(--border)] active:scale-[0.99]"
                    aria-label={t(`فتح ملاحظة ${n.title}`)}
                  >
                    <span className="flex items-center gap-2 font-bold">{n.title}{n.isExample && <ExampleBadge />}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-[var(--dim)]">{n.body}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>


        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Paperclip size={20} aria-hidden className="text-[var(--accent-ink)]" />
              {t("المرفقات والصور")} <span className="num text-[var(--dim)]">· {attachments.length}</span>
            </h2>
            <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95">
              <ImagePlus size={18} aria-hidden />
              {attaching ? t("جارٍ الرفع…") : t("إضافة صورة / ملف")}
              <input
                type="file"
                aria-label={t("إضافة مرفق إلى المشروع")}
                className="sr-only"
                disabled={attaching}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setAttaching(true);
                  setAttachError("");
                  uploadAttachment.mutate(file);
                }}
              />
            </label>
          </div>
          <p data-hint className="mb-3 text-sm text-[var(--dim)]">
            {t("صور الموقع والمخططات والمستندات تُحفظ داخل التطبيق (الحد 8 MB للملف، والصور تُصغّر تلقائياً).")}
          </p>
          <ErrorText>{attachError}</ErrorText>
          {attachments.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">{t("لا مرفقات بعد. أضف صورة للموقع أو مخططاً أو مستنداً لهذا المشروع.")}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {attachments.map((a) => (
                <figure key={a.id} className="overflow-hidden rounded-2xl ring-1 ring-[var(--border)]">
                  {a.mimeType.startsWith("image/") && a.url ? (
                    <a href={a.url} target="_blank" rel="noreferrer" aria-label={t(`فتح مرفق ${a.name}`)}>
                      <img src={a.url} alt={a.name} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                    </a>
                  ) : (
                    <a
                      href={a.url ?? undefined}
                      target="_blank" rel="noreferrer"
                      aria-label={t(`فتح مرفق ${a.name}`)}
                      className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-[var(--surface-alt)] px-2 text-center"
                    >
                      <Paperclip size={28} aria-hidden className="text-[var(--accent-ink)]" />
                      <span className="num text-xs font-bold uppercase text-[var(--dim)]">
                        {a.name.split(".").pop() ?? ""}
                      </span>
                    </a>
                  )}
                  <figcaption className="flex items-center gap-1 p-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold leading-snug">{a.name}</span>
                      <span className="num block text-xs text-[var(--dim)]">
                        {formatBytes(a.sizeBytes)} · {formatDate(lang, a.createdAt)}
                      </span>
                    </span>
                    <DeleteButton small label={t(`حذف مرفق ${a.name}`)} onDelete={() => deleteAttachment.mutate(a.id)} />
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </Card>

        <ExpensesPanel state={state} project={project} />

        <ProjectReportPanel state={state} project={project} />

        <Card>
          <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
            <History size={20} aria-hidden className="text-[var(--accent-ink)]" />
            {t("سجل المشروع")}
          </h2>
          {events.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">{t("لا أحداث مسجلة بعد.")}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {events.slice(0, 30).map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0 text-sm">
                    <span className="font-bold">{t(EVENT_LABELS[e.kind] ?? e.kind)}</span>
                    {e.detail && (
                      <span className="text-[var(--dim)]">
                        {" — "}{e.kind === "status-changed"
                          ? t(STATUS_LABELS[e.detail as Project["status"]] ?? e.detail)
                          : e.kind === "points-imported"
                            ? `${e.detail} ${t("نقطة")}`
                            : e.detail}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--dim)]">
                    {formatDateTime(lang, e.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex justify-start pb-2">
          <DeleteButton label={t(`حذف مشروع ${project.name}`)} onDelete={() => deleteProject.mutate()} />
        </div>
      </div>

      {editing && (
        <ProjectForm project={project} clients={state.clients} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      )}
      {noteForm && (
        <NoteForm
          note={noteForm === "new" ? null : noteForm}
          projects={state.projects}
          defaultProjectId={id}
          onClose={() => setNoteForm(null)}
        />
      )}
    </div>
  );
}

// ---------------- Notes & tasks ----------------
