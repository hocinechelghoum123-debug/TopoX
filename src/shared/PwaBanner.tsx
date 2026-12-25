// Install + offline-readiness banner (home screen) and the
// new-version refresh prompt (any screen). Honest state only: an
// engine is "ready offline" when its files are actually in the
// on-device cache, checked via the Cache API.

import { useEffect, useState } from "react";
import { CheckCircle2, CloudDownload, Download, RefreshCw, Share, X } from "lucide-react";
import { L, useTri } from "../field/tri";
import {
  applyUpdate, canInstall, engineStatus, isIos, isStandalone,
  prepareEnginesOffline, promptInstall, type EngineStatus,
} from "../pwa";
import { useOnline } from "./offline";
import { BidiText } from "./BidiText";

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
        <BidiText text={t3(L("نسخة جديدة من TOPOX جاهزة.", "Une nouvelle version de TOPOX est prête.", "A new TOPOX version is ready."))} />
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

  useEffect(() => {
    const onInstall = () => setInstallable(true);
    const onInstalled = () => { setInstalled(true); setInstallable(false); };
    window.addEventListener("topox:install-available", onInstall);
    window.addEventListener("topox:installed", onInstalled);
    void engineStatus().then(setEngines);
    return () => {
      window.removeEventListener("topox:install-available", onInstall);
      window.removeEventListener("topox:installed", onInstalled);
    };
  }, []);

  const allReady = engines !== null && engines.dwg && engines.pdf && engines.ocr;
  const showInstall = !installed && (installable || isIos());
  if (dismissed || (!showInstall && allReady)) return null;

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
  const mark = (ready: boolean | undefined) => (ready ? "✓" : "…");
  const engineItems: { name: string; ready: boolean }[] = engines
    ? [
        { name: "DWG", ready: engines.dwg },
        { name: "PDF", ready: engines.pdf },
        { name: "OCR", ready: engines.ocr },
      ]
    : [];

  return (
    <div role="status" className="no-print mt-3 rounded-2xl bg-[var(--surface)] p-3.5 ring-1 ring-[var(--border)]">
      <div className="flex items-start gap-2">
        <CloudDownload size={20} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
        <div className="flex-1">
          <p className="font-bold">
            <BidiText text={t3(L("TOPOX يعمل دون تغطية شبكة", "TOPOX fonctionne sans réseau", "TOPOX works with no network coverage"))} />
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            <BidiText text={t3(L(
              "بعد هذا الفتح الأول تُحفظ الشاشات والأدوات على هاتفك. ثبّت التطبيق وجهّز محركات DWG وPDF وOCR الآن وأنت متصل، لتعمل في الميدان دون إنترنت.",
              "Après cette première ouverture, écrans et outils restent sur votre téléphone. Installez l'app et préparez les moteurs DWG, PDF et OCR maintenant, en ligne, pour le terrain hors ligne.",
              "After this first load, screens and tools stay on your phone. Install the app and prepare the DWG, PDF and OCR engines now while online, so they work in the field offline.",
            ))} />
          </p>
          {engineItems.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold">
              <span>{t3(L("المحركات الجاهزة دون اتصال:", "Moteurs prêts hors ligne :", "Engines ready offline:"))}</span>
              {engineItems.map((eng) => (
                <span
                  key={eng.name}
                  dir="ltr"
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold ring-1 ${
                    eng.ready
                      ? "bg-[var(--success)]/12 text-[var(--success)] ring-[var(--success)]/30"
                      : "bg-[var(--surface-alt)] text-[var(--dim)] ring-[var(--border)]"
                  }`}
                >
                  <span>{eng.name}</span>
                  <span aria-hidden>{mark(eng.ready)}</span>
                </span>
              ))}
            </div>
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
