// الإعدادات — trial card, daily reminders, backup status + restore,
// searchable expandable sections (units, display, points, cursor,
// floating button, snaps, copy template, language/digits, files).
// Every control is persisted and applied app-wide.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Bell, BellOff, CalendarClock, Check, ChevronDown,
  Contrast, Crosshair, Crown, Download, ImagePlus, Lock, Moon, Printer, Sun,
  SunMoon, Trash2, Upload, User, UserPlus,
} from "lucide-react";
import { api } from "../api";

import { FIELDS } from "../shared/state";
import { useObjectUrl } from "../shared/useObjectUrl";
import { useT, type Lang } from "../i18n";
import {
  AREA_UNIT_LABEL, fmt, formatDate, localizeDigits, num,
  proFeaturesLocked, type Prefs, type SnapKind, type State,
} from "../lib";
import {
  Card, ErrorText, Field, GhostButton, ResultRow,
  ScreenHeader, SearchBox, inputClass,
} from "../ui";
import { BACKUP_FILE_BYTES_WARNING, downloadBackup, saveFullBackupToPhone, usePrefs } from "../prefs";
import { StorageQuotaLine } from "../shared/StorageQuota";
import { formatBytes } from "../shared/files";
import { prepareUpload } from "../shared/files";
import { L, useTri } from "../field/tri";
import { statusLabel } from "../Subscription";
import { TopoxWordmark } from "../brand/Logo";
import { loadLocalProfile } from "../account/localProfile";
import { PRICING } from "../pricing";
import { SettingsFooterArt, SurveyGlyph, type SurveyGlyphKind } from "../HomeArt";

