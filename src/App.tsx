// TOPOX (مسّاحي) — app shell: language, state loading, routing,
// bottom navigation. Screens live in domain modules (home/, projects/,
// notes/, quantities/, equipment/, library/, search/, calculators/, dxf/,
// reports/, settings/) — P0 modularisation, behaviour unchanged.
// Heavy screens (DXF/DWG, calculators, reports, settings) are lazy-loaded.

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ChartColumn, FileText, FolderOpen, Layers, Search,
} from "lucide-react";
import { api } from "./api";
import {
  LangProvider, isLang, resolveLang, translate, useT,
  LANG_EXPLICIT_KEY, LANG_STORAGE_KEY, type Lang,
} from "./i18n";
import {
  mergePrefs, proFeaturesLocked, setDigitMode, type State,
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
const SubscriptionScreen = lazy(() =>
  import("./Subscription").then((m) => ({ default: m.SubscriptionScreen })));
const FieldSurveyScreen = lazy(() =>
  import("./field/FieldSurvey").then((m) => ({ default: m.FieldSurveyScreen })));
const AccountScreen = lazy(() =>
  import("./account/Account").then((m) => ({ default: m.AccountScreen })));

function ScreenFallback() {
  const { t } = useT();
  return (
    <p role="status" className="py-16 text-center text-[var(--dim)]">
      {t("جارٍ تحميل مشاريعك وأدواتك…")}
    </p>
  );
}

export function App() {
  // Language on open (2026-12-31): French first for a new device, in
  // the order Français / العربية / English. A language the user
  // explicitly tapped (landing, home or Settings) is never overridden
  // by a seeded default, and a saved settings language from before is
  // preserved. Last good state from this device is read once here too:
  // home renders from it immediately while the fresh query runs, so a
  // slow connection can never leave the app on an endless loading
  // screen.
  const [boot] = useState(() => {
    let stored: string | null = null;
    let explicit = false;
    try {
      stored = window.localStorage.getItem(LANG_STORAGE_KEY);
      explicit = window.localStorage.getItem(LANG_EXPLICIT_KEY) === "1";
    } catch {
      // storage unavailable: French default, saved settings may follow
    }
    const cachedBoot = readCachedState();
    return {
      stored,
      explicitLang: explicit && isLang(stored) ? stored : null,
      cachedBoot,
      lang: resolveLang({
        stored, explicit, saved: cachedBoot?.state.settings.language,
      }),
    };
  });
  const [lang, setLang] = useState<Lang>(boot.lang);
  const [explicitLang, setExplicitLang] = useState<Lang | null>(boot.explicitLang);
  // An explicit choice made on the landing page (or before the store
  // was reset) still has to be written into the saved settings once
  // they load; a tap in this session saves itself in changeLang.
  const pendingExplicitSync = useRef<Lang | null>(boot.explicitLang);
  const cachedBoot = boot.cachedBoot;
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
    pendingExplicitSync.current = null;
    setExplicitLang(next);
    setLang(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
      window.localStorage.setItem(LANG_EXPLICIT_KEY, "1");
    } catch {
      // storage unavailable; saved settings still persist the choice
    }
    saveLang.mutate(next);
  };

  // Saved settings are authoritative once loaded — unless the user
  // explicitly chose a language, which is preserved and written back
  // into the settings instead of being overridden by them.
  useEffect(() => {
    if (!serverLang) return;
    if (explicitLang) {
      const pending = pendingExplicitSync.current;
      pendingExplicitSync.current = null;
      if (pending && serverLang !== pending) saveLang.mutate(pending);
      return;
    }
    setLang(serverLang);
  }, [serverLang, explicitLang, saveLang.mutate]);
  // Another tab tapped a language: follow that explicit choice.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LANG_STORAGE_KEY || !isLang(event.newValue)) return;
      try {
        if (window.localStorage.getItem(LANG_EXPLICIT_KEY) !== "1") return;
      } catch {
        return;
      }
      pendingExplicitSync.current = null;
      setExplicitLang(event.newValue);
      setLang(event.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // storage unavailable; saved settings still persist the choice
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
  // A PDF picked inside the DWG workspace opens in the plan viewer;
  // the File stays in memory only (never uploaded) and Back returns
  // to the DWG workspace it came from.
  const [pendingPlanFile, setPendingPlanFile] = useState<File | null>(null);
  const [planBackToDxf, setPlanBackToDxf] = useState(false);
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
    if (r.kind !== "planfiles") setPlanBackToDxf(false);
    const hash = routeToHash(r);
    if (window.location.hash !== hash) {
      window.history.pushState(null, "", hash);
    }
    setRoute(r);
    window.scrollTo({ top: 0 });
  };
  const tab: "home" | "library" | "dxf" | "reports" | "search" =
    route.kind === "library" || route.kind === "planfiles" ? "library"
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
                onImportPdf={(file) => {
                  setPendingPlanFile(file);
                  setPlanBackToDxf(true);
                  go({ kind: "planfiles" });
                }}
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
            initialFile={pendingPlanFile}
            onInitialFileConsumed={() => setPendingPlanFile(null)}
            onBack={() => {
              const backToDxf = planBackToDxf;
              setPendingPlanFile(null);
              setPlanBackToDxf(false);
              go(backToDxf ? { kind: "dxf" } : { kind: "library" });
            }}
            onOpenProject={(id) => go({ kind: "project", id })}
          />
        )}
        {route.kind === "field" && (
          <FieldSurveyScreen state={state} projectId={route.projectId} go={go} />
        )}
        {route.kind === "register" && (
          <AccountScreen onBack={() => go({ kind: "settings" })} />
        )}
        {route.kind === "settings" && (
          <SettingsScreen
            state={state}
            onBack={() => go({ kind: "home" })}
            onSubscription={() => go({ kind: "subscription" })}
            onRegister={() => go({ kind: "register" })}
            onChangeLang={onChangeLang}
          />
        )}
        </div>
        </Suspense>
      </main>
      {route.kind !== "subscription" && !dxfFull && <PreviewBar state={state} />}
      {/* No floating «+» on the DXF/DWG screen: it covered the export
          card (user screenshot). The bottom DWG tab already leads here. */}
      {prefs.floatingEnabled && route.kind !== "subscription" && route.kind !== "dxf" && (
        <FloatingButton prefs={prefs} go={go} />
      )}
      {/* No main services bar inside the DWG reader (Hocine's request):
          the reader has its own tool bars, and the header back button
          (file list) / close-file ✕ (drawing) lead back home. */}
      {route.kind !== "dxf" && (
        <BottomNav tab={tab} go={go} />
      )}
    </div>
  );
}

