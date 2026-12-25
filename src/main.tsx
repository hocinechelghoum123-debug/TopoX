// TOPOX standalone entry point (Vite). Same boot behaviour as the Muse
// version: self-hosted IBM Plex Sans Arabic + an error boundary that
// shows a reload button instead of a blank screen.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { captureInstallPrompt, registerServiceWorker } from "./pwa";
import "./theme.css";

// Offline field mode: precached app shell + runtime-cached engines,
// install prompt capture for the home banner.
captureInstallPrompt();
registerServiceWorker();

// Self-hosted IBM Plex Sans Arabic (OFL) — registered locally instead of
// the Google Fonts CDN so the interface keeps its typeface offline.
// Registration only: the browser downloads each weight when text
// actually uses it (display: swap), instead of forcing all three
// (~680 KB) to compete with the app bundle at cold start.

// Last-resort error boundary: a render crash must show a message and a
// reload button, never a silent blank screen.
class BootErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    let lang = "ar";
    try {
      lang = window.localStorage.getItem("massahi-lang") ?? "ar";
    } catch {
      // storage unavailable; Arabic default
    }
    const text = lang === "fr"
      ? { title: "TOPOX a rencontré un problème au démarrage.", retry: "Recharger" }
      : lang === "en"
        ? { title: "TOPOX hit a problem while starting.", retry: "Reload" }
        : { title: "واجه TOPOX مشكلة أثناء بدء التشغيل.", retry: "إعادة التحميل" };
    return (
      <div
        dir={lang === "ar" ? "rtl" : "ltr"}
        style={{
          minHeight: "100dvh", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", gap: 16,
          padding: 24, textAlign: "center", background: "var(--bg, #edf4ee)",
          color: "var(--text, #10231a)", fontFamily: "system-ui, sans-serif",
        }}
      >
        <p style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{text.title}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            minHeight: 48, padding: "0 28px", borderRadius: 999, border: "none",
            background: "#f5c400", color: "#1a2b12", fontWeight: 700, fontSize: 16,
          }}
        >
          {text.retry}
        </button>
      </div>
    );
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, refetchOnWindowFocus: false },
  },
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing root element");
}

// Marketing landing page at /landing: lazy chunk (precached by the
// service worker, so it also opens offline) and no app state loading,
// so visitors see the page immediately. CTA links lead to "/" (app).
const Landing = lazy(() =>
  import("./landing/Landing").then((m) => ({ default: m.Landing })));
const isLanding = window.location.pathname === "/landing"
  || window.location.pathname === "/landing/";

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BootErrorBoundary>
        {isLanding ? (
          <Suspense fallback={null}>
            <Landing />
          </Suspense>
        ) : (
          <App />
        )}
      </BootErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
