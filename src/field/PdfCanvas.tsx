// Lightweight PDF page renderer (PDF.js loaded on demand).
//
// Why not the SDK PdfViewer: it bundles all of pdfjs-dist (~1.44 MB)
// into the single-file app bundle, which made cold start on iPhone
// hang on a blank screen (2026-12-24). The runtime bundler does not
// code-split, so React.lazy cannot keep those bytes out of the
// initial download. Instead PDF.js is fetched from a pinned CDN the
// first time a PDF is actually opened — the same pattern this app
// already uses for the LibreDWG engine and Tesseract OCR. First PDF
// open therefore needs a connection; that is stated in the loading
// and error text, and the PDF bytes themselves never leave the
// device (fetched from the local blob/library URL, rendered to
// canvas, never a nested document).

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";

export interface PdfCanvasLabels {
  loading: string;
  loadError: string;
  pageError: string;
  previousPage: string;
  nextPage: string;
  retry: string;
  pageIndicator: (page: number, total: number) => string;
  navigationAriaLabel: string;
  pageAriaLabel: (page: number, total: number) => string;
}

interface PdfPageProxy {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void>; cancel: () => void };
}
interface PdfDocumentProxy {
  numPages: number;
  getPage: (page: number) => Promise<PdfPageProxy>;
  destroy: () => Promise<void>;
}
interface PdfJsLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (opts: {
    data: ArrayBuffer;
    cMapUrl: string;
    cMapPacked: boolean;
    standardFontDataUrl: string;
  }) => { promise: Promise<PdfDocumentProxy> };
}

declare global {
  interface Window {
    pdfjsLib?: PdfJsLib;
  }
}

// Pinned release, two mirrors (same policy as the DWG engine loader).
const PDFJS_BASES = [
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174",
  "https://unpkg.com/pdfjs-dist@3.11.174",
] as const;
// SRI for build/pdf.min.js at 3.11.174 (computed from the jsDelivr
// bytes, verified identical on unpkg): upstream cannot silently swap
// the code that runs in the browser.
const PDFJS_SRI = "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e";

let pdfJsPromise: Promise<{ lib: PdfJsLib; base: string } | null> | null = null;

function loadPdfJsFrom(base: string): Promise<PdfJsLib | null> {
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = `${base}/build/pdf.min.js`;
    script.integrity = PDFJS_SRI;
    script.crossOrigin = "anonymous";
    script.async = true;
    const timer = window.setTimeout(() => resolve(null), 25000);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve(window.pdfjsLib ?? null);
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    document.head.appendChild(script);
  });
}

function loadPdfJs(): Promise<{ lib: PdfJsLib; base: string } | null> {
  if (window.pdfjsLib) {
    return Promise.resolve({ lib: window.pdfjsLib, base: PDFJS_BASES[0] });
  }
  pdfJsPromise ??= (async () => {
    for (const base of PDFJS_BASES) {
      const lib = await loadPdfJsFrom(base);
      if (lib) {
        lib.GlobalWorkerOptions.workerSrc = `${base}/build/pdf.worker.min.js`;
        return { lib, base };
      }
    }
    pdfJsPromise = null; // allow a later retry after a network failure
    return null;
  })();
  return pdfJsPromise;
}