// Short visible labels so all five tabs fit a narrow phone (360px)
// without clipping; aria-labels keep the full names via t(). "DWG"
// stays "DWG" in every language, as surveyors write it.
const NAV_SHORT: Record<Lang, Record<string, string>> = {
  ar: {
    home: "المشاريع", library: "المكتبة",
    dxf: "DWG", reports: "تقارير", search: "بحث",
  },
  fr: {
    home: "Projets", library: "Biblio.",
    dxf: "DWG", reports: "Rapports", search: "Chercher",
  },
  en: {
    home: "Projects", library: "Library",
    dxf: "DWG", reports: "Reports", search: "Search",
  },
};

function BottomNav({ tab, go }: { tab: string; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const short = NAV_SHORT[lang];
  const item = (
    key: string, ariaLabel: string, icon: ReactNode, route: Route,
    active = tab === key,
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => go(route)}
      aria-label={ariaLabel}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 py-1.5 text-[10.5px] font-semibold transition active:scale-95 sm:text-[11px] ${
        active
          ? "bg-[var(--nav-active)] font-bold text-[var(--text)]"
          : "text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
      }`}
    >
      <span className="relative flex h-8 w-10 items-center justify-center">
        {icon}
        {active && <span aria-hidden className="nav-indicator absolute -bottom-0.5 h-1 w-5 rounded-full bg-[var(--accent)]" />}
      </span>
      <span dir={key === "dxf" ? "ltr" : undefined} className="max-w-full truncate whitespace-nowrap leading-tight">
        {short[key]}
      </span>
    </button>
  );
  return (
    <nav
      aria-label={t("التنقل الرئيسي")}
      className="glass-lite no-print fixed inset-x-2 bottom-safe-offset-3 z-30 mx-auto max-w-3xl rounded-[24px] p-1.5 ring-1 ring-[var(--border)] sm:inset-x-3 lg:max-w-2xl"
    >
      <div className="flex items-stretch gap-0.5">
        {item("home", t("المشاريع"), <FolderOpen size={22} aria-hidden />, { kind: "home" })}
        {item("library", t("المكتبة"), <ChartColumn size={22} aria-hidden />, { kind: "library" })}
        {item("dxf", t("قراءة DXF / DWG"), <Layers size={22} aria-hidden />, { kind: "dxf" })}
        {item("reports", t("التقارير"), <FileText size={22} aria-hidden />, { kind: "reports" })}
        {item("search", t("بحث"), <Search size={22} aria-hidden />, { kind: "search" })}
      </div>
    </nav>
  );
}
