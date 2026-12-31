// حقيبة المساح — Surveyor's Kit home: greeting + streak, devices,
// most-used, recent results, categorised illustrated tool tiles.
// Calculator screens: basic/advanced/traverse + kit/ExtraCalcs.
import { useMemo, useState } from "react";
import {
  ArrowLeftRight, BookOpen, Compass, DraftingCompass, Flame, Gamepad2,
  GraduationCap, Lightbulb, PenTool, Telescope,
} from "lucide-react";
import { useT, type Lang } from "../i18n";
import { CALC_LABELS, convertLength, fmt, mergePrefs, num, type State } from "../lib";
import { Card, ExampleBadge, ScreenHeader } from "../ui";
import { SurveyGlyph, type SurveyGlyphKind } from "../HomeArt";
import { SaveBar, useSaveCalc } from "./shared";
import { AngleCalc, AreaCalc, DistanceBearingCalc, LevelCalc, PointFromCalc, SlopeCalc } from "./basic";
import { CurveCalc, EarthworkCalc, FreeStationCalc, IntersectBBCalc, IntersectDDCalc, StakeoutCalc, UtmCalc } from "./advanced";
import { TraverseCalc } from "./traverse-calc";
import { EXTRA_SPECS, ExtraCalc, tri, type Tri } from "../kit/ExtraCalcs";
import type { Route } from "../shared/route";
import type { CalcType } from "./types";
export type { CalcType } from "./types";

const L = (ar: string, fr: string, en: string): Tri => [ar, fr, en];

interface CalcEntry { type: CalcType; title: string; desc: string; icon: SurveyGlyphKind; }
const BASE_CALCS: CalcEntry[] = [
  { type: "distance-bearing", title: "المسافة والاتجاه", desc: "بين نقطتين E/N — Distance & gisement", icon: "bearing" },
  { type: "point-from", title: "نقطة من نقطة", desc: "مسافة + اتجاه ← إحداثيات جديدة", icon: "point" },
  { type: "area", title: "المساحة بالإحداثيات", desc: "طريقة الشريطية — Shoelace", icon: "area" },
  { type: "slope", title: "الميل بين منسوبين", desc: "% ودرجات ونسبة 1:x — Pente", icon: "slope" },
  { type: "level-hi", title: "الميزانية HI", desc: "منسوب مرجعي + قراءات — Nivellement", icon: "level" },
  { type: "angle", title: "تحويل الزوايا", desc: "DMS ↔ درجات عشرية وغراد", icon: "angle" },
  { type: "intersect-bb", title: "تقاطع اتجاه × اتجاه", desc: "محطتان واتجاهان ← نقطة — Intersection", icon: "intersect" },
  { type: "intersect-dd", title: "تقاطع مسافة × مسافة", desc: "محطتان ومسافتان ← نقطة", icon: "intersect" },
  { type: "free-station", title: "محطة حرة — Station libre", desc: "تمركز من نقطتين معلومتين مع باقي التحقق", icon: "station" },
  { type: "traverse", title: "تسوية المضلع المساحي", desc: "زوايا داخلية DMS + Bowditch — Compensation de polygonale", icon: "traverse" },
  { type: "stakeout", title: "التوقيع — Implantation", desc: "زاوية ومسافة كل نقطة من المحطة", icon: "stakeout" },
  { type: "curve", title: "عناصر منحنى دائري", desc: "مماس، وتر، قوس، سهم — Courbe circulaire", icon: "curve" },
  { type: "earthwork", title: "حجوم الحفر والردم", desc: "متوسط مساحتي مقطعين — Déblai / Remblai", icon: "earthwork" },
  { type: "utm", title: "تحويل UTM ↔ خطوط الطول والعرض", desc: "WGS84 — المنطقة 31N للمدية افتراضياً", icon: "utm" },
];
const EXTRA_ICONS: Record<string, SurveyGlyphKind> = {
  "level-book": "level", "two-peg": "level", "grid-leveling": "earthwork",
  "profile-grade": "slope", "link-traverse": "traverse", "two-face": "angle",
  "building-height": "station", "vertical-curve": "curve", subdivide: "area",
  contours: "area", stockpile: "earthwork", "units-scale": "calculator",
  "tape-corrections": "calculator", "curvature-refraction": "level",
  stadia: "stakeout", compass: "bearing", "pipe-invert": "slope",
  "road-section": "earthwork", chainage: "point",
};

