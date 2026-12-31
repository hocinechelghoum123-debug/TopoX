// Subscription / 7-day trial simulation («الاشتراك / Abonnement»).
// Real online payment is not connected yet: the pay button says so and
// never fakes a charge. Pro can be previewed with a clearly-labelled
// demo activation. Owner mode (preview off) always has full access.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BellRing, CalendarClock, Check, CreditCard, Crown, Eye, FlaskConical,
  Lock, RotateCcw, ShieldCheck, Sparkles, X,
} from "lucide-react";
import { api } from "./api";
import { useT } from "./i18n";
import { L, useTri } from "./field/tri";
import { fmtDA, formatDate, proFeaturesLocked, type State, type Subscription } from "./lib";
import { Card, ErrorText, PrimaryButton, ScreenHeader } from "./ui";
import { SubscriptionArt, SurveyGlyph } from "./HomeArt";
import { PaymentPanel } from "./payment/PaymentPanel";
import { PRICING, PRO_YEARLY_MONTHLY_EQUIVALENT_DA, PRO_YEARLY_SAVING_DA } from "./pricing";

export { PreviewBar, SubscriptionBanner, statusLabel } from "./shared/SubscriptionBits";

type Tier = "free" | "pro" | "business";
const COMPARISON: { label: string; free: string | boolean; pro: string | boolean; business: string | boolean }[] = [
  { label: "الحاسبات الأساسية", free: true, pro: true, business: true },
  { label: "الحاسبات المتقدمة و33 أداة", free: false, pro: true, business: true },
  { label: "المشاريع والنقاط", free: "مشروع واحد", pro: "غير محدودة", business: "غير محدودة" },
  { label: "تخزين النقاط الأساسي", free: true, pro: true, business: true },
  { label: "تقارير PDF أساسية", free: true, pro: true, business: true },
  { label: "تقارير PDF احترافية", free: false, pro: true, business: true },
  { label: "تصدير Excel", free: false, pro: true, business: true },
  { label: "قراءة وتحرير DWG/DXF", free: false, pro: true, business: true },
  { label: "GPS وأدوات ميدانية متقدمة", free: "أساسي", pro: true, business: true },
  { label: "نسخ احتياطي ومزامنة سحابية", free: "محلي فقط", pro: true, business: true },
  { label: "إدارة مشاريع متقدمة", free: false, pro: true, business: true },
  { label: "أعضاء فريق متعددون", free: false, pro: false, business: true },
  { label: "هوية الشركة على التقارير", free: false, pro: false, business: true },
  { label: "مشاريع مشتركة وتعاون الفريق", free: false, pro: false, business: true },
  { label: "تقارير شركة مركزية", free: false, pro: false, business: true },
  { label: "المفكرة والمهام والمعدات", free: true, pro: true, business: true },
];

function Cell({ value }: { value: string | boolean }) {
  const { t } = useT();
  if (value === true) {
    return (
      <span className="flex justify-center text-[var(--success)]" role="img" aria-label={t("متوفر")}>
        <Check size={20} aria-hidden />
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="flex justify-center text-[var(--dim)]" role="img" aria-label={t("غير متوفر")}>
        <X size={20} aria-hidden />
      </span>
    );
  }
  return <span className="block text-center text-sm font-semibold">{t(value)}</span>;
}

