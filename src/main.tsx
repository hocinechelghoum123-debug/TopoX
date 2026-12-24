// TOPOX standalone entry point (Vite). Same boot behaviour as the Muse
// version: self-hosted IBM Plex Sans Arabic + an error boundary that
// shows a reload button instead of a blank screen.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import font400 from "./assets/fonts/ibm-plex-sans-arabic-400.ttf";
import font600 from "./assets/fonts/ibm-plex-sans-arabic-600.ttf";
import font700 from "./assets/fonts/ibm-plex-sans-arabic-700.ttf";

// Self-hosted IBM Plex Sans Arabic (OFL) — registered locally instead of
// the Google Fonts CDN so the interface keeps its typeface offline.
// Registration only: the browser downloads each weight when text
// actually uses it (display: swap), instead of forcing all three
// (~680 KB) to compete with the app bundle at cold start.
for (const [weight, url] of [["400", font400], ["600", font600], ["700", font700]] as const) {
  try {
    const face = new FontFace("IBM Plex Sans Arabic", `url(${url})`, {
      weight, style: "normal", display: "swap",
    });
    (document.fonts as unknown as { add: (f: FontFace) => void }).add(face);
  } catch {
    // FontFace unavailable — system Arabic fonts take over.
  }
}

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

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BootErrorBoundary>
        <App />
      </BootErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
