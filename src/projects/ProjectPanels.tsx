// Project management panels: progress + deadline, expenses, and the
// professional project report (PDF/Excel). Labels are trilingual via
// the field `tri` pattern; all data stays on-device.

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  CalendarClock, FileSpreadsheet, FileText, MapPin, Wallet,
} from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import {
  STATUS_LABELS, fmt, fmtDA, formatDate, num, parseNum, todayStr,
  type Project, type State,
} from "../lib";
import {
  AddButton, Card, DeleteButton, ErrorText, Field, Modal,
  PrimaryButton, inputClass, numInputClass,
} from "../ui";
import { L, tri, useTri, type Tri } from "../field/tri";
import { useInvalidate } from "../shared/state";
import { downloadReportsPdf } from "../export/pdf";
import { downloadXlsx } from "../export/xlsx";
import {
  EXPENSE_CATEGORIES, deadlineInfo, effectiveProgress, expenseSummary,
  type ExpenseCategory,
} from "./projectLogic";

export const CATEGORY_LABELS: Record<ExpenseCategory, Tri> = {
  transport: L("نقل وتنقل", "Transport", "Transport"),
  equipment: L("معدات وكراء", "Matériel / location", "Equipment / rental"),
  labour: L("يد عاملة", "Main-d'œuvre", "Labour"),
  materials: L("مواد ومستهلكات", "Matériaux", "Materials"),
  office: L("مكتب وطباعة", "Bureau / impression", "Office / printing"),
  other: L("أخرى", "Autre", "Other"),
};

export function deadlineLabel(
  project: Project, lang: "ar" | "fr" | "en",
): { text: string; tone: "red" | "amber" | "dim" } | null {
  if (!project.deadline) return null;
  const info = deadlineInfo(project, todayStr());
  const date = formatDate(lang, project.deadline);
  if (info.state === "overdue") {
    return {
      text: tri(lang, L(
        `متأخر ${Math.abs(info.daysLeft ?? 0)} يوم — كان ${date}`,
        `En retard de ${Math.abs(info.daysLeft ?? 0)} j — ${date}`,
        `${Math.abs(info.daysLeft ?? 0)} days overdue — was ${date}`)),
      tone: "red",
    };
  }
  if (info.state === "today") {
    return { text: tri(lang, L("التسليم اليوم", "Livraison aujourd'hui", "Due today")), tone: "amber" };
  }
  if (info.state === "soon") {
    return {
      text: tri(lang, L(
        `التسليم بعد ${info.daysLeft} يوم — ${date}`,
        `Livraison dans ${info.daysLeft} j — ${date}`,
        `Due in ${info.daysLeft} days — ${date}`)),
      tone: "amber",
    };
  }
  return {
    text: tri(lang, L(`التسليم: ${date}`, `Livraison : ${date}`, `Deadline: ${date}`)),
    tone: "dim",
  };
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <span
      className="block h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-alt)] ring-1 ring-[var(--border)]"
      role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}
    >
      <span
        className="block h-full rounded-full bg-[var(--accent)] transition-all"
        style={{ width: `${value}%` }}
      />
    </span>
  );
}

