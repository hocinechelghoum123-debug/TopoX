// Field panels: benchmarks/control points with photos + PDF sheet,
// site notes with photo + voice recording + reminder, and the in-app
// reminder banner. Binary photo/audio bytes live in IndexedDB (standalone);
// only metadata travels in state.

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  BellRing, CalendarClock, Camera, FileDown, ImagePlus, Mic, Pencil,
  Square, Trash2, X,
} from "lucide-react";
import { api } from "../api";

import { FIELDS } from "../shared/state";
import { useT } from "../i18n";
import {
  fmt, formatDate, mergePrefs, parseNum, todayStr,
  type Benchmark, type Project, type SiteNote, type State,
} from "../lib";
import {
  AddButton, Card, DeleteButton, ErrorText, Field, GhostButton, Modal,
  PrimaryButton, inputClass, numInputClass,
} from "../ui";
import { prepareUpload, type PreparedUpload } from "../shared/files";
import { useObjectUrl } from "../shared/useObjectUrl";
import { useInvalidate } from "../shared/state";
import { downloadReportsPdf, type PdfPrintProfile } from "../export/pdf";
import { L, tri, useTri, type Tri } from "./tri";

/** Smart Print profile from settings + prefs, shared by all PDF sheets. */
export function printProfile(state: State): PdfPrintProfile {
  const prefs = mergePrefs(state.settings.prefs);
  return {
    companyName: state.settings.companyName ?? "",
    logoUrl: state.settings.companyLogoUrl ?? null,
    paper: prefs.printPaper,
    orientation: prefs.printOrientation,
    monochrome: prefs.printMonochrome,
  };
}

const KIND_LABELS: Record<Benchmark["kind"], Tri> = {
  benchmark: L("بنش مارك", "Repère (benchmark)", "Benchmark"),
  control: L("نقطة تحكم", "Point de contrôle", "Control point"),
  station: L("محطة", "Station", "Station"),
  boundary: L("حدّ / بورن", "Borne limite", "Boundary mark"),
};
const STATUS_LABELS: Record<Benchmark["status"], Tri> = {
  good: L("سليم", "Bon état", "Good"),
  check: L("يحتاج تحققاً", "À vérifier", "Needs check"),
  damaged: L("متضرر", "Endommagé", "Damaged"),
  missing: L("مفقود", "Introuvable", "Missing"),
};

function PhotoPicker({
  label, existingUrl, file, onFile, onRemoveExisting, removed,
}: {
  label: string;
  existingUrl: string | null;
  file: File | null;
  onFile: (f: File | null) => void;
  onRemoveExisting: () => void;
  removed: boolean;
}) {
  const t3 = useTri();
  const fileUrl = useObjectUrl(file);
  const preview = fileUrl ?? (!removed ? existingUrl : null);
  return (
    <div>
      <p className="mb-1.5 text-sm font-bold">{label}</p>
      {preview && (
        <img src={preview} alt={label} className="mb-2 aspect-[4/3] w-full rounded-2xl object-cover ring-1 ring-[var(--border)]" />
      )}
      <div className="flex flex-wrap gap-2">
        <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95">
          <Camera size={18} aria-hidden />
          {preview
            ? t3(L("تغيير الصورة", "Changer la photo", "Change photo"))
            : t3(L("إضافة صورة", "Ajouter une photo", "Add photo"))}
          <input
            type="file" accept="image/*" className="sr-only"
            aria-label={label}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = "";
              if (picked) onFile(picked);
            }}
          />
        </label>
        {(file || (existingUrl && !removed)) && (
          <button type="button"
            aria-label={t3(L("إزالة الصورة", "Retirer la photo", "Remove photo"))}
            onClick={() => { onFile(null); onRemoveExisting(); }}
            className="flex min-h-11 items-center gap-1 rounded-full px-4 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
            <Trash2 size={16} aria-hidden />
            {t3(L("إزالة", "Retirer", "Remove"))}
          </button>
        )}
      </div>
    </div>
  );
}

