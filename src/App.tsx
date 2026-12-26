// TOPOX (مسّاحي) — app shell: language, state loading, routing,
// bottom navigation. Screens live in domain modules (home/, projects/,
// notes/, quantities/, equipment/, library/, search/, calculators/, dxf/,
// reports/, settings/) — P0 modularisation, behaviour unchanged.
// Heavy screens (DXF/DWG, calculators, reports, settings) are lazy-loaded.

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ChartColumn, FileText, FolderOpen, History, Layers, LayoutGrid, PenLine, Search, X,
} from "lucide-react";
import { api } from "./api";
import { LangProvider, isLang, translate, useT, type Lang } from "./i18n";
import {
  formatDateTime, mergePrefs, num, proFeaturesLocked, setDigitMode,
  type Sketch, type State,
} from "./lib";
import { routeFromHash, routeKey, routeToHash, type Route } from "./shared/route";
import { Home, FloatingButton } from "./home/Home";
import { TopoxLogo, TAGLINE_KEY } from "./brand/Logo";
import { ReminderBanner } from "./field/FieldPanels";
import { PreviewBar } from "./shared/SubscriptionBits";
import {
  OfflineBanner, cacheState, flushQueue, readCachedState, useOnline,
} from "./shared/offline";
import { PwaBanner, UpdateBanner } from "./shared/PwaBanner";

const CalculatorList = lazy(() =>
  import("./calculators/index").then((m) => ({ default: m.CalculatorList })));
const CalculatorScreen = lazy(() =>
  import("./calculators/index").then((m) => ({ default: m.CalculatorScreen })));
const DxfScreen = lazy(() =>
  import("./dxf/DxfScreen").then((m) => ({ default: m.DxfScreen })));
const ReportsScreen = lazy(() =>
  import("./reports/Reports").then((m) => ({ default: m.ReportsScreen })));
const ReportDetail = lazy(() =>
  import("./reports/Reports").then((m) => ({ default: m.ReportDetail })));
const SettingsScreen = lazy(() =>
  import("./settings/Settings").then((m) => ({ default: m.SettingsScreen })));
const MiniCad = lazy(() =>
  import("./minicad/MiniCad").then((m) => ({ default: m.MiniCad })));
const LearnScreen = lazy(() =>
  import("./kit/Learn").then((m) => ({ default: m.LearnScreen })));
const ConverterScreen = lazy(() =>
  import("./kit/Learn").then((m) => ({ default: m.ConverterScreen })));
const SimulatorScreen = lazy(() =>
  import("./kit/Learn").then((m) => ({ default: m.SimulatorScreen })));
const PlanFilesScreen = lazy(() =>
  import("./field/PlanFiles").then((m) => ({ default: m.PlanFilesScreen })));
// Secondary screens lazy-load too (Phase A bundle diet): home is the
// only eager screen, everything else is a precached chunk, so offline
// behaviour is unchanged while first load on weak connections shrinks.
const ProjectDetail = lazy(() =>
  import("./projects/Projects").then((m) => ({ default: m.ProjectDetail })));
const ProjectsScreen = lazy(() =>
  import("./projects/ProjectsScreen").then((m) => ({ default: m.ProjectsScreen })));
const NotesScreen = lazy(() =>
  import("./notes/Notes").then((m) => ({ default: m.NotesScreen })));
const QuantitiesScreen = lazy(() =>
  import("./quantities/Quantities").then((m) => ({ default: m.QuantitiesScreen })));
const JobDetail = lazy(() =>
  import("./quantities/Quantities").then((m) => ({ default: m.JobDetail })));
const EquipmentScreen = lazy(() =>
  import("./equipment/Equipment").then((m) => ({ default: m.EquipmentScreen })));
const LibraryScreen = lazy(() =>
  import("./library/Library").then((m) => ({ default: m.LibraryScreen })));
const SearchScreen = lazy(() =>
  import("./search/Search").then((m) => ({ default: m.SearchScreen })));
const ClientsScreen = lazy(() =>
  import("./clients/Clients").then((m) => ({ default: m.ClientsScreen })));
const ClientDetail = lazy(() =>
  import("./clients/Clients").then((m) => ({ default: m.ClientDetail })));