/** Progress slider + deadline + location/coordinates + budget summary. */
export function ProjectManagePanel({ state, project }: { state: State; project: Project }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const progress = effectiveProgress(project);
  const [draft, setDraft] = useState<number | null>(null);
  const expenses = (state.expenses ?? []).filter((e) => e.projectId === project.id);
  const summary = expenseSummary(expenses, project.budget);
  const dl = deadlineLabel(project, lang);
  const saveProgress = useMutation({
    mutationFn: (value: number) => api.saveProject({
      id: project.id, name: project.name, wilaya: project.wilaya,
      commune: project.commune, client: project.client,
      clientId: project.clientId, date: project.date,
      status: value >= 100 ? "done" : project.status === "done" ? "active" : project.status,
      crs: project.crs, datum: project.datum, utmZone: project.utmZone,
      deadline: project.deadline ?? null, location: project.location ?? null,
      lat: project.lat ?? null, lon: project.lon ?? null,
      progress: value, budget: project.budget ?? null,
    }),
    onSuccess: () => { invalidate(); setDraft(null); },
    onError: () => setDraft(null),
  });
  const shown = draft ?? progress;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
        <CalendarClock size={20} aria-hidden className="text-[var(--accent-ink)]" />
        {t3(L("تقدم المشروع والتسليم", "Avancement et livraison", "Progress & deadline"))}
      </h2>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><ProgressBar value={shown} /></div>
        <span className="num shrink-0 text-lg font-bold">{shown}%</span>
      </div>
      <input
        type="range" min={0} max={100} step={5} value={shown}
        aria-label={t3(L("نسبة تقدم المشروع", "Avancement du projet (%)", "Project progress (%)"))}
        className="mt-2 w-full accent-[#0B5D3B]"
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={() => { if (draft !== null && draft !== progress) saveProgress.mutate(draft); }}
        onKeyUp={() => { if (draft !== null && draft !== progress) saveProgress.mutate(draft); }}
      />
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {dl && (
          <span className={dl.tone === "red"
            ? "font-bold text-red-700 dark:text-red-300"
            : dl.tone === "amber"
              ? "font-bold text-amber-700 dark:text-amber-300"
              : "text-[var(--dim)]"}>
            {dl.text}
          </span>
        )}
        {project.location && (
          <span className="flex items-center gap-1 text-[var(--dim)]">
            <MapPin size={15} aria-hidden />{project.location}
          </span>
        )}
        {project.lat != null && project.lon != null && (
          <a
            href={`https://www.google.com/maps?q=${project.lat},${project.lon}`}
            target="_blank" rel="noreferrer"
            className="num font-semibold text-[var(--accent-ink)] underline"
          >
            {fmt(project.lat, 6)}, {fmt(project.lon, 6)}
          </a>
        )}
        {summary.budget !== null && (
          <span className={summary.overBudget
            ? "font-bold text-red-700 dark:text-red-300" : "text-[var(--dim)]"}>
            {t3(L("المصاريف", "Dépenses", "Expenses"))}: {fmtDA(summary.total, lang)}
            {" / "}{fmtDA(summary.budget, lang)}
            {summary.budgetUsedPct !== null && <> ({summary.budgetUsedPct}%)</>}
          </span>
        )}
      </div>
      <p data-hint className="mt-2 text-sm text-[var(--dim)]">
        {t3(L(
          "حرّك المؤشر لتحديث التقدم؛ 100% تُنهي المشروع. الأجل والموقع والميزانية من تعديل المشروع.",
          "Déplacez le curseur pour mettre à jour l'avancement ; 100 % termine le projet. Échéance, lieu et budget via Modifier.",
          "Move the slider to update progress; 100% finishes the project. Deadline, location and budget via Edit.",
        ))}
      </p>
      <span className="sr-only">{t(STATUS_LABELS[project.status])}</span>
    </Card>
  );
}

type Expense = NonNullable<State["expenses"]>[number];

