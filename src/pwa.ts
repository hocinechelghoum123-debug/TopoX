// PWA plumbing: service-worker registration, update detection,
// install prompt capture, and offline readiness of the engines
// (LibreDWG is embedded same-origin; pdf.js / Tesseract are CDN). Surveyors often have no phone
// coverage on site, so after one online load everything — app shell,
// lazy screens and engines — must keep working offline.

export interface EngineDef {
  id: "dwg" | "pdf" | "ocr";
  urls: string[];
}

// Exact pinned CDN files the app loads at runtime (mirrors in
// dwg.ts / PdfCanvas.tsx fall back to unpkg only if jsDelivr fails;
// the service worker runtime-caches whichever host actually served).
export const ENGINES: EngineDef[] = [
  {
    id: "dwg",
    urls: [
      // Whole engine is embedded same-origin and precached (JS +
      // gzip/base64 wasm data), so DWG opens with no internet at all
      // after the first app load. No CDN file is needed for DWG.
      "/engine/dist/libredwg-web.js",
      "/engine/wasm/libredwg-web.js",
      "/engine/libredwg-wasm-gzip.js",
    ],
  },
  {
    id: "pdf",
    urls: [
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    ],
  },
  {
    id: "ocr",
    urls: [
      "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
      "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
      "https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.0.0/tesseract-core-simd-lstm.wasm.js",
      "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    ],
  },
];

export type EngineStatus = Record<EngineDef["id"], boolean>;

let waitingWorker: ServiceWorker | null = null;
let deferredInstall: { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null = null;

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        // Ask the browser to keep our caches/data (field devices).
        void navigator.storage?.persist?.().catch(() => false);
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            // A new version is ready while an old one controls the
            // page: offer a refresh instead of silently going stale.
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              waitingWorker = installing;
              window.dispatchEvent(new Event("topox:update-ready"));
            }
          });
        });
        // Check for a newer build when the app regains focus online.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && navigator.onLine) {
            void registration.update().catch(() => undefined);
          }
        });
      })
      .catch(() => undefined); // offline support is best-effort
  });

  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

/** Activate the waiting new version and reload onto it. */
export function applyUpdate(): void {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    waitingWorker = null;
  } else {
    window.location.reload();
  }
}

export function captureInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstall = event as unknown as typeof deferredInstall;
    window.dispatchEvent(new Event("topox:install-available"));
  });
  window.addEventListener("appinstalled", () => {
    deferredInstall = null;
    window.dispatchEvent(new Event("topox:installed"));
  });
}

export function canInstall(): boolean {
  return deferredInstall !== null;
}

export async function promptInstall(): Promise<boolean> {
  if (!deferredInstall) return false;
  const prompt = deferredInstall;
  deferredInstall = null;
  await prompt.prompt();
  const choice = await prompt.userChoice.catch(() => ({ outcome: "dismissed" }));
  return choice.outcome === "accepted";
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** Which engines are already cached on this device (offline-ready). */
export async function engineStatus(): Promise<EngineStatus> {
  const status: EngineStatus = { dwg: false, pdf: false, ocr: false };
  if (!("caches" in window)) return status;
  for (const engine of ENGINES) {
    let ready = true;
    for (const url of engine.urls) {
      const hit = await caches.match(url).catch(() => undefined);
      if (!hit) { ready = false; break; }
    }
    status[engine.id] = ready;
  }
  return status;
}

/**
 * Download every engine file now (while there is coverage) into the
 * service-worker cache, so DWG/PDF/OCR work later with no network.
 * Returns per-engine success; partial failures are reported honestly.
 */
export async function prepareEnginesOffline(): Promise<EngineStatus> {
  const urls = ENGINES.flatMap((e) => e.urls);
  const controller = navigator.serviceWorker?.controller;
  if (controller) {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(resolve, 180_000);
      channel.port1.onmessage = () => {
        window.clearTimeout(timer);
        resolve();
      };
      controller.postMessage({ type: "CACHE_URLS", urls }, [channel.port2]);
    });
  } else if ("caches" in window) {
    // No controlling worker yet (very first load): fill the same
    // cache directly; the worker will serve from it once active.
    const cache = await caches.open("topox-engines-v1");
    await Promise.all(urls.map(async (url) => {
      try {
        if (!(await cache.match(url))) await cache.add(url);
      } catch { /* reported via status below */ }
    }));
  }
  return engineStatus();
}