const CATEGORIES: { title: Tri; types: CalcType[] }[] = [
  { title: L("المناسيب", "Nivellement", "Levels"),
    types: ["level-hi", "level-book", "two-peg", "profile-grade", "grid-leveling", "curvature-refraction"] },
  { title: L("الإحداثيات والزوايا", "Coordonnées et angles", "Coordinates & angles"),
    types: ["distance-bearing", "point-from", "angle", "traverse", "link-traverse", "intersect-bb", "intersect-dd", "free-station", "stakeout", "utm"] },
  { title: L("الثيودولايت والارتفاعات", "Théodolite et hauteurs", "Theodolite & heights"),
    types: ["two-face", "building-height", "stadia"] },
  { title: L("المنحنيات", "Courbes", "Curves"), types: ["curve", "vertical-curve"] },
  { title: L("المساحات والحجوم", "Surfaces et volumes", "Areas & volumes"),
    types: ["area", "earthwork", "subdivide", "contours", "stockpile"] },
  { title: L("القياسات والتصحيحات", "Mesures et corrections", "Measurement & corrections"),
    types: ["slope", "units-scale", "tape-corrections", "compass"] },
  { title: L("البنى التحتية", "Infrastructure", "Infrastructure"),
    types: ["pipe-invert", "road-section", "chainage"] },
];

function entryFor(type: CalcType, lang: Lang): { title: string; desc: string; icon: SurveyGlyphKind } {
  const base = BASE_CALCS.find((c) => c.type === type);
  if (base) return base;
  const spec = EXTRA_SPECS[type];
  return { title: spec ? tri(lang, spec.title) : type,
    desc: spec ? tri(lang, spec.desc) : "", icon: EXTRA_ICONS[type] ?? "calculator" };
}

function usageCounts(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem("topox-calc-usage") ?? "{}") as Record<string, number>; }
  catch { return {}; }
}
export function recordUsage(type: string) {
  try {
    const counts = usageCounts();
    counts[type] = (counts[type] ?? 0) + 1;
    localStorage.setItem("topox-calc-usage", JSON.stringify(counts));
  } catch { /* storage unavailable */ }
}

