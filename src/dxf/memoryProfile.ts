// Memory profile for huge CAD files (BENCHMARKS MRU: 26 MB DWG ->
// 221 MB DXF, iOS Safari tab kill «A problem repeatedly occurred»
// even after the panel/render churn fixes). The remaining peak is
// retention: WASM heap + 221 MB DXF bytes + block definitions +
// ~32k rendered entity objects + 50k collected points + a retained
// 221 MB Blob + always-on snap/points memos on the main thread.
// On constrained devices (iOS/iPadOS Safari has a hard per-tab
// memory ceiling regardless of device RAM) huge files therefore
// parse with much lower caps, and a crash-loop guard drops to a
// safe profile when a previous open never reached a stable draw.

export interface HugeParseCaps {
  geo: number;
  text: number;
  pointRender: number;
  collected: number;
  vertexTotal: number;
  ptsPerPoly: number;
  blockEntities: number;
  blockPairs: number;
  paper: number;
}

/** Desktop / unconstrained: the original fidelity caps. */
export const FULL_CAPS: HugeParseCaps = {
  geo: 24000, text: 3000, pointRender: 5000, collected: 50000,
  vertexTotal: 200000, ptsPerPoly: 1024, blockEntities: 30000,
  blockPairs: 600000, paper: 3000,
};

/** iOS / low-memory: ~12k rendered entities total, 8k points. */
export const CONSTRAINED_CAPS: HugeParseCaps = {
  geo: 9000, text: 1200, pointRender: 1800, collected: 8000,
  vertexTotal: 60000, ptsPerPoly: 256, blockEntities: 8000,
  blockPairs: 150000, paper: 1000,
};

/** After a detected crash loop: half again. Still a real drawing. */
export const SAFE_CAPS: HugeParseCaps = {
  geo: 4500, text: 600, pointRender: 900, collected: 3000,
  vertexTotal: 30000, ptsPerPoly: 128, blockEntities: 3000,
  blockPairs: 60000, paper: 500,
};

export type MemoryProfile = "full" | "constrained" | "safe";

export function capsForProfile(profile: MemoryProfile): HugeParseCaps {
  return profile === "safe" ? SAFE_CAPS
    : profile === "constrained" ? CONSTRAINED_CAPS : FULL_CAPS;
}

interface NavLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

/** iOS/iPadOS (incl. iPad desktop-UA) or a low-memory device. */
export function isConstrainedDevice(nav: NavLike): boolean {
  const ua = nav.userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) return true;
  return false;
}

export function detectMemoryProfile(
  nav: NavLike, crashLoop: boolean,
): MemoryProfile {
  if (crashLoop) return "safe";
  return isConstrainedDevice(nav) ? "constrained" : "full";
}

// ----- Crash-loop guard -----
// Set before opening a large file, cleared once the drawing has
// drawn stably (or on error/cancel/close/unmount). If the reader
// mounts and a fresh flag is still present, the previous session
// died mid-open (iOS memory kill leaves no error) -> safe profile
// + an honest notice, instead of crashing the same way forever.
export const OPEN_ATTEMPT_KEY = "topox-cad-open-attempt-v1";
const ATTEMPT_FRESH_MS = 15 * 60_000;
/** Only files big enough to kill a tab arm the guard. */
export const GUARD_MIN_BYTES = 8 * 1024 * 1024;

export interface OpenAttempt { name: string; size: number; ts: number }

export function parseOpenAttempt(
  raw: string | null, now: number,
): OpenAttempt | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<OpenAttempt>;
    if (typeof v.name !== "string" || typeof v.size !== "number"
      || typeof v.ts !== "number") return null;
    if (now - v.ts > ATTEMPT_FRESH_MS || v.ts > now + 60_000) return null;
    return { name: v.name, size: v.size, ts: v.ts };
  } catch {
    return null;
  }
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Previous session died opening a large file? Consumes the flag. */
export function consumeCrashLoopFlag(now = Date.now()): OpenAttempt | null {
  const s = storage();
  if (!s) return null;
  const attempt = parseOpenAttempt(s.getItem(OPEN_ATTEMPT_KEY), now);
  try { s.removeItem(OPEN_ATTEMPT_KEY); } catch { /* ignore */ }
  return attempt;
}

export function armOpenAttempt(name: string, size: number): void {
  if (size < GUARD_MIN_BYTES) return;
  try {
    storage()?.setItem(
      OPEN_ATTEMPT_KEY, JSON.stringify({ name, size, ts: Date.now() }),
    );
  } catch { /* quota: guard is best-effort */ }
}

export function clearOpenAttempt(): void {
  try { storage()?.removeItem(OPEN_ATTEMPT_KEY); } catch { /* ignore */ }
}
