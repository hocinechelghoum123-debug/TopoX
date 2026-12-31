// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Bell, CircleHelp, Crown, Lock, Plus, Satellite, Settings as SettingsIcon, Upload, X } from "lucide-react";
import { DxfPlanArt, EquipmentArt, NotebookArt, QuantitiesArt, SurveyGlyph, SurveyorCaseArt, type SurveyGlyphKind } from "../HomeArt";
import { useT, type Lang } from "../i18n";
import { daysUntil, formatDate, mergePrefs, proFeaturesLocked, todayStr, type Project, type State } from "../lib";
import { EmptyState, Modal, PrimaryButton } from "../ui";
import { FlowNumber } from "../motion/FlowNumber";
import { SubscriptionBanner } from "../shared/SubscriptionBits";
import { ProjectCard, ProjectForm } from "../projects/Projects";
import type { Route } from "../shared/route";
import { OnlineBadge } from "../shared/offline";
import { TopoxWordmark } from "../brand/Logo";
import { L, useTri } from "../field/tri";
import { loadLocalProfile } from "../account/localProfile";
import { api } from "../api";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function TrialBadge({ state, onOpen }: { state: State; onOpen: () => void }) {
  const { t } = useT();
  const sub = state.settings.subscription;
  const trial = sub.status === "trial";
  const pct = trial
    ? Math.min(100, Math.max(0, Math.round(((7 - (sub.daysLeft ?? 7)) / 7) * 100)))
    : sub.status === "pro" ? 100 : 0;
  const label = trial
    ? `${sub.daysLeft ?? 0} ${t((sub.daysLeft ?? 0) === 1 ? "يوم متبقٍ" : "أيام متبقية")}`
    : sub.status === "pro"
      ? "Pro"
      : sub.status === "expired"
        ? t("انتهت التجربة")
        : !sub.previewMode
          ? t("وضع المالك — وصول كامل")
          : t("التجربة المجانية");
  const ring = 2 * Math.PI * 15.5;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${t("الاشتراك والتجربة المجانية")}: ${label}`}
      className="flex shrink-0 items-center gap-2 rounded-full bg-[var(--surface)] py-1 pe-3 ps-1 shadow-sm ring-1 ring-[var(--border)] active:scale-95"
    >
      <span className="relative flex h-10 w-10 items-center justify-center">
        <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90" aria-hidden>
          <circle cx="20" cy="20" r="15.5" fill="none" stroke="var(--border)" strokeWidth="4" />
          <circle
            cx="20" cy="20" r="15.5" fill="none" stroke="var(--accent)" strokeWidth="4"
            strokeLinecap="round" strokeDasharray={ring} strokeDashoffset={ring * (1 - pct / 100)}
          />
        </svg>
        <Crown size={16} aria-hidden className="absolute text-[var(--accent-ink)]" />
      </span>
      <span className="text-start leading-tight">
        <span className="block text-xs font-semibold text-[var(--dim)]">
          {trial ? t("التجربة المجانية") : t("الاشتراك")}
        </span>
        <span className="block text-sm font-bold text-[var(--text)]">{label}</span>
      </span>
    </button>
  );
}

function HelpSheet({ onClose, go }: { onClose: () => void; go: (r: Route) => void }) {
  const { t } = useT();
  const rows: { icon: SurveyGlyphKind; title: string; body: string; route: Route }[] = [
    {
      icon: "projects", title: t("المشاريع"),
      body: t("ابدأ بمشروع جديد، أضف نقاط الرفع E/N/Z، ثم صدّرها CSV أو DXF."),
      route: { kind: "projects" },
    },
    {
      icon: "calculator", title: t("حقيبة المساح"),
      body: t("33 حاسبة طبوغرافية: مسافة واتجاه، تقاطعات، محطة حرة، Bowditch، غرس، منحنيات وUTM. النتائج تُحفظ في التقارير."),
      route: { kind: "calculators" },
    },
    {
      icon: "dxf", title: t("قراءة DXF / DWG"),
      body: t("افتح ملف DXF أو DWG من AutoCAD أو Covadis: يُحوَّل DWG إلى DXF مباشرة على جهازك، مع معاينة وطبقات وقياس واستخراج النقاط إلى مشروع."),
      route: { kind: "dxf" },
    },
    {
      icon: "notebook", title: t("المفكرة والمهام"),
      body: t("ملاحظات ميدانية ومهامك اليومية مرتبطة بمشاريعك."),
      route: { kind: "notes" },
    },
    {
      icon: "quantities", title: t("الكميات والمواد"),
      body: t("بنود × أسعار بالدينار مع المجاميع، وجرد الأجهزة مع تنبيه مواعيد المعايرة."),
      route: { kind: "quantities" },
    },
    {
      icon: "clients", title: t("العملاء"),
      body: t("زبائنك بهواتفهم وشركاتهم، وكل عميل بمشاريعه ومجاميعه."),
      route: { kind: "clients" },
    },
    {
      icon: "library", title: t("المكتبة"),
      body: t("ملفاتك ومجلداتك في مكان واحد."),
      route: { kind: "library" },
    },
  ];
  return (
    <Modal title={t("كيف تستعمل TOPOX؟")} onClose={onClose}>
      <div className="space-y-2">
        {rows.map((row) => (
          <button
            key={row.title}
            type="button"
            onClick={() => { onClose(); go(row.route); }}
            className="flex w-full items-start gap-3 rounded-2xl bg-[var(--surface-alt)] p-3 text-start ring-1 ring-[var(--border)] active:scale-[0.99]"
          >
            <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl">
              <SurveyGlyph kind={row.icon} />
            </span>
            <span>
              <span className="block font-bold leading-snug">{row.title}</span>
              <span className="block text-sm leading-relaxed text-[var(--dim)]">{row.body}</span>
            </span>
          </button>
        ))}
        <PrimaryButton onClick={onClose}>{t("فهمت، شكراً")}</PrimaryButton>
      </div>
    </Modal>
  );
}

export function Home({ state, go, onChangeLang }: { state: State; go: (r: Route) => void; onChangeLang: (lang: Lang) => void }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const [projectForm, setProjectForm] = useState<Project | "new" | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const queryClient = useQueryClient();
  const deleteExamples = useMutation({
    mutationFn: () => api.deleteExampleData({}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const hour = new Date().getHours();
  // Generic greeting for visitors; a name appears only when the user
  // saved a local profile on this device (never a hard-coded name).
  const profileName = loadLocalProfile()?.name.trim().split(/\s+/)[0] ?? "";
  const greeting = hour >= 5 && hour < 12
    ? t3(L("صباح الخير يا مسّاح", "Bonjour, géomètre", "Good morning, surveyor"))
    : t3(L("مساء الخير يا مسّاح", "Bonsoir, géomètre", "Good evening, surveyor"));
  const hasExampleData = state.projects.some((p) => p.isExample)
    || state.calculations.some((c) => c.isExample)
    || state.notes.some((n) => n.isExample)
    || state.tasks.some((task) => task.isExample)
    || state.equipment.some((e) => e.isExample)
    || state.library.some((l) => l.isExample && !l.deletedAt)
    || state.jobs.some((j) => j.isExample);
  const activeProjects = state.projects.filter((p) => p.status === "active" && !p.isExample).length;
  const openTasks = state.tasks.filter((task) => !task.done && !task.isExample).length;
  const overdue = state.equipment.filter((e) => {
    if (e.isExample) return false;
    const d = daysUntil(e.calibrationDue);
    return d !== null && d < 0;
  });
  const dueSoon = state.equipment.filter((e) => {
    if (e.isExample) return false;
    const d = daysUntil(e.calibrationDue);
    return d !== null && d >= 0 && d <= 30;
  });
  const latestProject = state.projects[0];
  const sub = state.settings.subscription;
  const locked = proFeaturesLocked(sub);
  const realProjects = state.projects.filter((p) => !p.isExample).length;
  const newProject = () => {
    if (locked && realProjects >= 1) go({ kind: "subscription", lockedNotice: true });
    else setProjectForm("new");
  };
  useEffect(() => {
    const onNew = () => newProject();
    window.addEventListener("massahi:new-project", onNew);
    return () => window.removeEventListener("massahi:new-project", onNew);
  });

  const tools: {
    title: string; desc: string; art: ReactNode; route: Route;
    accent: string; tint: string; badge?: string;
  }[] = [
    {
      title: t("حقيبة المساح"), desc: t("إحداثيات · منسوب · زاوية"),
      art: <SurveyorCaseArt label={t("حقيبة المساح")} />,
      route: { kind: "calculators" }, accent: "#F5C400", tint: "bg-[var(--tint-yellow)]",
    },
    {
      title: t("المفكرة والمهام"), desc: t("ملاحظاتك ومهامك في مكان واحد"),
      art: <NotebookArt label={t("المفكرة والمهام")} />,
      route: { kind: "notes" }, accent: "#0E7A4F", tint: "bg-[var(--tint-green)]",
      badge: openTasks > 0 ? t(`${openTasks} ${openTasks === 1 ? "مهمة واحدة مفتوحة" : "مهمة مفتوحة"}`) : undefined,
    },
    {
      title: t("الكميات والمواد"), desc: t("حجوم · مساحات · ستاكات"),
      art: <QuantitiesArt label={t("الكميات والمواد")} />,
      route: { kind: "quantities" }, accent: "#F5C400", tint: "bg-[var(--tint-yellow)]",
    },
    {
      title: t("الأجهزة والمعدات"), desc: t("المعايرة والسجل والتنبيهات"),
      art: <EquipmentArt label={t("الأجهزة والمعدات")} />,
      route: { kind: "equipment" }, accent: "#0E7A4F", tint: "bg-[var(--tint-green)]",
      badge: overdue.length > 0
        ? t(`${overdue.length} معايرة متأخرة`)
        : dueSoon.length > 0 ? t(`${dueSoon.length} معايرة قريبة`) : undefined,
    },
  ];

  return (
    <div className="pt-safe-offset-4">
      {/* Header: greeting, help, language, settings, trial status.
          Rows stack/wrap on narrow phones so nothing is clipped or
          overlapped by the shell header. */}
      <header>
        <div className="mb-3 flex items-center justify-between gap-3">
          <TopoxWordmark size={34} />
          <span className="whitespace-nowrap text-[13px] font-semibold text-[var(--dim)]">
            {formatDate(lang, todayStr())}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h1 className="min-w-0 flex-1 basis-44 text-2xl font-bold leading-snug text-[var(--text)] sm:text-3xl">
            {greeting}{profileName && <span className="text-[var(--accent-ink)]" dir="auto">، {profileName}</span>}
          </h1>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label={t("المساعدة")}
              className="flex h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 font-bold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
            >
              <CircleHelp size={20} aria-hidden />
              {t("المساعدة")}
            </button>
            <button
              type="button"
              onClick={() => go({ kind: "settings" })}
              aria-label={t("الإعدادات")}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] shadow-sm ring-1 ring-[var(--border)] active:scale-95"
            >
              <SettingsIcon size={22} aria-hidden />
            </button>
          </div>
        </div>
        <p className="mt-1 text-[15px] leading-relaxed text-[var(--dim)]">
          {t("منصة واحدة. كل حلول المساحة.")}
        </p>
        <div
          role="group"
          aria-label={t("لغة الواجهة")}
          className="mt-4 flex w-full max-w-sm items-center gap-1 rounded-full bg-[var(--surface)] p-1 shadow-sm ring-1 ring-[var(--border)]"
        >
          {([
            { code: "fr", label: "Français" },
            { code: "ar", label: "العربية" },
            { code: "en", label: "English" },
          ] as { code: Lang; label: string }[]).map((option) => (
            <button
              key={option.code}
              type="button"
              onClick={() => onChangeLang(option.code)}
              aria-pressed={lang === option.code}
              aria-label={`${t("لغة الواجهة")}: ${option.label}`}
              className={`flex h-11 min-w-14 flex-1 items-center justify-center rounded-full px-3 text-sm font-bold active:scale-95 ${
                lang === option.code
                  ? "bg-[var(--navy)] text-[var(--on-navy)]"
                  : "text-[var(--dim)] hover:text-[var(--text)]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <TrialBadge state={state} onOpen={() => go({ kind: "subscription" })} />
          <OnlineBadge />
          <span className="inline-flex min-h-11 items-center rounded-full bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--dim)] ring-1 ring-[var(--border)]">
            {activeProjects} {t(activeProjects === 1 ? "مشروع واحد جارٍ" : "مشروع جارٍ")}
          </span>
          {(overdue.length > 0 || dueSoon.length > 0) && (
            <button
              type="button"
              onClick={() => go({ kind: "equipment" })}
              className="flex h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-sm font-bold text-[var(--on-accent)] shadow-sm active:scale-95"
            >
              <AlertTriangle size={16} aria-hidden />
              {overdue.length > 0 ? t(`${overdue.length} معايرة متأخرة`) : t(`${dueSoon.length} معايرة خلال 30 يوماً`)}
            </button>
          )}
        </div>
      </header>

      <SubscriptionBanner state={state} onOpen={() => go({ kind: "subscription" })} />
      {hasExampleData && (
        <p role="note" className="mt-3 rounded-xl bg-[var(--accent)]/15 px-3 py-2 text-sm font-semibold leading-relaxed text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/40">
          {t3(L(
            "العناصر المعلّمة «مثال تدريبي» بيانات مثال للتجربة فقط، وليست بياناتك. احذفها متى شئت ولن تعود — ولا تُحذف بياناتك الحقيقية أبداً.",
            "Les éléments marqués « Exemple » sont des données d'exemple pour essayer, pas vos données. Supprimez-les quand vous voulez ; vos vraies données ne sont jamais supprimées.",
            "Items marked “Example” are example data for trying out, not your data. Delete them whenever you like; your real data is never deleted.",
          ))}
          <button
            type="button"
            disabled={deleteExamples.isPending}
            onClick={() => deleteExamples.mutate()}
            className="mt-2 flex min-h-11 items-center rounded-full bg-[var(--surface)] px-4 font-bold text-[var(--text)] ring-1 ring-[var(--accent)]/60 active:scale-95 disabled:opacity-50"
          >
            {t3(L("حذف بيانات المثال والبدء فارغاً", "Supprimer les exemples et commencer à vide", "Delete example data and start clean"))}
          </button>
        </p>
      )}
      <ReminderBanner state={state} go={go} />

      <h2 className="eyebrow mb-3 mt-6">{t("وصول سريع")}</h2>
      {/* 2×2 illustrated tool cards (4 across on desktop) */}
      <div className="stagger-in grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {tools.map((tool) => (
          <button
            key={tool.title}
            type="button"
            onClick={() => go(tool.route)}
            aria-label={tool.title}
            className="card-premium lift overflow-hidden rounded-[var(--radius-lg)] bg-[var(--surface)] text-start active:scale-[0.98]"
            style={{ boxShadow: `inset 0 3px 0 ${tool.accent}, var(--shadow-card)` }}

          >
            <span className={`block aspect-[200/118] w-full p-2 ${tool.tint}`}>
              {tool.art}
            </span>
            <span className="block px-3.5 pb-3.5 pt-2.5">
              <span className="block text-base font-bold leading-snug">{tool.title}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--dim)]">{tool.desc}</span>
              {tool.badge && (
                <span className="mt-2 inline-block rounded-full bg-[var(--accent)]/20 px-2 py-0.5 text-xs font-bold text-[var(--accent-ink)]">
                  {tool.badge}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>

      {/* DXF reader strip */}
      <button
        type="button"
        onClick={() => go(locked ? { kind: "subscription", lockedNotice: true } : { kind: "dxf" })}
        aria-label={t("قراءة DXF / DWG")}
        className="rise-in mt-3.5 flex w-full items-center gap-3 overflow-hidden lift rounded-[var(--radius-lg)] bg-[linear-gradient(135deg,var(--navy),var(--navy-2))] p-3 text-start text-[var(--on-navy)] shadow-[var(--shadow-pop)] ring-1 ring-[var(--accent)]/50 active:scale-[0.99] sm:p-4"
      >
        <span className="block h-[76px] w-[118px] shrink-0 overflow-hidden rounded-2xl bg-[var(--tint-green)] p-1">
          <DxfPlanArt label={t("قراءة DXF / DWG")} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-base font-bold leading-snug">
            {t("قراءة DXF / DWG")}
            {locked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--on-accent)]">
                <Lock size={12} aria-hidden /> Pro
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-sm leading-relaxed text-[var(--on-navy)]/80">
            {t("مخططات AutoCAD وCovadis — DWG يُحوَّل مباشرة")}
          </span>
        </span>
        <Upload size={24} aria-hidden className="shrink-0 text-[var(--accent)]" />
      </button>

      {/* Field GPS strip */}
      <button
        type="button"
        onClick={() => go({ kind: "field" })}
        aria-label={t3(L("الرفع الميداني GPS", "Levé terrain GPS", "Field surveying GPS"))}
        className="rise-in mt-3.5 flex w-full items-center gap-3 card-premium lift rounded-[var(--radius-lg)] bg-[var(--surface)] p-3.5 text-start ring-1 ring-[var(--border)] active:scale-[0.99] sm:p-4"
        style={{ animationDelay: "70ms" }}
      >
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--navy)] text-[var(--accent)]">
          <Satellite size={26} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold leading-snug">
            {t3(L("الرفع الميداني GPS", "Levé terrain GPS", "Field surveying GPS"))}
          </span>
          <span className="mt-0.5 block text-sm leading-relaxed text-[var(--dim)]">
            {t3(L(
              "موقع حقيقي، حفظ نقاط بالمشروع، خريطة دون اتصال",
              "Position réelle, points par projet, carte hors ligne",
              "Real position, points by project, offline map",
            ))}
          </span>
        </span>
      </button>

      {/* Clients strip */}
      <button
        type="button"
        onClick={() => go({ kind: "clients" })}
        aria-label={t("العملاء")}
        className="rise-in mt-3.5 flex w-full items-center gap-3 card-premium lift rounded-[var(--radius-lg)] bg-[var(--surface)] p-3.5 text-start ring-1 ring-[var(--border)] active:scale-[0.99] sm:p-4"
        style={{ animationDelay: "140ms" }}
      >
        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl">
          <SurveyGlyph kind="clients" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold leading-snug">
            {t("العملاء")} <span className="text-[var(--dim)]">· <FlowNumber value={String(state.clients.length)} /></span>
          </span>
          <span className="mt-0.5 block text-sm leading-relaxed text-[var(--dim)]">
            {t("زبائنك ومشاريعهم في مكان واحد")}
          </span>
        </span>
      </button>

      {/* Continue where you left off */}
      {latestProject && (
        <section className="mt-7">
          <h2 className="eyebrow mb-3">{t("تابع من حيث توقفت")}</h2>
          <ProjectCard project={latestProject} state={state} onOpen={() => go({ kind: "project", id: latestProject.id })} />
        </section>
      )}

      {/* Projects */}
      <section className="mt-7">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            {t("مشاريع حديثة")} <span className="text-[var(--dim)]">·</span>{" "}
            <FlowNumber value={String(realProjects)} />
          </h2>
          <span className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => go({ kind: "projects" })}
              className="flex h-11 items-center rounded-full bg-[var(--surface)] px-4 font-bold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
            >
              {t3(L("إدارة المشاريع", "Gestion des projets", "Manage projects"))}
            </button>
            <button
              type="button"
              onClick={newProject}
              className="flex h-11 items-center gap-1.5 rounded-full bg-[var(--navy)] px-4 font-bold text-[var(--on-navy)] active:scale-95"
            >
              <Plus size={19} aria-hidden />
              {t("مشروع جديد")}
            </button>
          </span>
        </div>
        {realProjects === 0 && (
          <p role="note" className="mb-3 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm font-semibold leading-relaxed text-[var(--dim)] ring-1 ring-[var(--border)]">
            {t3(L(
              "قبل أول مشروع: بياناتك محلية على هذا الجهاز فقط والمزامنة السحابية قادمة. النسخة الاحتياطية JSON من الإعدادات تحفظ البيانات فقط ولا تشمل المرفقات ولا محتوى الملفات — احتفظ بملفاتك الأصلية منفصلة.",
              "Avant votre premier projet : vos données sont locales sur cet appareil, la synchronisation cloud arrive. La sauvegarde JSON des paramètres ne contient que les données, ni les pièces jointes ni le contenu des fichiers — gardez vos fichiers originaux à part.",
              "Before your first project: your data is local on this device only and cloud sync is coming. The JSON backup in Settings saves data only and does not include attachments or file contents — keep your original files separately.",
            ))}
          </p>
        )}
        {locked && (
          <p className="mb-3 flex items-center gap-2 rounded-xl bg-[var(--accent)]/15 px-3 py-2 text-sm font-semibold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/40">
            <Lock size={16} aria-hidden className="shrink-0" />
            {t("الخطة المجانية (معاينة): مشروع واحد جديد، ومشاريعك الحالية كلها تبقى متاحة.")}
          </p>
        )}
        {state.projects.length === 0 ? (
          <EmptyState
            title={t("لا مشاريع بعد")}
            body={t("أنشئ أول مشروع: اسم، ولاية وبلدية، ونقاط الرفع E/N/Z مع تصدير CSV.")}
            actionLabel={t("مشروع جديد")}
            onAction={newProject}
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {state.projects.map((p) => (
              <ProjectCard key={p.id} project={p} state={state} onOpen={() => go({ kind: "project", id: p.id })} />
            ))}
          </div>
        )}
      </section>

      {/* Home footer: link to the marketing landing page, e.g. to
          share TOPOX with another surveyor. */}
      <footer className="mt-9 border-t border-[var(--border)] pt-4 text-center">
        <a
          href="/landing"
          className="inline-flex min-h-11 items-center rounded-full px-4 font-bold text-[var(--accent-ink)] underline decoration-[var(--accent)] decoration-2 underline-offset-4 active:scale-95"
        >
          {lang === "fr"
            ? "Découvrir TOPOX — page de présentation"
            : lang === "en"
              ? "Discover TOPOX — landing page"
              : "اكتشف TOPOX — صفحة التعريف بالتطبيق"}
        </a>
        <p className="mt-1 text-[13px] font-semibold text-[var(--dim)]">
          {t("منصة واحدة. كل حلول المساحة.")}
        </p>
      </footer>

      {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} go={go} />}
      {projectForm && (
        <ProjectForm
          clients={state.clients}
          project={projectForm === "new" ? null : projectForm}
          onClose={() => setProjectForm(null)}
          onSaved={(id) => { setProjectForm(null); go({ kind: "project", id }); }}
        />
      )}
    </div>
  );
}


