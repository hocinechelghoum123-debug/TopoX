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
// - DWG→DXF conversion uses the LibreDWG engine embedded in the app
//   (precached), so opening a DWG never needs a connection.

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
  /** Idempotency key, assigned at queue time and stored on the saved
   *  report: if the tab dies after saving but before dequeuing, the
   *  next flush recognises the report instead of duplicating it. */
  id: string;
  type: string;
  title: string;
  inputs: Record<string, string | number>;
  results: Record<string, string | number>;
  queuedAt: string;
}

function newQueueId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Validate/normalise a parsed queue. Malformed entries are dropped
 *  (they can never be delivered); legacy entries without an id get a
 *  deterministic one so re-flushes still dedupe. Pure for tests. */
export function normalizeQueue(parsed: unknown): QueuedCalculation[] {
  if (!Array.isArray(parsed)) return [];
  const out: QueuedCalculation[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const q = item as Partial<QueuedCalculation>;
    if (typeof q.type !== "string" || typeof q.title !== "string") continue;
    if (!q.inputs || typeof q.inputs !== "object" || Array.isArray(q.inputs)) continue;
    if (!q.results || typeof q.results !== "object" || Array.isArray(q.results)) continue;
    const queuedAt = typeof q.queuedAt === "string" ? q.queuedAt : new Date(0).toISOString();
    const id = typeof q.id === "string" && q.id
      ? q.id
      : `legacy-${queuedAt}-${q.type}-${q.title}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id, type: q.type, title: q.title,
      inputs: q.inputs, results: q.results, queuedAt,
    });
  }
  return out;
}

/** Queue without one delivered item. Pure for tests. */
export function removeQueued(
  queue: QueuedCalculation[], id: string,
): QueuedCalculation[] {
  return queue.filter((q) => q.id !== id);
}

export function readQueue(): QueuedCalculation[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    return normalizeQueue(raw ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedCalculation[]): void {
  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  window.dispatchEvent(new Event("massahi:queue-changed"));
}

export function queueCalculation(
  item: Omit<QueuedCalculation, "queuedAt" | "id">,
): number {
  const queue = [
    ...readQueue(),
    { ...item, id: newQueueId(), queuedAt: new Date().toISOString() },
  ];
  // Honest failure: if the queue cannot be persisted (storage full),
  // the caller must hear about it instead of showing "saved" for a
  // report that exists nowhere.
  writeQueue(queue);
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

let flushing: Promise<number> | null = null;

/** Send queued calculation reports; returns how many were delivered.
 *  Each delivered item is dequeued immediately (re-reading the queue
 *  so items another tab added meanwhile survive), and delivery is
 *  idempotent via the queue id -- an interrupted flush therefore
 *  neither loses nor duplicates reports. Concurrent flushes share
 *  one run. */
export function flushQueue(): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    for (const item of readQueue()) {
      try {
        await api.saveCalculation({
          type: item.type, title: item.title,
          inputs: item.inputs, results: item.results,
          queueId: item.id,
        });
      } catch {
        continue; // stays queued for the next reconnect
      }
      sent += 1;
      try {
        writeQueue(removeQueued(readQueue(), item.id));
      } catch {
        // Dequeue failed (storage full): the idempotency key makes
        // the next flush a no-op for this item, so nothing duplicates.
      }
    }
    return sent;
  })().finally(() => { flushing = null; });
  return flushing;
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
        {t("أنت غير متصل. الحاسبات والمشاريع المحفوظة وقراءة DXF وDWG تعمل على جهازك دون إنترنت، والتقارير المحفوظة الآن تُرسل عند عودة الاتصال.")}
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