const SketchScreen = lazy(() =>
  import("./Sketch").then((m) => ({ default: m.SketchScreen })));
const SubscriptionScreen = lazy(() =>
  import("./Subscription").then((m) => ({ default: m.SubscriptionScreen })));
const FieldSurveyScreen = lazy(() =>
  import("./field/FieldSurvey").then((m) => ({ default: m.FieldSurveyScreen })));

function ScreenFallback() {
  const { t } = useT();
  return (
    <p role="status" className="py-16 text-center text-[var(--dim)]">
      {t("جارٍ تحميل مشاريعك وأدواتك…")}
    </p>
  );
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const stored = window.localStorage.getItem("massahi-lang");
      return isLang(stored) ? stored : "ar";
    } catch {
      return "ar";
    }
  });
  // Last good state from this device, read once: home renders from it
  // immediately while the fresh query runs, so a slow connection can
  // never leave the app on an endless loading screen.
  const [cachedBoot] = useState(() => readCachedState());
  const stateQuery = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    retry: 1,
  });
  // Startup deadline: if the first load is still pending after 12s
  // with nothing cached to show, surface an error + retry instead of
  // spinning forever.
  const [bootTimedOut, setBootTimedOut] = useState(false);
  useEffect(() => {
    if (!stateQuery.isPending) return;
    const id = window.setTimeout(() => setBootTimedOut(true), 12000);
    return () => window.clearTimeout(id);
  }, [stateQuery.isPending]);
  const serverLang = stateQuery.data?.settings.language;

  // Server setting is authoritative once loaded; localStorage only
  // covers the loading screen and instant first paint.
  useEffect(() => {
    if (serverLang) setLang(serverLang);
  }, [serverLang]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try {
      window.localStorage.setItem("massahi-lang", lang);
    } catch {
      // storage unavailable; server setting still persists the choice
    }
  }, [lang]);

  const online = useOnline();
  // Offline field mode: cache last good state; flush queued reports
  // when the connection returns.
  useEffect(() => {
    if (stateQuery.data) cacheState(stateQuery.data);
  }, [stateQuery.data]);
  useEffect(() => {
    if (online) {
      void flushQueue().then((sent) => {
        if (sent > 0) void stateQuery.refetch();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  // Another tab (or the installed PWA beside the browser) wrote the
  // on-device store: refetch so this tab edits current data. The
  // store layer merges on save as a second line of defence.
  useEffect(() => {
    const onDataChanged = () => void stateQuery.refetch();
    window.addEventListener("topox:data-changed", onDataChanged);
    return () => window.removeEventListener("topox:data-changed", onDataChanged);
  }, [stateQuery.refetch]);

  const saveLang = useMutation({
    mutationFn: (next: Lang) => {
      const settings = stateQuery.data?.settings;
      return api.saveSettings({
        coordDecimals: settings?.coordDecimals ?? 3,
        angleUnit: settings?.angleUnit ?? "dms",
        language: next,
      });
    },
    onSuccess: () => void stateQuery.refetch(),
    onError: () => {},
  });
  const changeLang = (next: Lang) => {
    setLang(next);
    saveLang.mutate(next);
  };

  const t = (text: string) => translate(lang, text);
  // Cached-first boot: show the app from the on-device copy while the
  // fresh state loads (banner labels it); swap in fresh data on arrival.
  if (stateQuery.isPending && cachedBoot) {
    return (
      <LangProvider lang={lang}>
        <AppShell state={cachedBoot.state} onChangeLang={changeLang} cachedAt={cachedBoot.cachedAt} />
      </LangProvider>
    );
  }
  if (stateQuery.isPending && !bootTimedOut) {
    return (
      <div dir={lang === "ar" ? "rtl" : "ltr"} className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-6 text-center">
        <div className="flex flex-col items-center">
          <TopoxLogo size={76} label="TOPOX" />
          <p dir="ltr" className="mt-3 text-[30px] font-bold tracking-[0.16em] text-[var(--navy)]">
            TOP<span className="text-[var(--accent-ink)]">O</span>X
          </p>
          <p className="mt-1 font-semibold text-[var(--dim)]">{t(TAGLINE_KEY)}</p>
          <p className="mt-3 text-[var(--dim)]">{t("جارٍ تحميل مشاريعك وأدواتك…")}</p>
        </div>
      </div>
    );
  }
  const cached = stateQuery.error ? readCachedState() : null;
  if (cached) {
    return (
      <LangProvider lang={lang}>
        <AppShell state={cached.state} onChangeLang={changeLang} cachedAt={cached.cachedAt} />
      </LangProvider>
    );
  }
  if (stateQuery.error || !stateQuery.data) {
    return (
      <div dir={lang === "ar" ? "rtl" : "ltr"} className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-6 text-center">
        <div>
          <p className="text-xl font-bold text-[var(--text)]">{t("تعذّر تحميل البيانات")}</p>
          <p className="mt-2 text-[var(--dim)]">
            {bootTimedOut && stateQuery.isPending
              ? t("التحميل أخذ وقتاً أطول من المعتاد. تحقق من الاتصال ثم حاول مرة أخرى.")
              : t("تحقق من الاتصال ثم حاول مرة أخرى.")}
          </p>
          <button
            type="button"
            onClick={() => { setBootTimedOut(false); void stateQuery.refetch(); }}
            className="mt-4 rounded-full bg-[var(--accent)] px-6 py-3 font-bold text-[var(--on-accent)]"
          >
            {t("إعادة المحاولة")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <LangProvider lang={lang}>
      <AppShell state={stateQuery.data} onChangeLang={changeLang} />
    </LangProvider>
  );
}

function AppShell({ state, onChangeLang, cachedAt }: { state: State; onChangeLang: (lang: Lang) => void; cachedAt?: string | null }) {
  const { dir } = useT();
  const prefs = useMemo(() => mergePrefs(state.settings.prefs), [state.settings.prefs]);
  // Apply display preferences app-wide: theme, hints, digit style.
  setDigitMode(prefs.digits);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.hints = prefs.hints ? "on" : "off";
    try {
      window.localStorage.setItem("massahi-theme", prefs.theme);
    } catch {
      // storage unavailable; server prefs still persist the choice
    }
  }, [prefs.theme, prefs.hints]);
  const [route, setRoute] = useState<Route>(() =>
    typeof window === "undefined" ? { kind: "home" } : routeFromHash(window.location.hash));
  // Heavy screens are NOT preloaded at startup: executing the DXF,
  // Mini CAD, reports and plan-file modules right after first paint
  // put enough memory/CPU pressure on iPhone to get the web view
  // killed and reloaded in a blank-spinner loop (2026-12-24). They
  // initialise on first tap instead; the bundle is already on-device
  // by then, so opening them still works offline.
  // Android/browser Back must move through TOPOX screens, not leave
  // the installed app. Hash history needs no server rewrite and keeps
  // entity ids only in the URL.
  useEffect(() => {
    const onPopState = () => {
      setRoute(routeFromHash(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const go = (r: Route) => {
    const hash = routeToHash(r);
    if (window.location.hash !== hash) {
      window.history.pushState(null, "", hash);
    }
    setRoute(r);
    window.scrollTo({ top: 0 });
  };
  const tab: "home" | "library" | "sketch" | "dxf" | "reports" | "search" =
    route.kind === "library" || route.kind === "planfiles" ? "library"
    : route.kind === "sketch" || route.kind === "sketches" ? "sketch"
    : route.kind === "dxf" ? "dxf"
    : route.kind === "reports" || route.kind === "report" ? "reports"
    : route.kind === "search" ? "search"
    : "home";

  // The DWG reader is a separate app inside the app (Hocine's
  // request): edge-to-edge 100dvh/100vw, no shell padding, max-width,
  // banners or bottom nav — only its own top bar and tool tabs.
  const dxfFull = route.kind === "dxf" && !proFeaturesLocked(state.settings.subscription);

  return (
    <div dir={dir} className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <main className={dxfFull
        ? "h-dvh w-full overflow-hidden"
        : `mx-auto w-full max-w-3xl px-4 sm:px-6 lg:max-w-5xl lg:px-8 ${state.settings.subscription.previewMode ? "pb-safe-offset-64" : "pb-safe-offset-36"}`}>
        {!dxfFull && <OfflineBanner cachedAt={cachedAt} />}
        {!dxfFull && <UpdateBanner />}
        {route.kind === "home" && <PwaBanner />}
        {!dxfFull && route.kind !== "notes" && (
          <ReminderBanner state={state} onOpen={() => go({ kind: "notes" })} />
        )}
        <Suspense fallback={<ScreenFallback />}>
        <div key={routeKey(route)} className={dxfFull ? undefined : "screen-enter"}>
        {route.kind === "home" && <Home state={state} go={go} onChangeLang={onChangeLang} />}
        {route.kind === "projects" && <ProjectsScreen state={state} go={go} />}
        {route.kind === "project" && (
          <ProjectDetail state={state} id={route.id} go={go} />
        )}
        {route.kind === "calculators" && (
          <div className="pt-2">
            <CalculatorList
              state={state}
              onBack={() => go({ kind: "home" })}
              onOpen={(type) => go({ kind: "calculator", type })}
              onOpenTool={(tool) => go(tool)}
            />
          </div>
        )}
        {route.kind === "calculator" && (
          <div className="pt-2">
            <CalculatorScreen
              type={route.type}
              state={state}
              onBack={() => go({ kind: "calculators" })}
              onViewReports={() => go({ kind: "reports" })}
            />
          </div>
        )}
        {route.kind === "notes" && <NotesScreen state={state} go={go} />}
        {route.kind === "quantities" && <QuantitiesScreen state={state} go={go} />}
        {route.kind === "job" && <JobDetail state={state} id={route.id} go={go} />}
        {route.kind === "equipment" && <EquipmentScreen state={state} go={go} />}
        {route.kind === "library" && <LibraryScreen state={state} go={go} />}
        {route.kind === "dxf" && (
          proFeaturesLocked(state.settings.subscription) ? (
            <SubscriptionScreen state={state} lockedNotice onBack={() => go({ kind: "home" })} />
          ) : (
              <DxfScreen
                prefs={prefs}
                projects={state.projects}
                allPoints={state.points}
                library={state.library}
                dec={state.settings.coordDecimals}
                onBack={() => go({ kind: "home" })}
                onOpenProject={(id) => go({ kind: "project", id })}
              />
          )
        )}
        {route.kind === "subscription" && (
          <SubscriptionScreen
            state={state}
            lockedNotice={route.lockedNotice}
            onBack={() => go({ kind: "home" })}
          />
        )}
        {route.kind === "sketch" && (
          <div className="pt-2">
            <SketchScreen
              key={`${route.id ?? "new"}-${route.nonce ?? 0}`}
              sketches={state.sketches}
              initial={state.sketches.find((sk) => sk.id === route.id) ?? null}
              onBack={() => go({ kind: "home" })}
            />
          </div>
        )}
        {route.kind === "sketches" && (
          <div className="pt-2">
            <SketchScreen
              key="all-sketches"
              sketches={state.sketches}
              initial={null}
              initialView="list"
              onBack={() => go({ kind: "home" })}
            />
          </div>
        )}
        {route.kind === "reports" && (
          <ReportsScreen
            state={state}
            onBack={() => go({ kind: "home" })}
            onOpen={(id) => go({ kind: "report", id })}
            onNewCalc={() => go({ kind: "calculators" })}
          />
        )}
        {route.kind === "report" && (
          <ReportDetail
            state={state} id={route.id}
            onBack={() => go({ kind: "reports" })}
            onSubscription={() => go({ kind: "subscription", lockedNotice: true })}
          />
        )}
        {route.kind === "search" && <SearchScreen state={state} go={go} />}
        {route.kind === "clients" && <ClientsScreen state={state} go={go} />}
        {route.kind === "client" && <ClientDetail state={state} id={route.id} go={go} />}
        {route.kind === "minicad" && (
          <div className="pt-2">
            <MiniCad state={state} onBack={() => go({ kind: "calculators" })} />
          </div>
        )}
        {route.kind === "learn" && (
          <div className="pt-2">
            <LearnScreen onBack={() => go({ kind: "calculators" })} />
          </div>
        )}
        {route.kind === "converter" && (
          <div className="pt-2">
            <ConverterScreen state={state} onBack={() => go({ kind: "calculators" })} />
          </div>
        )}
        {route.kind === "simulator" && (
          <div className="pt-2">
            <SimulatorScreen kind={route.device} onBack={() => go({ kind: "calculators" })} />
          </div>
        )}
        {route.kind === "planfiles" && (
          <PlanFilesScreen
            state={state}
            initialLibraryId={route.libraryId}
            onBack={() => go({ kind: "library" })}
            onOpenProject={(id) => go({ kind: "project", id })}
          />
        )}
        {route.kind === "field" && (
          <FieldSurveyScreen state={state} projectId={route.projectId} go={go} />
        )}
        {route.kind === "settings" && (
          <SettingsScreen
            state={state}
            onBack={() => go({ kind: "home" })}
            onSubscription={() => go({ kind: "subscription" })}
            onChangeLang={onChangeLang}
          />
        )}
        </div>
        </Suspense>
      </main>
      {route.kind !== "subscription" && !dxfFull && <PreviewBar state={state} />}
      {/* No floating «+» on the DXF/DWG screen: it covered the export
          card (user screenshot). The bottom DWG tab already leads here. */}
      {prefs.floatingEnabled && route.kind !== "subscription" && route.kind !== "sketch" && route.kind !== "sketches" && route.kind !== "dxf" && (
        <FloatingButton prefs={prefs} go={go} />
      )}
      {/* No main services bar inside the DWG reader (Hocine's request):
          the reader has its own tool bars, and the header back button
          (file list) / close-file ✕ (drawing) lead back home. */}
      {route.kind !== "dxf" && (
        <BottomNav tab={tab} go={go} sketches={state.sketches} />
      )}
    </div>
  );
}

// Short visible labels so all six tabs fit a narrow phone (360px)
// without clipping; aria-labels keep the full names via t(). "DWG"
// stays "DWG" in every language, as surveyors write it.
const NAV_SHORT: Record<Lang, Record<string, string>> = {
  ar: {
    home: "المشاريع", library: "المكتبة", sketch: "رسم",
    dxf: "DWG", reports: "تقارير", search: "بحث",
  },
  fr: {
    home: "Projets", library: "Biblio.", sketch: "Croquis",
    dxf: "DWG", reports: "Rapports", search: "Chercher",
  },
  en: {
    home: "Projects", library: "Library", sketch: "Sketch",
    dxf: "DWG", reports: "Reports", search: "Search",
  },
};

function BottomNav({ tab, go, sketches }: { tab: string; go: (r: Route) => void; sketches: Sketch[] }) {
  const { t, lang } = useT();
  const short = NAV_SHORT[lang];
  // Pressing «رسم» pops a small menu above the bar (new / continue last /
  // all sketches) instead of navigating straight away.
  const [menuOpen, setMenuOpen] = useState(false);
  const sketchBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastSketch = sketches[0] ?? null;
  const sketchActive = tab === "sketch" || menuOpen;

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        sketchBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const choose = (route: Route) => {
    setMenuOpen(false);
    go(route);
  };
  const item = (
    key: string, ariaLabel: string, icon: ReactNode, route: Route,
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => choose(route)}
      aria-label={ariaLabel}
      aria-current={tab === key ? "page" : undefined}
      className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 py-1.5 text-[10.5px] font-semibold transition active:scale-95 sm:text-[11px] ${
        tab === key
          ? "bg-[var(--success)]/12 text-[var(--success)]"
          : "text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
      }`}
    >
      <span className={`flex h-8 w-10 items-center justify-center rounded-full ${tab === key ? "bg-[var(--success)]/16" : ""}`}>
        {icon}
      </span>
      <span dir={key === "dxf" ? "ltr" : undefined} className="max-w-full truncate whitespace-nowrap leading-tight">
        {short[key]}
      </span>
    </button>
  );
  const option = (
    icon: ReactNode, title: string, subtitle: string,
    route: Route | null, solid = false,
  ) => (
    <button
      type="button"
      role="menuitem"
      disabled={route === null}
      onClick={() => { if (route) choose(route); }}
      aria-label={title}
      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start transition hover:bg-[var(--surface-alt)] active:scale-[0.99] disabled:opacity-45"
    >
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
        solid
          ? "bg-[var(--navy-2)] text-[var(--on-navy)] shadow-sm"
          : "bg-[var(--success)]/16 text-[var(--success)]"
      }`}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold leading-snug text-[var(--text)]">{title}</span>
        <span className="block break-words text-sm leading-snug text-[var(--dim)]">{subtitle}</span>
      </span>
    </button>
  );
  return (
    <>
      {menuOpen && (
        <>
          <button
            type="button"
            aria-label={t("إغلاق")}
            onClick={() => setMenuOpen(false)}
            className="no-print fixed inset-0 z-40 cursor-default bg-black/25"
          />
          <div
            ref={menuRef}
            tabIndex={-1}
            role="menu"
            aria-label={t("قائمة الرسم")}
            className="sketch-menu-pop no-print fixed inset-x-4 bottom-safe-offset-24 z-50 mx-auto max-w-sm rounded-[20px] bg-[var(--surface)] p-2 shadow-[var(--shadow-pop)] ring-1 ring-[var(--border)] outline-none"
          >
            <div className="flex items-center justify-between px-3 pb-1 pt-1.5">
              <span className="font-bold text-[var(--text)]">{t("رسم سريع")}</span>
              <button
                type="button"
                aria-label={t("إغلاق")}
                onClick={() => setMenuOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--dim)] ring-1 ring-[var(--border)] active:scale-95"
              >
                <X size={18} aria-hidden />
              </button>
            </div>
            {option(
              <PenLine size={21} aria-hidden />,
              t("كروكي جديد"),
              t("ابدأ كروكياً ميدانياً جديداً"),
              { kind: "sketch", id: null, nonce: Date.now() },
              true,
            )}
            {option(
              <History size={21} aria-hidden />,
              t("متابعة آخر كروكي"),
              lastSketch
                ? `${lastSketch.name} · ${formatDateTime(lang, lastSketch.updatedAt)}`
                : t("لا يوجد كروكي محفوظ بعد"),
              lastSketch ? { kind: "sketch", id: lastSketch.id } : null,
            )}
            {option(
              <LayoutGrid size={21} aria-hidden />,
              t("كل الكروكيات"),
              sketches.length > 0
                ? `${num(sketches.length)} · ${t("عرض كل الكروكيات المحفوظة")}`
                : t("لا كروكيات بعد"),
              { kind: "sketches" },
            )}
          </div>
        </>
      )}
      <nav
        aria-label={t("التنقل الرئيسي")}
        className="no-print fixed inset-x-2 bottom-safe-offset-3 z-30 mx-auto max-w-3xl rounded-[22px] bg-[var(--surface)]/94 p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-[var(--border)] backdrop-blur-xl sm:inset-x-3 lg:max-w-2xl"
      >
        <div className="flex items-stretch gap-0.5">
          {item("home", t("المشاريع"), <FolderOpen size={22} aria-hidden />, { kind: "home" })}
          {item("library", t("المكتبة"), <ChartColumn size={22} aria-hidden />, { kind: "library" })}
          {/* «رسم» sits flush in the bar, same height/baseline and same
              neutral style as every other tab — no permanent yellow. */}
          <button
            ref={sketchBtnRef}
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={t("رسم سريع")}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-current={tab === "sketch" ? "page" : undefined}
            className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 py-1.5 text-[10.5px] font-semibold transition active:scale-95 sm:text-[11px] ${
              sketchActive
                ? "bg-[var(--success)]/12 text-[var(--success)]"
                : "text-[var(--dim)]"
            }`}
          >
            <span className={`flex h-8 w-10 items-center justify-center rounded-full ${sketchActive ? "bg-[var(--success)]/16" : ""}`}>
              <PenLine size={22} aria-hidden />
            </span>
            <span className="max-w-full truncate whitespace-nowrap leading-tight">{short.sketch}</span>
          </button>
          {item("dxf", t("قراءة DXF / DWG"), <Layers size={22} aria-hidden />, { kind: "dxf" })}
          {item("reports", t("التقارير"), <FileText size={22} aria-hidden />, { kind: "reports" })}
          {item("search", t("بحث"), <Search size={22} aria-hidden />, { kind: "search" })}
        </div>
      </nav>
    </>
  );
}