function ExpenseForm({
  projectId, expense, onClose,
}: {
  projectId: number;
  expense: Expense | null;
  onClose: () => void;
}) {
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [label, setLabel] = useState(expense?.label ?? "");
  const [category, setCategory] = useState<string>(expense?.category ?? "transport");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [date, setDate] = useState(expense?.date ?? todayStr());
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveExpense({
      id: expense?.id ?? null, projectId, label: label.trim(), category,
      amount: parseNum(amount), date, notes,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t3(L(
      "تعذّر الحفظ، تحقق من المبلغ وحاول مرة أخرى.",
      "Échec de l'enregistrement, vérifiez le montant.",
      "Could not save — check the amount and try again."))),
  });
  return (
    <Modal
      title={expense
        ? t3(L("تعديل مصروف", "Modifier la dépense", "Edit expense"))
        : t3(L("مصروف جديد", "Nouvelle dépense", "New expense"))}
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim()) {
            setError(t3(L("وصف المصروف مطلوب.", "La description est requise.", "Description is required.")));
            return;
          }
          if (!Number.isFinite(parseNum(amount)) || parseNum(amount) <= 0) {
            setError(t3(L("المبلغ يجب أن يكون أكبر من صفر.", "Le montant doit être supérieur à zéro.", "Amount must be greater than zero.")));
            return;
          }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t3(L("الوصف *", "Description *", "Description *"))}>
          <input
            aria-label={t3(L("وصف المصروف", "Description de la dépense", "Expense description"))}
            value={label} onChange={(e) => setLabel(e.target.value)}
            placeholder={t3(L("مثال: نقل إلى الموقع", "Ex. : transport sur site", "E.g. travel to site"))}
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t3(L("الصنف", "Catégorie", "Category"))}>
            <select
              aria-label={t3(L("صنف المصروف", "Catégorie de dépense", "Expense category"))}
              value={category} onChange={(e) => setCategory(e.target.value)}
              className={inputClass}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{t3(CATEGORY_LABELS[c])}</option>
              ))}
            </select>
          </Field>
          <Field label={t3(L("المبلغ (دج) *", "Montant (DA) *", "Amount (DA) *"))}>
            <input
              inputMode="decimal" dir="ltr"
              aria-label={t3(L("مبلغ المصروف", "Montant de la dépense", "Expense amount"))}
              value={amount} onChange={(e) => setAmount(e.target.value)}
              placeholder="2500" className={numInputClass}
            />
          </Field>
        </div>
        <Field label={t3(L("التاريخ", "Date", "Date"))}>
          <input
            type="date" aria-label={t3(L("تاريخ المصروف", "Date de la dépense", "Expense date"))}
            value={date} onChange={(e) => setDate(e.target.value)}
            className={`${inputClass} num`}
          />
        </Field>
        <Field label={t3(L("ملاحظات", "Notes", "Notes"))}>
          <textarea
            aria-label={t3(L("ملاحظات المصروف", "Notes de la dépense", "Expense notes"))}
            value={notes} onChange={(e) => setNotes(e.target.value)}
            rows={2} className={inputClass}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>
          {expense
            ? t3(L("حفظ التعديلات", "Enregistrer", "Save changes"))
            : t3(L("إضافة المصروف", "Ajouter la dépense", "Add expense"))}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

