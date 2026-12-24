// Shared UI pieces: headers, fields, buttons, empty states, confirm-delete.

import { useState, type ReactNode } from "react";
import { ChevronRight, Plus, Search, Trash2, X } from "lucide-react";
import { useT } from "./i18n";
import { EmptyStateArt } from "./HomeArt";

export function ScreenHeader({
  title, subtitle, onBack, action,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  action?: ReactNode;
}) {
  const { t } = useT();
  return (
    <header className="no-print sticky top-0 z-20 -mx-4 mb-4 border-b border-[var(--border)] bg-[var(--bg)]/95 px-4 pb-3 pt-safe backdrop-blur">
      <div className="flex flex-wrap items-center gap-2 pt-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={t("رجوع")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] shadow-sm ring-1 ring-[var(--border)] active:scale-95"
          >
            <ChevronRight size={22} aria-hidden className="ltr:rotate-180" />
          </button>
        )}
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="truncate text-xl font-bold leading-snug text-[var(--text)]">{title}</h1>
          {subtitle && <p className="text-sm leading-snug text-[var(--dim)]">{subtitle}</p>}
        </div>
        {action}
      </div>
    </header>
  );
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)] shadow-sm active:scale-95"
    >
      <Plus size={18} aria-hidden />
      {label}
    </button>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[var(--radius)] bg-[var(--surface)] p-4 shadow-sm ring-1 ring-[var(--border)] ${className}`}>
      {children}
    </section>
  );
}

export function Field({
  label, children, hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-[var(--text)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[var(--dim)]">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/40";
export const numInputClass = `${inputClass} num text-left`;

export function PrimaryButton({
  children, onClick, disabled, type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-base font-bold text-[var(--on-accent)] shadow-sm transition active:scale-[0.98] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children, onClick, danger, disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold ring-1 transition active:scale-[0.98] disabled:opacity-50 ${
        danger
          ? "text-[var(--danger)] ring-[var(--danger)]/40"
          : "text-[var(--text)] ring-[var(--border)]"
      } bg-[var(--surface)]`}
    >
      {children}
    </button>
  );
}

export function ExampleBadge() {
  const { t } = useT();
  return (
    <span className="inline-block rounded-full bg-[var(--accent)]/20 px-2 py-0.5 text-xs font-semibold text-[var(--accent-ink)]">
      {t("مثال تدريبي")}
    </span>
  );
}

export function EmptyState({
  title, body, actionLabel, onAction,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-[var(--radius)] border-2 border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center">
      <EmptyStateArt />
      <p className="mt-2 text-lg font-bold text-[var(--text)]">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">{body}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-[var(--on-accent)] active:scale-95"
        >
          <Plus size={18} aria-hidden />
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/** Two-step delete: first tap arms it, second confirms. No dialogs needed. */
export function DeleteButton({
  label, onDelete, small,
}: {
  label: string;
  onDelete: () => void;
  small?: boolean;
}) {
  const { t } = useT();
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <button
        type="button"
        aria-label={label}
        onClick={() => setArmed(true)}
        className={`flex items-center gap-1 rounded-full font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95 ${
          small ? "px-3 py-1.5 text-sm" : "px-4 py-2.5"
        }`}
      >
        <Trash2 size={16} aria-hidden />
        {t("حذف")}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        onClick={onDelete}
        className="rounded-full bg-[var(--danger)] px-4 py-2.5 font-bold text-white active:scale-95"
      >
        {t("تأكيد الحذف")}
      </button>
      <button
        type="button"
        onClick={() => setArmed(false)}
        className="rounded-full px-3 py-2.5 font-semibold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
      >
        {t("إلغاء")}
      </button>
    </span>
  );
}

export function Modal({
  title, onClose, children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 pb-safe-offset-5 shadow-xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[var(--text)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("إغلاق")}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SearchBox({
  value, onChange, label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div className="relative">
      <Search
        size={20}
        aria-hidden
        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--dim)]"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={label}
        className={`${inputClass} ps-11`}
      />
    </div>
  );
}

export function ResultRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] py-2 last:border-0">
      <span className="text-sm text-[var(--dim)]">{label}</span>
      <span className={`num text-end ${strong ? "text-xl font-bold text-[var(--text)]" : "font-semibold text-[var(--text)]"}`}>
        {value}
      </span>
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-sm font-semibold text-[var(--danger)]">
      {children}
    </p>
  );
}
