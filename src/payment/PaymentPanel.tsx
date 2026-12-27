// BaridiMob / CCP manual payment + owner admin settings.
//
// Honest limits (no backend yet): admin details are stored only on
// this device (never in code/repo), a submitted proof is
// PAYMENT_PENDING and activates nothing, admin verification is a
// local record only, and email notifications are mailto: drafts.

import { useState, type ChangeEvent } from "react";
import {
  CheckCircle2, Copy, Eye, EyeOff, Landmark, Mail, ShieldCheck,
  Trash2, Upload, XCircle,
} from "lucide-react";
import { L, useTri } from "../field/tri";
import { Card, Field, GhostButton, PrimaryButton, inputClass, numInputClass } from "../ui";
import {
  BARIDIMOB_AMOUNT_DA,
  confirmationMailto,
  createPaymentRequest,
  decidePaymentRequest,
  deletePaymentRequest,
  deletePaymentSettings,
  loadPaymentRequest,
  loadPaymentSettings,
  maskAccount,
  paymentConfigured,
  proofMailto,
  savePaymentRequest,
  savePaymentSettings,
  validatePaymentSettings,
  validateProof,
  type PaymentRequest,
  type PaymentSettings,
} from "./paymentSettings";

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

export function PaymentPanel({ ownerMode }: { ownerMode: boolean }) {
  const t3 = useTri();
  const [settings, setSettings] = useState<PaymentSettings | null>(() => loadPaymentSettings());
  const [request, setRequest] = useState<PaymentRequest | null>(() => loadPaymentRequest());
  const [showSecrets, setShowSecrets] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Admin form
  const [email, setEmail] = useState(settings?.notificationEmail ?? "");
  const [ccp, setCcp] = useState(settings?.ccpAccount ?? "");
  const [rip, setRip] = useState(settings?.rip ?? "");
  const [holder, setHolder] = useState(settings?.accountHolder ?? "");

  // Proof form
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);

  const configured = paymentConfigured(settings);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(t3(L("تم النسخ.", "Copié.", "Copied.")));
    } catch {
      setMessage(value);
    }
  };

  const saveSettings = () => {
    const input = { notificationEmail: email, ccpAccount: ccp, rip, accountHolder: holder };
    const invalid = validatePaymentSettings(input);
    if (invalid) {
      setError(t3(L(
        "تحقق من الحقول: بريد صحيح، حساب CCP أرقام، ومفتاح RIP أرقام عند إدخاله.",
        "Vérifiez les champs : e-mail valide, compte CCP en chiffres, clé RIP en chiffres si saisie.",
        "Check the fields: valid email, CCP account as digits, RIP key as digits if entered.",
      )));
      return;
    }
    try {
      setSettings(savePaymentSettings(input));
      setError("");
      setMessage(t3(L(
        "حُفظت إعدادات الدفع على هذا الجهاز فقط.",
        "Paramètres de paiement enregistrés sur cet appareil uniquement.",
        "Payment settings saved on this device only.",
      )));
    } catch {
      setError(t3(L(
        "تعذّر الحفظ على هذا الجهاز.",
        "Enregistrement impossible sur cet appareil.",
        "Could not save on this device.",
      )));
    }
  };

  const clearSettings = () => {
    deletePaymentSettings();
    setSettings(null);
    setEmail(""); setCcp(""); setRip(""); setHolder("");
    setMessage(t3(L(
      "حُذفت إعدادات الدفع من هذا الجهاز.",
      "Paramètres de paiement supprimés de cet appareil.",
      "Payment settings deleted from this device.",
    )));
  };

  const onProofPick = (event: ChangeEvent<HTMLInputElement>) => {
    setProofFile(event.target.files?.[0] ?? null);
  };

  const submitProof = async () => {
    const invalid = validateProof({
      proofName: proofFile?.name ?? "",
      proofType: proofFile?.type ?? "",
      proofSize: proofFile?.size ?? 0,
      customerEmail,
    });
    if (invalid || !proofFile) {
      setError(t3(L(
        "اختر إثبات دفع (صورة أو PDF، حتى 1.5 MB) وبريداً صحيحاً إن أدخلته.",
        "Choisissez une preuve de paiement (image ou PDF, 1,5 Mo max) et un e-mail valide si saisi.",
        "Choose a payment proof (image or PDF, up to 1.5 MB) and a valid email if entered.",
      )));
      return;
    }
    setSending(true);
    try {
      const proofDataUrl = await readAsDataUrl(proofFile);
      const created = createPaymentRequest({
        customerName,
        customerEmail,
        proofName: proofFile.name,
        proofType: proofFile.type,
        proofSize: proofFile.size,
        proofDataUrl,
      });
      savePaymentRequest(created);
      setRequest(created);
      setError("");
      setMessage(t3(L(
        "سُجّل طلبك بحالة PAYMENT_PENDING. لن يُفعَّل الاشتراك حتى تتحقق الإدارة من وصول المبلغ فعلياً.",
        "Demande enregistrée : PAYMENT_PENDING. L'abonnement ne sera activé qu'après vérification du paiement par l'administration.",
        "Request recorded as PAYMENT_PENDING. The subscription will not be activated until admin verifies the money actually arrived.",
      )));
    } catch {
      setError(t3(L(
        "تعذّر حفظ إثبات الدفع على هذا الجهاز.",
        "Impossible d'enregistrer la preuve sur cet appareil.",
        "Could not store the payment proof on this device.",
      )));
    } finally {
      setSending(false);
    }
  };

  const decide = (decision: "VERIFIED" | "REJECTED") => {
    if (!request) return;
    try {
      const decided = decidePaymentRequest(request, decision);
      savePaymentRequest(decided);
      setRequest(decided);
      setMessage(decision === "VERIFIED"
        ? t3(L(
          "سُجّل التحقق على هذا الجهاز. التفعيل الحقيقي للاشتراك يحتاج خادم التحقق لاحقاً — لم يُفعَّل شيء تلقائياً.",
          "Vérification enregistrée sur cet appareil. L'activation réelle nécessite le futur serveur — rien n'a été activé automatiquement.",
          "Verification recorded on this device. Real activation needs the future server — nothing was activated automatically.",
        ))
        : t3(L("رُفض الطلب وسُجّل الرفض على هذا الجهاز.", "Demande rejetée et enregistrée sur cet appareil.", "Request rejected and recorded on this device.")));
    } catch {
      setError(t3(L("هذا الطلب سبق البتّ فيه.", "Cette demande a déjà été traitée.", "This request was already decided.")));
    }
  };

  const statusText = request?.status === "PAYMENT_PENDING"
    ? t3(L("PAYMENT_PENDING — بانتظار تحقق الإدارة", "PAYMENT_PENDING — en attente de vérification", "PAYMENT_PENDING — awaiting admin verification"))
    : request?.status === "VERIFIED"
      ? t3(L("تم التحقق من الدفع (تسجيل محلي)", "Paiement vérifié (enregistrement local)", "Payment verified (local record)"))
      : t3(L("رُفض طلب الدفع", "Demande de paiement rejetée", "Payment request rejected"));

  return (
    <Card>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
        <Landmark size={22} aria-hidden className="text-[var(--accent-ink)]" />
        BaridiMob / CCP
      </h2>
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        {t3(L(
          "حوّل مبلغ الاشتراك ثم أرسل إثبات الدفع. الحالة تبقى PAYMENT_PENDING ولا يُفعَّل الاشتراك حتى تتحقق الإدارة من وصول المبلغ فعلياً.",
          "Transférez le montant puis envoyez la preuve. Le statut reste PAYMENT_PENDING et l'abonnement n'est activé qu'après vérification par l'administration.",
          "Transfer the amount, then send the proof. Status stays PAYMENT_PENDING and the subscription is not activated until admin verifies the money arrived.",
        ))}
      </p>
      <p className="num mt-2 text-2xl font-bold">
        {BARIDIMOB_AMOUNT_DA} {t3(L("دج", "DA", "DA"))}
        <span className="text-sm font-semibold text-[var(--dim)]"> / {t3(L("شهر — Pro", "mois — Pro", "month — Pro"))}</span>
      </p>

      {configured && settings ? (
        <dl className="mt-3 space-y-2 rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-sm font-semibold text-[var(--dim)]">{t3(L("صاحب الحساب", "Titulaire du compte", "Account holder"))}</dt>
            <dd className="font-bold">{settings.accountHolder}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-sm font-semibold text-[var(--dim)]">{t3(L("حساب CCP", "Compte CCP", "CCP account"))}</dt>
            <dd className="flex items-center gap-1">
              <span className="num font-bold" dir="ltr">{settings.ccpAccount}</span>
              <button type="button" aria-label={t3(L("نسخ حساب CCP", "Copier le compte CCP", "Copy CCP account"))}
                onClick={() => void copy(settings.ccpAccount)} className="rounded-lg p-1.5 ring-1 ring-[var(--border)] active:scale-95">
                <Copy size={15} aria-hidden />
              </button>
            </dd>
          </div>
          {settings.rip && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-sm font-semibold text-[var(--dim)]">{t3(L("مفتاح RIP", "Clé RIP", "RIP key"))}</dt>
              <dd className="flex items-center gap-1">
                <span className="num font-bold" dir="ltr">{settings.rip}</span>
                <button type="button" aria-label={t3(L("نسخ مفتاح RIP", "Copier la clé RIP", "Copy RIP key"))}
                  onClick={() => void copy(settings.rip)} className="rounded-lg p-1.5 ring-1 ring-[var(--border)] active:scale-95">
                  <Copy size={15} aria-hidden />
                </button>
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p role="status" className="mt-3 rounded-xl bg-[var(--surface-alt)] p-3 font-semibold ring-1 ring-[var(--border)]">
          {t3(L(
            "وسيلة BaridiMob/CCP غير مُعدّة بعد — معلومات التحويل غير متوفرة حالياً.",
            "BaridiMob/CCP n'est pas encore configuré — les informations de transfert ne sont pas disponibles.",
            "BaridiMob/CCP is not configured yet — transfer details are not available.",
          ))}
        </p>
      )}

      {/* Proof submission */}
      <div className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t3(L("اسمك (اختياري)", "Votre nom (optionnel)", "Your name (optional)"))}>
            <input className={inputClass} value={customerName} onChange={(e) => setCustomerName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label={t3(L("بريدك لتأكيد الدفع (اختياري)", "Votre e-mail pour la confirmation (optionnel)", "Your email for confirmation (optional)"))}>
            <input className={numInputClass} type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} autoComplete="email" dir="ltr" />
          </Field>
        </div>
        <Field label={t3(L("إثبات الدفع (صورة أو PDF)", "Preuve de paiement (image ou PDF)", "Payment proof (image or PDF)"))}>
          <input className={inputClass} type="file" accept="image/*,application/pdf" onChange={onProofPick} />
        </Field>
        <PrimaryButton onClick={() => void submitProof()} disabled={sending || !configured}>
          <Upload size={19} aria-hidden />
          {t3(L("إرسال إثبات الدفع", "Envoyer la preuve de paiement", "Send payment proof"))}
        </PrimaryButton>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          {t3(L(
            "الإثبات يُحفظ على هذا الجهاز فقط الآن، ولا يُرسل تلقائياً لأي خادم.",
            "La preuve est conservée sur cet appareil uniquement pour l'instant, sans envoi automatique.",
            "The proof is stored on this device only for now and is not sent to any server automatically.",
          ))}
        </p>
      </div>

      {request && (
        <div className="mt-4 rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
          <p className="font-bold" role="status">{statusText}</p>
          <p className="num mt-1 text-sm text-[var(--dim)]">
            {request.id} · {request.amountDA} DA · {request.proofName}
          </p>
          {request.proofType.startsWith("image/") && (
            <img src={request.proofDataUrl} alt={t3(L("إثبات الدفع", "Preuve de paiement", "Payment proof"))}
              className="mt-2 max-h-56 w-full rounded-lg object-contain ring-1 ring-[var(--border)]" />
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {settings?.notificationEmail && request.status === "PAYMENT_PENDING" && (
              <a href={proofMailto(settings, request)}
                className="flex items-center gap-1.5 rounded-xl px-3 py-2 font-bold ring-1 ring-[var(--border)] active:scale-[0.98]">
                <Mail size={16} aria-hidden />
                {t3(L("مسودة بريد للإدارة (أرفق الإثبات يدوياً)", "Brouillon e-mail à l'administration (joignez la preuve)", "Email draft to admin (attach proof manually)"))}
              </a>
            )}
            {ownerMode && request.status === "PAYMENT_PENDING" && (
              <>
                <button type="button" onClick={() => decide("VERIFIED")}
                  className="flex items-center gap-1.5 rounded-xl bg-[var(--navy)] px-3 py-2 font-bold text-[var(--on-navy)] active:scale-[0.98]">
                  <CheckCircle2 size={16} aria-hidden />
                  {t3(L("تحققت من وصول المبلغ", "Paiement reçu et vérifié", "Money received — verify"))}
                </button>
                <button type="button" onClick={() => decide("REJECTED")}
                  className="flex items-center gap-1.5 rounded-xl px-3 py-2 font-bold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-[0.98]">
                  <XCircle size={16} aria-hidden />
                  {t3(L("رفض", "Rejeter", "Reject"))}
                </button>
              </>
            )}
            {ownerMode && request.status === "VERIFIED" && request.customerEmail && (
              <a href={confirmationMailto(request)}
                className="flex items-center gap-1.5 rounded-xl px-3 py-2 font-bold ring-1 ring-[var(--border)] active:scale-[0.98]">
                <Mail size={16} aria-hidden />
                {t3(L("مسودة بريد تأكيد للزبون", "Brouillon de confirmation au client", "Confirmation email draft to customer"))}
              </a>
            )}
            {ownerMode && (
              <button type="button" onClick={() => { deletePaymentRequest(); setRequest(null); }}
                className="flex items-center gap-1.5 rounded-xl px-3 py-2 font-semibold text-[var(--dim)] ring-1 ring-[var(--border)] active:scale-[0.98]">
                <Trash2 size={16} aria-hidden />
                {t3(L("حذف الطلب", "Supprimer la demande", "Delete request"))}
              </button>
            )}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            {t3(L(
              "لا بريد يُرسل تلقائياً دون خادم: الروابط أعلاه مسودات تفتح تطبيق بريدك وترسلها بنفسك.",
              "Aucun e-mail automatique sans serveur : les liens ci-dessus sont des brouillons à envoyer vous-même.",
              "No email is sent automatically without a server: the links above are drafts you send yourself.",
            ))}
          </p>
        </div>
      )}

      {/* Admin settings — owner mode only */}
      {ownerMode && (
        <section className="mt-5 rounded-[var(--radius)] border-2 border-dashed border-[var(--accent)]/60 p-4">
          <h3 className="flex items-center gap-2 font-bold">
            <ShieldCheck size={20} aria-hidden className="text-[var(--accent-ink)]" />
            {t3(L("إعدادات استقبال المدفوعات (الإدارة)", "Paramètres de réception des paiements (admin)", "Payment receiving settings (admin)"))}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {t3(L(
              "لا خادم بعد: هذه المعلومات تُحفظ على هذا الجهاز فقط، ولا توجد في الكود أو المستودع، ولن يراها زبون على جهاز آخر حتى يُبنى خادم آمن ينشرها. عند بناء الخادم تُنقل إليه ولا تبقى محلية.",
              "Pas encore de serveur : ces informations restent sur cet appareil uniquement, hors du code et du dépôt, invisibles pour un client sur un autre appareil jusqu'au futur serveur sécurisé.",
              "No server yet: these details stay on this device only, never in code or the repo, and a customer on another device cannot see them until a secure server publishes them.",
            ))}
          </p>
          {settings && (
            <p className="num mt-2 text-sm font-semibold" dir="ltr">
              CCP {showSecrets ? settings.ccpAccount : maskAccount(settings.ccpAccount)}
              {settings.rip ? ` · RIP ${showSecrets ? settings.rip : maskAccount(settings.rip)}` : ""}
              <button type="button" onClick={() => setShowSecrets((v) => !v)}
                aria-label={t3(L("إظهار أو إخفاء الأرقام", "Afficher ou masquer les numéros", "Show or hide numbers"))}
                className="ms-2 rounded-lg p-1.5 align-middle ring-1 ring-[var(--border)] active:scale-95">
                {showSecrets ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
              </button>
            </p>
          )}
          <div className="mt-3 space-y-3">
            <Field label={t3(L("بريد إشعارات الدفع", "E-mail des notifications de paiement", "Payment notification email"))}>
              <input className={numInputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" dir="ltr" />
            </Field>
            <Field label={t3(L("رقم حساب CCP", "Numéro de compte CCP", "CCP account number"))}>
              <input className={numInputClass} inputMode="numeric" value={ccp} onChange={(e) => setCcp(e.target.value)} dir="ltr" />
            </Field>
            <Field label={t3(L("مفتاح RIP (عند الحاجة)", "Clé RIP (si nécessaire)", "RIP key (if needed)"))}>
              <input className={numInputClass} inputMode="numeric" value={rip} onChange={(e) => setRip(e.target.value)} dir="ltr" />
            </Field>
            <Field label={t3(L("اسم صاحب الحساب", "Nom du titulaire du compte", "Account holder name"))}>
              <input className={inputClass} value={holder} onChange={(e) => setHolder(e.target.value)} autoComplete="name" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={saveSettings}
                className="rounded-xl bg-[var(--navy)] px-4 py-2.5 font-bold text-[var(--on-navy)] active:scale-[0.98]">
                {t3(L("حفظ الإعدادات", "Enregistrer", "Save settings"))}
              </button>
              {settings && (
                <GhostButton danger onClick={clearSettings}>
                  <Trash2 size={16} aria-hidden />
                  {t3(L("حذف الإعدادات", "Supprimer", "Delete settings"))}
                </GhostButton>
              )}
            </div>
          </div>
        </section>
      )}

      {error && <p role="alert" className="mt-3 font-semibold text-[var(--danger)]">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl bg-[var(--surface-alt)] p-3 font-semibold ring-1 ring-[var(--border)]">{message}</p>}
    </Card>
  );
}
