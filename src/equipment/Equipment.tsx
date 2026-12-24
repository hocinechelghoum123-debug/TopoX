// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, HardHat, Pencil } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { CATEGORY_LABELS, daysUntil, formatDate, parseNum, type Equipment, type State } from "../lib";
import { AddButton, DeleteButton, EmptyState, ErrorText, ExampleBadge, Field, Modal, PrimaryButton, ScreenHeader, inputClass, numInputClass } from "../ui";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";

export function CalibrationBadge({ due }: { due: string }) {
  const { t, lang } = useT();
  const d = daysUntil(due);
  if (d === null) return null;
  if (d < 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger)] px-2 py-0.5 text-xs font-bold text-white">
        <AlertTriangle size={13} aria-hidden />
        {t("المعايرة متأخرة منذ")} {Math.abs(d)} {t("يوم —")} {formatDate(lang, due)}
      </span>
    );
  }
  if (d <= 30) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--on-accent)]">
        <CalendarClock size={13} aria-hidden />
        {t("المعايرة خلال")} {d} {t("يوم —")} {formatDate(lang, due)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800 dark:bg-green-900/40 dark:text-green-300">
      {t("المعايرة صالحة حتى")} {formatDate(lang, due)}
    </span>
  );
}

function EquipmentForm({
  item, onClose,
}: {
  item: Equipment | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [category, setCategory] = useState<Equipment["category"]>(item?.category ?? "total-station");
  const [name, setName] = useState(item?.name ?? "");
  const [model, setModel] = useState(item?.model ?? "");
  const [serial, setSerial] = useState(item?.serial ?? "");
  const [count, setCount] = useState(item ? String(item.count) : "1");
  const [calibrationDue, setCalibrationDue] = useState(item?.calibrationDue ?? "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveEquipment({
      id: item?.id ?? null, category, name: name.trim(), model, serial,
      count: Math.max(0, Math.floor(parseNum(count) || 0)),
      calibrationDue, notes,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteEquipment({ id: item?.id ?? 0 }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحذف، حاول مرة أخرى.")),
  });
  return (
    <Modal title={item ? t("تعديل الجهاز") : t("جهاز جديد")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError(t("اسم الجهاز مطلوب.")); return; }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("الصنف")}>
          <select aria-label={t("صنف الجهاز")} value={category} onChange={(e) => setCategory(e.target.value as Equipment["category"])} className={inputClass}>
            {(Object.keys(CATEGORY_LABELS) as Equipment["category"][]).map((c) => (
              <option key={c} value={c}>{t(CATEGORY_LABELS[c])}</option>
            ))}
          </select>
        </Field>
        <Field label={t("الاسم *")}>
          <input {...FIELDS.saveEquipment.name} aria-label={t("اسم الجهاز")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: محطة شاملة Topcon")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("الموديل")}>
            <input {...FIELDS.saveEquipment.model} aria-label={t("موديل الجهاز")} value={model} onChange={(e) => setModel(e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("الرقم التسلسلي")}>
            <input {...FIELDS.saveEquipment.serial} aria-label={t("الرقم التسلسلي للجهاز")} value={serial} onChange={(e) => setSerial(e.target.value)} className={`${inputClass} num`} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("العدد")}>
            <input inputMode="numeric" dir="ltr" aria-label={t("عدد الجهاز")} value={count} onChange={(e) => setCount(e.target.value)} className={numInputClass} />
          </Field>
          <Field label={t("تاريخ انتهاء المعايرة")}>
            <input type="date" aria-label={t("تاريخ انتهاء المعايرة")} value={calibrationDue} onChange={(e) => setCalibrationDue(e.target.value)} className={`${inputClass} num`} />
          </Field>
        </div>
        <Field label={t("ملاحظات")}>
          <textarea {...FIELDS.saveEquipment.notes} aria-label={t("ملاحظات الجهاز")} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder={t("حالة الجهاز، البطاريات، آخر صيانة…")} className={inputClass} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{t("حفظ الجهاز")}</PrimaryButton>
        {item && (
          <div className="flex justify-start pt-1">
            <DeleteButton label={t(`حذف جهاز ${item.name}`)} onDelete={() => remove.mutate()} />
          </div>
        )}
      </form>
    </Modal>
  );
}

export function EquipmentScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [form, setForm] = useState<Equipment | "new" | null>(null);
  const adjust = useMutation({
    mutationFn: (args: { id: number; delta: number }) => api.adjustEquipmentCount(args),
    onSuccess: invalidate,
    onError: () => {},
  });
  const categories = Object.keys(CATEGORY_LABELS) as Equipment["category"][];
  const totalUnits = state.equipment.reduce((s, e) => s + e.count, 0);
  return (
    <div className="pt-2">
      <ScreenHeader
        title={t("الأجهزة والمعدات")}
        subtitle={t(`${totalUnits} قطعة في المخزون — Équipement`)}
        onBack={() => go({ kind: "home" })}
        action={<AddButton label={t("جهاز جديد")} onClick={() => setForm("new")} />}
      />
      {state.equipment.length === 0 ? (
        <EmptyState
          title={t("المخزون فارغ")}
          body={t("أضف أجهزتك: محطة شاملة، GPS، ميزان، عاكسات وحوامل، مع تاريخ المعايرة لتنبيهك قبل انتهائها.")}
          actionLabel={t("جهاز جديد")}
          onAction={() => setForm("new")}
        />
      ) : (
        <div className="space-y-5">
          {categories.map((cat) => {
            const items = state.equipment.filter((e) => e.category === cat);
            if (items.length === 0) return null;
            const catCount = items.reduce((s, e) => s + e.count, 0);
            return (
              <section key={cat}>
                <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
                  <HardHat size={22} aria-hidden className="text-[var(--accent-ink)]" />
                  {t(CATEGORY_LABELS[cat])}
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs font-bold ring-1 ring-[var(--border)]">
                    {catCount}
                  </span>
                </h2>
                <div className="space-y-3">
                  {items.map((e) => {
                    const d = daysUntil(e.calibrationDue);
                    const overdue = d !== null && d < 0;
                    return (
                      <article
                        key={e.id}
                        className={`rounded-[var(--radius)] bg-[var(--surface)] p-4 shadow-sm ring-1 ${overdue ? "ring-2 ring-[var(--danger)]" : "ring-[var(--border)]"}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="flex flex-wrap items-center gap-2 font-bold leading-snug">
                              {e.name}
                              {e.isExample && <ExampleBadge />}
                            </h3>
                            <p className="text-sm text-[var(--dim)]">
                              {[e.model, e.serial && `S/N: ${e.serial}`].filter(Boolean).join(" • ") || "—"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setForm(e)}
                            aria-label={t(`تعديل جهاز ${e.name}`)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95"
                          >
                            <Pencil size={18} aria-hidden />
                          </button>
                        </div>
                        {e.calibrationDue && (
                          <p className="mt-2"><CalibrationBadge due={e.calibrationDue} /></p>
                        )}
                        {e.notes && <p className="mt-2 text-sm text-[var(--dim)]">{e.notes}</p>}
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--dim)]">{t("العدد في المخزون")}</span>
                          <span className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={t(`إنقاص عدد ${e.name}`)}
                              disabled={e.count <= 0 || adjust.isPending}
                              onClick={() => adjust.mutate({ id: e.id, delta: -1 })}
                              className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-bold ring-1 ring-[var(--border)] disabled:opacity-40 active:scale-95"
                            >
                              −
                            </button>
                            <span className="num w-10 text-center text-xl font-bold">{e.count}</span>
                            <button
                              type="button"
                              aria-label={t(`زيادة عدد ${e.name}`)}
                              disabled={adjust.isPending}
                              onClick={() => adjust.mutate({ id: e.id, delta: 1 })}
                              className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent)] text-xl font-bold text-[var(--on-accent)] disabled:opacity-40 active:scale-95"
                            >
                              +
                            </button>
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {form && (
        <EquipmentForm item={form === "new" ? null : form} onClose={() => setForm(null)} />
      )}
    </div>
  );
}

// ---------------- Library ----------------