export function ExpensesPanel({ state, project }: { state: State; project: Project }) {
  const { lang } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [form, setForm] = useState<Expense | "new" | null>(null);
  const expenses = (state.expenses ?? []).filter((e) => e.projectId === project.id);
  const summary = expenseSummary(expenses, project.budget);
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteExpense({ id }),
    onSuccess: invalidate,
    onError: () => {},
  });
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Wallet size={20} aria-hidden className="text-[var(--accent-ink)]" />
          {t3(L("مصاريف المشروع", "Dépenses du projet", "Project expenses"))}
          <span className="num text-[var(--dim)]">· {fmtDA(summary.total, lang)}</span>
        </h2>
        <AddButton
          label={t3(L("مصروف", "Dépense", "Expense"))}
          onClick={() => setForm("new")}
        />
      </div>
      {summary.budget !== null && (
        <p className={`mb-3 text-sm ${summary.overBudget
          ? "font-bold text-red-700 dark:text-red-300" : "text-[var(--dim)]"}`}>
          {t3(L("المبلغ المتفق عليه", "Montant convenu", "Agreed amount"))}: {fmtDA(summary.budget, lang)}
          {" · "}
          {summary.overBudget
            ? t3(L("تجاوزت الميزانية بـ", "Dépassement de", "Over budget by"))
            : t3(L("المتبقي", "Reste", "Remaining"))}
          {": "}{fmtDA(Math.abs(summary.remaining ?? 0), lang)}
        </p>
      )}
      {summary.byCategory.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {summary.byCategory.map((c) => (
            <span key={c.category} className="rounded-full bg-[var(--surface-alt)] px-3 py-1 text-sm font-semibold ring-1 ring-[var(--border)]">
              {t3(CATEGORY_LABELS[c.category as ExpenseCategory] ?? CATEGORY_LABELS.other)}
              {": "}<span className="num">{fmtDA(c.total, lang)}</span>
            </span>
          ))}
        </div>
      )}
      {expenses.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          {t3(L(
            "لا مصاريف بعد. سجّل النقل وكراء المعدات واليد العاملة لتعرف كلفة المشروع الحقيقية.",
            "Aucune dépense. Enregistrez transport, location de matériel et main-d'œuvre pour connaître le coût réel.",
            "No expenses yet. Record transport, equipment rental and labour to know the real project cost.",
          ))}
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {expenses.map((e) => (
            <li key={e.id} className="flex items-center gap-2 py-2.5">
              <button
                type="button" onClick={() => setForm(e)}
                aria-label={t3(L(`تعديل مصروف ${e.label}`, `Modifier ${e.label}`, `Edit expense ${e.label}`))}
                className="min-w-0 flex-1 text-start"
              >
                <span className="block truncate font-semibold">{e.label}</span>
                <span className="block text-sm text-[var(--dim)]">
                  {t3(CATEGORY_LABELS[e.category as ExpenseCategory] ?? CATEGORY_LABELS.other)}
                  {e.date && <> · {formatDate(lang, e.date)}</>}
                  {e.notes && <> · {e.notes}</>}
                </span>
              </button>
              <span className="num shrink-0 font-bold">{fmtDA(e.amount, lang)}</span>
              <DeleteButton
                small
                label={t3(L(`حذف مصروف ${e.label}`, `Supprimer ${e.label}`, `Delete expense ${e.label}`))}
                onDelete={() => remove.mutate(e.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {form && (
        <ExpenseForm
          projectId={project.id}
          expense={form === "new" ? null : form}
          onClose={() => setForm(null)}
        />
      )}
    </Card>
  );
}

/** Professional project report: summary PDF + multi-sheet Excel. */
export function ProjectReportPanel({ state, project }: { state: State; project: Project }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const points = state.points.filter((p) => p.projectId === project.id);
  const expenses = (state.expenses ?? []).filter((e) => e.projectId === project.id);
  const summary = expenseSummary(expenses, project.budget);
  const attachments = state.attachments.filter((a) => a.projectId === project.id);
  const reports = state.calculations.filter((c) => c.projectId === project.id);
  const tasks = state.tasks.filter((x) => x.projectId === project.id);
  const client = project.clientId
    ? state.clients.find((c) => c.id === project.clientId) : undefined;
  const dec = state.settings.coordDecimals;
  const place = [project.location, project.commune, project.wilaya]
    .filter(Boolean).join(t("، "));

  const meta: [string, string][] = [
    [t3(L("المشروع", "Projet", "Project")), project.name],
    [t3(L("العميل", "Client", "Client")),
      [client?.name ?? project.client, client?.company, client?.phone]
        .filter(Boolean).join(" · ") || "—"],
    [t3(L("الموقع", "Lieu", "Location")), place || "—"],
    [t("الحالة"), t(STATUS_LABELS[project.status])],
    [t3(L("التقدم", "Avancement", "Progress")), `${effectiveProgress(project)}%`],
    ...(project.date
      ? [[t3(L("تاريخ البدء", "Début", "Start date")), formatDate(lang, project.date)] as [string, string]]
      : []),
    ...(project.deadline
      ? [[t3(L("أجل التسليم", "Échéance", "Deadline")), formatDate(lang, project.deadline)] as [string, string]]
      : []),
    ...(project.lat != null && project.lon != null
      ? [[t3(L("الإحداثيات الجغرافية", "Coordonnées géographiques", "Geographic coordinates")),
        `${fmt(project.lat, 6)}, ${fmt(project.lon, 6)}`] as [string, string]]
      : []),
    ...(project.crs || project.utmZone
      ? [[t("نظام الإحداثيات (CRS)"),
        `${project.crs ?? `UTM ${project.utmZone}N`}${project.datum ? ` · ${project.datum}` : ""}`] as [string, string]]
      : []),
  ];

  const exportPdf = async () => {
    setBusy(true); setError("");
    try {
      await downloadReportsPdf(`${project.name}-report.pdf`, [{
        title: t3(L("تقرير المشروع", "Rapport de projet", "Project report")),
        subtitle: project.name,
        meta,
        sections: [
          {
            heading: t3(L("ملخص", "Résumé", "Summary")),
            rows: [
              [t3(L("النقاط المرفوعة", "Points levés", "Surveyed points")), num(points.length)],
              [t3(L("التقارير والحسابات", "Rapports et calculs", "Reports & calculations")), num(reports.length)],
              [t3(L("المرفقات والصور", "Pièces jointes", "Attachments")), num(attachments.length)],
              [t3(L("المهام", "Tâches", "Tasks")),
                `${num(tasks.filter((x) => x.done).length)} / ${num(tasks.length)}`],
              ...(summary.budget !== null
                ? [[t3(L("المبلغ المتفق عليه", "Montant convenu", "Agreed amount")),
                  fmtDA(summary.budget, lang)] as [string, string]]
                : []),
              [t3(L("مجموع المصاريف", "Total des dépenses", "Total expenses")),
                fmtDA(summary.total, lang)],
              ...(summary.remaining !== null
                ? [[t3(L("المتبقي", "Reste", "Remaining")),
                  fmtDA(summary.remaining, lang)] as [string, string]]
                : []),
            ],
          },
          ...(points.length > 0 ? [{
            heading: t("النقاط — Points (E / N / Z)"),
            table: {
              headers: ["Point", "E (m)", "N (m)", "Z (m)", "Code"],
              rows: points.slice(0, 500).map((p) => [
                p.name, fmt(p.e, dec), fmt(p.n, dec),
                p.z !== null ? fmt(p.z, dec) : "—", p.code ?? "",
              ]),
            },
            ...(points.length > 500
              ? { note: t3(L(
                `عُرضت أول 500 نقطة من ${points.length}؛ القائمة الكاملة في Excel.`,
                `500 premiers points sur ${points.length} ; liste complète dans Excel.`,
                `First 500 of ${points.length} points; full list in Excel.`)) }
              : {}),
          }] : []),
          ...(expenses.length > 0 ? [{
            heading: t3(L("المصاريف", "Dépenses", "Expenses")),
            table: {
              headers: [
                t3(L("الوصف", "Description", "Description")),
                t3(L("الصنف", "Catégorie", "Category")),
                t3(L("التاريخ", "Date", "Date")),
                t3(L("المبلغ (دج)", "Montant (DA)", "Amount (DA)")),
              ],
              rows: expenses.map((e) => [
                e.label,
                t3(CATEGORY_LABELS[e.category as ExpenseCategory] ?? CATEGORY_LABELS.other),
                e.date ? formatDate(lang, e.date) : "—",
                fmt(e.amount, 2),
              ]),
              totals: ["", "", t3(L("المجموع", "Total", "Total")), fmt(summary.total, 2)],
            },
          }] : []),
          ...(attachments.length > 0 ? [{
            heading: t("المرفقات والصور"),
            rows: attachments.map((a) => [a.name, formatDate(lang, a.createdAt)] as [string, string]),
          }] : []),
        ],
        signatureLabel: t3(L("توقيع المسّاح", "Signature du géomètre", "Surveyor signature")),
        footerText: "TOPOX · مسّاحي",
        rtl: lang === "ar",
        print: {
          companyName: state.settings.companyName || undefined,
          logoUrl: state.settings.companyLogoUrl,
        },
      }]);
    } catch {
      setError(t3(L(
        "تعذّر إنشاء PDF، حاول مرة أخرى.",
        "Échec de création du PDF, réessayez.",
        "Could not create the PDF — try again.")));
    } finally {
      setBusy(false);
    }
  };

  const exportExcel = () => {
    downloadXlsx(`${project.name}-project.xlsx`, [
      {
        name: t3(L("المشروع", "Projet", "Project")),
        rtl: lang === "ar", colWidths: [28, 52],
        rows: [
          [t3(L("تقرير المشروع", "Rapport de projet", "Project report")), project.name],
          ...meta,
          [t3(L("النقاط المرفوعة", "Points levés", "Surveyed points")), points.length],
          [t3(L("مجموع المصاريف (دج)", "Total des dépenses (DA)", "Total expenses (DA)")), summary.total],
          ...(summary.budget !== null
            ? [[t3(L("المبلغ المتفق عليه (دج)", "Montant convenu (DA)", "Agreed amount (DA)")), summary.budget]]
            : []),
          ...(summary.remaining !== null
            ? [[t3(L("المتبقي (دج)", "Reste (DA)", "Remaining (DA)")), summary.remaining]]
            : []),
        ],
      },
      {
        name: t("النقاط"), rtl: lang === "ar",
        colWidths: [16, 18, 18, 14, 14, 18, 14, 30],
        rows: [
          ["Name", "E (m)", "N (m)", "Z (m)", "Code", "Layer", "Source", "Description"],
          ...points.map((p) => [
            p.name, p.e, p.n, p.z, p.code ?? "", p.layer ?? "",
            p.source ?? "", p.description ?? "",
          ]),
        ],
      },
      {
        name: t3(L("المصاريف", "Dépenses", "Expenses")), rtl: lang === "ar",
        colWidths: [34, 20, 16, 18, 34],
        rows: [
          [t3(L("الوصف", "Description", "Description")),
            t3(L("الصنف", "Catégorie", "Category")),
            t3(L("التاريخ", "Date", "Date")),
            t3(L("المبلغ (دج)", "Montant (DA)", "Amount (DA)")),
            t3(L("ملاحظات", "Notes", "Notes"))],
          ...expenses.map((e) => [
            e.label,
            t3(CATEGORY_LABELS[e.category as ExpenseCategory] ?? CATEGORY_LABELS.other),
            e.date, e.amount, e.notes,
          ]),
          ["", "", t3(L("المجموع", "Total", "Total")), summary.total, ""],
        ],
      },
      {
        name: t("المرفقات والصور"), rtl: lang === "ar", colWidths: [44, 20, 18],
        rows: [
          [t3(L("الملف", "Fichier", "File")), t3(L("النوع", "Type", "Type")),
            t3(L("التاريخ", "Date", "Date"))],
          ...attachments.map((a) => [a.name, a.mimeType, a.createdAt.slice(0, 10)]),
        ],
      },
    ]);
  };

  return (
    <Card>
      <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
        <FileText size={20} aria-hidden className="text-[var(--accent-ink)]" />
        {t3(L("تقرير المشروع الاحترافي", "Rapport de projet professionnel", "Professional project report"))}
      </h2>
      <p data-hint className="mb-3 text-sm text-[var(--dim)]">
        {t3(L(
          "ملخص المشروع والعميل والتقدم والنقاط والمصاريف والمرفقات في ملف واحد جاهز للزبون أو الأرشيف.",
          "Résumé du projet, client, avancement, points, dépenses et pièces jointes dans un seul fichier.",
          "Project summary, client, progress, points, expenses and attachments in one client-ready file.",
        ))}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button" disabled={busy} onClick={() => void exportPdf()}
          aria-label={t3(L("تصدير تقرير المشروع PDF", "Exporter le rapport en PDF", "Export project report as PDF"))}
          className="flex min-h-11 items-center gap-2 rounded-full bg-[var(--navy)] px-5 font-bold text-[var(--on-navy)] disabled:opacity-40 active:scale-95"
        >
          <FileText size={18} aria-hidden /> PDF
        </button>
        <button
          type="button" onClick={exportExcel}
          aria-label={t3(L("تصدير بيانات المشروع Excel", "Exporter le projet en Excel", "Export project data as Excel"))}
          className="flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 font-bold text-[var(--on-accent)] active:scale-95"
        >
          <FileSpreadsheet size={18} aria-hidden /> Excel
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
