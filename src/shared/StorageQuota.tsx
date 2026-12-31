// Real device storage quota for TOPOX on this phone, from
// navigator.storage.estimate() — shown honestly, never invented.
import { useEffect, useState } from "react";
import { L, useTri } from "../field/tri";
import {
  estimateDeviceStorage, formatBytes, type DeviceStorageEstimate,
} from "./files";

export function StorageQuotaLine({ className = "" }: { className?: string }) {
  const t3 = useTri();
  const [estimate, setEstimate] = useState<DeviceStorageEstimate | null>(null);
  useEffect(() => {
    let alive = true;
    void estimateDeviceStorage().then((e) => { if (alive) setEstimate(e); });
    return () => { alive = false; };
  }, []);
  if (!estimate) return null;
  if (estimate.quotaBytes === null) {
    return (
      <p className={className}>
        {t3(L(
          "ملفاتك محفوظة على هاتفك داخل التطبيق (لا خادم). متصفحك لا يُظهر مساحة التخزين المتاحة — الحد الحقيقي هو مساحة جهازك.",
          "Vos fichiers sont sur votre téléphone, dans l'app (aucun serveur). Votre navigateur n'affiche pas l'espace disponible — la vraie limite est l'espace de votre appareil.",
          "Your files are stored on your phone inside the app (no server). Your browser does not report the available space — the real limit is your device storage.",
        ))}
      </p>
    );
  }
  return (
    <p className={className}>
      {t3(L(
        `ملفاتك محفوظة على هاتفك داخل التطبيق (لا خادم). مساحة TOPOX على هذا الجهاز: مستعمل ${formatBytes(estimate.usageBytes)} من ${formatBytes(estimate.quotaBytes)} — متاح تقريباً ${formatBytes(estimate.freeBytes)}.`,
        `Vos fichiers sont sur votre téléphone, dans l'app (aucun serveur). Espace TOPOX sur cet appareil : ${formatBytes(estimate.usageBytes)} utilisés sur ${formatBytes(estimate.quotaBytes)} — environ ${formatBytes(estimate.freeBytes)} libres.`,
        `Your files are stored on your phone inside the app (no server). TOPOX space on this device: ${formatBytes(estimate.usageBytes)} used of ${formatBytes(estimate.quotaBytes)} — about ${formatBytes(estimate.freeBytes)} free.`,
      ))}
    </p>
  );
}
