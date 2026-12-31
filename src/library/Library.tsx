// Split from App.tsx (P0 modularisation) — behaviour unchanged.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download, FileText, Globe2, Lock, Pencil, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { FOLDER_LABELS, formatDate, formatDateTime, proFeaturesLocked, type LibraryItem, type State } from "../lib";
import { AddButton, Card, DeleteButton, EmptyState, ErrorText, ExampleBadge, Field, GhostButton, Modal, PrimaryButton, ScreenHeader, SearchBox, inputClass } from "../ui";
import { SurveyGlyph } from "../HomeArt";
import { FIELDS, useInvalidate } from "../shared/state";
import type { Route } from "../shared/route";
import { formatBytes, guessLibraryFolder, prepareUpload } from "../shared/files";
import { StorageQuotaLine } from "../shared/StorageQuota";
import { L, useTri } from "../field/tri";

function LibraryForm({
  item, defaultFolder, onClose,
}: {
  item: LibraryItem | null;
  defaultFolder: LibraryItem["folder"];
  onClose: () => void;
}) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [name, setName] = useState(item?.name ?? "");
  const [folder, setFolder] = useState<LibraryItem["folder"]>(item?.folder ?? defaultFolder);
  const [kind, setKind] = useState(item?.kind ?? "PDF");
  const [link, setLink] = useState(item?.link ?? "");
  const [sizeLabel, setSizeLabel] = useState(item?.sizeLabel ?? "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveLibraryItem({
      id: item?.id ?? null, name: name.trim(), folder, kind: kind.trim(),
      link: link.trim(), sizeLabel: sizeLabel.trim(),
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: () => setError(t("تعذّر الحفظ، حاول مرة أخرى.")),
  });
  return (
    <Modal title={item ? t("تعديل السجل") : t("إضافة إلى المكتبة")} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) { setError(t("اسم الملف مطلوب.")); return; }
          if (link.trim() && !/^https?:\/\//i.test(link.trim())) {
            setError(t("الرابط يجب أن يبدأ بـ http:// أو https://"));
            return;
          }
          setError("");
          save.mutate();
        }}
      >
        <Field label={t("اسم الملف *")}>
          <input {...FIELDS.saveLibraryItem.name} aria-label={t("اسم الملف")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثال: مخطط طبوغرافي — قطعة 12")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("المجلد")}>
            <select aria-label={t("مجلد المكتبة")} value={folder} onChange={(e) => setFolder(e.target.value as LibraryItem["folder"])} className={inputClass}>
              {(Object.keys(FOLDER_LABELS) as LibraryItem["folder"][]).map((f) => (
                <option key={f} value={f}>{t(FOLDER_LABELS[f])}</option>
              ))}
            </select>
          </Field>
          <Field label={t("النوع")}>
            <select aria-label={t("نوع الملف")} value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
              {["PDF", "صورة", "DXF", "DWG", "TXT", "CSV", "KML", "KMZ", "XLSX", "أخرى"].map((k) => (
                <option key={k} value={k}>{t(k)}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={t("رابط الملف (اختياري)")} hint={t("رابط Google Drive أو أي رابط مباشر لفتح الملف.")}>
          <input {...FIELDS.saveLibraryItem.link} dir="ltr" aria-label={t("رابط الملف")} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" className={`${inputClass} num text-left`} />
        </Field>
        <Field label={t("الحجم (اختياري)")}>
          <input {...FIELDS.saveLibraryItem.sizeLabel} aria-label={t("حجم الملف")} value={sizeLabel} onChange={(e) => setSizeLabel(e.target.value)} placeholder={t("مثال: 2.4 MB")} className={inputClass} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>{t("حفظ في المكتبة")}</PrimaryButton>
      </form>
    </Modal>
  );
}

export function LibraryScreen({ state, go }: { state: State; go: (r: Route) => void }) {
  const { t, lang } = useT();
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [folder, setFolder] = useState<LibraryItem["folder"] | "all">("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<LibraryItem | "new" | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const uploadFile = useMutation({
    mutationFn: async (file: File) => {
      const prepared = await prepareUpload(file);
      const guessed = guessLibraryFolder(prepared.name, prepared.mimeType);
      return api.uploadLibraryFile({
        folder: folder === "all" ? guessed.folder : folder,
        kind: guessed.kind,
        ...prepared,
      });
    },
    onSuccess: () => { invalidate(); setUploadError(""); },
    onError: (e) => setUploadError(
      e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
        ? t(e.message)
        : t("تعذّر حفظ الملف على هاتفك. تحقق من مساحة الجهاز وحجم الملف (حد الأمان 100 MB) ثم حاول مرة أخرى.")),
    onSettled: () => setUploading(false),
  });
  const trash = useMutation({
    mutationFn: (id: number) => api.trashLibraryItem({ id }),
    onSuccess: invalidate, onError: () => {},
  });
  const restore = useMutation({
    mutationFn: (id: number) => api.restoreLibraryItem({ id }),
    onSuccess: invalidate, onError: () => {},
  });
  const purge = useMutation({
    mutationFn: (id: number) => api.purgeLibraryItem({ id }),
    onSuccess: invalidate, onError: () => {},
  });

  const active = state.library.filter((l) => !l.deletedAt);
  const deleted = state.library.filter((l) => l.deletedAt);
  const q = query.trim();
  const visible = active.filter(
    (l) => (folder === "all" || l.folder === folder) && (!q || l.name.includes(q) || l.kind.includes(q)),
  );
  const folders = Object.keys(FOLDER_LABELS) as LibraryItem["folder"][];
  const storedBytes = active.reduce((sum, l) => sum + (l.sizeBytes ?? 0), 0);
  const usagePct = Math.min(100, Math.round((active.length / 200) * 100));

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t("المكتبة")}
        subtitle={t("ملفاتك ومخططاتك — Bibliothèque")}
        onBack={() => go({ kind: "home" })}
        action={<AddButton label={t("إضافة")} onClick={() => setForm("new")} />}
      />
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => go(
            proFeaturesLocked(state.settings.subscription)
              ? { kind: "subscription", lockedNotice: true }
              : { kind: "dxf" },
          )}
          className="flex w-full items-center gap-3 rounded-[var(--radius)] bg-[var(--navy)] p-4 text-start text-[var(--on-navy)] shadow-sm transition active:scale-[0.99]"
        >
          <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl ring-1 ring-white/20">
            <SurveyGlyph kind="dxf" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold leading-snug">{t("قراءة DXF / DWG")}</span>
            <span className="block text-sm text-[var(--on-navy)]/75">{t("مخططات AutoCAD وCovadis — DWG يُحوَّل مباشرة")}</span>
          </span>
          {proFeaturesLocked(state.settings.subscription) && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-bold text-[var(--on-accent)]">
              <Lock size={13} aria-hidden /> Pro
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => go({ kind: "planfiles" })}
          aria-label={t3(L("فتح قارئ PDF وKML/KMZ", "Ouvrir le lecteur PDF et KML/KMZ", "Open the PDF and KML/KMZ reader"))}
          className="flex w-full items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] p-4 text-start shadow-sm ring-1 ring-[var(--border)] transition active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]/25 text-[var(--accent-ink)]">
            <Globe2 size={24} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold leading-snug">
              {t3(L("قارئ PDF وKML/KMZ", "Lecteur PDF et KML/KMZ", "PDF & KML/KMZ reader"))}
            </span>
            <span className="block text-sm text-[var(--dim)]">
              {t3(L(
                "مخططات PDF بدبابيس ملاحظات، ونقاط وخطوط ومضلعات KML على مخطط",
                "Plans PDF avec épingles, points/lignes/polygones KML sur plan",
                "PDF drawings with note pins, KML points/lines/polygons on a plan",
              ))}
            </span>
          </span>
          <FileText size={22} aria-hidden className="shrink-0 text-[var(--dim)]" />
        </button>
        <Card>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-bold">{t("مساحة التخزين")}</h2>
            <span className="text-sm text-[var(--dim)]">
              {active.length} {t("سجل محفوظ")}
              {storedBytes > 0 && <> · <span className="num">{formatBytes(storedBytes)}</span></>}
            </span>
          </div>
          <div
            className="mt-2 h-3 overflow-hidden rounded-full bg-[var(--surface-alt)] ring-1 ring-[var(--border)]"
            role="progressbar"
            aria-valuenow={usagePct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t("نسبة استعمال المكتبة")}
          >
            <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(usagePct, active.length ? 3 : 0)}%` }} />
          </div>
          <p className="mt-1 text-xs text-[var(--dim)]">
            {t3(L(
              "الملفات تُحفظ على هاتفك داخل التطبيق ويمكن تنزيلها في أي وقت. حد الأمان 100 MB للملف الواحد، والحد الحقيقي مساحة جهازك — لا يُرفع شيء إلى خادم.",
              "Les fichiers sont conservés sur votre téléphone, dans l'app, téléchargeables à tout moment. Limite de sécurité : 100 MB par fichier ; la vraie limite est l'espace de votre appareil — rien n'est envoyé à un serveur.",
              "Files are stored on your phone inside the app and can be downloaded any time. Safety ceiling 100 MB per file; the real limit is your device space — nothing is uploaded to a server.",
            ))}
          </p>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-[0.98]">
            <Upload size={19} aria-hidden />
            {uploading ? t("جارٍ الرفع…") : t("رفع ملف إلى المكتبة")}
            <span className="num rounded-full bg-black/15 px-2 py-0.5 text-xs font-bold">
              {t3(L("حتى 100 MB — حسب مساحة جهازك", "Jusqu'à 100 MB — selon votre appareil", "Up to 100 MB — device space permitting"))}
            </span>
            <input
              type="file"
              aria-label={t("رفع ملف إلى المكتبة")}
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setUploading(true);
                setUploadError("");
                uploadFile.mutate(file);
              }}
            />
          </label>
          <StorageQuotaLine className="mt-2 text-xs font-semibold leading-relaxed text-[var(--dim)]" />
          <ErrorText>{uploadError}</ErrorText>
        </Card>

        <SearchBox value={query} onChange={setQuery} label={t("ابحث في المكتبة")} />

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          <button
            type="button"
            onClick={() => setFolder("all")}
            aria-pressed={folder === "all"}
            className={`rounded-2xl p-3 text-center ring-1 transition active:scale-95 ${
              folder === "all" ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]" : "bg-[var(--surface)] ring-[var(--border)]"
            }`}
          >
            <span className="mx-auto block h-11 w-11 overflow-hidden rounded-xl"><SurveyGlyph kind="library" /></span>
            <span className="mt-1 block text-sm font-bold">{t("الكل")}</span>
            <span className="block text-xs opacity-75">{active.length}</span>
          </button>
          {folders.map((f) => {
            const count = active.filter((l) => l.folder === f).length;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFolder(f)}
                aria-pressed={folder === f}
                className={`rounded-2xl p-3 text-center ring-1 transition active:scale-95 ${
                  folder === f ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]" : "bg-[var(--surface)] ring-[var(--border)]"
                }`}
              >
                <span className="mx-auto block h-11 w-11 overflow-hidden rounded-xl"><SurveyGlyph kind="library" /></span>
                <span className="mt-1 block text-sm font-bold">{t(FOLDER_LABELS[f])}</span>
                <span className="block text-xs opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        {visible.length === 0 ? (
          <EmptyState
            title={q ? t("لا نتائج مطابقة") : t("هذا المجلد فارغ")}
            body={q ? t("جرّب كلمة أخرى في البحث.") : t("ارفع ملفاً حقيقياً (DXF، PDF، صورة…) أو أضف سجلاً برابط خارجي.")}
            actionLabel={q ? undefined : t("إضافة ملف")}
            onAction={q ? undefined : () => setForm("new")}
          />
        ) : (
          <div className="space-y-3">
            {visible.map((l) => (
              <article key={l.id} className="rounded-[var(--radius)] bg-[var(--surface)] p-4 shadow-sm ring-1 ring-[var(--border)]">
                <div className="flex items-start gap-3">
                  {l.hasFile && l.mimeType?.startsWith("image/") && l.url ? (
                    <img src={l.url} alt={l.name} className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-[var(--border)]" loading="lazy" />
                  ) : (
                    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                      <SurveyGlyph kind="files" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="flex flex-wrap items-center gap-2 font-bold leading-snug">
                      {l.name}
                      {l.isExample && <ExampleBadge />}
                    </h3>
                    <p className="text-sm text-[var(--dim)]">
                      {t(FOLDER_LABELS[l.folder])} • {t(l.kind)}
                      {l.sizeBytes ? <> • <span className="num">{formatBytes(l.sizeBytes)}</span></> : l.sizeLabel ? ` • ${l.sizeLabel}` : ""} • {formatDate(lang, l.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {l.hasFile && l.url && /\.(pdf|kml|kmz)$/i.test(l.name) && (
                    <button
                      type="button"
                      onClick={() => go({ kind: "planfiles", libraryId: l.id })}
                      aria-label={t3(L(`فتح ${l.name} في قارئ PDF وKML`, `Ouvrir ${l.name} dans le lecteur`, `Open ${l.name} in the PDF/KML reader`))}
                      className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--navy-2)] px-4 font-bold text-[var(--on-navy)] active:scale-95"
                    >
                      <FileText size={17} aria-hidden />
                      {t3(L("فتح في القارئ", "Ouvrir dans le lecteur", "Open in reader"))}
                    </button>
                  )}
                  {l.hasFile && l.url && (
                    <a
                      href={l.url}
                      download={l.name}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t(`تنزيل ملف ${l.name}`)}
                      className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
                    >
                      <Download size={17} aria-hidden /> {t("تنزيل الملف")}
                    </a>
                  )}
                  {l.link && (
                    <a
                      href={l.link}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-11 items-center rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95"
                    >
                      {t("فتح الملف")}
                    </a>
                  )}
                  <GhostButton onClick={() => setForm(l)}>
                    <Pencil size={17} aria-hidden /> {t("تعديل")}
                  </GhostButton>
                  <button
                    type="button"
                    onClick={() => trash.mutate(l.id)}
                    aria-label={t(`نقل ${l.name} إلى المحذوفة`)}
                    className="flex items-center gap-1 rounded-full px-4 py-2.5 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95"
                  >
                    <Trash2 size={17} aria-hidden /> {t("حذف")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        <section>
          <button
            type="button"
            onClick={() => setShowTrash(!showTrash)}
            aria-expanded={showTrash}
            className="flex w-full items-center justify-between rounded-[var(--radius)] bg-[var(--surface)] p-4 font-bold shadow-sm ring-1 ring-[var(--border)] active:scale-[0.99]"
          >
            <span className="flex items-center gap-2">
              <Trash2 size={20} aria-hidden className="text-[var(--danger)]" />
              {t("المحذوفة مؤخراً")}
            </span>
            <span className="text-sm text-[var(--dim)]">{deleted.length} {t("عنصر")} {showTrash ? "▲" : "▼"}</span>
          </button>
          {showTrash && (
            <div className="mt-3 space-y-3">
              {deleted.length === 0 ? (
                <p className="rounded-[var(--radius)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)] ring-1 ring-[var(--border)]">
                  {t("لا عناصر محذوفة. ما تحذفه من المكتبة يبقى هنا حتى تحذفه نهائياً أو تسترجعه.")}
                </p>
              ) : (
                deleted.map((l) => (
                  <article key={l.id} className="rounded-[var(--radius)] bg-[var(--surface)] p-4 opacity-80 shadow-sm ring-1 ring-[var(--border)]">
                    <h3 className="font-bold">{l.name}</h3>
                    <p className="text-sm text-[var(--dim)]">
                      {t(FOLDER_LABELS[l.folder])} • {t(l.kind)}
                      {l.deletedAt ? t(` • حُذف ${formatDateTime(lang, l.deletedAt)}`) : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <GhostButton onClick={() => restore.mutate(l.id)}>{t("استرجاع")}</GhostButton>
                      <DeleteButton small label={t(`حذف نهائي ${l.name}`)} onDelete={() => purge.mutate(l.id)} />
                    </div>
                  </article>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {form && (
        <LibraryForm
          item={form === "new" ? null : form}
          defaultFolder={folder === "all" ? "pdf" : folder}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}

// ---------------- Search ----------------