export function FloatingButton({ prefs, go }: { prefs: ReturnType<typeof mergePrefs>; go: (r: Route) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const size = prefs.floatingSize === "S" ? 48 : prefs.floatingSize === "L" ? 68 : 58;
  const actions: { label: string; icon: ReactNode; run: () => void }[] = [
    {
      label: t("مشروع جديد"), icon: <Plus size={21} aria-hidden />,
      run: () => {
        go({ kind: "home" });
        window.setTimeout(() => window.dispatchEvent(new Event("massahi:new-project")), 60);
      },
    },
    { label: t("حقيبة المساح"), icon: <SurveyGlyph kind="calculator" className="h-9 w-9" />, run: () => go({ kind: "calculators" }) },
    { label: t("قراءة DXF / DWG"), icon: <SurveyGlyph kind="dxf" className="h-9 w-9" />, run: () => go({ kind: "dxf" }) },
    { label: t("التقارير"), icon: <SurveyGlyph kind="report" className="h-9 w-9" />, run: () => go({ kind: "reports" }) },
    { label: t("العملاء"), icon: <SurveyGlyph kind="clients" className="h-9 w-9" />, run: () => go({ kind: "clients" }) },
  ];
  return (
    <div className="no-print fixed bottom-safe-offset-32 end-4 z-30 flex flex-col items-end gap-2">
      {open && (
        <div className="flex flex-col gap-1.5 rounded-[20px] bg-[var(--surface)] p-2 shadow-[var(--shadow-pop)] ring-1 ring-[var(--border)]">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => { setOpen(false); a.run(); }}
              className="flex min-h-11 items-center gap-2.5 rounded-2xl px-3.5 font-bold text-[var(--text)] transition hover:bg-[var(--surface-alt)] active:scale-[0.97]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--navy)] text-[var(--accent)]">
                {a.icon}
              </span>
              {a.label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        aria-label={t("إجراءات سريعة")}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{ width: size, height: size, opacity: prefs.floatingOpacity / 100 }}
        className="flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--shadow-pop)] ring-1 ring-black/10 transition active:scale-95"
      >
        {open ? <X size={26} aria-hidden /> : <Plus size={28} aria-hidden />}
      </button>
    </div>
  );
}

// ---------------- Daily reminder banner ----------------

function ReminderBanner({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t } = useT();
  const prefs = useMemo(() => mergePrefs(state.settings.prefs), [state.settings.prefs]);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem("massahi-reminder-dismissed") === todayStr();
    } catch {
      return false;
    }
  });
  if (prefs.reminder === "off" || dismissed) return null;
  if (prefs.reminder === "evening7" && new Date().getHours() < 19) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem("massahi-reminder-dismissed", todayStr());
    } catch {
      // storage unavailable; banner returns next open
    }
  };
  return (
    <div className="mt-4 flex items-center gap-3 rounded-[20px] bg-[var(--navy)] p-3.5 text-[var(--on-navy)] shadow-sm">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[var(--accent)]">
        <Bell size={22} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold leading-snug">{t("تذكير اليوم")}</span>
        <span className="block text-sm text-[var(--on-navy)]/80">
          {t("تمرين قصير: جرّب حاسبة أو راجع مهامك المفتوحة.")}
        </span>
      </span>
      <button
        type="button"
        onClick={() => go({ kind: "calculators" })}
        className="min-h-11 shrink-0 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
      >
        {t("حقيبة المساح")}
      </button>
      <button
        type="button"
        aria-label={t("إخفاء التذكير اليوم")}
        onClick={dismiss}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 active:scale-95"
      >
        <X size={19} aria-hidden />
      </button>
    </div>
  );
}
