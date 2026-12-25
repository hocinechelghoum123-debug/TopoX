// Small always-loaded subscription pieces (status label, home banner,
// preview-mode exit bar) split from Subscription.tsx so the full
// subscription screen can lazy-load without delaying first paint or
// trapping the owner in preview mode.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BellRing, Eye } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import type { State, Subscription } from "../lib";

export function statusLabel(sub: Subscription, t: (s: string) => string): string {
  if (!sub.previewMode) return t("وضع المالك — وصول كامل");
  switch (sub.status) {
    case "pro": return t("Pro مفعّل");
    case "trial": return `${t("التجربة المجانية")} • ${sub.daysLeft ?? 0} ${t("أيام متبقية")}`;
    case "expired": return t("انتهت التجربة المجانية");
    default: return t("الخطة المجانية");
  }
}

/** Home reminder: trial day 5+ (≤2 days left) or expired. */
export function SubscriptionBanner({ state, onOpen }: { state: State; onOpen: () => void }) {
  const { t } = useT();
  const sub = state.settings.subscription;
  const endingSoon = sub.status === "trial" && (sub.daysLeft ?? 99) <= 2;
  const expired = sub.status === "expired";
  if (!endingSoon && !expired) return null;
  return (
    <div className="mt-4 flex items-center gap-3 rounded-[var(--radius)] bg-[var(--navy)] p-4 text-[var(--on-navy)] shadow-sm">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
        <BellRing size={22} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-snug">
          {expired
            ? t("انتهت تجربتك المجانية")
            : sub.daysLeft === 1
              ? t("اليوم الأخير من تجربتك المجانية")
              : t("تجربتك المجانية تقترب من النهاية")}
        </p>
        <p className="text-sm text-[var(--on-navy)]/80">
          {expired
            ? t("بياناتك محفوظة كلها. فعّل Pro لاستعادة قراءة DXF والتقارير والمشاريع غير المحدودة.")
            : `${sub.daysLeft ?? 0} ${t("أيام متبقية")} — ${t("فعّل Pro حتى لا تتوقف مزاياك.")}`}
        </p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] active:scale-95"
      >
        {t("فعّل Pro")}
      </button>
    </div>
  );
}

/** Floating, always-visible way out of preview mode. */
export function PreviewBar({ state }: { state: State }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const sub = state.settings.subscription;
  const exit = useMutation({
    mutationFn: () => api.setPreviewMode({ enabled: false }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: () => {},
  });
  if (!sub.previewMode) return null;
  return (
    <div className="no-print fixed inset-x-4 bottom-safe-offset-32 z-40 mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-[var(--navy)] p-3 text-[var(--on-navy)] shadow-xl ring-1 ring-white/20">
      <Eye size={22} aria-hidden className="shrink-0 text-[var(--accent)]" />
      <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">
        {t("وضع المعاينة مفعّل")} — {statusLabel(sub, t)}
      </p>
      <button
        type="button"
        onClick={() => exit.mutate()}
        disabled={exit.isPending}
        className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50 active:scale-95"
      >
        {t("إنهاء المعاينة")}
      </button>
    </div>
  );
}
