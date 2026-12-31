// PDF drawing + KML/KMZ reader. PDF pages render with PdfCanvas
// (PDF.js fetched from CDN on first open — bundling it made iPhone
// cold start hang; bytes fetched, never a nested document); zoom/pan
// and annotation pins are layered over the rendered page. KML/KMZ
// placemarks are projected to UTM and drawn north-up with a feature
// list and point import into a project. Pins persist per file in the
// library record when saved there, else on-device by file name.

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  FileText, Globe2, MapPin, Maximize2, Minus, Plus, Save, Trash2,
  Upload, X, ZoomIn, ZoomOut,
} from "lucide-react";
import { PdfCanvas } from "./PdfCanvas";
import { api } from "../api";
import { useT } from "../i18n";
import { fmt, type LibraryItem, type State } from "../lib";
import { Card, ErrorText, Field, GhostButton, PrimaryButton, ScreenHeader, inputClass } from "../ui";
import { formatBytes, guessLibraryFolder, prepareUpload } from "../shared/files";
import { buildReportsPdf } from "../export/pdf";
import {
  EMPTY_ANNOTATIONS, extractKmzKml, parseKmlFeatures, parsePlanAnnotations,
  pointsFromKmlFeatures, serializePlanAnnotations,
  type GeoFeature, type PlanAnnotations,
} from "./fieldTools";
import { L, useTri } from "./tri";

const ANNOTATIONS_KEY = "topox-plan-annotations-v1";

function loadLocalAnnotations(fileName: string): PlanAnnotations {
  try {
    const all = JSON.parse(window.localStorage.getItem(ANNOTATIONS_KEY) ?? "{}") as Record<string, PlanAnnotations>;
    return all[fileName] ?? { ...EMPTY_ANNOTATIONS };
  } catch {
    return { ...EMPTY_ANNOTATIONS };
  }
}
function saveLocalAnnotations(fileName: string, a: PlanAnnotations) {
  try {
    const all = JSON.parse(window.localStorage.getItem(ANNOTATIONS_KEY) ?? "{}") as Record<string, PlanAnnotations>;
    all[fileName] = a;
    window.localStorage.setItem(ANNOTATIONS_KEY, JSON.stringify(all));
  } catch { /* storage unavailable */ }
}

