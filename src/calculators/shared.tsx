// Split from Calculators.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Save } from "lucide-react";
import { api } from "../api";
import { queueCalculation } from "../shared/offline";
import { useT } from "../i18n";
import { dmsToDecimal, isValidDMS, parseNum, type AngleUnit } from "../lib";
import { ErrorText, Field, PrimaryButton, numInputClass } from "../ui";


export function NumField({
  label, value, onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <input
        inputMode="decimal"
        dir="ltr"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0.000"
        className={numInputClass}
      />
    </Field>
  );
}

export function FormulaBox({ children }: { children: string }) {
  return (
    <p dir="ltr" className="num rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-left text-sm text-[var(--dim)] ring-1 ring-[var(--border)]">
      {children}
    </p>
  );
}

/** Numbered worked steps with the user's values substituted in. */
export function StepsBox({ steps }: { steps: string[] }) {
  const { t } = useT();
  if (steps.length === 0) return null;
  return (
    <div className="rounded-xl bg-[var(--surface-alt)] px-3 py-2 ring-1 ring-[var(--border)]">
      <p className="mb-1 text-sm font-bold text-[var(--text)]">{t("خطوات الحساب")}</p>
      <ol dir="ltr" className="num list-decimal space-y-0.5 ps-5 text-left text-sm text-[var(--dim)]">
        {steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
    </div>
  );
}

export function useSaveCalc(onSaved: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      type: string; title: string;
      inputs: Record<string, string | number | undefined>;
      results: Record<string, string | number | undefined>;
    }) => {
      const clean = (o: Record<string, string | number | undefined>) =>
        Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Record<string, string | number>;
      const payload = { ...args, inputs: clean(args.inputs), results: clean(args.results) };
      // Offline field mode: queue on-device, sent on reconnect.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueCalculation(payload);
        return Promise.resolve({ id: 0, queued: true });
      }
      return api.saveCalculation(payload).catch((error: unknown) => {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          queueCalculation(payload);
          return { id: 0, queued: true };
        }
        throw error;
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      onSaved();
    },
    onError: () => {},
  });
}

export function SaveBar({
  valid, onSave, saved, error, onViewReports,
}: {
  valid: boolean;
  onSave: () => void;
  saved: boolean;
  error: boolean;
  onViewReports: () => void;
}) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <PrimaryButton onClick={onSave} disabled={!valid}>
        <Save size={20} aria-hidden />
        {t("حفظ في التقارير")}
      </PrimaryButton>
      {saved && (
        <p role="status" className="flex items-center justify-center gap-2 text-sm font-semibold text-[var(--success)]">
          <Check size={18} aria-hidden />
          {t("تم الحفظ.")}
          <button type="button" onClick={onViewReports} className="min-h-0 font-bold underline">
            {t("عرض التقارير")}
          </button>
        </p>
      )}
      {error && <ErrorText>{t("تعذّر الحفظ، حاول مرة أخرى.")}</ErrorText>}
      {!valid && <p className="text-center text-sm text-[var(--dim)]">{t("أدخل قيماً صحيحة في كل الحقول لتظهر النتيجة.")}</p>}
    </div>
  );
}



export function AngleField({
  label, unit, onChange, touch,
}: {
  label: string;
  unit: AngleUnit;
  onChange: (deg: number) => void;
  touch: () => void;
}) {
  const { t } = useT();
  const [d, setD] = useState("");
  const [m, setM] = useState("");
  const [s, setS] = useState("");
  const [decVal, setDecVal] = useState("");
  const emit = (nd: string, nm: string, ns: string, ndec: string) => {
    touch();
    if (unit === "dms") {
      const v = [nd, nm, ns].map(parseNum);
      onChange(isValidDMS(v[0] ?? NaN, v[1] ?? NaN, v[2] ?? NaN)
        ? dmsToDecimal(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) : NaN);
    } else {
      onChange(parseNum(ndec));
    }
  };
  if (unit === "decimal") {
    return (
      <NumField
        label={`${label} (°)`}
        value={decVal}
        onChange={(v) => { setDecVal(v); emit(d, m, s, v); }}
      />
    );
  }
  return (
    <div>
      <span className="mb-1 block text-sm font-semibold text-[var(--text)]">{label} (DMS)</span>
      <div className="grid grid-cols-3 gap-2">
        <NumField label={t("درجة °")} value={d} onChange={(v) => { setD(v); emit(v, m, s, decVal); }} />
        <NumField label={t("دقيقة ′")} value={m} onChange={(v) => { setM(v); emit(d, v, s, decVal); }} />
        <NumField label={t("ثانية ″")} value={s} onChange={(v) => { setS(v); emit(d, m, v, decVal); }} />
      </div>
    </div>
  );
}

export function PointFields({
  title, e, n, setE, setN, touch,
}: {
  title: string;
  e: string; n: string;
  setE: (v: string) => void; setN: (v: string) => void;
  touch: () => void;
}) {
  const { t } = useT();
  return (
    <div>
      <h2 className="mb-3 font-bold text-[var(--text)]">{t(title)}</h2>
      <div className="grid grid-cols-2 gap-3">
        <NumField label="E (m)" value={e} onChange={(v) => { setE(v); touch(); }} />
        <NumField label="N (m)" value={n} onChange={(v) => { setN(v); touch(); }} />
      </div>
    </div>
  );
}

export function Toggle<T extends string>({
  options, value, onChange, ariaLabel,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  const { t } = useT();
  return (
    <div className={`grid gap-2 ${options.length === 2 ? "grid-cols-2" : "grid-cols-3"}`} role="tablist" aria-label={t(ariaLabel)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-xl px-3 py-3 font-bold ring-1 transition active:scale-[0.98] ${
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

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  const { t } = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs sm:text-sm">
        <thead>
          <tr className="border-b border-[var(--border)] text-[var(--dim)]">
            {head.map((h, i) => (
              <th key={i} className="num py-1.5 pe-2 text-start font-semibold">{t(h)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[var(--border)]/60 last:border-0">
              {row.map((cell, j) => (
                <td key={j} className={`num py-1.5 pe-2 ${j === 0 ? "font-bold" : ""}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MethodNote({ children }: { children: string }) {
  const { t } = useT();
  return <p className="text-sm text-[var(--dim)]">{t(children)}</p>;
}

export const fin = (...vals: number[]) => vals.every(Number.isFinite);

// ---------- 1. Intersection bearing × bearing ----------