export function CalculatorList({ state, onOpen, onBack, onOpenTool }: {
  state: State;
  onOpen: (t: CalcType) => void;
  onBack: () => void;
  onOpenTool: (route: Route) => void;
}) {
  const { t, lang } = useT();
  const t3 = (x: Tri) => tri(lang, x);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? L("صباح الخير يا مسّاح", "Bonjour, géomètre", "Good morning, surveyor")
    : L("مساء الخير يا مسّاح", "Bonsoir, géomètre", "Good evening, surveyor");
  const realCalcs = useMemo(
    () => state.calculations.filter((c) => !c.isExample),
    [state.calculations],
  );
  const { streak, todayCount, level } = useMemo(() => {
    const days = new Set(realCalcs.map((c) => String(c.createdAt).slice(0, 10)));
    let s = 0; const d = new Date();
    if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
    while (days.has(d.toISOString().slice(0, 10))) { s++; d.setDate(d.getDate() - 1); }
    const today = new Date().toISOString().slice(0, 10);
    const total = realCalcs.length;
    return { streak: s,
      todayCount: realCalcs.filter((c) => String(c.createdAt).startsWith(today)).length,
      level: total >= 50 ? L("خبير", "Expert", "Expert") : total >= 15 ? L("متمرس", "Confirmé", "Experienced")
        : L("مبتدئ", "Débutant", "Beginner") };
  }, [realCalcs]);
  const mostUsed = useMemo(() => {
    const counts = usageCounts();
    return (Object.entries(counts) as [CalcType, number][])
      .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([type]) => type);
  }, []);
  const recent = realCalcs.slice(0, 3);
  const totalTools = BASE_CALCS.length + Object.keys(EXTRA_SPECS).length;

  const tile = (type: CalcType) => {
    const e = entryFor(type, lang);
    const isNew = type in EXTRA_SPECS;
    return (
      <button key={type} type="button" onClick={() => { recordUsage(type); onOpen(type); }}
        aria-label={t(e.title)}
        className="relative flex flex-col items-center gap-1 rounded-[var(--radius)] bg-[var(--surface)] p-3 text-center shadow-sm ring-1 ring-[var(--border)] transition active:scale-[0.97]">
        {isNew && (
          <span className="absolute start-2 top-2 rounded-full bg-[var(--navy-2)] px-2 py-0.5 text-[10px] font-bold text-white">
            {t3(L("جديد", "Nouveau", "New"))}
          </span>
        )}
        <span className="h-14 w-14 overflow-hidden rounded-2xl"><SurveyGlyph kind={e.icon} /></span>
        <span className="text-sm font-bold leading-snug text-[var(--text)]">{t(e.title)}</span>
        <span className="line-clamp-2 text-xs leading-snug text-[var(--dim)]">{t(e.desc)}</span>
      </button>
    );
  };
  const deviceCard = (label: Tri, desc: Tri, icon: React.ReactNode, route: Route) => (
    <button type="button" onClick={() => onOpenTool(route)} aria-label={t3(label)}
      className="flex items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] p-3.5 text-start shadow-sm ring-1 ring-[var(--border)] transition active:scale-[0.98]">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--surface-alt)] text-[var(--navy-2)] ring-1 ring-[var(--border)]">{icon}</span>
      <span className="min-w-0">
        <span className="block font-bold leading-snug">{t3(label)}</span>
        <span className="block text-xs leading-snug text-[var(--dim)]">{t3(desc)}</span>
      </span>
    </button>
  );

  return (
    <div className="space-y-5">
      <ScreenHeader title={t("حقيبة المساح")}
        subtitle={`${num(totalTools)} ${t3(L("أداة — النتائج تُحفظ في التقارير", "outils — résultats enregistrés", "tools — results saved to reports"))}`}
        onBack={onBack} />

      <Card className="flex items-center gap-4">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full ring-4 ring-[var(--accent)]/60">
          <div className="text-center">
            <p className="num text-2xl font-bold leading-none">{num(todayCount)}</p>
            <p className="text-[11px] text-[var(--dim)]">{t3(L("اليوم", "Aujourd'hui", "Today"))}</p>
          </div>
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-lg font-bold leading-snug">{t3(greeting)}</p>
          <p className="flex flex-wrap gap-1.5 text-xs font-semibold">
            <span className="flex items-center gap-1 rounded-full bg-[var(--surface-alt)] px-2.5 py-1 ring-1 ring-[var(--border)]">
              <Flame size={13} aria-hidden /> {num(streak)} {t3(L("يوم متتالٍ", "jours de suite", "day streak"))}
            </span>
            <span className="rounded-full bg-[var(--surface-alt)] px-2.5 py-1 ring-1 ring-[var(--border)]">
              {t3(level)} · {num(realCalcs.length)} {t3(L("حساب محفوظ", "calculs", "saved calcs"))}
            </span>
          </p>
        </div>
      </Card>

      {recent.length > 0 && (
        <section aria-label={t3(L("آخر النتائج", "Derniers résultats", "Recent results"))}>
          <h2 className="mb-2 font-bold">{t3(L("آخر النتائج", "Derniers résultats", "Recent results"))}</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {recent.map((c) => (
              <div key={c.id} className="min-w-44 shrink-0 rounded-[var(--radius)] bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]">
                <p className="flex items-center gap-1.5 truncate text-sm font-bold">{t(CALC_LABELS[c.type] ?? c.title)}{c.isExample && <ExampleBadge />}</p>
                <p className="truncate text-xs text-[var(--dim)]">{c.title}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-label={t3(L("الأجهزة والمحاكاة", "Appareils et simulation", "Devices & simulators"))}>
        <h2 className="mb-2 font-bold">
          {t3(L("الأجهزة", "Appareils", "Devices"))}
          <span className="ms-2 text-sm font-normal text-[var(--dim)]">
            {t3(L("جهاز كامل مع المحاكاة", "Simulation complète", "Full device simulation"))}
          </span>
        </h2>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {deviceCard(L("محاكي الميزان", "Simulateur de niveau", "Level simulator"),
            L("مناسيب سريعة BS/FS", "Nivellement rapide BS/FS", "Quick BS/FS leveling"),
            <Telescope size={24} aria-hidden />, { kind: "simulator", device: "level" })}
          {deviceCard(L("محاكي المحطة الشاملة", "Station totale", "Total station simulator"),
            L("النصب والتسقيط بمحاكاة", "Station et implantation simulées", "Setup & stakeout simulation"),
            <DraftingCompass size={24} aria-hidden />, { kind: "simulator", device: "total-station" })}
          {deviceCard(L("Mini CAD — محرر رسم", "Mini CAD — éditeur", "Mini CAD editor"),
            L("ارسم، قس، علّق، صدّر DXF", "Dessiner, mesurer, exporter DXF", "Draw, measure, annotate, export DXF"),
            <PenTool size={24} aria-hidden />, { kind: "minicad" })}
          {deviceCard(L("محول البيانات", "Convertisseur de données", "Data converter"),
            L("CSV ↔ DXF ↔ KML للنقاط", "Points CSV ↔ DXF ↔ KML", "Points CSV ↔ DXF ↔ KML"),
            <ArrowLeftRight size={24} aria-hidden />, { kind: "converter" })}
        </div>
      </section>

      {mostUsed.length > 0 && (
        <section aria-label={t3(L("أدواتي الأكثر استخداماً", "Mes outils fréquents", "My most-used tools"))}>
          <h2 className="mb-2 font-bold">{t3(L("أدواتي", "Mes outils", "My tools"))}
            <span className="ms-2 text-sm font-normal text-[var(--dim)]">
              {t3(L("الأكثر استخداماً", "Les plus utilisés", "Most used"))}</span>
          </h2>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">{mostUsed.map(tile)}</div>
        </section>
      )}

      <section aria-label={t3(L("تعلّم", "Apprendre", "Learn"))}>
        <h2 className="mb-2 font-bold">{t3(L("تعلّم", "Apprendre", "Learn"))}
          <span className="ms-2 text-sm font-normal text-[var(--dim)]">
            {t3(L("راجع وطوّر نفسك", "Réviser et progresser", "Review and improve"))}</span>
        </h2>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {deviceCard(L("قوانين المساح", "Formules du géomètre", "Survey formulas"),
            L("القانون مع رسم ومثال", "Formule, schéma, exemple", "Formula with diagram & example"),
            <BookOpen size={24} aria-hidden />, { kind: "learn" })}
          {deviceCard(L("ساحة التدريب", "Terrain d'entraînement", "Training field"),
            L("3 ألعاب: زاوية، اتجاه، مسطرة", "3 jeux : angle, gisement, mire", "3 games: angle, bearing, staff"),
            <Gamepad2 size={24} aria-hidden />, { kind: "learn" })}
          {deviceCard(L("اختبار اليوم", "Quiz du jour", "Daily quiz"),
            L("راجع معلوماتك — 5 أسئلة", "5 questions du jour", "5 questions, saved score"),
            <Lightbulb size={24} aria-hidden />, { kind: "learn" })}
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--dim)]">
          <GraduationCap size={14} aria-hidden />
          {t3(L("كل الأدوات مفتوحة لك كمالك — دون قفل", "Tous les outils ouverts (propriétaire)", "All tools open for the owner"))}
          <Compass size={14} aria-hidden className="ms-auto" />
        </p>
      </section>

      {CATEGORIES.map((cat) => (
        <section key={cat.title[2]} aria-label={t3(cat.title)}>
          <h2 className="mb-2 font-bold">{t3(cat.title)}
            <span className="num ms-2 text-sm font-normal text-[var(--dim)]">{num(cat.types.length)}</span>
          </h2>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">{cat.types.map(tile)}</div>
        </section>
      ))}
    </div>
  );
}

interface CalcProps {
  state: State;
  onBack: () => void;
  onViewReports: () => void;
}

export function CalculatorScreen({ type, state, onBack, onViewReports }: CalcProps & { type: CalcType }) {
  const { t, lang } = useT();
  const dec = state.settings.coordDecimals;
  const unit = state.settings.angleUnit;
  const prefs = mergePrefs(state.settings.prefs);
  const lu = prefs.lengthUnit;
  const L2 = (meters: number) => fmt(convertLength(meters, lu), lu === "m" ? dec : Math.max(0, dec - 2));
  const luLabel = `(${lu})`;
  const [saved, setSaved] = useState(false);
  const save = useSaveCalc(() => setSaved(true));
  const touch = () => setSaved(false);
  const spec = EXTRA_SPECS[type];
  const header = (
    <ScreenHeader title={spec ? tri(lang, spec.title) : t(CALC_LABELS[type] ?? type)}
      subtitle={t("حقيبة المساح")} onBack={onBack} />
  );
  const bar = (valid: boolean, payload: () => Parameters<typeof save.mutate>[0]) => (
    <SaveBar valid={valid && !save.isPending} saved={saved} error={save.isError}
      onViewReports={onViewReports} onSave={() => save.mutate(payload())} />
  );

  if (spec) return <ExtraCalc type={type} header={header} bar={bar} touch={touch} />;
  if (type === "distance-bearing") return <DistanceBearingCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "point-from") return <PointFromCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} />;
  if (type === "area") return <AreaCalc header={header} dec={dec} state={state} bar={bar} touch={touch} L={L2} luLabel={luLabel} prefs={prefs} />;
  if (type === "slope") return <SlopeCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "level-hi") return <LevelCalc header={header} dec={dec} bar={bar} touch={touch} />;
  if (type === "intersect-bb") return <IntersectBBCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "intersect-dd") return <IntersectDDCalc header={header} dec={dec} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "free-station") return <FreeStationCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} />;
  if (type === "traverse") return <TraverseCalc header={header} state={state} dec={dec} unit={unit} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "stakeout") return <StakeoutCalc header={header} dec={dec} unit={unit} state={state} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "curve") return <CurveCalc header={header} dec={dec} unit={unit} bar={bar} touch={touch} L={L2} luLabel={luLabel} />;
  if (type === "earthwork") return <EarthworkCalc header={header} dec={dec} bar={bar} touch={touch} />;
  if (type === "utm") return <UtmCalc header={header} dec={dec} bar={bar} touch={touch} />;
  return <AngleCalc header={header} bar={bar} touch={touch} />;
}