const EXAMPLE_KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>TOPOX example</name>
<Placemark><name>BM1</name><description>Example benchmark</description><Point><coordinates>2.75300000,36.26400000,912.35</coordinates></Point></Placemark>
<Placemark><name>P2</name><Point><coordinates>2.75350000,36.26420000,913.10</coordinates></Point></Placemark>
<Placemark><name>Parcel boundary</name><Polygon><outerBoundaryIs><LinearRing><coordinates>2.75280000,36.26380000,0 2.75360000,36.26380000,0 2.75360000,36.26440000,0 2.75280000,36.26440000,0 2.75280000,36.26380000,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><name>Access track</name><LineString><coordinates>2.75250000,36.26350000,0 2.75300000,36.26400000,0 2.75380000,36.26460000,0</coordinates></LineString></Placemark>
</Document></kml>`;

interface KmlView { cx: number; cy: number; w: number }

function fitKml(features: GeoFeature[]): KmlView {
  const pts = features.flatMap((f) => f.utm);
  if (pts.length === 0) return { cx: 0, cy: 0, w: 100 };
  const minE = Math.min(...pts.map((p) => p.e));
  const maxE = Math.max(...pts.map((p) => p.e));
  const minN = Math.min(...pts.map((p) => p.n));
  const maxN = Math.max(...pts.map((p) => p.n));
  const w = Math.max(maxE - minE, (maxN - minN) * (4 / 3), 10) * 1.25;
  return { cx: (minE + maxE) / 2, cy: (minN + maxN) / 2, w };
}

export function PlanFilesScreen({
  state, initialLibraryId, initialFile, onInitialFileConsumed, onBack, onOpenProject,
}: {
  state: State;
  initialLibraryId?: number;
  initialFile?: File | null;
  onInitialFileConsumed?: () => void;
  onBack: () => void;
  onOpenProject: (id: number) => void;
}) {
  const t3 = useTri();
  const { lang } = useT();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<"none" | "pdf" | "kml">("none");
  const [fileName, setFileName] = useState("");
  const [libraryId, setLibraryId] = useState<number | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [annotations, setAnnotations] = useState<PlanAnnotations>({ ...EMPTY_ANNOTATIONS });
  const annotationsReady = useRef(false);

  // PDF state
  const [pdfUrl, setPdfUrl] = useState("");
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotal, setPdfTotal] = useState(1);
  const [requestedPage, setRequestedPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pinMode, setPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState<{ x: number; y: number } | null>(null);
  const [pinText, setPinText] = useState("");
  const pdfScrollRef = useRef<HTMLDivElement>(null);
  const pdfContentRef = useRef<HTMLDivElement>(null);
  const [overlayBox, setOverlayBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const pdfDrag = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const pdfPointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

  // KML state
  const [kmlText, setKmlText] = useState("");
  const [features, setFeatures] = useState<GeoFeature[]>([]);
  const [zone, setZone] = useState(31);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [includeVertices, setIncludeVertices] = useState(true);
  const [projectId, setProjectId] = useState<number | "">(state.projects[0]?.id ?? "");
  const [kmlView, setKmlView] = useState<KmlView>({ cx: 0, cy: 0, w: 100 });
  const kmlDrag = useRef<{ x: number; y: number; view: KmlView } | null>(null);

  const libraryCandidates = state.library.filter((item) =>
    !item.deletedAt && item.hasFile && item.url
    && /\.(pdf|kml|kmz)$/i.test(item.name));

  const applyAnnotations = (name: string, item?: LibraryItem) => {
    annotationsReady.current = false;
    const fromLibrary = item?.notesJson ? parsePlanAnnotations(item.notesJson) : null;
    setAnnotations(fromLibrary && (fromLibrary.pdfPins.length || fromLibrary.notes.length || fromLibrary.measurements.length)
      ? fromLibrary
      : loadLocalAnnotations(name));
    window.setTimeout(() => { annotationsReady.current = true; }, 0);
  };

  // Persist pins per file: library record when saved there, plus the
  // on-device copy keyed by file name.
  useEffect(() => {
    if (!fileName || !annotationsReady.current) return;
    saveLocalAnnotations(fileName, annotations);
    if (libraryId) {
      void api.saveLibraryNotes({
        id: libraryId,
        notesJson: serializePlanAnnotations(annotations),
      }).catch(() => { /* local copy still holds the pins */ });
    }
  }, [annotations, fileName, libraryId]);

  const openKmlText = (text: string, name: string, item?: LibraryItem) => {
    const parsed = parseKmlFeatures(text);
    if (parsed.features.length === 0) {
      setError(t3(L(
        "لم أجد عناصر KML صالحة (نقاط/خطوط/مضلعات) في هذا الملف.",
        "Aucun élément KML valide (points/lignes/polygones) dans ce fichier.",
        "No valid KML features (points/lines/polygons) in this file.",
      )));
      return;
    }
    setError("");
    setKind("kml");
    setFileName(name);
    setLibraryId(item?.id ?? null);
    setKmlText(text);
    setFeatures(parsed.features);
    setZone(parsed.zone);
    setSelectedId(parsed.features[0]?.id ?? null);
    setKmlView(fitKml(parsed.features));
    applyAnnotations(name, item);
    setStatus(t3(L(
      `فُتح ${name}: ${parsed.features.length} عنصراً، UTM ${parsed.zone}N`,
      `${name} ouvert : ${parsed.features.length} éléments, UTM ${parsed.zone}N`,
      `Opened ${name}: ${parsed.features.length} features, UTM ${parsed.zone}N`,
    )));
  };

  const openPdf = (url: string, name: string, item?: LibraryItem) => {
    setError("");
    setKind("pdf");
    setFileName(name);
    setLibraryId(item?.id ?? null);
    setPdfUrl(url);
    setPdfPage(1);
    setPdfTotal(1);
    setRequestedPage(1);
    setZoom(1);
    setPinMode(false);
    setPendingPin(null);
    applyAnnotations(name, item);
    setStatus(t3(L(`فُتح ${name}`, `${name} ouvert`, `Opened ${name}`)));
  };

  const openLibraryItem = async (item: LibraryItem) => {
    if (!item.url) return;
    setLocalFile(null);
    setStatus(t3(L("جارٍ فتح الملف من المكتبة…", "Ouverture depuis la bibliothèque…", "Opening from the library…")));
    try {
      if (/\.pdf$/i.test(item.name) || item.mimeType === "application/pdf") {
        openPdf(item.url, item.name, item);
      } else if (/\.kmz$/i.test(item.name)) {
        const bytes = new Uint8Array(await (await fetch(item.url)).arrayBuffer());
        openKmlText(await extractKmzKml(bytes), item.name, item);
      } else {
        openKmlText(await (await fetch(item.url)).text(), item.name, item);
      }
    } catch {
      setError(t3(L(
        "تعذّر فتح هذا الملف من المكتبة. نزّله ثم اختره من الجهاز.",
        "Impossible d'ouvrir ce fichier depuis la bibliothèque. Téléchargez-le puis choisissez-le depuis l'appareil.",
        "Could not open this library file. Download it, then choose it from the device.",
      )));
    }
  };

  const initialFileOpenedRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: handed-over PDF opens once on mount
  useEffect(() => {
    if (initialFile && !initialFileOpenedRef.current) {
      initialFileOpenedRef.current = true;
      void openLocalFile(initialFile);
      onInitialFileConsumed?.();
    }
    // A PDF handed over from the DWG workspace opens once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  useEffect(() => {
    if (initialLibraryId) {
      const item = state.library.find((l) => l.id === initialLibraryId);
      if (item) void openLibraryItem(item);
    }
    // Only on first mount / explicit library target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLibraryId]);

  const openLocalFile = async (file: File) => {
    // Untrusted local file: bound what we read into memory.
    const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
    if (file.size > (isPdf ? 50 : 25) * 1024 * 1024) {
      setError(t3(L(
        "الملف كبير جداً للفتح على الهاتف.",
        "Fichier trop volumineux pour le téléphone.",
        "File too large to open on the phone.",
      )));
      return;
    }
    setLocalFile(file);
    setError("");
    setStatus(t3(L(`تم اختيار ${file.name} · ${formatBytes(file.size)}`, `${file.name} choisi · ${formatBytes(file.size)}`, `Chose ${file.name} · ${formatBytes(file.size)}`)));
    try {
      if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
        openPdf(URL.createObjectURL(file), file.name);
      } else if (/\.kmz$/i.test(file.name)) {
        openKmlText(await extractKmzKml(new Uint8Array(await file.arrayBuffer())), file.name);
      } else if (/\.kml$/i.test(file.name)) {
        openKmlText(await file.text(), file.name);
      } else {
        setError(t3(L(
          "اختر ملف PDF أو KML أو KMZ.",
          "Choisissez un fichier PDF, KML ou KMZ.",
          "Choose a PDF, KML or KMZ file.",
        )));
      }
    } catch {
      setError(t3(L(
        "تعذّرت قراءة الملف. تحقق أنه PDF/KML/KMZ صالح ثم حاول مرة أخرى.",
        "Lecture impossible. Vérifiez que le fichier PDF/KML/KMZ est valide puis réessayez.",
        "Could not read the file. Check it is a valid PDF/KML/KMZ and try again.",
      )));
    }
  };

  const openExamplePdf = async () => {
    try {
      const bytes = await buildReportsPdf([{
        title: t3(L("مثال مخطط PDF — قطعة أرض", "Exemple de plan PDF — parcelle", "Example PDF drawing — parcel")),
        subtitle: "TOPOX",
        meta: [
          [t3(L("الملف", "Fichier", "File")), "example-plan.pdf"],
          [t3(L("النظام", "Système", "System")), "UTM 31N · WGS84"],
        ],
        sections: [{
          heading: t3(L("نقاط الحدود", "Points limites", "Boundary points")),
          table: {
            headers: ["Point", "E (m)", "N (m)", "Z (m)"],
            rows: [
              ["P1", "477812.890", "4013258.847", "912.350"],
              ["P2", "477858.365", "4013258.847", "913.100"],
              ["P3", "477858.365", "4013294.307", "914.020"],
              ["P4", "477812.890", "4013294.307", "913.550"],
            ],
          },
          note: t3(L(
            "مثال تدريبي لاختبار قارئ PDF والدبابيس — ليس مخططاً حقيقياً.",
            "Exemple d'entraînement pour tester le lecteur PDF et les épingles — pas un vrai plan.",
            "Training example to test the PDF reader and pins — not a real drawing.",
          )),
        }],
        signatureLabel: t3(L("التوقيع", "Signature", "Signature")),
        footerText: "TOPOX",
        rtl: lang === "ar",
      }]);
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setLocalFile(new File([blob], "example-plan.pdf", { type: "application/pdf" }));
      openPdf(URL.createObjectURL(blob), "example-plan.pdf");
    } catch {
      setError(t3(L("تعذّر توليد مثال PDF.", "Impossible de générer l'exemple PDF.", "Could not generate the example PDF.")));
    }
  };

  const saveToLibrary = useMutation({
    mutationFn: async () => {
      if (!localFile) throw new Error("no-file");
      const prepared = await prepareUpload(localFile);
      const guessed = guessLibraryFolder(prepared.name, prepared.mimeType);
      return api.uploadLibraryFile({ folder: guessed.folder, kind: guessed.kind, ...prepared });
    },
    onSuccess: async (res) => {
      setLibraryId(res.id);
      await api.saveLibraryNotes({
        id: res.id,
        notesJson: serializePlanAnnotations(annotations),
      }).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setStatus(t3(L(
        "حُفظ الملف ودبابيسه في المكتبة.",
        "Fichier et épingles enregistrés dans la bibliothèque.",
        "File and its pins saved in the library.",
      )));
    },
    onError: (e) => setError(
      e instanceof Error && /[\u0600-\u06FF]/.test(e.message)
        ? e.message
        : t3(L(
          "تعذّر الحفظ في المكتبة على هاتفك. تحقق من مساحة الجهاز (حد الأمان 100 MB للملف).",
          "Enregistrement impossible sur votre téléphone. Vérifiez l'espace de l'appareil (limite de sécurité 100 MB par fichier).",
          "Could not save to the library on your phone. Check device space (100 MB per-file safety ceiling).",
        ))),
  });

  // Measure the rendered PDF canvas so pins sit exactly on the page.
  const measureOverlay = () => {
    const content = pdfContentRef.current;
    const canvas = content?.querySelector("canvas");
    if (!content || !canvas) return;
    const cRect = content.getBoundingClientRect();
    const pRect = canvas.getBoundingClientRect();
    setOverlayBox({
      left: pRect.left - cRect.left,
      top: pRect.top - cRect.top,
      width: pRect.width,
      height: pRect.height,
    });
  };
  useEffect(() => {
    if (kind !== "pdf") return;
    const timers = [80, 350, 900].map((ms) => window.setTimeout(measureOverlay, ms));
    const content = pdfContentRef.current;
    const observer = content ? new ResizeObserver(measureOverlay) : null;
    if (content && observer) observer.observe(content);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      observer?.disconnect();
    };
  }, [kind, pdfUrl, pdfPage, zoom]);

  const pagePins = annotations.pdfPins.filter((p) => p.page === pdfPage);
  const addPdfPin = () => {
    if (!pendingPin || !pinText.trim()) return;
    setAnnotations((a) => ({
      ...a,
      pdfPins: [...a.pdfPins, {
        id: `${Date.now()}-${a.pdfPins.length}`,
        page: pdfPage, x: pendingPin.x, y: pendingPin.y,
        text: pinText.trim(), at: new Date().toISOString(),
      }],
    }));
    setPendingPin(null);
    setPinText("");
  };

  const importKml = useMutation({
    mutationFn: () => api.importPoints({
      projectId: projectId === "" ? null : projectId,
      newProjectName: projectId === "" ? fileName.replace(/\.(kml|kmz)$/i, "") : null,
      source: "kml",
      points: pointsFromKmlFeatures(features, includeVertices)
        .slice(0, 5000)
        .map((p) => ({ name: p.name, e: p.e, n: p.n, z: p.z, code: p.code, layer: "KML" })),
    }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      setStatus(t3(L(
        `استُوردت ${res.count} نقطة إلى المشروع.`,
        `${res.count} points importés dans le projet.`,
        `Imported ${res.count} points into the project.`,
      )));
      onOpenProject(res.projectId);
    },
    onError: () => setError(t3(L(
      "تعذّر استيراد النقاط، حاول مرة أخرى.",
      "Échec de l'import des points, réessayez.",
      "Point import failed, try again.",
    ))),
  });

  const kmlPoints = useMemo(
    () => pointsFromKmlFeatures(features, includeVertices),
    [features, includeVertices],
  );
  const selected = features.find((f) => f.id === selectedId) ?? null;
  const dec = state.settings.coordDecimals;

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t3(L("قارئ PDF وKML/KMZ", "Lecteur PDF et KML/KMZ", "PDF & KML/KMZ reader"))}
        subtitle={t3(L(
          "مخططات PDF بدبابيس، وعناصر KML على مخطط شمالي",
          "Plans PDF avec épingles, éléments KML sur plan nord",
          "PDF drawings with pins, KML features on a north-up plan",
        ))}
        onBack={onBack}
      />
      <div className="space-y-4">
        <Card className="space-y-3">
          <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-[0.98]">
            <Upload size={19} aria-hidden />
            {t3(L("اختر PDF أو KML أو KMZ من الجهاز", "Choisir un PDF, KML ou KMZ", "Choose a PDF, KML or KMZ from the device"))}
            <input
              type="file"
              accept=".pdf,.kml,.kmz,application/pdf,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,*/*"
              aria-label={t3(L("اختر ملف PDF أو KML أو KMZ", "Choisir un fichier PDF, KML ou KMZ", "Choose a PDF, KML or KMZ file"))}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void openLocalFile(file);
              }}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <GhostButton onClick={() => void openExamplePdf()}>
              <FileText size={18} aria-hidden />
              {t3(L("مثال PDF", "Exemple PDF", "Example PDF"))}
            </GhostButton>
            <GhostButton onClick={() => {
              setLocalFile(new File([EXAMPLE_KML], "example.kml", {
                type: "application/vnd.google-earth.kml+xml",
              }));
              openKmlText(EXAMPLE_KML, "example.kml");
            }}>
              <Globe2 size={18} aria-hidden />
              {t3(L("مثال KML", "Exemple KML", "Example KML"))}
            </GhostButton>
          </div>
          {libraryCandidates.length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-bold">
                {t3(L("من المكتبة", "Depuis la bibliothèque", "From the library"))}
              </p>
              <div className="flex flex-wrap gap-2">
                {libraryCandidates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void openLibraryItem(item)}
                    aria-label={t3(L(`فتح ${item.name}`, `Ouvrir ${item.name}`, `Open ${item.name}`))}
                    className="flex min-h-11 max-w-full items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-3.5 font-semibold ring-1 ring-[var(--border)] active:scale-95"
                  >
                    <FileText size={16} aria-hidden className="shrink-0" />
                    <span className="truncate">{item.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {status && <p role="status" className="text-sm font-semibold text-[var(--success)]">{status}</p>}
          <ErrorText>{error}</ErrorText>
          {kind !== "none" && localFile && !libraryId && (
            <GhostButton disabled={saveToLibrary.isPending} onClick={() => saveToLibrary.mutate()}>
              <Save size={18} aria-hidden />
              {t3(L("حفظ الملف ودبابيسه في المكتبة", "Enregistrer fichier et épingles", "Save file and pins to library"))}
            </GhostButton>
          )}
          {libraryId && (
            <p className="text-sm font-semibold text-[var(--dim)]">
              {t3(L(
                "الدبابيس تُحفظ تلقائياً مع هذا الملف في المكتبة.",
                "Les épingles sont enregistrées automatiquement avec ce fichier.",
                "Pins save automatically with this library file.",
              ))}
            </p>
          )}
        </Card>

        {kind === "pdf" && pdfUrl && (
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate font-bold">{fileName}</h2>
              <span className="num rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-sm font-bold ring-1 ring-[var(--border)]">
                {pdfPage} / {pdfTotal}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-label={t3(L("تصغير PDF", "Réduire le PDF", "Zoom PDF out"))}
                onClick={() => setZoom((z) => Math.max(0.6, z / 1.25))}
                className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95">
                <ZoomOut size={19} aria-hidden />
              </button>
              <span className="num font-bold">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label={t3(L("تكبير PDF", "Agrandir le PDF", "Zoom PDF in"))}
                onClick={() => setZoom((z) => Math.min(4, z * 1.25))}
                className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95">
                <ZoomIn size={19} aria-hidden />
              </button>
              <button type="button" aria-label={t3(L("ملاءمة عرض PDF", "Ajuster le PDF", "Fit PDF width"))}
                onClick={() => { setZoom(1); pdfScrollRef.current?.scrollTo({ left: 0, top: 0 }); }}
                className="flex h-11 items-center gap-1 rounded-full px-3.5 font-bold ring-1 ring-[var(--border)] active:scale-95">
                <Maximize2 size={17} aria-hidden />
                {t3(L("ملاءمة", "Ajuster", "Fit"))}
              </button>
              <label className="flex items-center gap-1.5 text-sm font-bold">
                {t3(L("صفحة", "Page", "Page"))}
                <input
                  type="number" min={1} max={Math.max(1, pdfTotal)} dir="ltr"
                  aria-label={t3(L("رقم صفحة PDF", "Numéro de page PDF", "PDF page number"))}
                  value={requestedPage}
                  onChange={(e) => {
                    const page = Math.max(1, Math.round(Number(e.target.value) || 1));
                    setRequestedPage(page);
                    setPdfPage(page);
                  }}
                  className="num h-11 w-20 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-left"
                />
              </label>
              <button
                type="button" aria-pressed={pinMode}
                onClick={() => { setPinMode(!pinMode); setPendingPin(null); }}
                className={`flex h-11 items-center gap-1.5 rounded-full px-4 font-bold ring-1 active:scale-95 ${
                  pinMode
                    ? "bg-[var(--accent)] text-[var(--on-accent)] ring-[var(--accent)]"
                    : "ring-[var(--border)]"
                }`}
              >
                <MapPin size={18} aria-hidden />
                {t3(L("دبوس ملاحظة", "Épingle note", "Note pin"))}
              </button>
            </div>
            <p data-hint className="text-xs text-[var(--dim)]">
              {pinMode
                ? t3(L("انقر موضعاً على الصفحة ثم اكتب الملاحظة.", "Touchez un endroit de la page puis écrivez la note.", "Tap a spot on the page, then write the note."))
                : t3(L("اسحب للتحريك، قرّب إصبعين أو استعمل أزرار التكبير.", "Glissez pour déplacer, pincez ou utilisez les boutons zoom.", "Drag to pan, pinch or use the zoom buttons."))}
            </p>
            <div
              ref={pdfScrollRef}
              className="max-h-[72dvh] overflow-auto rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]"
              style={{ touchAction: pinMode ? "auto" : "none" }}
              onPointerDown={(e) => {
                if (pinMode || (e.target as Element).closest("button")) return;
                pdfPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                const el = pdfScrollRef.current;
                if (el) pdfDrag.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
                if (pdfPointers.current.size === 2) {
                  const pts = [...pdfPointers.current.values()];
                  pinchStart.current = {
                    dist: Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0)),
                    zoom,
                  };
                }
              }}
              onPointerMove={(e) => {
                if (!pdfPointers.current.has(e.pointerId)) return;
                pdfPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (pdfPointers.current.size === 2 && pinchStart.current) {
                  const pts = [...pdfPointers.current.values()];
                  const dist = Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
                  if (pinchStart.current.dist > 0) {
                    setZoom(Math.min(4, Math.max(0.6,
                      pinchStart.current.zoom * (dist / pinchStart.current.dist))));
                  }
                  return;
                }
                const drag = pdfDrag.current;
                const el = pdfScrollRef.current;
                if (drag && el) {
                  el.scrollLeft = drag.sl - (e.clientX - drag.x);
                  el.scrollTop = drag.st - (e.clientY - drag.y);
                }
              }}
              onPointerUp={(e) => {
                pdfPointers.current.delete(e.pointerId);
                if (pdfPointers.current.size === 0) {
                  pdfDrag.current = null;
                  pinchStart.current = null;
                }
              }}
              onPointerCancel={(e) => {
                pdfPointers.current.delete(e.pointerId);
                pdfDrag.current = null;
                pinchStart.current = null;
              }}
            >
              <div
                ref={pdfContentRef}
                className="relative"
                style={{ width: `${Math.round(zoom * 100)}%`, minWidth: "100%" }}
              >
                <PdfCanvas
                  key={pdfUrl}
                  src={pdfUrl}
                  page={requestedPage}
                  ariaLabel={t3(L(`مخطط PDF ${fileName}`, `Plan PDF ${fileName}`, `PDF drawing ${fileName}`))}
                  onPageInfo={(page, total) => {
                    setPdfPage(page);
                    setPdfTotal(total);
                    setRequestedPage(page);
                  }}
                  labels={{
                    loading: t3(L(
                      "جارٍ تحميل PDF… (أول فتح يحتاج اتصالاً لتحميل محرك PDF مرة واحدة)",
                      "Chargement du PDF… (première ouverture : connexion requise pour le moteur PDF)",
                      "Loading PDF… (first open needs a connection to fetch the PDF engine once)",
                    )),
                    loadError: t3(L(
                      "تعذّر تحميل هذا PDF. أول فتح يحتاج اتصالاً لتحميل محرك PDF؛ تحقق من الاتصال ثم أعد المحاولة.",
                      "Impossible de charger ce PDF. La première ouverture requiert une connexion pour le moteur PDF ; vérifiez-la puis réessayez.",
                      "This PDF could not be loaded. First open needs a connection to fetch the PDF engine; check it and retry.",
                    )),
                    pageError: t3(L("تعذّر عرض هذه الصفحة.", "Impossible d'afficher cette page.", "This page could not be rendered.")),
                    previousPage: t3(L("الصفحة السابقة", "Page précédente", "Previous page")),
                    nextPage: t3(L("الصفحة التالية", "Page suivante", "Next page")),
                    retry: t3(L("إعادة المحاولة", "Réessayer", "Retry")),
                    pageIndicator: (page, total) => t3(L(`صفحة ${page} من ${total}`, `Page ${page} sur ${total}`, `Page ${page} of ${total}`)),
                    navigationAriaLabel: t3(L("تنقل صفحات PDF", "Navigation des pages PDF", "PDF page navigation")),
                    pageAriaLabel: (page, total) => t3(L(
                      `صفحة PDF ${page} من ${total}`,
                      `Page PDF ${page} sur ${total}`,
                      `PDF page ${page} of ${total}`,
                    )),
                  }}
                />
                {overlayBox && (
                  <div
                    className="absolute"
                    style={{
                      left: overlayBox.left, top: overlayBox.top,
                      width: overlayBox.width, height: overlayBox.height,
                      pointerEvents: pinMode ? "auto" : "none",
                      cursor: pinMode ? "crosshair" : undefined,
                    }}
                    role={pinMode ? "button" : undefined}
                    aria-label={pinMode
                      ? t3(L("انقر لوضع دبوس على الصفحة", "Touchez pour placer une épingle", "Tap to place a pin on the page"))
                      : undefined}
                    onClick={(e) => {
                      if (!pinMode) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      setPendingPin({
                        x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
                        y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
                      });
                    }}
                  >
                    {pagePins.map((pin) => (
                      <span
                        key={pin.id}
                        className="absolute flex -translate-x-1/2 -translate-y-full flex-col items-center"
                        style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
                      >
                        <span className="max-w-36 truncate rounded-full bg-[#b00020] px-2 py-0.5 text-[11px] font-bold text-white shadow">
                          {pin.text}
                        </span>
                        <MapPin size={20} aria-hidden className="text-[#b00020]" fill="#ffd21f" />
                      </span>
                    ))}
                    {pendingPin && (
                      <MapPin
                        size={26} aria-hidden
                        className="absolute -translate-x-1/2 -translate-y-full text-[#b00020]"
                        style={{ left: `${pendingPin.x * 100}%`, top: `${pendingPin.y * 100}%` }}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
            {pendingPin && (
              <div className="flex gap-2">
                <input
                  aria-label={t3(L("نص دبوس PDF", "Texte de l'épingle PDF", "PDF pin text"))}
                  value={pinText}
                  maxLength={200}
                  onChange={(e) => setPinText(e.target.value)}
                  placeholder={t3(L("اكتب الملاحظة…", "Écrivez la note…", "Write the note…"))}
                  className={inputClass}
                />
                <button type="button" disabled={!pinText.trim()} onClick={addPdfPin}
                  className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-bold text-[var(--on-accent)] active:scale-95 disabled:opacity-50">
                  <MapPin size={17} aria-hidden />
                  {t3(L("تثبيت", "Épingler", "Pin"))}
                </button>
                <button type="button" aria-label={t3(L("إلغاء الدبوس", "Annuler l'épingle", "Cancel pin"))}
                  onClick={() => setPendingPin(null)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95">
                  <X size={18} aria-hidden />
                </button>
              </div>
            )}
            {annotations.pdfPins.length > 0 && (
              <div>
                <h3 className="font-bold">
                  {t3(L("دبابيس PDF", "Épingles PDF", "PDF pins"))} ({annotations.pdfPins.length})
                </h3>
                <ul className="divide-y divide-[var(--border)]">
                  {annotations.pdfPins.map((pin) => (
                    <li key={pin.id} className="flex items-center gap-2 py-1.5">
                      <button type="button" className="min-w-0 flex-1 text-start"
                        aria-label={t3(L(`الذهاب لدبوس ${pin.text}`, `Aller à l'épingle ${pin.text}`, `Go to pin ${pin.text}`))}
                        onClick={() => { setRequestedPage(pin.page); setPdfPage(pin.page); }}>
                        <span className="block truncate font-semibold">{pin.text}</span>
                        <span className="num block text-xs text-[var(--dim)]">
                          {t3(L("صفحة", "Page", "Page"))} {pin.page} · {Math.round(pin.x * 100)}%, {Math.round(pin.y * 100)}%
                        </span>
                      </button>
                      <button type="button"
                        aria-label={t3(L(`حذف دبوس ${pin.text}`, `Supprimer l'épingle ${pin.text}`, `Delete pin ${pin.text}`))}
                        onClick={() => setAnnotations((a) => ({
                          ...a, pdfPins: a.pdfPins.filter((p) => p.id !== pin.id),
                        }))}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--danger)] ring-1 ring-[var(--danger)]/40 active:scale-95">
                        <Trash2 size={17} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}

        {kind === "kml" && (
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate font-bold">{fileName}</h2>
              <span className="num rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-sm font-bold ring-1 ring-[var(--border)]">
                UTM {zone}N · {features.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-label={t3(L("تصغير مخطط KML", "Réduire le plan KML", "Zoom KML plan out"))}
                onClick={() => setKmlView((v) => ({ ...v, w: v.w * 1.3 }))}
                className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95">
                <Minus size={19} aria-hidden />
              </button>
              <button type="button" aria-label={t3(L("تكبير مخطط KML", "Agrandir le plan KML", "Zoom KML plan in"))}
                onClick={() => setKmlView((v) => ({ ...v, w: Math.max(1, v.w / 1.3) }))}
                className="flex h-11 w-11 items-center justify-center rounded-full ring-1 ring-[var(--border)] active:scale-95">
                <Plus size={19} aria-hidden />
              </button>
              <button type="button" onClick={() => setKmlView(fitKml(features))}
                className="flex h-11 items-center gap-1 rounded-full px-3.5 font-bold ring-1 ring-[var(--border)] active:scale-95">
                <Maximize2 size={17} aria-hidden />
                {t3(L("ملاءمة الكل", "Tout ajuster", "Fit all"))}
              </button>
              <label className="flex items-center gap-1.5 text-sm font-bold">
                UTM
                <input type="number" min={1} max={60} dir="ltr" value={zone}
                  aria-label={t3(L("منطقة UTM لملف KML", "Zone UTM du KML", "KML UTM zone"))}
                  onChange={(e) => {
                    const next = Math.min(60, Math.max(1, Math.round(Number(e.target.value) || 31)));
                    setZone(next);
                    if (kmlText) {
                      const parsed = parseKmlFeatures(kmlText, next);
                      setFeatures(parsed.features);
                      setKmlView(fitKml(parsed.features));
                    }
                  }}
                  className="num h-11 w-20 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] px-2 text-left" />
                N
              </label>
            </div>
            <div
              className="relative aspect-[4/3] w-full touch-none overflow-hidden rounded-xl bg-[#fdfefe] ring-1 ring-[var(--border)]"
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture(e.pointerId);
                kmlDrag.current = { x: e.clientX, y: e.clientY, view: kmlView };
              }}
              onPointerMove={(e) => {
                const drag = kmlDrag.current;
                if (!drag) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const units = drag.view.w / rect.width;
                setKmlView({
                  ...drag.view,
                  cx: drag.view.cx - (e.clientX - drag.x) * units,
                  cy: drag.view.cy + (e.clientY - drag.y) * units,
                });
              }}
              onPointerUp={() => { kmlDrag.current = null; }}
              onPointerCancel={() => { kmlDrag.current = null; }}
              onWheel={(e) => setKmlView((v) => ({ ...v, w: v.w * (e.deltaY > 0 ? 1.15 : 1 / 1.15) }))}
            >
              <svg
                viewBox={`${kmlView.cx - kmlView.w / 2} ${-kmlView.cy - kmlView.w / (4 / 3) / 2} ${kmlView.w} ${kmlView.w / (4 / 3)}`}
                className="absolute inset-0 h-full w-full"
                role="img"
                aria-label={t3(L("مخطط عناصر KML", "Plan des éléments KML", "KML features plan"))}
              >
                {features.map((feature) => {
                  const isSel = feature.id === selectedId;
                  const color = isSel ? "#b00020" : feature.kind === "polygon" ? "#0e7a4f" : feature.kind === "line" ? "#2563eb" : "#b45309";
                  const pointsAttr = feature.utm.map((p) => `${p.e},${-p.n}`).join(" ");
                  if (feature.kind === "point") {
                    const p = feature.utm[0];
                    if (!p) return null;
                    return (
                      <g key={feature.id}>
                        <circle cx={p.e} cy={-p.n} r={kmlView.w / 90} fill={color} stroke="#fff" strokeWidth={kmlView.w / 350} />
                        <text x={p.e + kmlView.w / 55} y={-p.n} fontSize={kmlView.w / 30} fontWeight={700} fill="#10231a">
                          {feature.name}
                        </text>
                      </g>
                    );
                  }
                  return feature.kind === "polygon" ? (
                    <polygon key={feature.id} points={pointsAttr}
                      fill={isSel ? "#b0002033" : "#0e7a4f22"} stroke={color}
                      strokeWidth={kmlView.w / (isSel ? 110 : 170)} strokeLinejoin="round" />
                  ) : (
                    <polyline key={feature.id} points={pointsAttr} fill="none"
                      stroke={color} strokeWidth={kmlView.w / (isSel ? 110 : 170)}
                      strokeLinejoin="round" strokeLinecap="round" />
                  );
                })}
              </svg>
              <span className="pointer-events-none absolute end-2 top-2 rounded-full bg-[var(--navy)]/90 px-2 py-1 text-xs font-bold text-[var(--on-navy)]">
                N ↑
              </span>
            </div>
            {selected && (
              <div className="rounded-xl bg-[var(--surface-alt)] p-3 ring-1 ring-[var(--border)]">
                <p className="font-bold">{selected.name}</p>
                <p className="text-sm text-[var(--dim)]">
                  {selected.kind === "point"
                    ? t3(L("نقطة", "Point", "Point"))
                    : selected.kind === "line"
                      ? t3(L("خط", "Ligne", "Line"))
                      : t3(L("مضلع", "Polygone", "Polygon"))}
                  {" · "}{selected.utm.length} {t3(L("رأس", "sommets", "vertices"))}
                  {selected.description ? ` · ${selected.description}` : ""}
                </p>
                {selected.utm[0] && (
                  <p className="num text-sm font-semibold">
                    E={fmt(selected.utm[0].e, dec)} · N={fmt(selected.utm[0].n, dec)}
                    {selected.utm[0].z !== null ? ` · Z=${fmt(selected.utm[0].z, dec)}` : ""}
                    {" · "}{selected.coords[0]?.lat.toFixed(7)}, {selected.coords[0]?.lon.toFixed(7)}
                  </p>
                )}
              </div>
            )}
            <ul className="divide-y divide-[var(--border)]">
              {features.map((feature) => (
                <li key={feature.id}>
                  <button type="button"
                    aria-pressed={feature.id === selectedId}
                    aria-label={t3(L(`اختيار عنصر ${feature.name}`, `Choisir ${feature.name}`, `Select feature ${feature.name}`))}
                    onClick={() => {
                      setSelectedId(feature.id);
                      setKmlView(fitKml([feature]));
                    }}
                    className={`flex w-full items-center gap-2 px-2 py-2.5 text-start active:scale-[0.99] ${
                      feature.id === selectedId ? "rounded-xl bg-[var(--accent)]/15 font-bold" : ""
                    }`}>
                    <MapPin size={17} aria-hidden className="shrink-0 text-[var(--accent-ink)]" />
                    <span className="min-w-0 flex-1 truncate">{feature.name}</span>
                    <span className="num text-xs text-[var(--dim)]">
                      {feature.kind} · {feature.utm.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="space-y-3 border-t border-[var(--border)] pt-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
                <input type="checkbox" checked={includeVertices}
                  onChange={(e) => setIncludeVertices(e.target.checked)}
                  aria-label={t3(L("استيراد رؤوس الخطوط والمضلعات أيضاً", "Importer aussi les sommets", "Also import line/polygon vertices"))}
                  className="h-5 w-5 accent-[#F5C400]" />
                {t3(L(
                  "استيراد رؤوس الخطوط والمضلعات أيضاً",
                  "Importer aussi les sommets des lignes/polygones",
                  "Also import line/polygon vertices",
                ))}
              </label>
              <Field label={t3(L("استيراد النقاط إلى مشروع", "Importer les points vers un projet", "Import points to project"))}>
                <select value={projectId}
                  aria-label={t3(L("مشروع استيراد KML", "Projet d'import KML", "KML import project"))}
                  onChange={(e) => setProjectId(e.target.value === "" ? "" : Number(e.target.value))}
                  className={inputClass}>
                  <option value="">{t3(L("مشروع جديد باسم الملف", "Nouveau projet au nom du fichier", "New project named after the file"))}</option>
                  {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <PrimaryButton disabled={kmlPoints.length === 0 || importKml.isPending}
                onClick={() => importKml.mutate()}>
                <Save size={18} aria-hidden />
                {t3(L(
                  `استيراد ${kmlPoints.length} نقطة للمشروع`,
                  `Importer ${kmlPoints.length} points`,
                  `Import ${kmlPoints.length} points to project`,
                ))}
              </PrimaryButton>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
