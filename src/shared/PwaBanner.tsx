// Install + offline-readiness banner (home screen) and the
// new-version refresh prompt (any screen). Honest state only: an
// engine is "ready offline" when its files are actually in the
// on-device cache, checked via the Cache API.

import { useEffect, useState } from "react";
import { CheckCircle2, CloudDownload, Download, RefreshCw, Share, X } from "lucide-react";
import { L, useTri } from "../field/tri";
import {
  applyUpdate, canInstall, engineStatus, isIos, isStandalone, offlineStatus,
  prepareEnginesOffline, promptInstall, repairOfflineCache,
  type EngineStatus, type OfflineStatus,
} from "../pwa";
import { useOnline } from "./offline";

const DISMISS_KEY = "topox-pwa-banner-dismissed-v1";

export function UpdateBanner() {
  const t3 = useTri();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener("topox:update-ready", on);
    return () => window.removeEventListener("topox:update-ready", on);
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="no-print mt-3 flex items-center gap-2 rounded-2xl bg-[var(--navy,#0b5d3b)] p-3.5 text-white ring-1 ring-black/10">
      <RefreshCw size={18} aria-hidden className="shrink-0" />
      <p className="flex-1 text-sm font-bold">
        {t3(L("نسخة جديدة من TOPOX جاهزة.", "Une nouvelle version de TOPOX est prête.", "A new TOPOX version is ready."))}
      </p>
      <button
        type="button"
        onClick={applyUpdate}
        className="min-h-11 rounded-full bg-[#f5c400] px-4 font-bold text-[#1a2b12] active:scale-95"
      >
        {t3(L("تحديث الآن", "Mettre à jour", "Update now"))}
      </button>
    </div>
  );
}

