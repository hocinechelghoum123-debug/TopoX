// Registration page reached only from the Settings «فتح حساب» card.
//
// Honest by design: TOPOX has no account server yet, so this page
// saves a local profile on this device only. It collects no
// password, sends nothing, creates no cloud account, and unlocks
// no subscription or sync.
import { useState, type FormEvent } from "react";
import { CheckCircle2, HardDrive, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { L, useTri } from "../field/tri";
import { Card, Field, GhostButton, PrimaryButton, ScreenHeader, inputClass } from "../ui";
import {
  deleteLocalProfile,
  loadLocalProfile,
  saveLocalProfile,
  validateLocalProfile,
  type LocalProfile,
  type LocalProfileError,
} from "./localProfile";

export function AccountScreen({ onBack }: { onBack: () => void }) {
  const t3 = useTri();
  const [profile, setProfile] = useState<LocalProfile | null>(() => loadLocalProfile());
  const [name, setName] = useState(profile?.name ?? "");
  const [email, setEmail] = useState(profile?.email ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [company, setCompany] = useState(profile?.company ?? "");
  const [error, setError] = useState<LocalProfileError | "storage" | null>(null);
  const [saved, setSaved] = useState(false);

  const errorText = error === "name"
    ? t3(L("اكتب اسمك الكامل.", "Saisissez votre nom complet.", "Enter your full name."))
    : error === "email"
      ? t3(L("اكتب بريداً إلكترونياً صحيحاً.", "Saisissez un e-mail valide.", "Enter a valid email address."))
      : error === "phone"
        ? t3(L("تحقق من رقم الهاتف أو اتركه فارغاً.", "Vérifiez le téléphone ou laissez-le vide.", "Check the phone number or leave it empty."))
        : error === "storage"
          ? t3(L(
            "تعذّر الحفظ على هذا الجهاز. تحقق من مساحة التخزين ثم حاول مرة أخرى.",
            "Enregistrement impossible sur cet appareil. Vérifiez l'espace disponible puis réessayez.",
            "Could not save on this device. Check available storage and try again.",
          ))
          : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = { name, email, phone, company };
    const invalid = validateLocalProfile(input);
    if (invalid) {
      setError(invalid);
      setSaved(false);
      return;
    }
    try {
      const next = saveLocalProfile(input);
      setProfile(next);
      setName(next.name);
      setEmail(next.email);
      setPhone(next.phone);
      setCompany(next.company);
      setError(null);
      setSaved(true);
    } catch {
      setError("storage");
      setSaved(false);
    }
  };

  const remove = () => {
    deleteLocalProfile();
    setProfile(null);
    setName("");
    setEmail("");
    setPhone("");
    setCompany("");
    setError(null);
    setSaved(false);
  };

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t3(L("فتح حساب", "Créer un compte", "Create account"))}
        subtitle={t3(L(
          "ملف محلي على هذا الجهاز، استعداداً لحساب TOPOX القادم",
          "Profil local sur cet appareil, en préparation du futur compte TOPOX",
          "A local profile on this device, ready for the future TOPOX account",
        ))}
        onBack={onBack}
      />

      <div className="mx-auto grid w-full max-w-3xl gap-3.5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="overflow-hidden rounded-[var(--radius-lg)] bg-[linear-gradient(145deg,var(--navy),var(--navy-2))] p-5 text-[var(--on-navy)] shadow-[var(--shadow-pop)] ring-1 ring-[var(--accent)]/50">
          <span className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--shadow-card)]">
            <UserPlus size={34} aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-bold leading-snug">
            {t3(L("حسابك السحابي قيد الإعداد", "Votre compte cloud arrive", "Your cloud account is coming"))}
          </h2>
          <p className="mt-2 leading-relaxed text-[var(--on-navy)]/85">
            {t3(L(
              "لا يوجد خادم حسابات بعد، لذلك لا نطلب كلمة مرور ولا نرسل بياناتك إلى أي مكان. احفظ ملفك هنا الآن، وعند إطلاق الحساب الحقيقي ستكمل التسجيل بنفسك.",
              "Il n'y a pas encore de serveur de comptes : nous ne demandons donc aucun mot de passe et n'envoyons vos données nulle part. Enregistrez votre profil ici et terminez l'inscription vous-même au lancement.",
              "There is no account server yet, so we ask for no password and send your details nowhere. Save your profile here now and complete registration yourself when the real account launches.",
            ))}
          </p>
          <ul className="mt-4 space-y-2.5 text-sm font-semibold">
            <li className="flex items-start gap-2">
              <HardDrive size={19} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />
              {t3(L(
                "يُحفظ على هذا الجهاز فقط",
                "Enregistré uniquement sur cet appareil",
                "Stored only on this device",
              ))}
            </li>
            <li className="flex items-start gap-2">
              <ShieldCheck size={19} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />
              {t3(L(
                "لا يفتح اشتراكاً ولا يزامن مشاريعك بعد",
                "N'ouvre aucun abonnement et ne synchronise pas encore vos projets",
                "It unlocks no subscription and does not sync your projects yet",
              ))}
            </li>
          </ul>
          {profile && (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-white/10 p-3 text-sm font-bold leading-relaxed">
              <CheckCircle2 size={19} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <span>
                {t3(L("ملفك المحلي محفوظ", "Votre profil local est enregistré", "Your local profile is saved"))}
                <span className="block font-semibold text-[var(--on-navy)]/80" dir="auto">
                  {profile.name} · {profile.email}
                </span>
              </span>
            </p>
          )}
        </section>

        <Card>
          <form onSubmit={submit} noValidate className="space-y-4">
            <Field label={t3(L("الاسم الكامل", "Nom complet", "Full name"))}>
              <input
                className={inputClass}
                value={name}
                onChange={(e) => { setName(e.target.value); setSaved(false); }}
                autoComplete="name"
                maxLength={80}
                required
              />
            </Field>
            <Field label={t3(L("البريد الإلكتروني", "E-mail", "Email"))}>
              <input
                className={`${inputClass} text-left`}
                dir="ltr"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setSaved(false); }}
                autoComplete="email"
                maxLength={160}
                required
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t3(L("الهاتف (اختياري)", "Téléphone (optionnel)", "Phone (optional)"))}>
                <input
                  className={`${inputClass} text-left`}
                  dir="ltr"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => { setPhone(e.target.value); setSaved(false); }}
                  autoComplete="tel"
                  maxLength={32}
                />
              </Field>
              <Field label={t3(L("الشركة أو المكتب (اختياري)", "Entreprise ou bureau (optionnel)", "Company or office (optional)"))}>
                <input
                  className={inputClass}
                  value={company}
                  onChange={(e) => { setCompany(e.target.value); setSaved(false); }}
                  autoComplete="organization"
                  maxLength={120}
                />
              </Field>
            </div>

            {errorText && (
              <p role="alert" className="rounded-2xl bg-[var(--danger)]/10 px-3.5 py-2.5 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/30">
                {errorText}
              </p>
            )}
            {saved && (
              <p role="status" className="flex items-start gap-2 rounded-2xl bg-[var(--tint-green)] px-3.5 py-2.5 font-semibold text-[var(--text)] ring-1 ring-[var(--border)]">
                <CheckCircle2 size={19} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-ink)]" />
                {t3(L(
                  "تم الحفظ على هذا الجهاز فقط. لم يُنشأ حساب سحابي بعد.",
                  "Enregistré sur cet appareil uniquement. Aucun compte cloud n'a encore été créé.",
                  "Saved on this device only. No cloud account has been created yet.",
                ))}
              </p>
            )}

            <PrimaryButton type="submit">
              <UserPlus size={20} aria-hidden />
              {profile
                ? t3(L("تحديث الملف المحلي", "Mettre à jour le profil local", "Update local profile"))
                : t3(L("حفظ الملف المحلي", "Enregistrer le profil local", "Save local profile"))}
            </PrimaryButton>
            {profile && (
              <GhostButton danger onClick={remove}>
                <Trash2 size={18} aria-hidden />
                {t3(L("حذف الملف من هذا الجهاز", "Supprimer le profil de cet appareil", "Delete profile from this device"))}
              </GhostButton>
            )}
          </form>
        </Card>
      </div>
    </div>
  );
}