async function prepareOrNull(file: File | null): Promise<PreparedUpload | null> {
  if (!file) return null;
  const prepared = await prepareUpload(file);
  return prepared;
}

// ---------------- Benchmarks ----------------

function BenchmarkForm({
  state, project, benchmark, onClose,
}: {
  state: State;
  project: Project;
  benchmark: Benchmark | null;
  onClose: () => void;
}) {
  const t3 = useTri();
  const { lang } = useT();
  const invalidate = useInvalidate();
  const [name, setName] = useState(benchmark?.name ?? "");
  const [kind, setKind] = useState<Benchmark["kind"]>(benchmark?.kind ?? "benchmark");
  const [status, setStatus] = useState<Benchmark["status"]>(benchmark?.status ?? "good");
  const [e, setE] = useState(benchmark ? String(benchmark.e) : "");
  const [n, setN] = useState(benchmark ? String(benchmark.n) : "");
  const [z, setZ] = useState(benchmark?.z !== null && benchmark ? String(benchmark.z) : "");
  const [description, setDescription] = useState(benchmark?.description ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => api.saveBenchmark({
      id: benchmark?.id ?? null,
      projectId: project.id,
      name: name.trim(), kind, status,
      e: parseNum(e), n: parseNum(n),
      z: z.trim() ? parseNum(z) : null,
      description: description.trim(),
      photo: await prepareOrNull(photoFile),
      removePhoto,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: (err) => setError(
      err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
        ? err.message
        : t3(L("تعذّر حفظ نقطة الارتكاز، حاول مرة أخرى.", "Enregistrement impossible, réessayez.", "Could not save the benchmark, try again."))),
  });
  return (
    <Modal
      title={benchmark
        ? t3(L("تعديل نقطة ارتكاز", "Modifier le repère", "Edit benchmark"))
        : t3(L("نقطة ارتكاز جديدة", "Nouveau repère", "New benchmark"))}
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={(ev) => {
        ev.preventDefault();
        if (!name.trim()) {
          setError(t3(L("اسم نقطة الارتكاز مطلوب، مثل BM1.", "Le nom du repère est requis, ex. BM1.", "Benchmark name is required, e.g. BM1.")));
          return;
        }
        if (!Number.isFinite(parseNum(e)) || !Number.isFinite(parseNum(n))) {
          setError(t3(L("أدخل E و N بأرقام صحيحة.", "Entrez E et N en nombres valides.", "Enter valid E and N numbers.")));
          return;
        }
        if (z.trim() && !Number.isFinite(parseNum(z))) {
          setError(t3(L("Z يجب أن يكون رقماً أو فارغاً.", "Z doit être un nombre ou vide.", "Z must be a number or empty.")));
          return;
        }
        setError("");
        save.mutate();
      }}>
        <Field label={t3(L("الاسم *", "Nom *", "Name *"))}>
          <input aria-label={t3(L("اسم نقطة الارتكاز", "Nom du repère", "Benchmark name"))}
            {...FIELDS.saveBenchmark.name} value={name} onChange={(ev) => setName(ev.target.value)}
            placeholder="BM1" className={`${inputClass} num`} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t3(L("النوع", "Type", "Kind"))}>
            <select aria-label={t3(L("نوع نقطة الارتكاز", "Type de repère", "Benchmark kind"))}
              value={kind} onChange={(ev) => setKind(ev.target.value as Benchmark["kind"])}
              className={inputClass}>
              {(Object.keys(KIND_LABELS) as Benchmark["kind"][]).map((k) => (
                <option key={k} value={k}>{tri(lang, KIND_LABELS[k])}</option>
              ))}
            </select>
          </Field>
          <Field label={t3(L("الحالة", "État", "Status"))}>
            <select aria-label={t3(L("حالة نقطة الارتكاز", "État du repère", "Benchmark status"))}
              value={status} onChange={(ev) => setStatus(ev.target.value as Benchmark["status"])}
              className={inputClass}>
              {(Object.keys(STATUS_LABELS) as Benchmark["status"][]).map((k) => (
                <option key={k} value={k}>{tri(lang, STATUS_LABELS[k])}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="E (m)">
            <input inputMode="decimal" dir="ltr" aria-label="E" value={e}
              onChange={(ev) => setE(ev.target.value)} placeholder="477812.890" className={numInputClass} />
          </Field>
          <Field label="N (m)">
            <input inputMode="decimal" dir="ltr" aria-label="N" value={n}
              onChange={(ev) => setN(ev.target.value)} placeholder="4013258.847" className={numInputClass} />
          </Field>
          <Field label={t3(L("Z (m) اختياري", "Z (m) optionnel", "Z (m) optional"))}>
            <input inputMode="decimal" dir="ltr" aria-label="Z" value={z}
              onChange={(ev) => setZ(ev.target.value)} placeholder="912.350" className={numInputClass} />
          </Field>
        </div>
        <Field label={t3(L("الوصف والموقع", "Description et emplacement", "Description & location"))}>
          <textarea aria-label={t3(L("وصف نقطة الارتكاز", "Description du repère", "Benchmark description"))}
            {...FIELDS.saveBenchmark.description} value={description} rows={3}
            onChange={(ev) => setDescription(ev.target.value)}
            placeholder={t3(L(
              "مثال: مسمار حديدي في رصيف الجهة الشرقية، بجانب عمود الكهرباء",
              "Ex. clou en fer sur le trottoir est, près du poteau électrique",
              "E.g. iron nail in the east pavement, beside the power pole",
            ))}
            className={inputClass} />
        </Field>
        <PhotoPicker
          label={t3(L("صورة نقطة الارتكاز", "Photo du repère", "Benchmark photo"))}
          existingUrl={benchmark?.photoUrl ?? null}
          file={photoFile}
          onFile={(f) => { setPhotoFile(f); if (f) setRemovePhoto(false); }}
          removed={removePhoto}
          onRemoveExisting={() => setRemovePhoto(true)}
        />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending}>
          {t3(L("حفظ نقطة الارتكاز", "Enregistrer le repère", "Save benchmark"))}
        </PrimaryButton>
        <p className="hidden">{state.settings.coordDecimals}</p>
      </form>
    </Modal>
  );
}

export function BenchmarksPanel({ state, project }: { state: State; project: Project }) {
  const t3 = useTri();
  const { lang } = useT();
  const invalidate = useInvalidate();
  const [form, setForm] = useState<Benchmark | "new" | null>(null);
  const [pdfError, setPdfError] = useState("");
  const dec = state.settings.coordDecimals;
  const benchmarks = (state.benchmarks ?? []).filter((b) => b.projectId === project.id);
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteBenchmark({ id }),
    onSuccess: invalidate,
    onError: () => setPdfError(t3(L("تعذّر الحذف، حاول مرة أخرى.", "Suppression impossible, réessayez.", "Delete failed, try again."))),
  });

  const sheetPdf = async (only?: Benchmark) => {
    const list = only ? [only] : benchmarks;
    if (list.length === 0) return;
    setPdfError("");
    try {
      await downloadReportsPdf(
        `${project.name}-benchmarks.pdf`,
        list.map((b) => ({
          title: t3(L(
            `بطاقة نقطة ارتكاز — ${b.name}`,
            `Fiche de repère — ${b.name}`,
            `Benchmark sheet — ${b.name}`,
          )),
          subtitle: t3(L("نقاط الارتكاز والتحكم", "Repères et points de contrôle", "Benchmarks & control points")),
          meta: [
            [t3(L("المشروع", "Projet", "Project")), project.name],
            ...(project.client ? [[t3(L("الزبون", "Client", "Client")), project.client] as [string, string]] : []),
            [t3(L("النظام", "Système", "System")),
              project.crs ?? (project.utmZone ? `UTM ${project.utmZone}N` : "—")],
            [t3(L("التاريخ", "Date", "Date")), formatDate(lang, todayStr())],
          ],
          sections: [{
            heading: b.name,
            image: b.photoUrl
              ? { src: b.photoUrl, caption: t3(L(`صورة ${b.name} في الميدان`, `Photo terrain de ${b.name}`, `Field photo of ${b.name}`)) }
              : undefined,
            rows: [
              [t3(L("النوع", "Type", "Kind")), tri(lang, KIND_LABELS[b.kind])],
              [t3(L("الحالة", "État", "Status")), tri(lang, STATUS_LABELS[b.status])],
              ["E (m)", fmt(b.e, dec)],
              ["N (m)", fmt(b.n, dec)],
              ["Z (m)", b.z !== null ? fmt(b.z, dec) : "—"],
              ...(b.description
                ? [[t3(L("الوصف", "Description", "Description")), b.description] as [string, string]]
                : []),
            ],
          }],
          signatureLabel: t3(L("التوقيع", "Signature", "Signature")),
          footerText: state.settings.companyName?.trim() || "TOPOX",
          rtl: lang === "ar",
          print: printProfile(state),
        })),
      );
    } catch {
      setPdfError(t3(L("تعذّر توليد PDF، حاول مرة أخرى.", "Génération PDF impossible, réessayez.", "PDF generation failed, try again.")));
    }
  };

  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          {t3(L("نقاط الارتكاز والتحكم", "Repères et contrôle", "Benchmarks & control"))}
          {" "}<span className="num text-[var(--dim)]">· {benchmarks.length}</span>
        </h2>
        <span className="flex flex-wrap gap-2">
          {benchmarks.length > 0 && (
            <GhostButton onClick={() => void sheetPdf()}>
              <FileDown size={17} aria-hidden />
              {t3(L("بطاقات PDF", "Fiches PDF", "PDF sheets"))}
            </GhostButton>
          )}
          <AddButton
            label={t3(L("نقطة ارتكاز", "Repère", "Benchmark"))}
            onClick={() => setForm("new")}
          />
        </span>
      </div>
      <p data-hint className="mb-3 text-sm text-[var(--dim)]">
        {t3(L(
          "بنش مارك ونقاط تحكم ومحطات وبورنات هذا المشروع، بصورها وحالتها، مع بطاقة PDF لكل نقطة.",
          "Repères, points de contrôle, stations et bornes du projet, avec photos, état et fiche PDF.",
          "This project's benchmarks, control points, stations and boundary marks, with photos, status and a PDF sheet each.",
        ))}
      </p>
      <ErrorText>{pdfError}</ErrorText>
      {benchmarks.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          {t3(L(
            "لا نقاط ارتكاز بعد. أضف أول بنش مارك بإحداثياته وصورته.",
            "Aucun repère. Ajoutez le premier avec ses coordonnées et sa photo.",
            "No benchmarks yet. Add the first with its coordinates and photo.",
          ))}
        </p>
      ) : (
        <ul className="space-y-3">
          {benchmarks.map((b) => (
            <li key={b.id} className="flex gap-3 rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
              {b.photoUrl ? (
                <img src={b.photoUrl} alt={b.name} loading="lazy"
                  className="h-20 w-20 shrink-0 rounded-xl object-cover ring-1 ring-[var(--border)]" />
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--dim)] ring-1 ring-[var(--border)]">
                  <Camera size={26} aria-hidden />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-bold">
                  <span className="num">{b.name}</span>
                  <span className="rounded-full bg-[var(--accent)]/25 px-2 py-0.5 text-xs font-bold text-[var(--accent-ink)]">
                    {tri(lang, KIND_LABELS[b.kind])}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                    b.status === "good"
                      ? "bg-[var(--success)]/15 text-[var(--success)]"
                      : "bg-[var(--danger-bg)] text-[var(--danger)]"
                  }`}>
                    {tri(lang, STATUS_LABELS[b.status])}
                  </span>
                </p>
                <p className="num text-sm font-semibold">
                  E {fmt(b.e, dec)} · N {fmt(b.n, dec)}
                  {b.z !== null ? ` · Z ${fmt(b.z, dec)}` : ""}
                </p>
                {b.description && <p className="text-sm text-[var(--dim)]">{b.description}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <GhostButton onClick={() => setForm(b)}>
                    <Pencil size={16} aria-hidden />
                    {t3(L("تعديل", "Modifier", "Edit"))}
                  </GhostButton>
                  <GhostButton onClick={() => void sheetPdf(b)}>
                    <FileDown size={16} aria-hidden />
                    PDF
                  </GhostButton>
                  <DeleteButton small
                    label={t3(L(`حذف نقطة ارتكاز ${b.name}`, `Supprimer le repère ${b.name}`, `Delete benchmark ${b.name}`))}
                    onDelete={() => remove.mutate(b.id)} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <BenchmarkForm
          state={state}
          project={project}
          benchmark={form === "new" ? null : form}
          onClose={() => setForm(null)}
        />
      )}
    </Card>
  );
}

// ---------------- Site notes ----------------

function SiteNoteForm({
  state, note, defaultProjectId, onClose,
}: {
  state: State;
  note: SiteNote | null;
  defaultProjectId: number | null;
  onClose: () => void;
}) {
  const t3 = useTri();
  const invalidate = useInvalidate();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [projectId, setProjectId] = useState(
    note?.projectId != null ? String(note.projectId)
      : defaultProjectId != null ? String(defaultProjectId) : "",
  );
  const [reminderDate, setReminderDate] = useState(note?.reminderDate ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | null>(note?.audioDurationSecs ?? null);
  const [removeAudio, setRemoveAudio] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const startRecording = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(t3(L(
        "التسجيل الصوتي غير متاح في هذا المتصفح. ارفع ملفاً صوتياً بدلاً من ذلك.",
        "Enregistrement indisponible dans ce navigateur. Importez un fichier audio.",
        "Voice recording is unavailable in this browser. Upload an audio file instead.",
      )));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const secs = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
        const type = recorder.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunksRef.current, { type });
        setAudioFile(new File([blob], `voice-note.${ext}`, { type }));
        setAudioDuration(secs);
        setRemoveAudio(false);
        setRecording(false);
        if (timerRef.current) window.clearInterval(timerRef.current);
      };
      recorderRef.current = recorder;
      startedRef.current = Date.now();
      setRecordSecs(0);
      recorder.start();
      setRecording(true);
      timerRef.current = window.setInterval(
        () => setRecordSecs(Math.round((Date.now() - startedRef.current) / 1000)),
        500,
      );
    } catch {
      setError(t3(L(
        "تعذّر فتح الميكروفون. اسمح بالوصول إليه أو ارفع ملفاً صوتياً.",
        "Micro inaccessible. Autorisez l'accès ou importez un fichier audio.",
        "Microphone unavailable. Allow access or upload an audio file.",
      )));
    }
  };

  const save = useMutation({
    mutationFn: async () => api.saveSiteNote({
      id: note?.id ?? null,
      projectId: projectId ? Number(projectId) : null,
      title: title.trim(), body, reminderDate,
      photo: await prepareOrNull(photoFile),
      removePhoto,
      audio: await prepareOrNull(audioFile),
      removeAudio,
      audioDurationSecs: audioDuration,
    }),
    onSuccess: () => { invalidate(); onClose(); },
    onError: (err) => setError(
      err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
        ? err.message
        : t3(L("تعذّر حفظ ملاحظة الموقع، حاول مرة أخرى.", "Enregistrement impossible, réessayez.", "Could not save the site note, try again."))),
  });

  const audioFileUrl = useObjectUrl(audioFile);
  const audioPreview = audioFileUrl
    ?? (!removeAudio ? note?.audioUrl ?? null : null);

  return (
    <Modal
      title={note
        ? t3(L("تعديل ملاحظة موقع", "Modifier la note de chantier", "Edit site note"))
        : t3(L("ملاحظة موقع جديدة", "Nouvelle note de chantier", "New site note"))}
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={(ev) => {
        ev.preventDefault();
        if (recording) {
          setError(t3(L("أوقف التسجيل أولاً ثم احفظ.", "Arrêtez l'enregistrement puis enregistrez.", "Stop the recording first, then save.")));
          return;
        }
        if (!title.trim()) {
          setError(t3(L("عنوان ملاحظة الموقع مطلوب.", "Le titre de la note est requis.", "Site note title is required.")));
          return;
        }
        setError("");
        save.mutate();
      }}>
        <Field label={t3(L("العنوان *", "Titre *", "Title *"))}>
          <input aria-label={t3(L("عنوان ملاحظة الموقع", "Titre de la note", "Site note title"))}
            {...FIELDS.saveSiteNote.title} value={title} onChange={(ev) => setTitle(ev.target.value)}
            placeholder={t3(L("مثال: بورنة الجهة الشمالية مائلة", "Ex. borne nord inclinée", "E.g. north boundary mark leaning"))}
            className={inputClass} />
        </Field>
        <Field label={t3(L("النص", "Texte", "Text"))}>
          <textarea {...FIELDS.saveSiteNote.body} aria-label={t3(L("نص ملاحظة الموقع", "Texte de la note", "Site note text"))}
            value={body} rows={4} onChange={(ev) => setBody(ev.target.value)}
            className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t3(L("المشروع المرتبط", "Projet lié", "Linked project"))}>
            <select aria-label={t3(L("مشروع ملاحظة الموقع", "Projet de la note", "Site note project"))}
              value={projectId} onChange={(ev) => setProjectId(ev.target.value)}
              className={inputClass}>
              <option value="">{t3(L("بدون مشروع", "Sans projet", "No project"))}</option>
              {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={t3(L("تاريخ التذكير", "Date de rappel", "Reminder date"))}>
            <input type="date" aria-label={t3(L("تاريخ تذكير ملاحظة الموقع", "Date de rappel", "Site note reminder date"))}
              value={reminderDate} onChange={(ev) => setReminderDate(ev.target.value)}
              className={`${inputClass} num`} />
          </Field>
        </div>
        <PhotoPicker
          label={t3(L("صورة الموقع", "Photo du chantier", "Site photo"))}
          existingUrl={note?.photoUrl ?? null}
          file={photoFile}
          onFile={(f) => { setPhotoFile(f); if (f) setRemovePhoto(false); }}
          removed={removePhoto}
          onRemoveExisting={() => setRemovePhoto(true)}
        />
        <div>
          <p className="mb-1.5 text-sm font-bold">
            {t3(L("ملاحظة صوتية", "Note vocale", "Voice note"))}
          </p>
          {audioPreview && (
            <audio controls src={audioPreview} className="mb-2 w-full"
              aria-label={t3(L("تشغيل الملاحظة الصوتية", "Lire la note vocale", "Play voice note"))} />
          )}
          <div className="flex flex-wrap gap-2">
            {recording ? (
              <button type="button"
                aria-label={t3(L("إيقاف التسجيل الصوتي", "Arrêter l'enregistrement", "Stop voice recording"))}
                onClick={() => recorderRef.current?.stop()}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--danger)] px-4 font-bold text-white active:scale-95">
                <Square size={17} aria-hidden />
                {t3(L("إيقاف", "Arrêter", "Stop"))}
                <span className="num">{recordSecs}s</span>
              </button>
            ) : (
              <button type="button"
                aria-label={t3(L("تسجيل ملاحظة صوتية", "Enregistrer une note vocale", "Record a voice note"))}
                onClick={() => void startRecording()}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--navy-2)] px-4 font-bold text-[var(--on-navy)] active:scale-95">
                <Mic size={18} aria-hidden />
                {audioPreview
                  ? t3(L("تسجيل جديد", "Nouvel enregistrement", "Record again"))
                  : t3(L("تسجيل صوتي", "Enregistrer", "Record voice"))}
              </button>
            )}
            <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-4 font-bold ring-1 ring-[var(--border)] active:scale-95">
              <ImagePlus size={17} aria-hidden />
              {t3(L("رفع صوت", "Importer un audio", "Upload audio"))}
              <input type="file" accept="audio/*" className="sr-only"
                aria-label={t3(L("رفع ملف صوتي", "Importer un fichier audio", "Upload audio file"))}
                onChange={(ev) => {
                  const picked = ev.target.files?.[0];
                  ev.target.value = "";
                  if (picked) {
                    setAudioFile(picked);
                    setAudioDuration(null);
                    setRemoveAudio(false);
                  }
                }} />
            </label>
            {audioPreview && !recording && (
              <button type="button"
                aria-label={t3(L("إزالة الملاحظة الصوتية", "Retirer la note vocale", "Remove voice note"))}
                onClick={() => { setAudioFile(null); setAudioDuration(null); setRemoveAudio(true); }}
                className="flex min-h-11 items-center gap-1 rounded-full px-4 font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                <Trash2 size={16} aria-hidden />
                {t3(L("إزالة الصوت", "Retirer l'audio", "Remove audio"))}
              </button>
            )}
          </div>
          <p data-hint className="mt-1.5 text-xs text-[var(--dim)]">
            {t3(L(
              "التسجيل يعمل بإذن الميكروفون داخل التطبيق؛ التذكير يظهر داخل التطبيق فقط.",
              "L'enregistrement demande l'autorisation micro; le rappel s'affiche dans l'app uniquement.",
              "Recording needs microphone permission in the app; reminders show in-app only.",
            ))}
          </p>
        </div>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton type="submit" disabled={save.isPending || recording}>
          {t3(L("حفظ ملاحظة الموقع", "Enregistrer la note", "Save site note"))}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

export function SiteNotesPanel({
  state, projectId,
}: {
  state: State;
  /** When set, only this project's site notes; otherwise all. */
  projectId?: number;
}) {
  const t3 = useTri();
  const { lang } = useT();
  const invalidate = useInvalidate();
  const [form, setForm] = useState<SiteNote | "new" | null>(null);
  const [error, setError] = useState("");
  const today = todayStr();
  const notes = (state.siteNotes ?? [])
    .filter((n) => projectId === undefined || n.projectId === projectId);
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteSiteNote({ id }),
    onSuccess: invalidate,
    onError: () => setError(t3(L("تعذّر الحذف، حاول مرة أخرى.", "Suppression impossible, réessayez.", "Delete failed, try again."))),
  });
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          {t3(L("ملاحظات الموقع", "Notes de chantier", "Site notes"))}
          {" "}<span className="num text-[var(--dim)]">· {notes.length}</span>
        </h2>
        <AddButton
          label={t3(L("ملاحظة موقع", "Note de chantier", "Site note"))}
          onClick={() => setForm("new")}
        />
      </div>
      <p data-hint className="mb-3 text-sm text-[var(--dim)]">
        {t3(L(
          "صورة وصوت وتاريخ تذكير لكل ملاحظة ميدانية؛ التذكير يظهر في شريط داخل التطبيق عند حلوله.",
          "Photo, voix et rappel pour chaque note terrain; le rappel s'affiche dans l'app à échéance.",
          "Photo, voice and a reminder date per field note; the reminder appears as an in-app banner when due.",
        ))}
      </p>
      <ErrorText>{error}</ErrorText>
      {notes.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          {t3(L(
            "لا ملاحظات موقع بعد. سجّل أول ملاحظة بصورة أو صوت.",
            "Aucune note de chantier. Ajoutez la première avec photo ou voix.",
            "No site notes yet. Add the first with a photo or voice.",
          ))}
        </p>
      ) : (
        <ul className="space-y-3">
          {notes.map((note) => {
            const projectName = note.projectId
              ? state.projects.find((p) => p.id === note.projectId)?.name
              : null;
            const due = note.reminderDate && note.reminderDate <= today;
            return (
              <li key={note.id} className="rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
                <div className="flex gap-3">
                  {note.photoUrl && (
                    <img src={note.photoUrl} alt={note.title} loading="lazy"
                      className="h-20 w-20 shrink-0 rounded-xl object-cover ring-1 ring-[var(--border)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug">{note.title}</p>
                    <p className="flex flex-wrap gap-x-3 text-sm text-[var(--dim)]">
                      {projectName && <span>{projectName}</span>}
                      <span>{formatDate(lang, note.createdAt)}</span>
                      {note.reminderDate && (
                        <span className={`flex items-center gap-1 font-semibold ${due ? "text-[var(--danger)]" : ""}`}>
                          <CalendarClock size={15} aria-hidden />
                          {formatDate(lang, note.reminderDate)}
                          {due ? ` · ${t3(L("حان موعده", "Échéance atteinte", "Due"))}` : ""}
                        </span>
                      )}
                    </p>
                    {note.body && <p className="mt-1 whitespace-pre-wrap text-sm">{note.body}</p>}
                  </div>
                </div>
                {note.audioUrl && (
                  <audio controls src={note.audioUrl} className="mt-2 w-full"
                    aria-label={t3(L(`صوت ملاحظة ${note.title}`, `Audio de ${note.title}`, `Audio for ${note.title}`))} />
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <GhostButton onClick={() => setForm(note)}>
                    <Pencil size={16} aria-hidden />
                    {t3(L("تعديل", "Modifier", "Edit"))}
                  </GhostButton>
                  <DeleteButton small
                    label={t3(L(`حذف ملاحظة موقع ${note.title}`, `Supprimer la note ${note.title}`, `Delete site note ${note.title}`))}
                    onDelete={() => remove.mutate(note.id)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {form && (
        <SiteNoteForm
          state={state}
          note={form === "new" ? null : form}
          defaultProjectId={projectId ?? null}
          onClose={() => setForm(null)}
        />
      )}
    </Card>
  );
}

// ---------------- Reminder banner ----------------

const DISMISS_KEY = "topox-reminder-dismissed";

export function ReminderBanner({
  state, onOpen,
}: {
  state: State;
  onOpen: () => void;
}) {
  const t3 = useTri();
  const today = todayStr();
  const soon = new Date(`${today}T00:00:00`);
  soon.setDate(soon.getDate() + 2);
  const soonStr = soon.toISOString().slice(0, 10);
  const due = (state.siteNotes ?? []).filter(
    (n) => n.reminderDate && n.reminderDate <= soonStr,
  );
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY) === today;
    } catch {
      return false;
    }
  });
  if (due.length === 0 || dismissed) return null;
  const overdue = due.filter((n) => n.reminderDate < today).length;
  return (
    <div
      role="alert"
      className="mb-4 flex items-center gap-3 rounded-[var(--radius)] bg-[var(--accent)] p-3.5 text-[var(--on-accent)] shadow-sm"
    >
      <BellRing size={24} aria-hidden className="shrink-0" />
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-start"
        aria-label={t3(L("فتح ملاحظات الموقع المستحقة", "Ouvrir les notes échues", "Open due site notes"))}>
        <span className="block font-bold leading-snug">
          {t3(L(
            `${due.length} تذكير موقع مستحق${overdue ? ` (${overdue} متأخر)` : ""}`,
            `${due.length} rappel(s) de chantier${overdue ? ` (${overdue} en retard)` : ""}`,
            `${due.length} site reminder(s) due${overdue ? ` (${overdue} overdue)` : ""}`,
          ))}
        </span>
        <span className="block truncate text-sm">
          {due.slice(0, 3).map((n) => n.title).join(" · ")}
        </span>
      </button>
      <button type="button"
        aria-label={t3(L("إخفاء التذكير اليوم", "Masquer le rappel aujourd'hui", "Dismiss reminder for today"))}
        onClick={() => {
          try { window.localStorage.setItem(DISMISS_KEY, today); } catch { /* ignore */ }
          setDismissed(true);
        }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--on-accent)]/40 active:scale-95">
        <X size={19} aria-hidden />
      </button>
    </div>
  );
}
