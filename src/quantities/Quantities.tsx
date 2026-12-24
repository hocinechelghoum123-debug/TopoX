// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { FileSpreadsheet, Pencil } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { fmt, fmtDA, parseNum, type Job, type Project, type QuantityItem, type State } from "../lib";
import { AddButton, Card, DeleteButton, EmptyState, ErrorText, ExampleBadge, Field, Modal, PrimaryButton, ResultRow, ScreenHeader, inputClass, numInputClass } from "../ui";
import { ProjectSelect } from "../notes/Notes";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";
import { downloadXlsx } from "../export/xlsx";

function jobTotal(items: QuantityItem[], jobId: number): number {
  return items.filter((i) => i.jobId === jobId).reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
}

function JobForm({
  job, projects, onClose, onSaved,
}: {
  job: Job | null;
  projects: Project[];
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [name, setName] = useState(job?.name ?? "");
  const [projectId, setProjectId] = useState(job?.projectId != null ? String(job.projectId) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveJob({
      id: job?.id ?? null, name: name.trim(),
      projectId: projectId ? Number(projectId) : null,
    }),
    onSuccess: ({ id }) => { invalidate(); onSaved(id); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  return (
    <Modal title={job ? t("تعديل العمل") : t("عمل جديد")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError(t("اسم العمل مطلوب.")); return; }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("اسم العمل *")}>
          <input {...FIELDS.saveJob.name} aria-label={t("اسم العمل")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: تسوية قطعة — المدية")} className={inputClass} />
        </Field>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={t("المشروع المرتبط")} />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{job ? t("حفظ") : t("إنشاء العمل")}</PrimaryButton>
      </form>
    </Modal>
  );
}

export function QuantitiesScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const [jobForm, setJobForm] = useState(false);
  const grand = state.jobs.reduce((sum, j) => sum + jobTotal(state.quantityItems, j.id), 0);
  return (
    <div className="pt-2">
      <ScreenHeader
        title={t("الكميات والمواد")}
        subtitle={t("بنود × أسعار بالدينار الجزائري — Quantités")}
        onBack={() => go({ kind: "home" })}
        action={<AddButton label={t("عمل جديد")} onClick={() => setJobForm(true)} />}
      />
      {state.jobs.length === 0 ? (
        <EmptyState
          title={t("لا أعمال بعد")}
          body={t("أنشئ عملاً جديداً ثم أضف بنوده: حفر، نقل أتربة، خرسانة… مع الكمية وسعر الوحدة، ويُحسب المجموع تلقائياً.")}
          actionLabel={t("عمل جديد")}
          onAction={() => setJobForm(true)}
        />
      ) : (
        <div className="space-y-3">
          {state.jobs.map((j) => {
            const items = state.quantityItems.filter((i) => i.jobId === j.id);
            return (
              <button
                key={j.id}
                type="button"
                onClick={() => go({ kind: "job", id: j.id })}
                className="block w-full rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-1 ring-[var(--border)] active:scale-[0.99]"
                aria-label={t(`فتح عمل ${j.name}`)}
              >
                <span className="flex flex-wrap items-center gap-2 text-lg font-bold">
                  {j.name}
                  {j.isExample && <ExampleBadge />}
                </span>
                <span className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-sm text-[var(--dim)]">
                  <span>{items.length} {t("بند")}</span>
                  <span className="num text-lg font-bold text-[var(--text)]">{fmtDA(jobTotal(state.quantityItems, j.id), lang)}</span>
                </span>
              </button>
            );
          })}
          <Card>
            <ResultRow label={t("مجموع كل الأعمال")} value={fmtDA(grand, lang)} strong />
          </Card>
        </div>
      )}
      {jobForm && (
        <JobForm
          job={null}
          projects={state.projects}
          onClose={() => setJobForm(false)}
          onSaved={(id) => { setJobForm(false); go({ kind: "job", id }); }}
        />
      )}
    </div>
  );
}

function QuantityItemForm({
  item, jobId, onClose,
}: {
  item: QuantityItem | null;
  jobId: number;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const invalidate = useInvalidate();
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState(item?.unit ?? "m³");
  const [qty, setQty] = useState(item ? String(item.qty) : "");
  const [price, setPrice] = useState(item ? String(item.unitPrice) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveQuantityItem({
      id: item?.id ?? null, jobId, name: name.trim(), unit: unit.trim(),
      qty: parseNum(qty), unitPrice: parseNum(price),
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteQuantityItem({ id: item?.id ?? 0 }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحذف، حاول مرة أخرى.")),
  });
  const lineTotal = parseNum(qty) * parseNum(price);
  return (
    <Modal title={item ? t("تعديل البند") : t("بند جديد")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError(t("اسم البند مطلوب.")); return; }
          if (!unit.trim()) { setError(t("الوحدة مطلوبة، مثل m³ أو رحلة.")); return; }
          if (!Number.isFinite(parseNum(qty)) || parseNum(qty) < 0) { setError(t("الكمية يجب أن تكون رقماً موجباً.")); return; }
          if (!Number.isFinite(parseNum(price)) || parseNum(price) < 0) { setError(t("سعر الوحدة يجب أن يكون رقماً موجباً بالدينار.")); return; }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("اسم البند *")}>
          <input {...FIELDS.saveQuantityItem.name} aria-label={t("اسم البند")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: حفر وتسوية (terrassement)")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("الوحدة")}>
            <input {...FIELDS.saveQuantityItem.unit} aria-label={t("وحدة البند")} value={unit} onChange={(e) => setUnit(e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("الكمية")}>
            <input inputMode="decimal" dir="ltr" aria-label={t("كمية البند")} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="120" className={numInputClass} />
          </Field>
          <Field label={t("سعر الوحدة (دج)")}>
            <input inputMode="decimal" dir="ltr" aria-label={t("سعر وحدة البند بالدينار")} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="450" className={numInputClass} />
          </Field>
        </div>
        {Number.isFinite(lineTotal) && (
          <p className="text-sm text-[var(--dim)]">
            {t("مجموع البند:")} <span className="num font-bold text-[var(--text)]">{fmtDA(lineTotal, lang)}</span>
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{t("حفظ البند")}</PrimaryButton>
        {item && (
          <div className="flex justify-start pt-1">
            <DeleteButton label={t(`حذف بند ${item.name}`)} onDelete={() => remove.mutate()} />
          </div>
        )}
      </form>
    </Modal>
  );
}

export function JobDetail({ state, id, go }: { state: State; id: number; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const invalidate = useInvalidate();
  const job = state.jobs.find((j) => j.id === id);
  const [itemForm, setItemForm] = useState<QuantityItem | "new" | null>(null);
  const [editing, setEditing] = useState(false);
  const deleteJob = useMutation({
    mutationFn: () => api.deleteJob({ id }),
    onSuccess: () => { invalidate(); go({ kind: "quantities" }); },
    onError: () => {},
  });
  if (!job) {
    return (
      <div className="pt-2">
        <ScreenHeader title={t("العمل")} onBack={() => go({ kind: "quantities" })} />
        <EmptyState title={t("العمل غير موجود")} body={t("ربما حُذف.")} actionLabel={t("الكميات والمواد")} onAction={() => go({ kind: "quantities" })} />
      </div>
    );
  }
  const items = state.quantityItems.filter((i) => i.jobId === id);
  const total = jobTotal(state.quantityItems, id);
  const projectName = state.projects.find((p) => p.id === job.projectId)?.name;
  return (
    <div className="pt-2">
      <ScreenHeader
        title={job.name}
        subtitle={projectName ?? t("الكميات والمواد")}
        onBack={() => go({ kind: "quantities" })}
        action={
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t("تعديل العمل")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <Pencil size={20} aria-hidden />
          </button>
        }
      />
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("البنود")}</h2>
          <AddButton label={t("بند جديد")} onClick={() => setItemForm("new")} />
        </div>
        {items.length === 0 ? (
          <EmptyState
            title={t("لا بنود بعد")}
            body={t("أضف أول بند: الاسم، الوحدة، الكمية وسعر الوحدة بالدينار.")}
            actionLabel={t("بند جديد")}
            onAction={() => setItemForm("new")}
          />
        ) : (
          <Card className="!p-2">
            <ul className="divide-y divide-[var(--border)]">
              {items.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    onClick={() => setItemForm(i)}
                    className="block w-full px-2 py-3 text-start active:bg-[var(--surface-alt)]"
                    aria-label={t(`تعديل بند ${i.name}`)}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">{i.name}</span>
                      <span className="num shrink-0 font-bold">{fmtDA(i.qty * i.unitPrice, lang)}</span>
                    </span>
                    <span className="num block text-sm text-[var(--dim)]">
                      {fmt(i.qty, 2)} {i.unit} × {fmtDA(i.unitPrice, lang)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card>
          <ResultRow label={t("المجموع الإجمالي")} value={fmtDA(total, lang)} strong />
          <p className="pt-1 text-sm text-[var(--dim)]">{t("الأسعار بالدينار الجزائري (DA)، دون احتساب الرسوم.")}</p>
          <button
            type="button"
            disabled={items.length === 0}
            aria-label={t("تصدير الكميات Excel")}
            onClick={() => downloadXlsx(`${job.name}-quantities.xlsx`, [{
              name: t("الكميات"),
              rtl: lang === "ar",
              colWidths: [42, 14, 16, 20, 22],
              rows: [
                [t("البند"), t("الوحدة"), t("الكمية"), t("سعر الوحدة (دج)"), t("المبلغ (دج)")],
                ...items.map((i) => [
                  i.name, i.unit,
                  { value: i.qty, decimals: 2 },
                  { value: i.unitPrice, money: true },
                  { value: i.qty * i.unitPrice, money: true },
                ]),
                [{ value: t("المجموع الإجمالي"), bold: true }, "", "", "",
                  { value: total, money: true }],
              ],
            }])}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-[var(--on-navy)] active:scale-[0.98] disabled:opacity-40"
          >
            <FileSpreadsheet size={19} aria-hidden /> {t("تنزيل Excel")}
          </button>
        </Card>
        <div className="flex justify-start">
          <DeleteButton label={t(`حذف عمل ${job.name}`)} onDelete={() => deleteJob.mutate()} />
        </div>
      </div>
      {itemForm && (
        <QuantityItemForm
          item={itemForm === "new" ? null : itemForm}
          jobId={id}
          onClose={() => setItemForm(null)}
        />
      )}
      {editing && (
        <JobForm job={job} projects={state.projects} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      )}
    </div>
  );
}

// ---------------- Equipment ----------------
