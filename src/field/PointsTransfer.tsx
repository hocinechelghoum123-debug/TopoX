// Points transfer for a project: import TXT/CSV (space/comma/semicolon,
// P E N Z variants), KML/KMZ, and a point table read from a photo.
// OCR runs on-device with Tesseract.js loaded lazily from CDN only when
// asked; its output always lands in an editable review grid first, and
// the manual grid works even when OCR is unavailable.

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Camera, FileUp, Plus, ScanText, Trash2 } from "lucide-react";
import { api } from "../api";
import { fmt, parseNum, type Project, type State } from "../lib";
import {
  Card, ErrorText, Field, GhostButton, PrimaryButton, inputClass,
  numInputClass,
} from "../ui";
import { useInvalidate } from "../shared/state";
import { useObjectUrl } from "../shared/useObjectUrl";
import {
  extractKmzKml, parseKmlFeatures, parseOcrPointText, parsePointText,
  pointsFromKmlFeatures,
  type ImportedPoint, type PointOrder,
} from "./fieldTools";
import { L, useTri } from "./tri";

interface ReviewRow { name: string; e: string; n: string; z: string; code: string }
const blankRow = (i: number): ReviewRow => ({ name: `P${i + 1}`, e: "", n: "", z: "", code: "" });

declare global {
  interface Window {
    Tesseract?: {
      recognize: (
        image: File | string, lang: string,
        opts?: { logger?: (m: { status: string; progress: number }) => void },
      ) => Promise<{ data: { text: string } }>;
    };
  }
}

let tesseractPromise: Promise<boolean> | null = null;
function loadTesseract(): Promise<boolean> {
  if (window.Tesseract) return Promise.resolve(true);
  tesseractPromise ??= new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    // Exact pinned release + SRI: upstream changes cannot silently
    // swap the OCR code that runs in the browser.
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
    script.integrity = "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F";
    script.crossOrigin = "anonymous";
    script.async = true;
    const timer = window.setTimeout(() => resolve(false), 30000);
    script.onload = () => { window.clearTimeout(timer); resolve(Boolean(window.Tesseract)); };
    script.onerror = () => { window.clearTimeout(timer); resolve(false); };
    document.head.appendChild(script);
  });
  return tesseractPromise;
}