export function SubscriptionScreen({
  state, onBack, lockedNotice,
}: {
  state: State;
  onBack: () => void;
  lockedNotice?: boolean;
}) {
  const { t, lang } = useT();
  const t3 = useTri();
  const queryClient = useQueryClient();
  const sub = state.settings.subscription;
  const locked = proFeaturesLocked(sub);
  const [plan, setPlan] = useState<"monthly" | "yearly">(
    sub.plan === "monthly" ? "monthly" : "yearly",
  );
  const [tier, setTier] = useState<Tier>("pro");
  const [payMessage, setPayMessage] = useState("");
  const [error, setError] = useState("");

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["state"] });
  const onError = () => setError(t("تعذّر تنفيذ العملية، حاول مرة أخرى."));
  const startTrial = useMutation({ mutationFn: () => api.startTrial({}), onSuccess: invalidate, onError });
  const demoPro = useMutation({
    mutationFn: () => api.activateDemoPro({ plan }),
    onSuccess: () => { setPayMessage(""); invalidate(); },
    onError,
  });
  const cancelDemo = useMutation({ mutationFn: () => api.cancelDemoPro({}), onSuccess: invalidate, onError });
  const resetDemo = useMutation({ mutationFn: () => api.resetSubscriptionDemo({}), onSuccess: invalidate, onError });
  const simulate = useMutation({
    mutationFn: (elapsedDays: number) => api.simulateTrialDay({ elapsedDays }),
    onSuccess: invalidate, onError,
  });
  const setPreview = useMutation({
    mutationFn: (enabled: boolean) => api.setPreviewMode({ enabled }),
    onSuccess: invalidate, onError,
  });
  const busy = startTrial.isPending || demoPro.isPending || cancelDemo.isPending
    || resetDemo.isPending || simulate.isPending || setPreview.isPending;

  const planPrice = tier === "free" ? 0 : tier === "business" ? (plan === "monthly" ? PRICING.businessMonthlyPerUserDA : PRICING.businessYearlyPerUserDA) : plan === "monthly" ? PRICING.proMonthlyDA : PRICING.proYearlyDA;
  const trialProgress = sub.status === "trial" && sub.daysLeft !== null
    ? Math.round(((7 - sub.daysLeft) / 7) * 100)
    : sub.status === "expired" ? 100 : 0;

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t("الاشتراك")}
        subtitle={t("تجربة مجانية 7 أيام ثم Pro — Abonnement")}
        onBack={onBack}
      />
      <div className="space-y-4">
        <p role="note" className="flex items-start gap-2 rounded-[var(--radius)] border-2 border-dashed border-[var(--accent)]/70 bg-[var(--accent)]/10 p-4">
          <FlaskConical size={22} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
          <span><strong className="block">{t3(L("الأسعار المخططة — الدفع قريباً", "Tarifs prévus — paiement bientôt", "Planned prices — payment coming soon"))}</strong>
          <span className="text-sm leading-relaxed">{t3(L("هذه هي الأسعار المخططة عند إطلاق الدفع. لا يُخصم أي مبلغ الآن ولا يوجد دفع حقيقي بعد — جرّب Pro مجاناً 7 أيام.", "Ce sont les tarifs prévus au lancement du paiement. Aucun montant n'est prélevé et il n'y a pas encore de paiement réel — essayez Pro gratuitement 7 jours.", "These are the planned prices for when payment launches. Nothing is charged now and there is no real payment yet — try Pro free for 7 days."))}</span></span>
        </p>
        {lockedNotice && locked && (
          <p role="status" className="flex items-start gap-2 rounded-[var(--radius)] bg-[var(--accent)]/15 p-4 font-semibold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/50">
            <Lock size={20} aria-hidden className="mt-1 shrink-0" />
            {t("هذه الميزة من مزايا Pro. في وضع المعاينة هي مقفلة على الخطة المجانية — فعّل التجربة أو Pro، أو أنهِ المعاينة للعودة لوضع المالك.")}
          </p>
        )}

        {/* Current status */}
        <section className="rounded-[var(--radius)] bg-[var(--navy)] p-5 text-[var(--on-navy)] shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-[var(--on-navy)]/75">{t("حالتك الحالية")}</p>
              <h2 className="mt-0.5 flex items-center gap-2.5 text-2xl font-bold leading-snug">
                <span className="h-10 w-10 shrink-0 overflow-hidden rounded-xl ring-1 ring-white/25">
                  <SurveyGlyph kind="subscription" />
                </span>
                {sub.status === "pro"
                  ? t("Pro مفعّل")
                  : sub.status === "trial"
                    ? t("التجربة المجانية")
                    : sub.status === "expired"
                      ? t("انتهت التجربة المجانية")
                      : t("الخطة المجانية")}
              </h2>
            </div>
            <span className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold ring-1 ring-white/25">
              {sub.previewMode ? t("وضع المعاينة") : t("وضع المالك")}
            </span>
          </div>

          <div className="mt-4 h-32 overflow-hidden rounded-2xl bg-[#EFF9F1] p-1 ring-1 ring-white/25 dark:bg-[#102B1E]">
            <SubscriptionArt />
          </div>

          {sub.status === "trial" && (
            <div className="mt-4">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="num text-4xl font-bold text-[var(--accent)]">{sub.daysLeft ?? 0}</span>
                <span className="font-semibold">{t("أيام متبقية من التجربة")}</span>
                {sub.trialEndsAt && (
                  <span className="text-sm text-[var(--on-navy)]/75">
                    {t("تنتهي في")} {formatDate(lang, sub.trialEndsAt)}
                  </span>
                )}
              </p>
              <div
                className="mt-3 h-3 overflow-hidden rounded-full bg-white/15"
                role="progressbar"
                aria-valuenow={trialProgress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t("تقدّم التجربة المجانية")}
              >
                <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(trialProgress, 4)}%` }} />
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-sm text-[var(--on-navy)]/80">
                <BellRing size={16} aria-hidden />
                {t("سنذكّرك في اليوم الخامس واليوم السابع قبل انتهاء التجربة.")}
              </p>
            </div>
          )}
          {sub.status === "free" && (
            <p className="mt-3 text-[var(--on-navy)]/85">
              {t("لم تبدأ تجربتك بعد. جرّب كل مزايا Pro مجاناً لمدة 7 أيام، دون بطاقة بنكية في هذا النموذج.")}
            </p>
          )}
          {sub.status === "expired" && (
            <p className="mt-3 text-[var(--on-navy)]/85">
              {t("انتهت الأيام السبعة. بياناتك ومشاريعك محفوظة كلها ولم يُحذف شيء — الحاسبات تبقى مجانية، وPro يعيد فتح بقية المزايا.")}
            </p>
          )}
          {sub.status === "pro" && (
            <p className="mt-3 text-[var(--on-navy)]/85">
              {sub.plan === "yearly" ? t("الخطة السنوية") : t("الخطة الشهرية")}
              {" • "}
              <span className="num font-bold">{fmtDA(planPriceFor(sub.plan), lang)}</span>
              {" — "}
              {t("هذا تفعيل تجريبي للمطور، لم يتم أي دفع حقيقي.")}
            </p>
          )}
          {!sub.previewMode && (
            <p className="mt-3 flex items-start gap-1.5 text-sm text-[var(--on-navy)]/80">
              <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />
              {t("أنت المالك: كل المزايا مفتوحة لك دائماً. فعّل «وضع المعاينة» أسفله فقط لترى ما يراه الزبون.")}
            </p>
          )}

          <p className="mt-3 rounded-xl bg-white/10 p-3 text-sm font-semibold leading-relaxed ring-1 ring-white/20">
            {sub.previewMode
              ? t3(L("أنت على الخطة المجانية: 33 حاسبة ومشروع واحد مجاناً، وPro (الدفع قريباً) يفتح DWG والتقارير والمشاريع غير المحدودة بعد تجربة مجانية 7 أيام.", "Vous êtes sur le gratuit : 33 calculs et un projet gratuits, Pro (paiement bientôt) ouvre DWG, rapports et projets illimités après 7 jours d'essai gratuit.", "You are on the free plan: 33 calculators and one project free, Pro (payment coming soon) unlocks DWG, reports and unlimited projects after a 7-day free trial."))
              : t3(L("وضع المالك: وصول كامل لك؛ الزائر الجديد يبدأ مجاناً (33 حاسبة + مشروع واحد) ثم تجربة Pro ‏7 أيام، والدفع قريباً بالأسعار المخططة أعلاه.", "Mode propriétaire : accès complet pour vous ; le nouveau visiteur commence gratuitement (33 calculs + un projet), puis 7 jours d'essai Pro, paiement bientôt aux tarifs prévus ci-dessus.", "Owner mode: full access for you; a new visitor starts free (33 calculators + one project), then a 7-day Pro trial, with payment coming soon at the planned prices above."))}
          </p>
          {sub.status === "free" && (
            <button
              type="button"
              onClick={() => startTrial.mutate()}
              disabled={busy}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 text-lg font-bold text-[var(--on-accent)] shadow-sm disabled:opacity-50 active:scale-[0.98]"
            >
              <Sparkles size={22} aria-hidden />
              {t("ابدأ التجربة المجانية 7 أيام")}
            </button>
          )}
        </section>

        <ErrorText>{error}</ErrorText>

        {/* How the trial works */}
        <Card>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
            <CalendarClock size={22} aria-hidden className="text-[var(--accent-ink)]" />
            {t("كيف تعمل التجربة؟")}
          </h2>
          <ol className="space-y-3">
            {[
              t("تبدأ التجربة من أول تفعيل، ويُحفظ تاريخ بدايتها في الخادم."),
              t("طوال 7 أيام كل شيء مفتوح: قراءة DXF، تصدير التقارير، مشاريع غير محدودة والنسخ الاحتياطي."),
              t("تذكير في اليوم الخامس وآخر في اليوم السابع، حتى لا تفاجأ بالانتهاء."),
              t("بعد الانتهاء تبقى الحاسبات مجانية وبياناتك محفوظة، وتُقفل مزايا Pro فقط حتى تفعيل الاشتراك."),
            ].map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--navy)] font-bold text-[var(--accent)]">
                  {i + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </Card>

        {/* Free vs Pro */}
        <Card>
          <h2 className="mb-3 text-lg font-bold">{t("مقارنة الخطط الثلاث")}</h2>
          <div className="grid grid-cols-[1fr_3.4rem_3.4rem_4.2rem] items-center gap-x-2 border-b border-[var(--border)] pb-2 text-sm font-bold text-[var(--dim)]">
            <span>{t("الميزة")}</span>
            <span className="text-center">{t("مجاني")}</span>
            <span className="text-center text-[var(--accent-ink)]">Pro</span>
            <span className="text-center">Business</span>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {COMPARISON.map((row) => (
              <li key={row.label} className="grid grid-cols-[1fr_3.4rem_3.4rem_4.2rem] items-center gap-x-2 py-2.5">
                <span className="font-semibold leading-snug">{t(row.label)}</span>
                <Cell value={row.free} />
                <Cell value={row.pro} />
                <Cell value={row.business} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-[var(--dim)]">
            {t("المشروع التدريبي لا يُحسب ضمن مشروع الخطة المجانية، وبياناتك لا تُحذف أبداً عند الرجوع للمجاني.")}
          </p>
        </Card>

        {/* Plans */}
        <section>
          <h2 className="mb-2 text-lg font-bold">{t("مقارنة الخطط الثلاث")}</h2>
          <p className="mb-3 text-sm text-[var(--dim)]">{t("اختر خطة لمعاينة سعرها التجريبي")} — {t("سعر اختبار مقترح")}</p>
          <div className="mb-3 grid gap-3 sm:grid-cols-3" role="group" aria-label={t("مقارنة الخطط الثلاث")}>
            {([
              ["free", t("مجاني"), t("للمسّاح الفردي الذي يبدأ"), 0, t("مجاناً دائماً")],
              ["pro", "Pro", t("للمسّاح المحترف في الميدان"), plan === "monthly" ? PRICING.proMonthlyDA : PRICING.proYearlyDA, t("الأنسب للمسّاح الفردي")],
              ["business", "Business", t("للشركات والمكاتب والفرق"), plan === "monthly" ? PRICING.businessMonthlyPerUserDA : PRICING.businessYearlyPerUserDA, t("للفرق والشركات")],
            ] as const).map(([id, name, desc, price, badge]) => (
              <button key={id} type="button" aria-pressed={tier === id} onClick={() => setTier(id)}
                className={`relative rounded-[var(--radius)] p-4 text-start shadow-sm ring-2 transition active:scale-[0.99] ${id === "pro" ? "bg-[var(--navy)] text-[var(--on-navy)]" : "bg-[var(--surface)]"} ${tier === id ? "ring-[var(--accent)]" : "ring-[var(--border)]"}`}>
                <span className="mb-2 inline-block rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">{badge}</span>
                <span className="block text-xl font-bold">{name}</span>
                <span className="mt-1 block text-sm opacity-80">{desc}</span>
                <span className="num mt-2 block text-2xl font-bold">{fmtDA(price, lang)}<span className="text-sm font-semibold opacity-75"> / {plan === "monthly" ? t("شهر") : t("سنة")}{id === "business" ? ` · ${t("لكل مستخدم")}` : ""}</span></span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label={t("خطط Pro")}>
            <button
              type="button"
              aria-pressed={plan === "monthly"}
              onClick={() => setPlan("monthly")}
              className={`rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-2 transition active:scale-[0.99] ${
                plan === "monthly" ? "ring-[var(--accent)]" : "ring-[var(--border)]"
              }`}
            >
              <span className="block font-bold">{t("الخطة الشهرية")}</span>
              <span className="num mt-1 block text-3xl font-bold">
                {fmtDA(PRICING.proMonthlyDA, lang)}
                <span className="text-base font-semibold text-[var(--dim)]"> / {t("شهر")}</span>
              </span>
              <span className="mt-1 block text-sm text-[var(--dim)]">
                {t("مرونة كاملة، جدّد متى شئت.")}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={plan === "yearly"}
              onClick={() => setPlan("yearly")}
              className={`relative rounded-[var(--radius)] bg-[var(--navy)] p-4 text-start text-[var(--on-navy)] shadow-md ring-2 transition active:scale-[0.99] ${
                plan === "yearly" ? "ring-[var(--accent)]" : "ring-transparent"
              }`}
            >
              <span className="absolute -top-3 end-3 rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-bold text-[var(--on-accent)] shadow">
                {t("الأفضل قيمة — وفّر 33٪")}
              </span>
              <span className="block font-bold">{t("الخطة السنوية")}</span>
              <span className="num mt-1 block text-3xl font-bold text-[var(--accent)]">
                {fmtDA(PRICING.proYearlyDA, lang)}
                <span className="text-base font-semibold text-[var(--on-navy)]/75"> / {t("سنة")}</span>
              </span>
              <span className="mt-1 block text-sm text-[var(--on-navy)]/80">
                {t("يعادل تقريباً")} <span className="num font-bold">{fmtDA(PRO_YEARLY_MONTHLY_EQUIVALENT_DA, lang)}</span> / {t("شهر")}
                {" — "}{t("توفّر")} <span className="num font-bold">{fmtDA(PRO_YEARLY_SAVING_DA, lang)}</span> {t("مقارنة بالشهري.")}
              </span>
            </button>
          </div>
        </section>

        {/* Payment (not connected yet) */}
        <Card>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
            <CreditCard size={22} aria-hidden className="text-[var(--accent-ink)]" />
            {t("الدفع")}
            <span className="rounded-full bg-[var(--accent)]/20 px-2.5 py-0.5 text-xs font-bold text-[var(--accent-ink)]">
              {t("قريباً")}
            </span>
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-[var(--surface-alt)] p-3 text-center ring-1 ring-[var(--border)]">
              <p className="num text-lg font-bold">CIB</p>
              <p className="text-sm text-[var(--dim)]">{t("بطاقة بنكية جزائرية")}</p>
            </div>
            <div className="rounded-xl bg-[var(--surface-alt)] p-3 text-center ring-1 ring-[var(--border)]">
              <p className="text-lg font-bold">{t("الذهبية")} <span className="num text-sm font-semibold text-[var(--dim)]">Edahabia</span></p>
              <p className="text-sm text-[var(--dim)]">{t("بطاقة بريد الجزائر")}</p>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            {t("الدفع سيكون عبر Chargily Pay ببطاقتي CIB والذهبية، حتى يدفع المسّاح الجزائري ببطاقته المحلية. التفعيل قيد التحضير ويحتاج تسجيل النشاط وربط بوابة الدفع.")}
          </p>
          <p className="mt-3 flex items-start gap-1.5 text-sm leading-relaxed text-[var(--dim)]">
            <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
            {t("الدفع على الويب عبر Chargily ببطاقتي CIB والذهبية، وفي تطبيق Android عبر Google Play Billing عند إطلاقه.")}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{t("التحقق الآمن من الشراء يكون على الخادم دائماً، ولا تُفتح المزايا المدفوعة بعلم محلي في التطبيق وحده.")}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPayMessage(t("عند التفعيل الحقيقي: الاستعادة والإلغاء من متجر Google Play أو حسابك على الويب، ويبقى الوصول حتى نهاية الفترة المدفوعة، ولا تُحذف بياناتك."))} className="rounded-xl px-3 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-[0.98]">{t("استعادة الاشتراك")} ({t("قريباً")})</button>
            <button type="button" onClick={() => setPayMessage(t("عند التفعيل الحقيقي: الاستعادة والإلغاء من متجر Google Play أو حسابك على الويب، ويبقى الوصول حتى نهاية الفترة المدفوعة، ولا تُحذف بياناتك."))} className="rounded-xl px-3 py-2.5 font-bold ring-1 ring-[var(--border)] active:scale-[0.98]">{t("إلغاء الاشتراك")} ({t("قريباً")})</button>
          </div>
          <div className="mt-3">
            <PrimaryButton
              onClick={() => setPayMessage(t("تفعيل الدفع الإلكتروني قيد التحضير — لم يتم خصم أي مبلغ. جرّب التجربة المجانية أو التفعيل التجريبي للمطور أسفله لمعاينة Pro."))}
            >
              <Lock size={19} aria-hidden />
              {t3(L("الدفع قريباً", "Paiement bientôt", "Payment coming soon"))} — <span className="num">{fmtDA(planPrice, lang)}</span>
            </PrimaryButton>
          </div>
          {payMessage && (
            <p role="status" className="mt-3 rounded-xl bg-[var(--surface-alt)] p-3 font-semibold ring-1 ring-[var(--border)]">
              {payMessage}
            </p>
          )}
        </Card>

        {/* BaridiMob/CCP manual payment + owner admin settings.
            Admin fields show only in owner mode (preview off). */}
        {!sub.previewMode && <PaymentPanel ownerMode />}

        {/* Preview mode — owner only; visitors never see test tools */}
        {!sub.previewMode && (
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Eye size={22} aria-hidden className="text-[var(--accent-ink)]" />
                {t("وضع المعاينة")}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                {t("فعّله لترى التطبيق كما يراه زبون على الخطة المجانية أو بعد انتهاء تجربته: تُقفل قراءة DXF وتصدير التقارير والنسخ الاحتياطي، ويُسمح بمشروع واحد جديد. أوقفه في أي لحظة للعودة لوضع المالك بكل المزايا — بياناتك لا تُمسّ في الحالتين.")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={sub.previewMode}
              aria-label={t("وضع المعاينة")}
              disabled={busy}
              onClick={() => setPreview.mutate(!sub.previewMode)}
              className={`relative h-9 w-16 shrink-0 rounded-full transition disabled:opacity-50 ${
                sub.previewMode ? "bg-[var(--accent)]" : "bg-[var(--border)]"
              }`}
            >
              <span
                className={`absolute top-1 h-7 w-7 rounded-full bg-white shadow transition-all ${
                  sub.previewMode ? "start-8" : "start-1"
                }`}
              />
            </button>
          </div>
          <p className="mt-3 font-semibold">
            {sub.previewMode
              ? locked
                ? t("المعاينة الآن: مزايا Pro مقفلة كما عند الزبون المجاني.")
                : t("المعاينة الآن: التجربة أو Pro مفعّلة، فكل المزايا مفتوحة كما عند الزبون المشترك.")
              : t("المعاينة متوقفة: أنت في وضع المالك وكل المزايا مفتوحة.")}
          </p>
        </Card>
        )}

        {/* Developer demo tools — owner only */}
        {!sub.previewMode && (
        <section className="rounded-[var(--radius)] border-2 border-dashed border-[var(--accent)]/60 bg-[var(--surface)] p-4">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <FlaskConical size={22} aria-hidden className="text-[var(--accent-ink)]" />
            {t("أدوات تجربة للمطور")}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {t("للمعاينة فقط: تفعيل Pro دون دفع، ومحاكاة أيام التجربة لرؤية تذكيري اليوم الخامس والسابع وحالة الانتهاء.")}
          </p>
          <div className="mt-3 space-y-2">
            {sub.status !== "pro" ? (
              <PrimaryButton onClick={() => demoPro.mutate()} disabled={busy}>
                <Crown size={20} aria-hidden />
                {t("تفعيل تجريبي للمطور")} — Pro ({plan === "yearly" ? t("سنوي") : t("شهري")})
              </PrimaryButton>
            ) : (
              <button
                type="button"
                onClick={() => cancelDemo.mutate()}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold ring-1 ring-[var(--border)] disabled:opacity-50 active:scale-[0.98]"
              >
                {t("إلغاء التفعيل التجريبي")}
              </button>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                [0, t("اليوم الأول")],
                [5, t("اليوم الخامس")],
                [6, t("اليوم السابع")],
                [8, t("تجربة منتهية")],
              ] as const).map(([days, label]) => (
                <button
                  key={days}
                  type="button"
                  disabled={busy}
                  onClick={() => simulate.mutate(days)}
                  className="rounded-xl bg-[var(--surface-alt)] px-2 py-2.5 text-sm font-bold ring-1 ring-[var(--border)] disabled:opacity-50 active:scale-95"
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => resetDemo.mutate()}
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-semibold text-[var(--dim)] ring-1 ring-[var(--border)] disabled:opacity-50 active:scale-[0.98]"
            >
              <RotateCcw size={17} aria-hidden />
              {t("إعادة ضبط التجربة والاشتراك")}
            </button>
          </div>
        </section>
        )}
      </div>
    </div>
  );
}

function planPriceFor(plan: Subscription["plan"]): number {
  return plan === "yearly" ? PRICING.proYearlyDA : PRICING.proMonthlyDA;
}