export function PwaBanner() {
  const t3 = useTri();
  const online = useOnline();
  const [dismissed, setDismissed] = useState(() => {
    try { return window.localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });
  const [installable, setInstallable] = useState(canInstall());
  const [installed, setInstalled] = useState(isStandalone());
  const [engines, setEngines] = useState<EngineStatus | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepareFailed, setPrepareFailed] = useState(false);
  const [precache, setPrecache] = useState<OfflineStatus | null>(null);
  const [repairing, setRepairing] = useState(false);

  useEffect(() => {
    const onInstall = () => setInstallable(true);
    const onInstalled = () => { setInstalled(true); setInstallable(false); };
    window.addEventListener("topox:install-available", onInstall);
    window.addEventListener("topox:installed", onInstalled);
    void engineStatus().then(setEngines);
    void offlineStatus().then(setPrecache);
    return () => {
      window.removeEventListener("topox:install-available", onInstall);
      window.removeEventListener("topox:installed", onInstalled);
    };
  }, []);

  const allReady = engines?.dwg === true && engines.pdf && engines.ocr;
  const showInstall = !installed && (installable || isIos());
  // An incomplete precache is not dismissible marketing: it means
  // part of the app will not open in the field. Keep the banner (with
  // a repair action) until the shell is whole again.
  const precacheIncomplete = precache?.complete === false;
  if (!precacheIncomplete && (dismissed || (!showInstall && allReady))) return null;

  const dismiss = () => {
    setDismissed(true);
    try { window.localStorage.setItem(DISMISS_KEY, "1"); } catch { /* best effort */ }
  };
  const prepare = async () => {
    setPreparing(true);
    setPrepareFailed(false);
    const status = await prepareEnginesOffline().catch(() => null);
    setEngines(status);
    setPreparing(false);
    if (!status || !(status.dwg && status.pdf && status.ocr)) setPrepareFailed(true);
  };
  const repair = async () => {
    setRepairing(true);
    setPrecache(await repairOfflineCache().catch(() => null));
    setRepairing(false);
    void engineStatus().then(setEngines);
  };
  const mark = (ready: boolean | undefined) => (ready ? "✓" : "…");
  const engineLine = engines
    ? t3(L(
        `المحركات الجاهزة دون اتصال: DWG ${mark(engines.dwg)} · PDF ${mark(engines.pdf)} · OCR ${mark(engines.ocr)}`,
        `Moteurs prêts hors ligne : DWG ${mark(engines.dwg)} · PDF ${mark(engines.pdf)} · OCR ${mark(engines.ocr)}`,
        `Engines ready offline: DWG ${mark(engines.dwg)} · PDF ${mark(engines.pdf)} · OCR ${mark(engines.ocr)}`,
      ))
    : "";

  return (
    <div role="status" className="no-print mt-3 rounded-2xl bg-[var(--surface)] p-3.5 ring-1 ring-[var(--border)]">
      <div className="flex items-start gap-2">
        <CloudDownload size={20} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
        <div className="flex-1">
          <p className="font-bold">
            {t3(L("TOPOX يعمل دون تغطية شبكة", "TOPOX fonctionne sans réseau", "TOPOX works with no network coverage"))}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {t3(L(
              "بعد هذا الفتح الأول تُحفظ الشاشات والأدوات على هاتفك، ومحرك DWG مدمج في التطبيق فيعمل دون إنترنت. ثبّت التطبيق وجهّز محركي PDF وOCR الآن وأنت متصل، ليعملا في الميدان دون إنترنت.",
              "Après cette première ouverture, écrans et outils restent sur votre téléphone, et le moteur DWG est intégré à l'app : il fonctionne sans internet. Installez l'app et préparez les moteurs PDF et OCR maintenant, en ligne, pour le terrain hors ligne.",
              "After this first load, screens and tools stay on your phone, and the DWG engine is built into the app so it works with no internet. Install the app and prepare the PDF and OCR engines now while online, so they work in the field offline.",
            ))}
          </p>
          {engineLine && <p className="mt-1 text-sm font-semibold">{engineLine}</p>}
          {precacheIncomplete && precache && (
            <p className="mt-1 text-sm font-semibold text-[var(--danger,#b3261e)]">
              {t3(L(
                `تنزيل التطبيق للعمل دون اتصال غير مكتمل: ${precache.total - precache.missing.length}/${precache.total} ملفاً محفوظاً. أصلحه الآن وأنت متصل حتى لا يتعطل شيء في الميدان.`,
                `Le téléchargement hors ligne est incomplet : ${precache.total - precache.missing.length}/${precache.total} fichiers. Réparez maintenant, en ligne, pour éviter un blocage sur le terrain.`,
                `Offline download is incomplete: ${precache.total - precache.missing.length}/${precache.total} files saved. Repair it now while online so nothing fails in the field.`,
              ))}
            </p>
          )}
          {prepareFailed && (
            <p className="mt-1 text-sm font-semibold text-[var(--danger,#b3261e)]">
              {t3(L(
                "لم يكتمل تحميل كل المحركات. تحقق من الاتصال وحاول مرة أخرى.",
                "Tous les moteurs n'ont pas pu être téléchargés. Vérifiez la connexion et réessayez.",
                "Not every engine finished downloading. Check the connection and try again.",
              ))}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            {installable && (
              <button
                type="button"
                onClick={() => void promptInstall().then((ok) => { if (ok) setInstalled(true); })}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
              >
                <Download size={16} aria-hidden />
                {t3(L("تثبيت التطبيق", "Installer l'app", "Install app"))}
              </button>
            )}
            {precacheIncomplete && (
              <button
                type="button"
                disabled={repairing || !online}
                onClick={() => void repair()}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[#f5c400] px-4 font-bold text-[#1a2b12] active:scale-95 disabled:opacity-50"
              >
                {repairing
                  ? t3(L("جارٍ الإصلاح…", "Réparation…", "Repairing…"))
                  : t3(L("إصلاح التنزيل", "Réparer le téléchargement", "Repair download"))}
              </button>
            )}
            {!allReady && (
              <button
                type="button"
                disabled={preparing || !online}
                onClick={() => void prepare()}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[#f5c400] px-4 font-bold text-[#1a2b12] active:scale-95 disabled:opacity-50"
              >
                {preparing
                  ? t3(L("جارٍ التحميل…", "Téléchargement…", "Downloading…"))
                  : t3(L("تجهيز العمل دون اتصال", "Préparer le hors-ligne", "Prepare offline use"))}
              </button>
            )}
            {allReady && (
              <span className="flex min-h-11 items-center gap-1.5 font-bold text-[var(--success)]">
                <CheckCircle2 size={16} aria-hidden />
                {t3(L("كل المحركات جاهزة دون اتصال", "Tous les moteurs sont prêts hors ligne", "All engines ready offline"))}
              </span>
            )}
          </div>
          {!installable && isIos() && !installed && (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-[var(--dim)]">
              <Share size={15} aria-hidden className="shrink-0" />
              {t3(L(
                "على آيفون: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».",
                "Sur iPhone : bouton Partager, puis « Sur l'écran d'accueil ».",
                "On iPhone: tap Share, then “Add to Home Screen”.",
              ))}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label={t3(L("إخفاء", "Masquer", "Dismiss"))}
          onClick={dismiss}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
    </div>
  );
}