export function PdfCanvas({
  src, page, ariaLabel, labels, onPageInfo,
}: {
  src: string;
  /** Page requested by the parent (page input / pin jump). */
  page: number;
  ariaLabel: string;
  labels: PdfCanvasLabels;
  onPageInfo: (page: number, total: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PdfDocumentProxy | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorKind, setErrorKind] = useState<"load" | "page">("load");
  const [total, setTotal] = useState(1);
  const [current, setCurrent] = useState(page);
  const [retryNonce, setRetryNonce] = useState(0);
  const onPageInfoRef = useRef(onPageInfo);
  onPageInfoRef.current = onPageInfo;

  // Parent-driven page changes (input, pin jump) move the viewer.
  useEffect(() => {
    setCurrent((prev) => (prev === page ? prev : page));
  }, [page]);

  // Load the document bytes + engine once per src.
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setErrorKind("load");
    (async () => {
      try {
        const loaded = await loadPdfJs();
        if (!loaded) throw new Error("pdfjs unavailable");
        const response = await fetch(src);
        if (!response.ok) throw new Error(`fetch ${response.status}`);
        const data = await response.arrayBuffer();
        const doc = await loaded.lib.getDocument({
          data,
          cMapUrl: `${loaded.base}/cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${loaded.base}/standard_fonts/`,
        }).promise;
        if (cancelled) {
          void doc.destroy();
          return;
        }
        docRef.current = doc;
        setTotal(doc.numPages);
        setCurrent((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setStatus("ready");
      } catch {
        if (!cancelled) {
          setErrorKind("load");
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
      const doc = docRef.current;
      docRef.current = null;
      if (doc) void doc.destroy();
    };
  }, [src, retryNonce]);

  // Render the current page to canvas at a fixed high resolution;
  // the parent zoom scales it with CSS (pins measure the canvas).
  useEffect(() => {
    if (status !== "ready") return;
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let cancelled = false;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;
    (async () => {
      try {
        const pdfPage = await doc.getPage(Math.min(Math.max(1, current), doc.numPages));
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        // ~1800px wide keeps plan linework sharp when zoomed, while
        // bounding canvas memory on phones (tall pages cap by area).
        const scale = Math.min(1800 / base.width, Math.sqrt(6_000_000 / (base.width * base.height)));
        const viewport = pdfPage.getViewport({ scale: Math.max(scale, 0.5) });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2d context");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        task = pdfPage.render({ canvasContext: context, viewport });
        await task.promise;
        if (!cancelled) onPageInfoRef.current(current, doc.numPages);
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        if (!cancelled && name !== "RenderingCancelledException") {
          setErrorKind("page");
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [status, current, retryNonce]);

  const goTo = (next: number) => {
    const clamped = Math.min(Math.max(1, next), total);
    setCurrent(clamped);
    onPageInfo(clamped, total);
  };

  if (status === "error") {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
        <p className="font-semibold text-[var(--danger)]">
          {errorKind === "page" ? labels.pageError : labels.loadError}
        </p>
        <button
          type="button"
          aria-label={labels.retry}
          onClick={() => setRetryNonce((n) => n + 1)}
          className="flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 font-bold text-[var(--on-accent)] active:scale-95"
        >
          <RotateCcw size={17} aria-hidden />
          {labels.retry}
        </button>
      </div>
    );
  }

  return (
    <div>
      {status === "loading" && (
        <p role="status" className="px-4 py-10 text-center font-semibold text-[var(--dim)]">
          {labels.loading}
        </p>
      )}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={ariaLabel}
        className="block h-auto w-full bg-white"
        style={{ display: status === "ready" ? undefined : "none" }}
      />
      {status === "ready" && total > 1 && (
        <div
          role="navigation"
          aria-label={labels.navigationAriaLabel}
          className="flex items-center justify-center gap-3 py-2"
        >
          <button
            type="button"
            aria-label={labels.previousPage}
            disabled={current <= 1}
            onClick={() => goTo(current - 1)}
            className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95 disabled:opacity-40"
          >
            <ChevronLeft size={19} aria-hidden className="rtl:rotate-180" />
          </button>
          <span className="num text-sm font-bold" aria-label={labels.pageAriaLabel(current, total)}>
            {labels.pageIndicator(current, total)}
          </span>
          <button
            type="button"
            aria-label={labels.nextPage}
            disabled={current >= total}
            onClick={() => goTo(current + 1)}
            className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95 disabled:opacity-40"
          >
            <ChevronRight size={19} aria-hidden className="rtl:rotate-180" />
          </button>
        </div>
      )}
    </div>
  );
}