function Segmented<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 font-bold ring-1 transition active:scale-[0.97] ${
              value === o.value
                ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
                : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)] hover:bg-[var(--surface-alt)] hover:ring-[var(--navy-2)]/40"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({
  label, hint, checked, onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="min-w-0">
        <span className="block font-semibold leading-snug">{label}</span>
        {hint && <span data-hint className="block text-sm text-[var(--dim)]">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-9 w-16 shrink-0 rounded-full transition active:scale-95 ${
          checked ? "bg-[var(--navy-2)]" : "bg-[var(--border)]"
        }`}
      >
        <span
          className={`absolute top-1 h-7 w-7 rounded-full bg-white shadow transition-all ${
            checked ? "start-8" : "start-1"
          }`}
        />
      </button>
    </div>
  );
}

function PointSymbolPreview({ symbol, size = 22 }: { symbol: Prefs["pointSymbol"]; size?: number }) {
  const c = size / 2;
  const r = size / 3.2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {symbol === "cross" && (
        <g stroke="currentColor" strokeWidth="2">
          <circle cx={c} cy={c} r={r} fill="none" />
          <line x1={c - r * 1.7} y1={c} x2={c + r * 1.7} y2={c} />
          <line x1={c} y1={c - r * 1.7} x2={c} y2={c + r * 1.7} />
        </g>
      )}
      {symbol === "circle" && <circle cx={c} cy={c} r={r} fill="currentColor" />}
      {symbol === "triangle" && (
        <polygon points={`${c},${c - r * 1.3} ${c - r * 1.2},${c + r} ${c + r * 1.2},${c + r}`} fill="currentColor" />
      )}
      {symbol === "square" && (
        <rect x={c - r} y={c - r} width={r * 2} height={r * 2} fill="currentColor" />
      )}
    </svg>
  );
}

interface SectionDef {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  icon: SurveyGlyphKind;
  keywords: string;
  body: ReactNode;
}

export function SettingsScreen({
  state, onBack, onSubscription, onRegister, onChangeLang,
}: {
  state: State;
  onBack: () => void;
  onSubscription: () => void;
  onRegister: () => void;
  onChangeLang: (lang: Lang) => void;
}) {
  const { t, lang } = useT();
  const t3 = useTri();
  const queryClient = useQueryClient();
  const { prefs, update } = usePrefs(state);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set(["coords"]));
  const [saved, setSaved] = useState(false);
  const [template, setTemplate] = useState(prefs.copyTemplate);
  const [confirmReset, setConfirmReset] = useState(false);
  const [restoreInfo, setRestoreInfo] = useState<{ name: string; data: unknown; counts: string } | null>(null);
  const [restoreMsg, setRestoreMsg] = useState("");
  const [notifMsg, setNotifMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setTemplate(prefs.copyTemplate); }, [prefs.copyTemplate]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["state"] });
  const flashSaved = () => {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  };

  const saveUnits = useMutation({
    mutationFn: (args: { coordDecimals: number; angleUnit: "dms" | "decimal" | "grad" }) =>
      api.saveSettings({ ...args, language: lang }),
    onSuccess: () => { invalidate(); flashSaved(); },
    onError: () => {},
  });
  const markBackup = useMutation({
    mutationFn: () => api.markBackup({}),
    onSuccess: () => { invalidate(); flashSaved(); },
    onError: () => {},
  });
  const reset = useMutation({
    mutationFn: () => api.resetSettings({}),
    onSuccess: () => { invalidate(); setConfirmReset(false); flashSaved(); },
    onError: () => {},
  });
  const restore = useMutation({
    mutationFn: (backup: unknown) =>
      api.importBackup({ backup: backup as Parameters<typeof api.importBackup>[0]["backup"] }),
    onSuccess: (res) => {
      invalidate();
      setRestoreInfo(null);
      setRestoreMsg(t(`تمت الاستعادة: ${res.projects} مشروع، ${res.points} نقطة، ${res.reports} تقرير.`));
    },
    onError: (e) => setRestoreMsg(e instanceof Error ? e.message : t("تعذّرت الاستعادة، تحقق من الملف.")),
  });

  const [companyName, setCompanyName] = useState(state.settings.companyName ?? "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoUrl = useObjectUrl(logoFile);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [companyMsg, setCompanyMsg] = useState("");
  useEffect(() => { setCompanyName(state.settings.companyName ?? ""); }, [state.settings.companyName]);
  const saveCompany = useMutation({
    mutationFn: async () => api.saveCompanyProfile({
      companyName: companyName.trim(),
      logo: logoFile ? await prepareUpload(logoFile) : null,
      removeLogo,
    }),
    onSuccess: () => {
      invalidate();
      setLogoFile(null);
      setRemoveLogo(false);
      setCompanyMsg(t3(L(
        "حُفظ قالب الطباعة الذكية.",
        "Modèle d'impression enregistré.",
        "Smart Print template saved.",
      )));
      flashSaved();
    },
    onError: (e) => setCompanyMsg(
      e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
        ? e.message
        : t3(L("تعذّر حفظ الشركة والشعار، حاول مرة أخرى.", "Enregistrement impossible, réessayez.", "Could not save company/logo, try again."))),
  });

  const { coordDecimals, angleUnit, lastBackupAt } = state.settings;
  const sub = state.settings.subscription;
  const locked = proFeaturesLocked(sub);
  const localProfile = loadLocalProfile();
  const avatarInitial = localProfile?.name.trim().charAt(0).toUpperCase() ?? "";

  const doBackup = () => {
    downloadBackup(state, prefs);
    markBackup.mutate();
  };
  const [zipBusy, setZipBusy] = useState(false);
  const [zipMsg, setZipMsg] = useState("");
  const doFullBackupZip = async () => {
    setZipBusy(true);
    setZipMsg("");
    try {
      const result = await saveFullBackupToPhone(state, prefs);
      markBackup.mutate();
      setZipMsg(t3(L(
        `حُفظت النسخة الكاملة ZIP (${formatBytes(result.sizeBytes)}، ${result.fileCount} ملفاً مع المرفقات) على هاتفك${result.method === "share" ? " عبر قائمة المشاركة — اختر «حفظ في الملفات»" : " في التنزيلات"}.${result.missingCount ? ` تنبيه: ${result.missingCount} ملفاً مفقوداً على هذا الجهاز ذُكر في manifest.json.` : ""}`,
        `Sauvegarde complète ZIP enregistrée sur votre téléphone (${formatBytes(result.sizeBytes)}, ${result.fileCount} fichiers avec pièces jointes)${result.method === "share" ? " via le partage — choisissez « Enregistrer dans Fichiers »" : " dans les téléchargements"}.${result.missingCount ? ` Attention : ${result.missingCount} fichier(s) manquant(s) sur cet appareil, listés dans manifest.json.` : ""}`,
        `Full ZIP backup saved to your phone (${formatBytes(result.sizeBytes)}, ${result.fileCount} files including attachments)${result.method === "share" ? " via the share sheet — choose “Save to Files”" : " in Downloads"}.${result.missingCount ? ` Note: ${result.missingCount} file(s) missing on this device are listed in manifest.json.` : ""}`,
      )));
    } catch (e) {
      setZipMsg(e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
        ? e.message
        : t3(L("تعذّر إنشاء نسخة ZIP الكاملة. تحقق من مساحة هاتفك ثم حاول مرة أخرى.",
               "Impossible de créer la sauvegarde ZIP complète. Vérifiez l'espace de votre téléphone puis réessayez.",
               "Could not create the full ZIP backup. Check your phone storage and try again.")));
    } finally {
      setZipBusy(false);
    }
  };
  const fullBackupButton = (
    <button
      type="button"
      disabled={zipBusy}
      onClick={() => void doFullBackupZip()}
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--navy)] px-4 font-bold text-[var(--on-navy)] active:scale-[0.98] disabled:opacity-50"
    >
      <Download size={18} aria-hidden />
      {zipBusy
        ? t3(L("جارٍ تجهيز ZIP…", "Préparation du ZIP…", "Preparing ZIP…"))
        : t3(L("حفظ على الهاتف — نسخة كاملة ZIP مع المرفقات",
               "Enregistrer sur le téléphone — ZIP complet avec pièces jointes",
               "Save to phone — full ZIP backup with attachments"))}
    </button>
  );

  const readRestoreFile = async (file: File) => {
    setRestoreMsg("");
    if (file.size > 32 * 1024 * 1024) {
      setRestoreMsg(t("ملف النسخة الاحتياطية كبير جداً."));
      return;
    }
    try {
      const data: unknown = JSON.parse(await file.text());
      if (!data || typeof data !== "object") throw new Error("bad");
      const b = data as Record<string, unknown>;
      if (b.app && b.app !== "TOPOX" && b.app !== "TopoPro") {
        setRestoreMsg(t("هذا الملف ليس نسخة احتياطية من TOPOX."));
        return;
      }
      const count = (k: string) => (Array.isArray(b[k]) ? (b[k] as unknown[]).length : 0);
      setRestoreInfo({
        name: file.name,
        data,
        counts: t(`${count("projects")} مشروع · ${count("points")} نقطة · ${count("calculations")} تقرير`),
      });
    } catch {
      setRestoreMsg(t("تعذّرت قراءة الملف: ليس JSON صالحاً من نسخة احتياطية."));
    }
  };

  const askNotifications = async () => {
    if (!("Notification" in window)) {
      setNotifMsg(t("إشعارات الهاتف غير متاحة داخل هذه النسخة؛ التذكير يظهر داخل التطبيق عند فتحه."));
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifMsg(perm === "granted"
        ? t("تم السماح بالإشعارات في هذا المتصفح.")
        : t("لم يُسمح بالإشعارات؛ سيظهر التذكير داخل التطبيق عند فتحه."));
    } catch {
      setNotifMsg(t("إشعارات الهاتف غير متاحة داخل هذه النسخة؛ التذكير يظهر داخل التطبيق عند فتحه."));
    }
  };

  const snapNames: { kind: SnapKind; label: string }[] = [
    { kind: "END", label: t("نهاية خط") },
    { kind: "MID", label: t("منتصف") },
    { kind: "CEN", label: t("مركز") },
    { kind: "INT", label: t("تقاطع") },
    { kind: "PER", label: t("عمودي") },
    { kind: "TAN", label: t("مماس") },
    { kind: "NEA", label: t("أقرب نقطة") },
    { kind: "QUA", label: t("ربع دائرة") },
    { kind: "NOD", label: t3(L("عقدة نقطة", "Nœud (point)", "Node (point)")) },
  ];
  const activeSnaps = snapNames.filter((s) => prefs.snaps[s.kind]).map((s) => s.kind);

  const sections: SectionDef[] = [
    {
      id: "coords",
      title: t("الإحداثيات والوحدات"),
      subtitle: "Coordinates & units",
      summary: `${prefs.coordOrder === "EN" ? "E,N" : "N,E"} · ${fmt(0, coordDecimals)} · ${prefs.lengthUnit} · ${t(AREA_UNIT_LABEL[prefs.areaUnit])} · ${angleUnit === "dms" ? "DMS" : angleUnit === "grad" ? "gon" : "°"}`,
      icon: "coords",
      keywords: "وحدات إحداثيات قياس متر مساحة زاوية units coordinates angle dms grad mètres unités",
      body: (
        <div className="space-y-4">
          <Segmented
            label={t("ترتيب الإحداثيات")}
            value={prefs.coordOrder}
            onChange={(v) => update({ coordOrder: v })}
            options={[
              { value: "EN", label: <span className="num">E, N</span> },
              { value: "NE", label: <span className="num">N, E</span> },
            ]}
          />
          <Field label={t("عدد الأرقام بعد الفاصلة للإحداثيات E/N/Z")}>
            <select
              aria-label={t("عدد الأرقام بعد الفاصلة للإحداثيات")}
              value={coordDecimals}
              onChange={(e) => saveUnits.mutate({ coordDecimals: Number(e.target.value), angleUnit })}
              className={inputClass}
            >
              {[0, 1, 2, 3, 4].map((d) => (
                <option key={d} value={d}>{num(d)} — {t("مثال:")} {fmt(512340.125, d)}</option>
              ))}
            </select>
          </Field>
          <Segmented
            label={t("وحدة الطول (المسافات في الحاسبات والقياس)")}
            value={prefs.lengthUnit}
            onChange={(v) => update({ lengthUnit: v })}
            options={[
              { value: "m", label: <span className="num">m</span> },
              { value: "cm", label: <span className="num">cm</span> },
              { value: "mm", label: <span className="num">mm</span> },
            ]}
          />
          <Segmented
            label={t("وحدة المساحة")}
            value={prefs.areaUnit}
            onChange={(v) => update({ areaUnit: v })}
            options={[
              { value: "m2", label: <span className="num">m²</span> },
              { value: "are", label: t("آر") },
              { value: "ha", label: t("هكتار") },
            ]}
          />
          <Segmented
            label={t("وحدة الزوايا الافتراضية")}
            value={angleUnit}
            onChange={(v) => saveUnits.mutate({ coordDecimals, angleUnit: v })}
            options={[
              { value: "dms", label: <span className="num">DMS 90°00′00″</span> },
              { value: "decimal", label: t("عشرية 90.000000°") },
              { value: "grad", label: <span className="num">gon 100.0000</span> },
            ]}
          />
        </div>
      ),
    },
    {
      id: "display",
      title: t("العرض"),
      subtitle: "Display",
      summary: prefs.theme === "auto" ? t("تلقائي حسب الجهاز")
        : prefs.theme === "day" ? t("نهاري Day")
        : prefs.theme === "sun" ? t3(L("وضع الشمس — تباين عالٍ", "Mode soleil — contraste élevé", "Sun mode — high contrast"))
        : t("ليلي Night"),
      icon: "display",
      keywords: "عرض مظهر ليلي نهاري داكن شمس تباين theme display night day sun contrast sombre clair soleil",
      body: (
        <div className="space-y-3">
          <Segmented
            label={t("المظهر")}
            value={prefs.theme}
            onChange={(v) => update({ theme: v })}
            options={[
              { value: "auto", label: <><SunMoon size={18} aria-hidden /> {t("تلقائي")}</> },
              { value: "day", label: <><Sun size={18} aria-hidden /> {t("نهاري")}</> },
              { value: "night", label: <><Moon size={18} aria-hidden /> {t("ليلي")}</> },
              { value: "sun", label: <><Contrast size={18} aria-hidden /> {t3(L("شمس", "Soleil", "Sun"))}</> },
            ]}
          />
          <p data-hint className="text-sm text-[var(--dim)]">
            {t3(L(
              "وضع الشمس: أبيض نقي ونص أسود وحدود سميكة للقراءة تحت ضوء الشمس المباشر في الميدان.",
              "Mode soleil : blanc pur, texte noir et bordures épaisses pour le plein soleil sur le terrain.",
              "Sun mode: pure white, black text and heavy borders for direct sunlight in the field.",
            ))}
          </p>
        </div>
      ),
    },
    {
      id: "smartprint",
      title: t3(L("الطباعة الذكية", "Impression intelligente", "Smart Print")),
      subtitle: "Smart Print",
      summary: `${state.settings.companyName?.trim() || "TOPOX"} · ${prefs.printPaper} · ${
        prefs.printOrientation === "auto"
          ? t3(L("تلقائي", "Auto", "Auto"))
          : prefs.printOrientation === "portrait"
            ? t3(L("عمودي", "Portrait", "Portrait"))
            : t3(L("أفقي", "Paysage", "Landscape"))
      }${prefs.printMonochrome ? ` · ${t3(L("أبيض وأسود", "Noir et blanc", "Monochrome"))}` : ""}`,
      icon: "report",
      keywords: "طباعة شركة شعار ورق أبيض أسود print company logo paper monochrome impression entreprise",
      body: (
        <div className="space-y-4">
          <Field label={t3(L("اسم الشركة في التقارير", "Nom d'entreprise sur les rapports", "Company name on reports"))}>
            <input aria-label={t3(L("اسم الشركة", "Nom d'entreprise", "Company name"))}
              {...FIELDS.saveCompanyProfile.companyName} value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder={t3(L("مثال: مكتب الدراسات الطبوغرافية — المدية", "Ex. Bureau d'études topographiques — Médéa", "E.g. Topographic Survey Office — Médéa"))}
              className={inputClass} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-bold">
              {t3(L("شعار الشركة", "Logo d'entreprise", "Company logo"))}
            </p>
            {(logoFile || (state.settings.companyLogoUrl && !removeLogo)) && (
              <img
                src={logoUrl ?? state.settings.companyLogoUrl ?? undefined}
                alt={t3(L("شعار الشركة", "Logo d'entreprise", "Company logo"))}
                className="mb-2 h-20 w-20 rounded-2xl object-contain ring-1 ring-[var(--border)]"
              />
            )}
            <div className="flex flex-wrap gap-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95">
                <ImagePlus size={18} aria-hidden />
                {t3(L("رفع الشعار", "Importer le logo", "Upload logo"))}
                <input type="file" accept="image/*" className="sr-only"
                  aria-label={t3(L("رفع شعار الشركة", "Importer le logo d'entreprise", "Upload company logo"))}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) { setLogoFile(file); setRemoveLogo(false); }
                  }} />
              </label>
              {(logoFile || (state.settings.companyLogoUrl && !removeLogo)) && (
                <button type="button"
                  aria-label={t3(L("إزالة شعار الشركة", "Retirer le logo", "Remove company logo"))}
                  onClick={() => { setLogoFile(null); setRemoveLogo(true); }}
                  className="flex min-h-11 items-center gap-1 rounded-full px-4 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                  <Trash2 size={16} aria-hidden />
                  {t3(L("إزالة الشعار", "Retirer le logo", "Remove logo"))}
                </button>
              )}
            </div>
          </div>
          <Segmented
            label={t3(L("مقاس الورق", "Format de papier", "Paper size"))}
            value={prefs.printPaper}
            onChange={(v) => update({ printPaper: v })}
            options={[
              { value: "A4", label: "A4" },
              { value: "A3", label: "A3" },
              { value: "Letter", label: "Letter" },
            ]}
          />
          <Segmented
            label={t3(L("اتجاه الصفحة", "Orientation", "Orientation"))}
            value={prefs.printOrientation}
            onChange={(v) => update({ printOrientation: v })}
            options={[
              { value: "auto", label: t3(L("تلقائي", "Auto", "Auto")) },
              { value: "portrait", label: t3(L("عمودي", "Portrait", "Portrait")) },
              { value: "landscape", label: t3(L("أفقي", "Paysage", "Landscape")) },
            ]}
          />
          <Toggle
            label={t3(L("أبيض وأسود", "Noir et blanc", "Monochrome"))}
            hint={t3(L(
              "تقارير PDF وبطاقات نقاط الارتكاز بلا ألوان، للطباعة الاقتصادية.",
              "Rapports PDF et fiches de repères sans couleurs, pour imprimer à moindre coût.",
              "PDF reports and benchmark sheets without colour, for cheaper printing.",
            ))}
            checked={prefs.printMonochrome}
            onChange={(v) => update({ printMonochrome: v })}
          />
          <div className={`rounded-2xl p-3 ring-1 ring-[var(--border)] ${prefs.printMonochrome ? "bg-white text-black grayscale" : "bg-[var(--surface-alt)]"}`}>
            <p className="flex items-center gap-2 font-bold">
              <Printer size={18} aria-hidden />
              {companyName.trim() || "TOPOX"}
              <span className="num text-sm font-semibold opacity-70">
                {prefs.printPaper} · {prefs.printOrientation}
              </span>
            </p>
            <p className="text-sm opacity-75">
              {t3(L(
                "معاينة رأس التقرير كما سيظهر في PDF.",
                "Aperçu de l'en-tête du rapport PDF.",
                "Preview of the PDF report header.",
              ))}
            </p>
          </div>
          <GhostButton disabled={saveCompany.isPending} onClick={() => saveCompany.mutate()}>
            {t3(L("حفظ اسم الشركة والشعار", "Enregistrer entreprise et logo", "Save company name and logo"))}
          </GhostButton>
          {companyMsg && (
            <p role="status" className="text-sm font-bold text-[var(--success)]">{companyMsg}</p>
          )}
        </div>
      ),
    },
    {
      id: "points",
      title: t("النقاط"),
      subtitle: "Points",
      summary: `${t(prefs.pointSymbol === "cross" ? "صليب" : prefs.pointSymbol === "circle" ? "دائرة" : prefs.pointSymbol === "triangle" ? "مثلث" : "مربع")} · ${prefs.pointSize}`,
      icon: "points",
      keywords: "نقاط رمز شكل حجم points symbol marker",
      body: (
        <div className="space-y-4">
          <Segmented
            label={t("رمز النقطة (في مخطط DXF وقوائم النقاط)")}
            value={prefs.pointSymbol}
            onChange={(v) => update({ pointSymbol: v })}
            options={[
              { value: "cross", label: <><PointSymbolPreview symbol="cross" /> {t("صليب")}</> },
              { value: "circle", label: <><PointSymbolPreview symbol="circle" /> {t("دائرة")}</> },
              { value: "triangle", label: <><PointSymbolPreview symbol="triangle" /> {t("مثلث")}</> },
              { value: "square", label: <><PointSymbolPreview symbol="square" /> {t("مربع")}</> },
            ]}
          />
          <Segmented
            label={t("حجم الرمز")}
            value={prefs.pointSize}
            onChange={(v) => update({ pointSize: v })}
            options={[
              { value: "S", label: "S" }, { value: "M", label: "M" }, { value: "L", label: "L" },
            ]}
          />
        </div>
      ),
    },
    {
      id: "cursor",
      title: t("التحكم بالمؤشر"),
      subtitle: "Cursor control",
      summary: `${t("المقبض")} ${prefs.cursorSize}`,
      icon: "cursor",
      keywords: "مؤشر مقبض تحكم cursor handle taille",
      body: (
        <div className="space-y-3">
          <Segmented
            label={t("حجم مقبض المؤشر عند القياس على المخطط")}
            value={prefs.cursorSize}
            onChange={(v) => update({ cursorSize: v })}
            options={[
              { value: "S", label: "S" }, { value: "M", label: "M" }, { value: "L", label: "L" },
            ]}
          />
          <div className="flex items-center gap-3 rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
            <Crosshair
              size={prefs.cursorSize === "S" ? 20 : prefs.cursorSize === "M" ? 30 : 42}
              aria-hidden className="text-[var(--accent-ink)]"
            />
            <p data-hint className="text-sm text-[var(--dim)]">
              {t("يُطبَّق على نقاط القياس في قارئ DXF حتى تراها بوضوح تحت إصبعك.")}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "floating",
      title: t("الزر العائم"),
      subtitle: "Floating button",
      summary: prefs.floatingEnabled
        ? `${prefs.floatingSize} · ${num(prefs.floatingOpacity)}%`
        : t("مقفل"),
      icon: "floating",
      keywords: "زر عائم اختصار floating button bouton flottant",
      body: (
        <div className="space-y-4">
          <Toggle
            label={t("إظهار الزر العائم")}
            hint={t("زر سريع فوق الشاشة: مشروع جديد، حاسبة، DXF.")}
            checked={prefs.floatingEnabled}
            onChange={(v) => update({ floatingEnabled: v })}
          />
          <Segmented
            label={t("حجم الزر")}
            value={prefs.floatingSize}
            onChange={(v) => update({ floatingSize: v })}
            options={[
              { value: "S", label: "S" }, { value: "M", label: "M" }, { value: "L", label: "L" },
            ]}
          />
          <Field label={`${t("شفافية الزر")} — ${num(prefs.floatingOpacity)}%`}>
            <input
              type="range" min={20} max={100} step={2}
              aria-label={t("شفافية الزر العائم")}
              value={prefs.floatingOpacity}
              onChange={(e) => update({ floatingOpacity: Number(e.target.value) })}
              className="w-full accent-[#F5C400]"
            />
          </Field>
        </div>
      ),
    },
    {
      id: "snaps",
      title: t("المؤشر والالتقاط"),
      subtitle: "Pointer & snaps",
      summary: activeSnaps.length > 0
        ? `${activeSnaps.slice(0, 3).join(" ")}${activeSnaps.length > 3 ? ` +${num(activeSnaps.length - 3)}` : ""}${prefs.magnifier ? ` · ${t("العدسة")} ×${num(prefs.magnifierZoom)}` : ""}`
        : t("الالتقاط مقفل"),
      icon: "snaps",
      keywords: "التقاط سناب مؤشر عدسة snap magnifier accrochage loupe end mid cen",
      body: (
        <div className="space-y-4">
          <div>
            <span className="mb-1 block text-sm font-semibold">
              {t("أنواع الالتقاط عند القياس على مخطط DXF")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {snapNames.map((s) => {
                const on = prefs.snaps[s.kind];
                return (
                  <button
                    key={s.kind}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${s.kind} — ${s.label}`}
                    onClick={() => update({ snaps: { ...prefs.snaps, [s.kind]: !on } })}
                    className={`flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-bold ring-1 transition active:scale-[0.97] ${
                      on
                        ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
                        : "bg-[var(--surface)] text-[var(--dim)] ring-[var(--border)]"
                    }`}
                  >
                    <span className="num">{s.kind}</span>
                    <span className="text-sm font-semibold">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <Toggle
            label={t("العدسة المكبرة عند القياس")}
            hint={t3(L(
              "عدسة تتبع نقطة الالتقاط أثناء الضغط والسحب على مخطط DXF، والتثبيت عند رفع الإصبع.",
              "Loupe qui suit le point d'accrochage pendant le glisser sur le DXF; placement au relâchement.",
              "Loupe follows the snap point while press-dragging on the DXF; release to place.",
            ))}
            checked={prefs.magnifier}
            onChange={(v) => update({ magnifier: v })}
          />
          <Segmented
            label={t("تكبير العدسة")}
            value={String(prefs.magnifierZoom)}
            onChange={(v) => update({ magnifierZoom: Number(v) })}
            options={[2, 3, 4, 5].map((z) => ({
              value: String(z), label: <span className="num">×{num(z)}</span>,
            }))}
          />
        </div>
      ),
    },
    {
      id: "copy",
      title: t("النسخ والتصدير"),
      subtitle: "Copy & export",
      summary: prefs.copyTemplate,
      icon: "copy",
      keywords: "نسخ تصدير قالب copy export template format",
      body: (
        <div className="space-y-3">
          <Field
            label={t("قالب نسخ النقطة")}
            hint={t("استعمل {name} و{E} و{N} و{Z} — يُستعمل بزر النسخ بجانب كل نقطة في المشروع.")}
          >
            <input
              aria-label={t("قالب نسخ النقطة")}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              dir="ltr"
              className={`${inputClass} num text-left`}
            />
          </Field>
          <p className="num rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-left text-sm ring-1 ring-[var(--border)]" dir="ltr">
            {template
              .replaceAll("{name}", "P1")
              .replaceAll("{E}", fmt(512340.125, coordDecimals))
              .replaceAll("{N}", fmt(4056789.44, coordDecimals))
              .replaceAll("{Z}", fmt(912.35, coordDecimals))}
          </p>
          <GhostButton
            onClick={() => { update({ copyTemplate: template.trim() || "{name} E={E} N={N} Z={Z}" }); flashSaved(); }}
          >
            <Check size={18} aria-hidden /> {t("حفظ القالب")}
          </GhostButton>
        </div>
      ),
    },
    {
      id: "language",
      title: t("اللغة والأرقام"),
      subtitle: "Language & numbers",
      summary: `${lang === "ar" ? t("العربية") : lang === "fr" ? "Français" : "English"} · ${prefs.digits === "western" ? "123" : "١٢٣"}${prefs.hints ? "" : ` · ${t("التلميحات مقفلة")}`}`,
      icon: "language",
      keywords: "لغة أرقام عربية فرنسية إنجليزية تلميحات language numbers english langue chiffres anglais",
      body: (
        <div className="space-y-4">
          <Segmented
            label={t("لغة الواجهة")}
            value={lang}
            onChange={(v) => onChangeLang(v)}
            options={[
              { value: "fr", label: "Français" },
              { value: "ar", label: "العربية" },
              { value: "en", label: "English" },
            ]}
          />
          <Segmented
            label={t("شكل الأرقام")}
            value={prefs.digits}
            onChange={(v) => update({ digits: v })}
            options={[
              { value: "western", label: <span className="num">123</span> },
              { value: "arabic", label: "١٢٣" },
            ]}
          />
          <Toggle
            label={t("إظهار التلميحات")}
            hint={t("نصوص الشرح الصغيرة تحت العناوين والأزرار.")}
            checked={prefs.hints}
            onChange={(v) => update({ hints: v })}
          />
        </div>
      ),
    },
    {
      id: "files",
      title: t("الملفات والنسخ الاحتياطي"),
      subtitle: "Files & backup",
      summary: prefs.autosaveLibrary ? t("الحفظ التلقائي في المكتبة يعمل") : t("الحفظ التلقائي مقفل"),
      icon: "files",
      keywords: "ملفات نسخ احتياطي مكتبة حفظ تلقائي backup files sauvegarde",
      body: (
        <div className="space-y-4">
          <Toggle
            label={t("الحفظ التلقائي في المكتبة")}
            hint={t("كل تقرير تحفظه من الحاسبات يُفهرس تلقائياً في مجلد التقارير بالمكتبة.")}
            checked={prefs.autosaveLibrary}
            onChange={(v) => update({ autosaveLibrary: v })}
          />
          <p data-hint className="text-sm leading-relaxed text-[var(--dim)]">
            {t("النسخة الاحتياطية ملف JSON يُنزَّل إلى هاتفك؛ احتفظ به في مكان آمن (بريدك أو قرصك) واستعده من هنا عند الحاجة.")}
          </p>
          <p role="note" className="flex items-start gap-2 rounded-xl bg-[var(--danger-bg)] p-3 text-sm font-semibold leading-relaxed ring-1 ring-[var(--danger)]/40">
            <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0 text-[var(--danger)]" />
            <span>{t3(BACKUP_FILE_BYTES_WARNING)}</span>
          </p>
          {fullBackupButton}
          <p data-hint className="text-sm leading-relaxed text-[var(--dim)]">
            {t3(L(
              "ZIP الكامل يُحفظ في ملفات/تنزيلات هاتفك ويشمل المرفقات وملفات المكتبة والصور والتسجيلات. JSON وحده للبيانات فقط. لا يُرفع شيء إلى خادم.",
              "Le ZIP complet va dans les Fichiers/Téléchargements de votre téléphone et inclut pièces jointes, bibliothèque, photos et audios. Le JSON seul ne contient que les données. Rien n'est envoyé à un serveur.",
              "The full ZIP lands in your phone Files/Downloads and includes attachments, library files, photos and audio. JSON alone is data only. Nothing is uploaded to a server.",
            ))}
          </p>
          <StorageQuotaLine className="text-sm font-semibold leading-relaxed text-[var(--dim)]" />
          {zipMsg && <p role="status" className="text-sm font-semibold">{zipMsg}</p>}
          <div className="grid grid-cols-2 gap-2">
            <GhostButton onClick={doBackup}>
              <Download size={18} aria-hidden /> {t("انسخ الآن")} JSON
            </GhostButton>
            <GhostButton onClick={() => fileRef.current?.click()}>
              <Upload size={18} aria-hidden /> {t("استعادة من ملف")}
            </GhostButton>
          </div>
        </div>
      ),
    },
  ];

  const q = query.trim().toLowerCase();
  const visibleSections = sections.filter((s) =>
    !q || `${s.title} ${s.subtitle} ${s.keywords}`.toLowerCase().includes(q));

  const trialSummary = sub.status === "trial"
    ? t(`Pro بقي ${sub.daysLeft ?? 0} من 7 أيام`)
    : sub.status === "pro"
      ? t("Pro مفعّل")
      : sub.status === "expired"
        ? t("انتهت التجربة — فعّل Pro للمتابعة")
        : sub.previewMode
          ? t("ابدأ تجربتك المجانية 7 أيام")
          : t("وضع المالك — وصول كامل");

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t("الإعدادات")}
        subtitle={t("عامة · محفوظة في هذا الهاتف")}
        onBack={onBack}
      />
      <div className="space-y-3.5">
        {/* Account card — Settings only, never Home or the DWG/CAD
            workspace. Optional local profile until the account
            backend exists; sync wording stays honest below. */}
        <section
          aria-label={t3(L("الحساب", "Compte", "Account"))}
          className="relative overflow-hidden rounded-[var(--radius-lg)] bg-[linear-gradient(135deg,var(--navy),var(--navy-2))] p-4 text-[var(--on-navy)] shadow-[var(--shadow-pop)] ring-1 ring-[var(--accent)]/60 sm:p-5"
        >
          <svg aria-hidden viewBox="0 0 400 160" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full opacity-25">
            <g fill="none" stroke="currentColor" strokeWidth="1.2">
              <path d="M-20 130 C70 90 120 150 210 105 S350 45 430 80" />
              <path d="M-20 105 C70 65 130 125 220 82 S355 22 430 55" />
              <path d="M-20 80 C75 42 140 100 230 60 S360 2 430 32" />
              <path d="M-20 155 C80 118 125 172 215 130 S350 70 430 105" />
              <circle cx="330" cy="42" r="26" />
              <circle cx="330" cy="42" r="44" />
            </g>
          </svg>
          <div className="relative flex flex-wrap items-center gap-3.5">
            <span
              aria-hidden
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-2xl font-black text-[var(--on-accent)] shadow-[var(--shadow-card)] ring-2 ring-white/40"
            >
              {localProfile ? avatarInitial : <User size={32} aria-hidden />}
            </span>
            <span className="min-w-0 flex-1 basis-48">
              <span className="block truncate text-lg font-bold leading-snug">
                {localProfile
                  ? localProfile.name
                  : t3(L("حساب ضيف", "Compte invité", "Guest account"))}
              </span>
              {localProfile && (
                <span className="block truncate text-sm text-[var(--on-navy)]/85" dir="ltr">
                  {localProfile.email}
                </span>
              )}
              <span className="mt-1 block text-sm leading-relaxed text-[var(--on-navy)]/90">
                {t3(L(
                  "احفظ مشاريعك ومزامنتها بين أجهزتك",
                  "Enregistrez vos projets et synchronisez-les entre vos appareils",
                  "Save your projects and sync them across your devices",
                ))}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-[var(--on-navy)]/75">
                {t3(L(
                  "الحساب اختياري. حالياً ملف محلي على هذا الجهاز فقط؛ المزامنة تبدأ عند بناء خادم الحسابات.",
                  "Le compte est facultatif. Pour l'instant, profil local sur cet appareil uniquement ; la synchronisation viendra avec le serveur de comptes.",
                  "The account is optional. For now this is a local profile on this device only; sync starts when the account server is built.",
                ))}
              </span>
            </span>
            <button
              type="button"
              onClick={onRegister}
              className="flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] shadow-[var(--shadow-card)] transition active:scale-95"
            >
              <UserPlus size={19} aria-hidden />
              {localProfile
                ? t3(L("حسابي", "Mon compte", "My account"))
                : t3(L("فتح حساب", "Créer un compte", "Create account"))}
            </button>
          </div>
        </section>

        {/* Subscription status, directly below the account card. */}
        <section
          aria-label={t3(L("حالة الاشتراك", "État de l'abonnement", "Subscription status"))}
          className="card-premium rounded-[var(--radius-lg)] bg-[var(--surface)] p-4 ring-1 ring-[var(--border)] sm:p-5"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]/20 text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/50">
              <Crown size={24} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 basis-44">
              <span className="block text-lg font-bold leading-snug">
                {t3(L("حالة الاشتراك", "État de l'abonnement", "Subscription status"))}
              </span>
              <span className="block text-sm text-[var(--dim)]">
                {sub.status === "trial" ? `${trialSummary} · ${statusLabel(sub, t)}` : trialSummary}
              </span>
            </span>
            <button
              type="button"
              onClick={onSubscription}
              className="flex min-h-11 shrink-0 items-center rounded-full bg-[var(--navy)] px-4 font-bold text-[var(--on-navy)] transition active:scale-95"
            >
              {t3(L("إدارة الاشتراك", "Gérer l'abonnement", "Manage subscription"))}
            </button>
          </div>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
              <dt className="font-semibold text-[var(--dim)]">
                {t3(L("التجربة المجانية", "Essai gratuit", "Free trial"))}
              </dt>
              <dd className="mt-0.5 font-bold">
                {t3(L("7 أيام", "7 jours", "7 days"))}
                {sub.status === "trial" && sub.daysLeft !== null
                  ? ` · ${t(`${sub.daysLeft} ${sub.daysLeft === 1 ? "يوم متبقٍ" : "أيام متبقية"}`)}`
                  : ""}
              </dd>
            </div>
            <div className="rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
              <dt className="font-semibold text-[var(--dim)]">
                {t3(L("الاشتراك الشهري", "Abonnement mensuel", "Monthly subscription"))}
              </dt>
              <dd className="num mt-0.5 font-bold">{PRICING.proMonthlyDA} DA</dd>
            </div>
            <div className="rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
              <dt className="font-semibold text-[var(--dim)]">
                {t3(L("تاريخ انتهاء الاشتراك", "Date d'expiration", "Expiry date"))}
              </dt>
              <dd className="mt-0.5 font-bold">
                {sub.trialEndsAt
                  ? formatDate(lang, sub.trialEndsAt)
                  : t3(L("لا يوجد تاريخ انتهاء بعد", "Aucune date d'expiration pour l'instant", "No expiry date yet"))}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-sm font-semibold leading-relaxed text-[var(--dim)]">
            {t3(L(
              `الأسعار المخططة (الدفع قريباً، لا خصم الآن): Pro ${PRICING.proMonthlyDA} دج/شهر أو ${PRICING.proYearlyDA} دج/سنة بعد تجربة ${PRICING.trialDays} أيام — Business ${PRICING.businessMonthlyPerUserDA} دج/مستخدم/شهر أو ${PRICING.businessYearlyPerUserDA} دج/مستخدم/سنة.`,
              `Tarifs prévus (paiement bientôt, aucun prélèvement) : Pro ${PRICING.proMonthlyDA} DA/mois ou ${PRICING.proYearlyDA} DA/an après ${PRICING.trialDays} jours d'essai — Business ${PRICING.businessMonthlyPerUserDA} DA/utilisateur/mois ou ${PRICING.businessYearlyPerUserDA} DA/utilisateur/an.`,
              `Planned prices (payment coming soon, nothing charged now): Pro ${PRICING.proMonthlyDA} DA/month or ${PRICING.proYearlyDA} DA/year after a ${PRICING.trialDays}-day trial — Business ${PRICING.businessMonthlyPerUserDA} DA/user/month or ${PRICING.businessYearlyPerUserDA} DA/user/year.`,
            ))}
          </p>
        </section>

        {/* Daily reminders */}
        <Card>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Bell size={21} aria-hidden className="text-[var(--accent-ink)]" />
            {t("تذكيرات يومية")}
          </h2>
          <p data-hint className="mb-3 mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {t("تمرين قصير أو أداة تجربها — لا تأتي في يوم استعملت فيه التطبيق.")}
          </p>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("تذكيرات يومية")}>
            {([
              ["off", t("مقفلة"), <BellOff key="i" size={22} aria-hidden />],
              ["evening7", t("المساء 7"), <Moon key="i" size={22} aria-hidden />],
              ["daily", t("كل يوم"), <CalendarClock key="i" size={22} aria-hidden />],
            ] as const).map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={prefs.reminder === value}
                onClick={() => update({ reminder: value })}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 font-bold ring-1 transition active:scale-[0.97] ${
                  prefs.reminder === value
                    ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]"
                    : "bg-[var(--surface-alt)] ring-[var(--border)]"
                }`}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            {t("التذكير يظهر داخل التطبيق عند فتحه في وقته؛ إشعارات الهاتف خارج التطبيق غير مضمونة في هذه النسخة.")}
          </p>
          <button
            type="button"
            onClick={() => void askNotifications()}
            className="mt-1 min-h-11 font-bold text-[var(--accent-ink)] underline active:scale-95"
          >
            {t("طلب إذن إشعارات المتصفح")}
          </button>
          {notifMsg && <p role="status" className="text-sm font-semibold text-[var(--dim)]">{notifMsg}</p>}
        </Card>

        {/* Backup card */}
        <Card>
          <div className="flex items-center gap-3">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl font-black ring-2 ${
                lastBackupAt
                  ? "bg-green-50 text-[var(--success)] ring-[var(--success)]/50 dark:bg-green-950/30"
                  : "bg-[var(--danger-bg)] text-[var(--danger)] ring-[var(--danger)]"
              }`}
              aria-hidden
            >
              {lastBackupAt ? <Check size={24} aria-hidden /> : "!"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-bold leading-snug">{t("النسخة الاحتياطية")}</span>
              <span className="block text-sm text-[var(--dim)]">
                {lastBackupAt
                  ? `${t("آخر نسخة:")} ${formatDate(lang, lastBackupAt)}`
                  : t("لم تُنشئ نسخة لمشاريعك بعد")}
              </span>
            </span>
            {locked ? (
              <button
                type="button"
                onClick={onSubscription}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
              >
                <Lock size={17} aria-hidden /> Pro
              </button>
            ) : (
              <button
                type="button"
                onClick={doBackup}
                className="min-h-11 shrink-0 rounded-full bg-[var(--accent)] px-5 font-bold text-[var(--on-accent)] shadow-sm active:scale-95"
              >
                {t("انسخ الآن")}
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center text-sm">
            {[
              [state.projects.length, t("المشاريع")],
              [state.points.length, t("النقاط")],
              [state.calculations.length, t("التقارير")],
              [state.equipment.length, t("الأجهزة")],
            ].map(([n, label]) => (
              <span key={String(label)} className="rounded-xl bg-[var(--surface-alt)] px-1 py-2 ring-1 ring-[var(--border)]">
                <span className="num block text-lg font-bold">{localizeDigits(String(n))}</span>
                <span className="block text-xs text-[var(--dim)]">{label}</span>
              </span>
            ))}
          </div>
          <p role="note" className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--danger-bg)] p-3 text-sm font-semibold leading-relaxed ring-1 ring-[var(--danger)]/40">
            <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0 text-[var(--danger)]" />
            <span>{t3(BACKUP_FILE_BYTES_WARNING)}</span>
          </p>
          {!locked && <div className="mt-3">{fullBackupButton}</div>}
          <StorageQuotaLine className="mt-2 text-sm font-semibold leading-relaxed text-[var(--dim)]" />
          {zipMsg && <p role="status" className="mt-2 text-sm font-semibold">{zipMsg}</p>}
          {restoreInfo && (
            <div className="mt-3 rounded-xl bg-[var(--accent)]/15 p-3 ring-1 ring-[var(--accent)]/50">
              <p className="flex items-start gap-2 font-semibold">
                <AlertTriangle size={19} aria-hidden className="mt-1 shrink-0 text-[var(--accent-ink)]" />
                <span>
                  {t(`استعادة «${restoreInfo.name}» ستستبدل بياناتك الحالية (${restoreInfo.counts}). الاشتراك يبقى كما هو.`)}
                </span>
              </p>
              <p className="mt-1.5 text-sm font-semibold leading-relaxed">
                {t3(L(
                  "وستُحذف المرفقات وملفات المكتبة والصور والتسجيلات الصوتية الحالية على هذا الجهاز، لأن النسخة الاحتياطية لا تحتوي محتوى الملفات.",
                  "Les pièces jointes, fichiers de la bibliothèque, photos et enregistrements audio actuels sur cet appareil seront supprimés, car la sauvegarde ne contient pas le contenu des fichiers.",
                  "Attachments, library files, photos and audio recordings currently on this device will be removed, because the backup does not contain file contents.",
                ))}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(restoreInfo.data)}
                  className="min-h-11 rounded-full bg-[var(--danger)] px-5 font-bold text-white active:scale-95 disabled:opacity-50"
                >
                  {t("تأكيد الاستعادة")}
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreInfo(null)}
                  className="min-h-11 rounded-full bg-[var(--surface)] px-5 font-bold ring-1 ring-[var(--border)] active:scale-95"
                >
                  {t("إلغاء")}
                </button>
              </div>
            </div>
          )}
          {restoreMsg && <p role="status" className="mt-2 text-sm font-semibold text-[var(--dim)]">{restoreMsg}</p>}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            aria-label={t("اختر ملف النسخة الاحتياطية")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void readRestoreFile(file);
              e.target.value = "";
            }}
          />
        </Card>

        <SearchBox
          value={query}
          onChange={setQuery}
          label={t("ابحث عن إعداد: وحدات، قياس، سناب، backup…")}
        />
        {saved && (
          <p role="status" className="flex items-center gap-1.5 text-sm font-bold text-[var(--success)]">
            <Check size={17} aria-hidden /> {t("تم حفظ الإعدادات.")}
          </p>
        )}
        {saveUnits.isError && <ErrorText>{t("تعذّر حفظ الإعدادات، حاول مرة أخرى.")}</ErrorText>}

        {visibleSections.length === 0 ? (
          <Card>
            <p className="text-center font-semibold text-[var(--dim)]">
              {t("لا إعداد يطابق البحث. جرّب: وحدات، سناب، لغة، backup.")}
            </p>
          </Card>
        ) : visibleSections.map((s) => {
          const isOpen = q ? true : open.has(s.id);
          return (
            <section
              key={s.id}
              className="overflow-hidden rounded-[var(--radius)] bg-[var(--surface)] shadow-sm ring-1 ring-[var(--border)]"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                aria-label={`${s.title} — ${s.summary}`}
                onClick={() => setOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(s.id)) next.delete(s.id); else next.add(s.id);
                  return next;
                })}
                className="flex w-full items-center gap-3 p-4 text-start active:scale-[0.995]"
              >
                <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl">
                  <SurveyGlyph kind={s.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-bold leading-snug">{s.title}</span>
                  <span className="num block text-xs text-[var(--dim)]" dir="ltr">{s.subtitle}</span>
                  <span className="mt-0.5 block truncate text-sm font-semibold text-[var(--dim)]">
                    {s.summary}
                  </span>
                </span>
                <ChevronDown
                  size={22} aria-hidden
                  className={`shrink-0 text-[var(--dim)] transition-transform ${isOpen ? "rotate-180" : ""}`}
                />
              </button>
              {isOpen && <div className="border-t border-[var(--border)] p-4">{s.body}</div>}
            </section>
          );
        })}

        {/* Restore defaults + footer */}
        <div className="pt-2 text-center">
          {confirmReset ? (
            <div className="rounded-[var(--radius)] bg-[var(--danger-bg)] p-4 ring-1 ring-[var(--danger)]/40">
              <p className="font-bold">
                {t("استعادة كل الإعدادات إلى الافتراضية؟ بياناتك ومشاريعك ولغتك واشتراكك لن تتأثر.")}
              </p>
              <div className="mt-3 flex justify-center gap-2">
                <button
                  type="button"
                  disabled={reset.isPending}
                  onClick={() => reset.mutate()}
                  className="min-h-11 rounded-full bg-[var(--danger)] px-5 font-bold text-white active:scale-95 disabled:opacity-50"
                >
                  {t("تأكيد الاستعادة")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-11 rounded-full bg-[var(--surface)] px-5 font-bold ring-1 ring-[var(--border)] active:scale-95"
                >
                  {t("إلغاء")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-11 px-4 font-bold text-[var(--danger)] active:scale-95"
            >
              {t("استعادة الإعدادات الافتراضية")}
            </button>
          )}

          <div className="relative mt-4 overflow-hidden rounded-[var(--radius)] bg-[var(--surface)] px-4 pb-5 pt-3 ring-1 ring-[var(--border)]">
            <SettingsFooterArt />
            <div className="mt-1 flex items-center justify-center gap-2">
              <TopoxWordmark size={40} />
              <span className="num text-sm font-semibold text-[var(--dim)]">v2.0</span>
            </div>
            <p data-hint className="text-sm text-[var(--dim)]">
              {t("تطبيقك الخاص للعمل الطبوغرافي الميداني — مشاريع، حاسبات، DXF وتقارير.")}
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {t("تحويل DWG إلى DXF بواسطة LibreDWG")} <span className="num">(GPL-3.0)</span>
            </p>
            <div className="mt-2">
              <ResultRow label={t("المشاريع")} value={num(state.projects.length)} />
              <ResultRow label={t("العملاء")} value={num(state.clients.length)} />
              <ResultRow label={t("التقارير المحفوظة")} value={num(state.calculations.length)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
