// Offline field mode (P0).
//
// What works without a connection, honestly:
// - Standalone build: data already lives on-device (localStorage +
//   IndexedDB, see src/api.ts), so the app works offline once the page
//   itself has loaded. A cold start still needs the page once.
// - The last loaded state is cached on-device (localStorage) and shown
//   while fresh state loads, labelled with its cache time.
// - Calculators compute locally; DXF reading/measuring is local.
// - Saving a calculation report while offline queues it on-device and
//   sends it automatically when the connection returns.
// - DWG→DXF first conversion downloads the LibreDWG engine once and
//   therefore needs a connection the first time (stated in the banner).

import { useEffect, useState } from "react";
import { CloudOff, Wifi } from "lucide-react";
import { useT } from "../i18n";
import type { State } from "../lib";
import { api } from "../api";

const STATE_CACHE_KEY = "massahi-state-cache-v1";
const QUEUE_KEY = "massahi-calc-queue-v1";

export function useOnline(): boolean {
  const [online, setOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

export function cacheState(state: State): void {
  try {
    window.localStorage.setItem(
      STATE_CACHE_KEY,
      JSON.stringify({ cachedAt: new Date().toISOString(), state }),
    );
  } catch {
    // storage full/unavailable — offline cache is best-effort
  }
}

export function readCachedState(): { cachedAt: string; state: State } | null {
  try {
    const raw = window.localStorage.getItem(STATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { cachedAt?: unknown; state?: unknown };
    if (typeof parsed.cachedAt !== "string" || !parsed.state) return null;
    const state = parsed.state as State;
    // A cache from an older app version must never crash boot:
    // require the core shape, default every later collection.
    if (!Array.isArray(state.projects) || !state.settings) return null;
    state.clients ??= [];
    state.attachments ??= [];
    state.projectEvents ??= [];
    state.benchmarks ??= [];
    state.siteNotes ??= [];
    state.points ??= [];
    state.notes ??= [];
    state.tasks ??= [];
    state.calculations ??= [];
    state.jobs ??= [];
    state.quantityItems ??= [];
    state.equipment ??= [];
    state.library ??= [];
    state.sketches ??= [];
    return { cachedAt: parsed.cachedAt, state };
  } catch {
    return null;
  }
}

export interface QueuedCalculation {
  type: string;
  title: string;
  inputs: Record<string, string | number>;
  results: Record<string, string | number>;
  queuedAt: string;
}

export function readQueue(): QueuedCalculation[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedCalculation[]) : [];
  } catch {
    return [];
  }
}

export function queueCalculation(item: Omit<QueuedCalculation, "queuedAt">): number {
  const queue = [...readQueue(), { ...item, queuedAt: new Date().toISOString() }];
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // best-effort
  }
  window.dispatchEvent(new Event("massahi:queue-changed"));
  return queue.length;
}

export function usePendingCount(): number {
  const [count, setCount] = useState(() => readQueue().length);
  useEffect(() => {
    const update = () => setCount(readQueue().length);
    window.addEventListener("massahi:queue-changed", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("massahi:queue-changed", update);
      window.removeEventListener("online", update);
    };
  }, []);
  return count;
}

/** Send queued calculation reports; returns how many were delivered. */
export async function flushQueue(): Promise<number> {
  const queue = readQueue();
  if (queue.length === 0) return 0;
  const remaining: QueuedCalculation[] = [];
  let sent = 0;
  for (const item of queue) {
    try {
      await api.saveCalculation({
        type: item.type, title: item.title,
        inputs: item.inputs, results: item.results,
      });
      sent += 1;
    } catch {
      remaining.push(item);
    }
  }
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // best-effort
  }
  window.dispatchEvent(new Event("massahi:queue-changed"));
  return sent;
}

export function OnlineBadge() {
  const { t } = useT();
  const online = useOnline();
  const pending = usePendingCount();
  return (
    <span
      role="status"
      aria-label={online ? t("متصل") : t("غير متصل — وضع الميدان")}
      className={`flex h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold ring-1 active:scale-95 ${
        online
          ? "bg-[var(--surface)] text-[var(--success)] ring-[var(--border)]"
          : "bg-[var(--accent)] text-[var(--on-accent)] ring-[var(--accent)]"
      }`}
    >
      {online ? <Wifi size={16} aria-hidden /> : <CloudOff size={16} aria-hidden />}
      {online ? t("متصل") : t("غير متصل — وضع الميدان")}
      {pending > 0 && <span className="num">· {pending}</span>}
    </span>
  );
}

export function OfflineBanner({ cachedAt }: { cachedAt?: string | null }) {
  const { t } = useT();
  const online = useOnline();
  const pending = usePendingCount();
  if (online && !cachedAt) return null;
  return (
    <div
      role="status"
      className="no-print mt-3 rounded-2xl bg-[var(--accent)]/18 p-3.5 ring-1 ring-[var(--accent)]/60"
    >
      <p className="flex items-center gap-2 font-bold">
        <CloudOff size={18} aria-hidden className="shrink-0 text-[var(--accent-ink)]" />
        {t("وضع الميدان دون اتصال")}
        {pending > 0 && (
          <span className="text-sm font-semibold text-[var(--dim)]">
            · <span className="num">{pending}</span> {t("تقرير معلّق بانتظار الاتصال")}
          </span>
        )}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        {t("أنت غير متصل. الحاسبات والمشاريع المحفوظة وقراءة DXF تعمل على جهازك، والتقارير المحفوظة الآن تُرسل عند عودة الاتصال. أول تحويل DWG إلى DXF يحتاج اتصالاً لتحميل محرك التحويل مرة واحدة.")}
      </p>
      {cachedAt && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("بيانات محفوظة على الجهاز — آخر نسخة")}:{" "}
          <span className="num">{new Date(cachedAt).toLocaleString()}</span>
        </p>
      )}
    </div>
  );
}