export function PointsImportPanel({ state, project }: { state: State; project: Project }) {
  const t3 = useTri();
  const invalidate = useInvalidate();
  const dec = state.settings.coordDecimals;
  const [order, setOrder] = useState<PointOrder>("auto");
  const [pasteText, setPasteText] = useState("");
  const [filePoints, setFilePoints] = useState<ImportedPoint[]>([]);
  const [fileLabel, setFileLabel] = useState("");
  const [fileSource, setFileSource] = useState("txt");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  // OCR / manual review grid
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const photoUrl = useObjectUrl(photoFile);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState("");
  const [rows, setRows] = useState<ReviewRow[]>(() => [0, 1, 2, 3].map(blankRow));

  const pastePoints = useMemo(
    () => (pasteText.trim() ? parsePointText(pasteText, order) : []),
    [pasteText, order],
  );
  const previewPoints = filePoints.length > 0 ? filePoints : pastePoints;
  const previewSource = filePoints.length > 0 ? fileSource : "txt";

  const importPoints = useMutation({
    mutationFn: (args: { points: ImportedPoint[]; source: string }) =>
      api.importPoints({
        projectId: project.id,
        newProjectName: null,
        source: args.source,
        points: args.points.slice(0, 5000).map((p) => ({
          name: p.name, e: p.e, n: p.n, z: p.z, code: p.code,
          description: p.description ?? null,
          layer: args.source === "kml" ? "KML" : null,
        })),
      }),
    onSuccess: (res) => {
      invalidate();
      setStatus(t3(L(
        `استُوردت ${res.count} نقطة إلى ${project.name}.`,
        `${res.count} points importés dans ${project.name}.`,
        `Imported ${res.count} points into ${project.name}.`,
      )));
      setFilePoints([]);
      setFileLabel("");
      setPasteText("");
    },
    onError: () => setError(t3(L(
      "تعذّر استيراد النقاط، حاول مرة أخرى.",
      "Échec de l'import, réessayez.",
      "Import failed, try again.",
    ))),
  });

  const openPointFile = async (file: File) => {
    setError("");
    setStatus("");
    try {
      if (/\.kmz$/i.test(file.name)) {
        const text = await extractKmzKml(new Uint8Array(await file.arrayBuffer()));
        const { features } = parseKmlFeatures(text, project.utmZone ?? undefined);
        setFilePoints(pointsFromKmlFeatures(features, true));
        setFileSource("kml");
      } else if (/\.kml$/i.test(file.name)) {
        const { features } = parseKmlFeatures(await file.text(), project.utmZone ?? undefined);
        setFilePoints(pointsFromKmlFeatures(features, true));
        setFileSource("kml");
      } else {
        setFilePoints(parsePointText(await file.text(), order));
        setFileSource(/\.csv$/i.test(file.name) ? "csv" : "txt");
      }
      setFileLabel(file.name);
    } catch {
      setFilePoints([]);
      setFileLabel("");
      setError(t3(L(
        "تعذّرت قراءة ملف النقاط. اختر TXT أو CSV أو KML أو KMZ صالحاً.",
        "Lecture impossible. Choisissez un TXT, CSV, KML ou KMZ valide.",
        "Could not read the points file. Choose a valid TXT, CSV, KML or KMZ.",
      )));
    }
  };

  const runOcr = async () => {
    if (!photoFile) return;
    setOcrBusy(true);
    setError("");
    setOcrStatus(t3(L(
      "جارٍ تحميل محرك OCR على الجهاز…",
      "Chargement du moteur OCR sur l'appareil…",
      "Loading the on-device OCR engine…",
    )));
    try {
      const loaded = await loadTesseract();
      if (!loaded || !window.Tesseract) throw new Error("ocr-unavailable");
      const result = await Promise.race([
        window.Tesseract.recognize(photoFile, "eng", {
          logger: (m) => {
            if (m.status === "recognizing text") {
              setOcrStatus(t3(L(
                `جارٍ قراءة الجدول… ${Math.round(m.progress * 100)}٪`,
                `Lecture du tableau… ${Math.round(m.progress * 100)} %`,
                `Reading the table… ${Math.round(m.progress * 100)}%`,
              )));
            }
          },
        }),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error("ocr-timeout")), 120000)),
      ]);
      const parsed = parseOcrPointText(result.data.text);
      if (parsed.length === 0) {
        setOcrStatus("");
        setError(t3(L(
          "لم أتعرف على نقاط في الصورة. صوّر الجدول أقرب وأوضح، أو أدخل النقاط يدوياً في الجدول أسفله.",
          "Aucun point reconnu. Photographiez de plus près, ou saisissez manuellement ci-dessous.",
          "No points recognised. Photograph closer and sharper, or type them in the grid below.",
        )));
        return;
      }
      setRows(parsed.map((p) => ({
        name: p.name, e: String(p.e), n: String(p.n),
        z: p.z !== null ? String(p.z) : "", code: p.code ?? "",
      })));
      setOcrStatus(t3(L(
        `قُرئت ${parsed.length} نقطة — راجعها وصحّحها قبل الاستيراد.`,
        `${parsed.length} points lus — vérifiez et corrigez avant l'import.`,
        `Read ${parsed.length} points — review and fix before importing.`,
      )));
    } catch {
      setOcrStatus("");
      setError(t3(L(
        "OCR غير متاح الآن (اتصال أو متصفح). الجدول اليدوي أسفله يعمل دائماً: اكتب النقاط من الصورة ثم استوردها.",
        "OCR indisponible (connexion ou navigateur). La grille manuelle ci-dessous fonctionne toujours.",
        "OCR is unavailable right now (connection or browser). The manual grid below always works: type the points from the photo, then import.",
      )));
    } finally {
      setOcrBusy(false);
    }
  };

  const reviewPoints: ImportedPoint[] = rows
    .filter((r) => r.name.trim() && Number.isFinite(parseNum(r.e)) && Number.isFinite(parseNum(r.n)))
    .map((r) => ({
      name: r.name.trim(), e: parseNum(r.e), n: parseNum(r.n),
      z: r.z.trim() && Number.isFinite(parseNum(r.z)) ? parseNum(r.z) : null,
      code: r.code.trim() || null,
    }));

  const orderOptions: { value: PointOrder; label: string }[] = [
    { value: "auto", label: t3(L("تلقائي (من العنوان أو الحجم)", "Auto (en-tête ou magnitude)", "Auto (header or magnitude)")) },
    { value: "PENZ", label: "P E N Z" },
    { value: "PNEZ", label: "P N E Z" },
    { value: "ENZ", label: "E N Z" },
    { value: "NEZ", label: "N E Z" },
  ];

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">
          {t3(L("استيراد النقاط", "Importer des points", "Import points"))}
        </h2>
        <p data-hint className="text-sm text-[var(--dim)]">
          {t3(L(
            "TXT/CSV بمسافات أو فواصل (P E N Z ومتغيراتها)، أو KML/KMZ، أو جدول نقاط من صورة.",
            "TXT/CSV espaces ou virgules (P E N Z et variantes), KML/KMZ, ou tableau depuis une photo.",
            "TXT/CSV space or comma separated (P E N Z variants), KML/KMZ, or a point table from a photo.",
          ))}
        </p>
      </div>

      <Field label={t3(L("ترتيب الأعمدة", "Ordre des colonnes", "Column order"))}>
        <select aria-label={t3(L("ترتيب أعمدة النقاط", "Ordre des colonnes de points", "Point column order"))}
          value={order} onChange={(e) => setOrder(e.target.value as PointOrder)}
          className={inputClass}>
          {orderOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>

      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-[0.98]">
        <FileUp size={19} aria-hidden />
        {t3(L("اختر ملف نقاط TXT/CSV/KML/KMZ", "Choisir un fichier TXT/CSV/KML/KMZ", "Choose a TXT/CSV/KML/KMZ points file"))}
        <input type="file" accept=".txt,.csv,.kml,.kmz,text/plain,text/csv,*/*" className="sr-only"
          aria-label={t3(L("اختر ملف نقاط", "Choisir un fichier de points", "Choose a points file"))}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void openPointFile(file);
          }} />
      </label>
      {fileLabel && (
        <p role="status" className="text-sm font-semibold">
          {fileLabel} · {filePoints.length} {t3(L("نقطة", "points", "points"))}
        </p>
      )}

      <Field label={t3(L("أو الصق النقاط نصاً", "Ou collez les points en texte", "Or paste points as text"))}>
        <textarea aria-label={t3(L("الصق نقاط TXT", "Coller des points TXT", "Paste TXT points"))}
          value={pasteText} rows={4} dir="ltr"
          onChange={(e) => { setPasteText(e.target.value); setFilePoints([]); setFileLabel(""); }}
          placeholder={"P1 512340.125 4056789.440 912.350 BM\nP2,512385.600,4056789.440,913.100"}
          className={`${inputClass} num text-left`} />
      </Field>

      {previewPoints.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
          <p className="mb-1.5 font-bold">
            {t3(L(
              `معاينة: ${previewPoints.length} نقطة`,
              `Aperçu : ${previewPoints.length} points`,
              `Preview: ${previewPoints.length} points`,
            ))}
          </p>
          <ul className="num space-y-0.5 text-sm">
            {previewPoints.slice(0, 8).map((p, i) => (
              <li key={`${p.name}-${i}`} className="truncate">
                {p.name} · E {fmt(p.e, dec)} · N {fmt(p.n, dec)}
                {p.z !== null ? ` · Z ${fmt(p.z, dec)}` : ""}
                {p.code ? ` · ${p.code}` : ""}
              </li>
            ))}
          </ul>
          {previewPoints.length > 8 && (
            <p className="text-xs text-[var(--dim)]">
              +{previewPoints.length - 8} {t3(L("نقطة أخرى", "autres points", "more points"))}
            </p>
          )}
          <PrimaryButton
            disabled={importPoints.isPending}
            onClick={() => importPoints.mutate({ points: previewPoints, source: previewSource })}
          >
            {t3(L(
              `استيراد ${previewPoints.length} نقطة للمشروع`,
              `Importer ${previewPoints.length} points`,
              `Import ${previewPoints.length} points to project`,
            ))}
          </PrimaryButton>
        </div>
      )}
      {(pasteText.trim() && previewPoints.length === 0) && (
        <p className="text-sm font-semibold text-[var(--danger)]">
          {t3(L(
            "لم أتعرف على نقاط في هذا النص. تحقق من ترتيب الأعمدة والفواصل.",
            "Aucun point reconnu. Vérifiez l'ordre des colonnes et les séparateurs.",
            "No points recognised in this text. Check the column order and separators.",
          ))}
        </p>
      )}

      <div className="border-t border-[var(--border)] pt-4">
        <h3 className="flex items-center gap-2 font-bold">
          <ScanText size={20} aria-hidden className="text-[var(--accent-ink)]" />
          {t3(L("جدول نقاط من صورة (OCR)", "Tableau de points depuis une photo (OCR)", "Point table from a photo (OCR)"))}
        </h3>
        <p data-hint className="mb-3 text-sm text-[var(--dim)]">
          {t3(L(
            "صوّر جدول النقاط، وسيقرأه OCR على الجهاز ثم تراجعه في جدول قابل للتحرير قبل الاستيراد. إن تعذّر OCR، اكتب النقاط يدوياً في نفس الجدول.",
            "Photographiez le tableau; l'OCR le lit sur l'appareil, puis vous le corrigez avant l'import. Sinon, saisie manuelle dans la même grille.",
            "Photograph the table; on-device OCR reads it, then you review it in an editable grid before importing. If OCR fails, type into the same grid.",
          ))}
        </p>
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--navy-2)] px-4 font-bold text-[var(--on-navy)] active:scale-95">
            <Camera size={18} aria-hidden />
            {t3(L("صورة الجدول", "Photo du tableau", "Table photo"))}
            <input type="file" accept="image/*" className="sr-only"
              aria-label={t3(L("اختر صورة جدول النقاط", "Choisir la photo du tableau", "Choose the point-table photo"))}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) { setPhotoFile(file); setOcrStatus(""); }
              }} />
          </label>
          <GhostButton disabled={!photoFile || ocrBusy} onClick={() => void runOcr()}>
            <ScanText size={18} aria-hidden />
            {ocrBusy
              ? t3(L("جارٍ القراءة…", "Lecture…", "Reading…"))
              : t3(L("قراءة OCR", "Lire avec OCR", "Read with OCR"))}
          </GhostButton>
        </div>
        {photoFile && (
          <img src={photoUrl ?? undefined}
            alt={t3(L("صورة جدول النقاط", "Photo du tableau de points", "Point table photo"))}
            className="mt-3 aspect-[4/3] w-full rounded-2xl object-contain bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" />
        )}
        {ocrStatus && <p role="status" className="mt-2 text-sm font-semibold text-[var(--success)]">{ocrStatus}</p>}

        <div dir="ltr" className="mt-3 space-y-2">
          <div className="num grid grid-cols-[3.2rem_1fr_1fr_4.2rem_3.4rem_2.75rem] gap-1.5 text-xs font-bold text-[var(--dim)]">
            <span>P</span><span>E</span><span>N</span><span>Z</span><span>Code</span><span />
          </div>
          {rows.map((row, i) => (
            <div key={i} className="grid grid-cols-[3.2rem_1fr_1fr_4.2rem_3.4rem_2.75rem] gap-1.5">
              {(["name", "e", "n", "z", "code"] as const).map((field) => (
                <input
                  key={field}
                  dir="ltr"
                  inputMode={field === "name" || field === "code" ? "text" : "decimal"}
                  aria-label={`${t3(L("صف مراجعة", "Ligne de révision", "Review row"))} ${i + 1} ${field.toUpperCase()}`}
                  value={row[field]}
                  onChange={(e) => setRows((prev) =>
                    prev.map((r, j) => (j === i ? { ...r, [field]: e.target.value } : r)))}
                  className={`${numInputClass} min-w-0 px-2`}
                />
              ))}
              <button type="button"
                aria-label={t3(L(`حذف صف المراجعة ${i + 1}`, `Supprimer la ligne ${i + 1}`, `Delete review row ${i + 1}`))}
                onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <GhostButton onClick={() => setRows((prev) => [...prev, blankRow(prev.length)])}>
              <Plus size={17} aria-hidden />
              {t3(L("صف جديد", "Nouvelle ligne", "Add row"))}
            </GhostButton>
            <PrimaryButton
              disabled={reviewPoints.length === 0 || importPoints.isPending}
              onClick={() => importPoints.mutate({ points: reviewPoints, source: "ocr" })}
            >
              {t3(L(
                `استيراد ${reviewPoints.length} نقطة مراجعة`,
                `Importer ${reviewPoints.length} points vérifiés`,
                `Import ${reviewPoints.length} reviewed points`,
              ))}
            </PrimaryButton>
          </div>
        </div>
      </div>

      {status && <p role="status" className="text-sm font-semibold text-[var(--success)]">{status}</p>}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
