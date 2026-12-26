// Field surveying module: real device GPS (navigator.geolocation
// watchPosition — never a fabricated position), accuracy/signal
// status, averaged capture, points organised by project, an offline
// schematic SVG map in UTM metres (no tiles: tiles need internet),
// CSV/TXT/DXF import-export, and an offline collection outbox.
// Captures save to the project on-device immediately; the outbox
// tracks what awaits a future server sync and says so honestly.

import {
  useCallback, useEffect, useMemo, useRef, useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Crosshair, Download, LocateFixed, MapPin, Minus, Navigation,
  Pause, Play, Plus, Satellite, Trash2,
} from "lucide-react";
import { api } from "../api";
import {
  downloadText, fmt, pointsCsv, type State, type SurveyPoint,
} from "../lib";
import { generatePointsDxf } from "../dxf";
import {
  Card, DeleteButton, EmptyState, ErrorText, Field, GhostButton,
  PrimaryButton, ScreenHeader, inputClass, numInputClass,
} from "../ui";
import { useInvalidate } from "../shared/state";
import { useOnline } from "../shared/offline";
import type { Route } from "../shared/route";
import { formatPointText, coordinateReadout } from "./fieldTools";
import { PointsImportPanel } from "./PointsTransfer";
import { L, useTri, type Tri } from "./tri";
import {
  FIELD_QUEUE_EVENT, FIELD_QUEUE_KEY, attemptFieldSync, averageFixes,
  enqueueFieldPoint, fieldQueueCsv, fieldQueueSummary, fitMapView,
  fixAgeSeconds, haversineM, isStaleFix, isValidFix, mapGridSpacing,
  mapScaleBar, nextGpsPointName, parseFieldQueue, projectToMap,
  serializeFieldQueue, signalBars, signalQuality, utmForFix,
  type FieldQueueItem, type GpsFix, type MapView, type SignalQuality,
} from "./gps";

type GpsStatus =
  | "idle" | "searching" | "live" | "denied" | "unavailable"
  | "timeout" | "unsupported" | "insecure";

const QUALITY_LABEL: Record<SignalQuality, Tri> = {
  excellent: L("إشارة ممتازة", "Signal excellent", "Excellent signal"),
  good: L("إشارة جيدة", "Bon signal", "Good signal"),
  fair: L("إشارة متوسطة", "Signal moyen", "Fair signal"),
  poor: L("إشارة ضعيفة", "Signal faible", "Poor signal"),
  "very-poor": L("إشارة ضعيفة جداً", "Signal très faible", "Very poor signal"),
  unknown: L("لا إشارة", "Aucun signal", "No signal"),
};


// Per-second tick isolated in tiny components: fix-age/staleness stay
// honest without re-rendering the whole screen (map included) every
// second while tracking — battery and smoothness on mid-range phones.
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function StaleFixNote({ fix }: { fix: GpsFix }) {
  const t3 = useTri();
  const now = useNow(true);
  if (!isStaleFix(fix, now)) return null;
  const age = Math.round(fixAgeSeconds(fix, now));
  return (
    <span className="text-[var(--danger)]">
      {" · "}{t3(L(
        `آخر موقع قبل ${age} ثانية — قديم`,
        `dernière position il y a ${age} s — ancienne`,
        `last fix ${age}s ago — stale`,
      ))}
    </span>
  );
}

function FixAgeReadout({ fix }: { fix: GpsFix }) {
  const t3 = useTri();
  const now = useNow(true);
  return (
    <Readout
      label={t3(L("عمر الموقع", "Âge", "Fix age"))}
      value={`${Math.round(fixAgeSeconds(fix, now))} s`}
    />
  );
}

function StaleCaptureAlert({ fix }: { fix: GpsFix }) {
  const t3 = useTri();
  const now = useNow(true);
  if (!isStaleFix(fix, now)) return null;
  return (
    <p role="alert" className="rounded-xl bg-[var(--accent)]/18 px-3 py-2 text-sm font-bold ring-1 ring-[var(--accent)]/60">
      {t3(L(
        "الموقع قديم ولم يتجدد. انتظر موقعاً جديداً قبل الحفظ حتى لا تحفظ مكاناً غادرته.",
        "La position est ancienne et ne se renouvelle pas. Attendez un nouveau fix avant d'enregistrer.",
        "The fix is stale and not refreshing. Wait for a new fix before saving so you do not record a place you left.",
      ))}
    </p>
  );
}

const TRACK_KEY = "topox-field-track-v1";
const MAP_W = 720;
const MAP_H = 520;

interface TrackPoint { lat: number; lon: number; e: number; n: number; at: number }

function readQueue(): FieldQueueItem[] {
  try {
    return parseFieldQueue(window.localStorage.getItem(FIELD_QUEUE_KEY));
  } catch {
    return [];
  }
}

function writeQueue(queue: FieldQueueItem[]): void {
  try {
    window.localStorage.setItem(FIELD_QUEUE_KEY, serializeFieldQueue(queue));
  } catch {
    // storage full/unavailable: points themselves are already saved
    // in the project store; the outbox is best-effort on top.
  }
  window.dispatchEvent(new Event(FIELD_QUEUE_EVENT));
}

function SignalBars({ quality }: { quality: SignalQuality }) {
  const bars = signalBars(quality);
  return (
    <span className="flex items-end gap-0.5" aria-hidden>
      {[1, 2, 3, 4].map((i) => (
        <span
          key={i}
          style={{ height: 5 + i * 3.5 }}
          className={`w-1.5 rounded-sm ${i <= bars ? "bg-[var(--success)]" : "bg-[var(--border)]"}`}
        />
      ))}
    </span>
  );
}

export function FieldSurveyScreen({
  state, projectId: initialProjectId, go,
}: {
  state: State;
  projectId?: number;
  go: (r: Route) => void;
}) {
  const t3 = useTri();
  const invalidate = useInvalidate();
  const online = useOnline();
  const dec = state.settings.coordDecimals;

  const [projectId, setProjectId] = useState<number | null>(() => {
    if (initialProjectId && state.projects.some((p) => p.id === initialProjectId)) {
      return initialProjectId;
    }
    return state.projects.find((p) => p.status === "active" && !p.isExample)?.id
      ?? state.projects[0]?.id ?? null;
  });
  const project = state.projects.find((p) => p.id === projectId) ?? null;
  const points = useMemo(
    () => state.points.filter((p) => p.projectId === projectId),
    [state.points, projectId],
  );

  // ---- GPS tracking (real device fixes only) ----
  const [status, setStatus] = useState<GpsStatus>("idle");
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [samples, setSamples] = useState<GpsFix[]>([]);
  const watchRef = useRef<number | null>(null);
  const [useAverage, setUseAverage] = useState(true);
  const [zoneOverride, setZoneOverride] = useState("");

  const stopTracking = useCallback(() => {
    if (watchRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
    setStatus((s) => (s === "live" || s === "searching" ? "idle" : s));
  }, []);

  const startTracking = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus("unsupported");
      return;
    }
    if (!window.isSecureContext) {
      setStatus("insecure");
      return;
    }
    setStatus("searching");
    setSamples([]);
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const next: GpsFix = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          altitudeAccuracy: pos.coords.altitudeAccuracy,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          timestamp: pos.timestamp,
        };
        if (!isValidFix(next)) return;
        setFix(next);
        setStatus("live");
        setSamples((prev) => [...prev.slice(-59), next]);
      },
      (err) => {
        // PERMISSION_DENIED=1, POSITION_UNAVAILABLE=2, TIMEOUT=3.
        // A timeout/unavailable after a good fix keeps the last fix
        // visible (labelled stale); denial stops the watch.
        if (err.code === 1) {
          setStatus("denied");
          if (watchRef.current !== null) {
            navigator.geolocation.clearWatch(watchRef.current);
            watchRef.current = null;
          }
        } else if (err.code === 3) {
          setStatus((s) => (s === "live" ? "live" : "timeout"));
        } else {
          setStatus((s) => (s === "live" ? "live" : "unavailable"));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
  }, []);

  useEffect(() => () => {
    if (watchRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchRef.current);
    }
  }, []);


  const averaged = useMemo(
    () => (samples.length >= 3 ? averageFixes(samples) : null),
    [samples],
  );
  const captureFix: GpsFix | null = useAverage && averaged ? averaged : fix;
  const quality = signalQuality(fix?.accuracy);
  const zone = zoneOverride.trim()
    ? Math.min(60, Math.max(1, Math.round(Number(zoneOverride) || 31)))
    : project?.utmZone ?? undefined;
  const captureUtm = captureFix ? utmForFix(captureFix, zone) : null;
  const liveUtm = fix ? utmForFix(fix, zone) : null;

  // ---- Track recording (breadcrumb while walking) ----
  const [recording, setRecording] = useState(false);
  const [track, setTrack] = useState<TrackPoint[]>(() => {
    try {
      const raw = window.localStorage.getItem(TRACK_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? (parsed as TrackPoint[]).filter(
          (p) => Number.isFinite(p?.e) && Number.isFinite(p?.n),
        ).slice(-1000)
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!recording || !fix || !liveUtm) return;
    setTrack((prev) => {
      const last = prev[prev.length - 1];
      if (last && haversineM(last, fix) < 2 && fix.timestamp - last.at < 5000) {
        return prev;
      }
      const next = [...prev.slice(-999), {
        lat: fix.lat, lon: fix.lon,
        e: liveUtm.easting, n: liveUtm.northing, at: fix.timestamp,
      }];
      try {
        window.localStorage.setItem(TRACK_KEY, JSON.stringify(next));
      } catch { /* best-effort */ }
      return next;
    });
  }, [recording, fix, liveUtm]);
  const trackDistance = useMemo(() => {
    let d = 0;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1] as TrackPoint;
      const b = track[i] as TrackPoint;
      d += haversineM(a, b);
    }
    return d;
  }, [track]);

  // ---- Capture form ----
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [captureError, setCaptureError] = useState("");
  const [captureStatus, setCaptureStatus] = useState("");
  const suggestedName = nextGpsPointName(points.map((p) => p.name));

  const [queue, setQueue] = useState<FieldQueueItem[]>(() => readQueue());
  useEffect(() => {
    const update = () => setQueue(readQueue());
    window.addEventListener(FIELD_QUEUE_EVENT, update);
    return () => window.removeEventListener(FIELD_QUEUE_EVENT, update);
  }, []);
  const summary = fieldQueueSummary(queue, online);
  const [syncMessage, setSyncMessage] = useState("");

  const runSyncAttempt = useCallback(async (announce: boolean) => {
    const current = readQueue();
    if (current.length === 0) return;
    const result = await attemptFieldSync(
      current, navigator.onLine, new Date().toISOString(),
    );
    writeQueue(result.queue);
    if (announce) {
      setSyncMessage(result.reason === "offline"
        ? t3(L(
          "لا اتصال الآن. النقاط محفوظة على الجهاز وستبقى في قائمة الانتظار.",
          "Pas de connexion. Les points restent sur l'appareil, en file d'attente.",
          "No connection. Points stay on the device, in the queue.",
        ))
        : t3(L(
          "لا توجد مزامنة خادم في TOPOX بعد، فلم يُرفع شيء. النقاط جاهزة للمزامنة ومحفوظة على الجهاز؛ صدّرها CSV/TXT/DXF للنقل الآن.",
          "TOPOX n'a pas encore de synchronisation serveur : rien n'a été envoyé. Points prêts et conservés sur l'appareil ; exportez en CSV/TXT/DXF pour les transférer.",
          "TOPOX has no server sync yet, so nothing was uploaded. Points are ready to sync and stored on the device; export CSV/TXT/DXF to transfer them now.",
        )));
    }
  }, [t3]);

  // When coverage returns, record a sync attempt automatically and
  // tell the surveyor honestly that entries are ready, not uploaded.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && readQueue().length > 0) {
      void runSyncAttempt(true);
    }
    wasOnline.current = online;
  }, [online, runSyncAttempt]);

  const savePoint = useMutation({
    mutationFn: async () => {
      if (!project || !captureFix || !captureUtm) throw new Error("no-fix");
      const pointName = (name.trim() || suggestedName).slice(0, 40);
      const capturedAt = new Date().toISOString();
      const res = await api.addPoint({
        projectId: project.id,
        name: pointName,
        e: captureUtm.easting,
        n: captureUtm.northing,
        z: captureFix.altitude,
        code: code.trim() || null,
        layer: "GPS",
        source: "gps",
        accuracy: captureFix.accuracy,
        description: description.trim() || null,
      });
      const item: FieldQueueItem = {
        id: `gps-${capturedAt}-${res.id}`,
        projectId: project.id,
        pointId: res.id,
        name: pointName,
        code: code.trim() || null,
        description: description.trim() || null,
        lat: captureFix.lat,
        lon: captureFix.lon,
        e: captureUtm.easting,
        n: captureUtm.northing,
        z: captureFix.altitude,
        accuracy: captureFix.accuracy,
        zone: captureUtm.zone,
        capturedAt,
        onlineAtCapture: navigator.onLine,
        status: "pending",
        attempts: 0,
        lastAttemptAt: null,
      };
      writeQueue(enqueueFieldPoint(readQueue(), item));
      return { pointName, onlineAtCapture: item.onlineAtCapture };
    },
    onSuccess: ({ pointName, onlineAtCapture }) => {
      invalidate();
      setCaptureError("");
      setName("");
      setDescription("");
      setCaptureStatus(onlineAtCapture
        ? t3(L(
          `حُفظت ${pointName} في المشروع على الجهاز، وأُضيفت إلى قائمة المزامنة.`,
          `${pointName} enregistré dans le projet sur l'appareil et ajouté à la file de synchronisation.`,
          `${pointName} saved to the project on this device and added to the sync queue.`,
        ))
        : t3(L(
          `حُفظت ${pointName} دون اتصال على الجهاز، وستبقى في قائمة الانتظار حتى تعود التغطية.`,
          `${pointName} enregistré hors ligne sur l'appareil ; il restera en file jusqu'au retour du réseau.`,
          `${pointName} saved offline on this device; it stays queued until coverage returns.`,
        )));
    },
    onError: () => setCaptureError(t3(L(
      "تعذّر حفظ النقطة على الجهاز. تحقق من مساحة التخزين وحاول مرة أخرى.",
      "Échec de l'enregistrement sur l'appareil. Vérifiez l'espace de stockage et réessayez.",
      "Could not save the point on this device. Check storage space and try again.",
    ))),
  });

  const deletePoint = useMutation({
    mutationFn: (pointId: number) => api.deletePoint({ id: pointId }),
    onSuccess: invalidate,
    onError: () => {},
  });

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = points.find((p) => p.id === selectedId) ?? null;
  const [search, setSearch] = useState("");
  const visiblePoints = points.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q)
      || (p.code ?? "").toLowerCase().includes(q)
      || (p.description ?? "").toLowerCase().includes(q);
  });

  const statusText: Record<GpsStatus, Tri> = {
    idle: L("GPS متوقف", "GPS arrêté", "GPS stopped"),
    searching: L("جارٍ البحث عن إشارة GPS… اخرج إلى مكان مفتوح", "Recherche du signal GPS… allez en terrain dégagé", "Searching for GPS signal… move to open sky"),
    live: L("GPS يعمل — موقع حقيقي من الجهاز", "GPS actif — position réelle de l'appareil", "GPS live — real device position"),
    denied: L("رُفض إذن الموقع. فعّل إذن الموقع لـ TOPOX من إعدادات المتصفح/الهاتف ثم حاول مرة أخرى.", "Permission de localisation refusée. Autorisez la localisation pour TOPOX dans les réglages, puis réessayez.", "Location permission denied. Allow location for TOPOX in browser/phone settings, then try again."),
    unavailable: L("الموقع غير متاح الآن. تحقق من تفعيل GPS واخرج إلى مكان مفتوح.", "Position indisponible. Vérifiez que le GPS est activé et allez en terrain dégagé.", "Position unavailable. Check GPS is on and move to open sky."),
    timeout: L("انتهت مهلة تحديد الموقع. اخرج إلى مكان مفتوح وحاول مرة أخرى.", "Délai de localisation dépassé. Allez en terrain dégagé et réessayez.", "Location timed out. Move to open sky and try again."),
    unsupported: L("هذا المتصفح لا يدعم تحديد الموقع.", "Ce navigateur ne prend pas en charge la géolocalisation.", "This browser does not support geolocation."),
    insecure: L("GPS يحتاج اتصالاً آمناً (HTTPS). افتح TOPOX من رابطه الآمن.", "Le GPS exige une connexion sécurisée (HTTPS). Ouvrez TOPOX depuis son lien sécurisé.", "GPS needs a secure connection (HTTPS). Open TOPOX from its secure link."),
  };

  return (
    <div className="pt-2">
      <ScreenHeader
        title={t3(L("الرفع الميداني GPS", "Levé terrain GPS", "Field surveying GPS"))}
        subtitle={t3(L(
          "موقع حقيقي من جهازك، نقاط بالمشروع، وخريطة تعمل دون اتصال",
          "Position réelle de l'appareil, points par projet, carte hors ligne",
          "Real device position, points by project, offline map",
        ))}
        onBack={() => go({ kind: "home" })}
      />
      <div className="space-y-4">
        <Card className="space-y-3">
          <Field label={t3(L("المشروع", "Projet", "Project"))}>
            <select
              aria-label={t3(L("اختر مشروع الرفع الميداني", "Choisir le projet de levé", "Choose the field project"))}
              value={projectId ?? ""}
              onChange={(e) => {
                setProjectId(Number(e.target.value) || null);
                setSelectedId(null);
                setName("");
              }}
              className={inputClass}
            >
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.utmZone ? ` · UTM ${p.utmZone}N` : ""}
                </option>
              ))}
            </select>
          </Field>
          {!project && (
            <EmptyState
              title={t3(L("لا مشروع بعد", "Aucun projet", "No project yet"))}
              body={t3(L(
                "أنشئ مشروعاً أولاً، ثم ارفع نقاط GPS داخله.",
                "Créez d'abord un projet, puis levez des points GPS dedans.",
                "Create a project first, then capture GPS points into it.",
              ))}
              actionLabel={t3(L("المشاريع", "Projets", "Projects"))}
              onAction={() => go({ kind: "home" })}
            />
          )}
          {project && (
            <p className="text-sm text-[var(--dim)]">
              <span className="num font-bold text-[var(--text)]">{points.length}</span>{" "}
              {t3(L("نقطة في هذا المشروع", "points dans ce projet", "points in this project"))}
              {project.utmZone
                ? ` · UTM ${project.utmZone}N`
                : ` · ${t3(L("منطقة UTM تلقائية من خط الطول", "zone UTM automatique selon la longitude", "UTM zone automatic from longitude"))}`}
            </p>
          )}
        </Card>

        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Satellite size={21} aria-hidden className="text-[var(--accent-ink)]" />
              GPS
            </h2>
            <span className="flex items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3 py-1.5 ring-1 ring-[var(--border)]">
              <SignalBars quality={status === "live" ? quality : "unknown"} />
              <span className="text-sm font-bold">
                {status === "live"
                  ? t3(QUALITY_LABEL[quality])
                  : t3(L("لا إشارة", "Aucun signal", "No signal"))}
              </span>
              {fix && status === "live" && (
                <span className="num text-sm font-semibold text-[var(--dim)]">
                  ±{fmt(fix.accuracy, 1)} m
                </span>
              )}
            </span>
          </div>
          <p role="status" className="text-sm font-semibold">
            {t3(statusText[status])}
            {fix && status === "live" && <StaleFixNote fix={fix} />}
          </p>
          <div className="flex flex-wrap gap-2">
            {status === "live" || status === "searching" ? (
              <GhostButton onClick={stopTracking}>
                <Pause size={18} aria-hidden />
                {t3(L("إيقاف التتبع", "Arrêter le suivi", "Stop tracking"))}
              </GhostButton>
            ) : (
              <button
                type="button"
                onClick={startTracking}
                className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--navy)] px-4 py-2.5 font-bold text-[var(--on-navy)] active:scale-[0.98]"
              >
                <Play size={18} aria-hidden />
                {t3(L("بدء تتبع GPS", "Démarrer le suivi GPS", "Start GPS tracking"))}
              </button>
            )}
            <GhostButton
              disabled={status !== "live"}
              onClick={() => setRecording((r) => !r)}
            >
              <Navigation size={18} aria-hidden />
              {recording
                ? t3(L("إيقاف تسجيل المسار", "Arrêter la trace", "Stop track recording"))
                : t3(L("تسجيل المسار", "Enregistrer la trace", "Record track"))}
            </GhostButton>
            {track.length > 0 && (
              <GhostButton onClick={() => {
                setTrack([]);
                try { window.localStorage.removeItem(TRACK_KEY); } catch { /* ignore */ }
              }}>
                <Trash2 size={18} aria-hidden />
                {t3(L("مسح المسار", "Effacer la trace", "Clear track"))}
              </GhostButton>
            )}
          </div>
          {track.length > 0 && (
            <p className="num text-sm font-semibold text-[var(--dim)]">
              {t3(L("المسار", "Trace", "Track"))}: {track.length}{" "}
              {t3(L("نقطة", "points", "points"))} · {fmt(trackDistance, 1)} m
              {recording ? ` · ${t3(L("جارٍ التسجيل", "enregistrement…", "recording…"))}` : ""}
            </p>
          )}

          {fix && liveUtm ? (
            <div dir="ltr" className="num grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              <Readout label="Lat" value={fix.lat.toFixed(7)} />
              <Readout label="Lon" value={fix.lon.toFixed(7)} />
              <Readout
                label={t3(L("الدقة", "Précision", "Accuracy"))}
                value={`±${fmt(fix.accuracy, 1)} m`}
              />
              <Readout
                label={`UTM ${liveUtm.zone}${liveUtm.hemisphere} E`}
                value={fmt(liveUtm.easting, dec)}
              />
              <Readout label="N" value={fmt(liveUtm.northing, dec)} />
              <Readout
                label={t3(L("الارتفاع التقريبي", "Altitude approx.", "Approx. altitude"))}
                value={fix.altitude !== null ? `${fmt(fix.altitude, 1)} m` : "—"}
              />
              {fix.speed !== null && (
                <Readout
                  label={t3(L("السرعة", "Vitesse", "Speed"))}
                  value={`${fmt(fix.speed * 3.6, 1)} km/h`}
                />
              )}
              {fix.heading !== null && Number.isFinite(fix.heading) && (
                <Readout
                  label={t3(L("الاتجاه", "Cap", "Heading"))}
                  value={`${fmt(fix.heading, 0)}°`}
                />
              )}
              <FixAgeReadout fix={fix} />
            </div>
          ) : (
            <p data-hint className="text-sm text-[var(--dim)]">
              {t3(L(
                "لن يظهر أي موقع قبل أن يمنح جهازك موقعاً حقيقياً — لا إحداثيات وهمية أبداً. دقة هاتف GPS عادة أمتار، وليست دقة RTK أو محطة شاملة.",
                "Aucune position ne s'affichera avant un vrai fix de l'appareil — jamais de coordonnées fictives. La précision d'un téléphone est de l'ordre du mètre, pas du RTK ni d'une station totale.",
                "No position is shown until your device reports a real fix — never fake coordinates. Phone GPS accuracy is metres, not RTK or total-station accuracy.",
              ))}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={t3(L("منطقة UTM (فارغ = المشروع/تلقائي)", "Zone UTM (vide = projet/auto)", "UTM zone (empty = project/auto)"))}
            >
              <input
                inputMode="numeric" dir="ltr"
                aria-label={t3(L("منطقة UTM للرفع", "Zone UTM du levé", "Field UTM zone"))}
                value={zoneOverride}
                onChange={(e) => setZoneOverride(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
                placeholder={project?.utmZone ? String(project.utmZone) : "31"}
                className={numInputClass}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-xl bg-[var(--surface-alt)] px-3 py-2 ring-1 ring-[var(--border)]">
              <input
                type="checkbox"
                checked={useAverage}
                onChange={(e) => setUseAverage(e.target.checked)}
                aria-label={t3(L("متوسط القياسات عند الحفظ", "Moyenner les mesures à l'enregistrement", "Average fixes when saving"))}
                className="h-5 w-5 accent-[var(--success)]"
              />
              <span className="text-sm font-semibold">
                {t3(L("حفظ بمتوسط القياسات", "Enregistrer la moyenne", "Save averaged fix"))}
                {averaged && (
                  <span className="num block text-xs font-semibold text-[var(--dim)]">
                    {averaged.samples} {t3(L("قياس", "mesures", "samples"))} · ±{fmt(averaged.accuracy, 1)} m ·{" "}
                    {t3(L("تشتت", "dispersion", "spread"))} {fmt(averaged.spreadM, 1)} m
                  </span>
                )}
              </span>
            </label>
          </div>
          {samples.length > 0 && (
            <GhostButton onClick={() => setSamples(fix ? [fix] : [])}>
              {t3(L(
                `تصفير متوسط القياسات (${samples.length})`,
                `Réinitialiser la moyenne (${samples.length})`,
                `Reset averaging (${samples.length})`,
              ))}
            </GhostButton>
          )}
        </Card>

        {project && (
          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <MapPin size={21} aria-hidden className="text-[var(--accent-ink)]" />
              {t3(L("حفظ نقطة ميدانية", "Enregistrer un point terrain", "Capture field point"))}
            </h2>
            {captureFix && captureUtm ? (
              <p dir="ltr" className="num rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold ring-1 ring-[var(--border)]">
                {captureFix.lat.toFixed(7)}, {captureFix.lon.toFixed(7)} · UTM{" "}
                {captureUtm.zone}{captureUtm.hemisphere} E {fmt(captureUtm.easting, dec)} N{" "}
                {fmt(captureUtm.northing, dec)} · ±{fmt(captureFix.accuracy, 1)} m
                {useAverage && averaged
                  ? ` · ${t3(L("متوسط", "moyenne", "averaged"))} ${averaged.samples}`
                  : ""}
              </p>
            ) : (
              <p className="text-sm font-semibold text-[var(--dim)]">
                {t3(L(
                  "ابدأ تتبع GPS وانتظر موقعاً حقيقياً قبل الحفظ.",
                  "Démarrez le suivi GPS et attendez un vrai fix avant d'enregistrer.",
                  "Start GPS tracking and wait for a real fix before capturing.",
                ))}
              </p>
            )}
            {captureFix && status === "live" && <StaleCaptureAlert fix={captureFix} />}
            {captureFix && captureFix.accuracy > 25 && (
              <p role="alert" className="rounded-xl bg-[var(--accent)]/18 px-3 py-2 text-sm font-bold ring-1 ring-[var(--accent)]/60">
                {t3(L(
                  `الدقة ضعيفة (±${fmt(captureFix.accuracy, 0)} م). انتظر إشارة أفضل أو احفظ مع العلم أن النقطة تقريبية.`,
                  `Précision faible (±${fmt(captureFix.accuracy, 0)} m). Attendez un meilleur signal ou enregistrez en sachant que le point est approximatif.`,
                  `Accuracy is poor (±${fmt(captureFix.accuracy, 0)} m). Wait for a better signal or save knowing the point is approximate.`,
                ))}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t3(L("اسم النقطة", "Nom du point", "Point name"))}>
                <input
                  dir="ltr" maxLength={40}
                  aria-label={t3(L("اسم نقطة GPS", "Nom du point GPS", "GPS point name"))}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={suggestedName}
                  className={`${inputClass} num`}
                />
              </Field>
              <Field label={t3(L("الرمز (Code)", "Code", "Code"))}>
                <input
                  dir="ltr" maxLength={40}
                  aria-label={t3(L("رمز نقطة GPS", "Code du point GPS", "GPS point code"))}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="BM / TP / LIM / ARBRE"
                  className={`${inputClass} num`}
                />
              </Field>
            </div>
            <Field label={t3(L("الوصف", "Description", "Description"))}>
              <input
                maxLength={500}
                aria-label={t3(L("وصف نقطة GPS", "Description du point GPS", "GPS point description"))}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t3(L(
                  "مثال: علامة حد عند الطريق، مسمار حديدي",
                  "Ex. borne en bord de route, clou en fer",
                  "E.g. boundary mark by the road, iron nail",
                ))}
                className={inputClass}
              />
            </Field>
            <p data-hint className="text-sm text-[var(--dim)]">
              {t3(L(
                "الارتفاع من الهاتف تقريبي (إهليجي غالباً) وليس منسوباً رسمياً. الحفظ يعمل دون اتصال، على الجهاز داخل المشروع.",
                "L'altitude du téléphone est approximative (souvent ellipsoïdale), pas un nivellement officiel. L'enregistrement fonctionne hors ligne, sur l'appareil, dans le projet.",
                "Phone altitude is approximate (often ellipsoidal), not an official level. Saving works offline, on-device, inside the project.",
              ))}
            </p>
            <ErrorText>{captureError}</ErrorText>
            {captureStatus && (
              <p role="status" className="text-sm font-semibold text-[var(--success)]">
                {captureStatus}
              </p>
            )}
            <PrimaryButton
              disabled={!captureFix || status !== "live" || savePoint.isPending}
              onClick={() => savePoint.mutate()}
            >
              <Crosshair size={20} aria-hidden />
              {t3(L(
                `حفظ ${name.trim() || suggestedName} في ${project.name}`,
                `Enregistrer ${name.trim() || suggestedName} dans ${project.name}`,
                `Save ${name.trim() || suggestedName} to ${project.name}`,
              ))}
            </PrimaryButton>
          </Card>
        )}

        <FieldMap
          points={points}
          track={track}
          live={liveUtm ? { e: liveUtm.easting, n: liveUtm.northing } : null}
          accuracy={fix?.accuracy ?? null}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        {selected && (
          <Card className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="num text-lg font-bold">
                {selected.name}
                {selected.code ? ` · ${selected.code}` : ""}
              </h2>
              <DeleteButton
                small
                label={t3(L(
                  `حذف النقطة ${selected.name}`,
                  `Supprimer le point ${selected.name}`,
                  `Delete point ${selected.name}`,
                ))}
                onDelete={() => { deletePoint.mutate(selected.id); setSelectedId(null); }}
              />
            </div>
            <p dir="ltr" className="num text-sm font-semibold">
              E {fmt(selected.e, dec)} · N {fmt(selected.n, dec)}
              {selected.z !== null ? ` · Z ${fmt(selected.z, dec)}` : ""}
              {selected.accuracy !== null && selected.accuracy !== undefined
                ? ` · ±${fmt(selected.accuracy, 1)} m` : ""}
              {selected.source ? ` · ${selected.source}` : ""}
            </p>
            {selected.description && <p className="text-sm">{selected.description}</p>}
            {(() => {
              const readout = coordinateReadout(
                selected.e, selected.n, project?.utmZone ?? 31, dec,
              );
              return readout ? (
                <p className="text-sm">
                  <span dir="ltr" className="num font-semibold">
                    {readout.lat.toFixed(7)}, {readout.lon.toFixed(7)}
                  </span>{" "}
                  <a
                    href={readout.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-[var(--accent-ink)] underline underline-offset-4"
                  >
                    {t3(L("فتح في الخرائط (يحتاج إنترنت)", "Ouvrir dans Maps (internet requis)", "Open in Maps (needs internet)"))}
                  </a>
                </p>
              ) : null;
            })()}
          </Card>
        )}

        <Card className="space-y-3">
          <h2 className="text-lg font-bold">
            {t3(L("قائمة الانتظار والمزامنة", "File d'attente et synchronisation", "Offline queue & sync"))}
          </h2>
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            {online
              ? t3(L(
                `متصل. ${summary.readyToSync} نقطة جاهزة للمزامنة. لا توجد مزامنة خادم في TOPOX بعد، فلا يُرفع شيء تلقائياً؛ النقاط محفوظة على الجهاز داخل مشاريعها، والتصدير هو طريق النقل الآن.`,
                `Connecté. ${summary.readyToSync} points prêts à synchroniser. TOPOX n'a pas encore de synchronisation serveur : rien n'est envoyé automatiquement ; les points sont sur l'appareil, l'export est le transfert actuel.`,
                `Online. ${summary.readyToSync} points ready to sync. TOPOX has no server sync yet, so nothing uploads automatically; points are stored on-device in their projects, and export is the transfer path for now.`,
              ))
              : t3(L(
                `غير متصل — وضع الميدان. ${summary.waitingOffline} نقطة بانتظار التغطية، وكلها محفوظة على الجهاز داخل مشاريعها.`,
                `Hors ligne — mode terrain. ${summary.waitingOffline} points en attente de réseau, tous conservés sur l'appareil dans leurs projets.`,
                `Offline — field mode. ${summary.waitingOffline} points waiting for coverage, all stored on-device in their projects.`,
              ))}
            {summary.capturedOffline > 0 && (
              <> {t3(L(
                `منها ${summary.capturedOffline} التُقطت دون اتصال.`,
                `Dont ${summary.capturedOffline} capturés hors ligne.`,
                `${summary.capturedOffline} of them were captured offline.`,
              ))}</>
            )}
          </p>
          {queue.length > 0 && (
            <ul className="num max-h-44 space-y-1 overflow-y-auto text-sm">
              {queue.slice(-12).reverse().map((q) => (
                <li key={q.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[var(--surface-alt)] px-2.5 py-1.5 ring-1 ring-[var(--border)]">
                  <span className="font-bold">{q.name}</span>
                  <span className="text-[var(--dim)]">
                    ±{fmt(q.accuracy, 1)} m · {new Date(q.capturedAt).toLocaleString()}
                    {q.onlineAtCapture ? "" : ` · ${t3(L("دون اتصال", "hors ligne", "offline"))}`}
                    {q.attempts > 0 ? ` · ${q.attempts}×` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {syncMessage && (
            <p role="status" className="text-sm font-semibold">{syncMessage}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <GhostButton
              disabled={queue.length === 0}
              onClick={() => void runSyncAttempt(true)}
            >
              {t3(L("محاولة المزامنة الآن", "Tenter la synchronisation", "Try sync now"))}
            </GhostButton>
            <GhostButton
              disabled={queue.length === 0}
              onClick={() => downloadText(
                "topox-field-queue.csv", fieldQueueCsv(queue),
                "text/csv;charset=utf-8",
              )}
            >
              <Download size={17} aria-hidden /> CSV
            </GhostButton>
            {queue.length > 0 && (
              <GhostButton danger onClick={() => { writeQueue([]); setSyncMessage(""); }}>
                {t3(L("إفراغ القائمة (النقاط تبقى)", "Vider la file (points conservés)", "Clear queue (points stay)"))}
              </GhostButton>
            )}
          </div>
        </Card>

        {project && (
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">
                {t3(L("نقاط المشروع", "Points du projet", "Project points"))}{" "}
                <span className="num text-[var(--dim)]">· {points.length}</span>
              </h2>
              <span className="flex flex-wrap gap-2">
                <ExportButton
                  label="CSV" disabled={points.length === 0}
                  onClick={() => downloadText(
                    `${project.name}-points.csv`, pointsCsv(points),
                    "text/csv;charset=utf-8",
                  )}
                />
                <ExportButton
                  label="TXT" disabled={points.length === 0}
                  onClick={() => downloadText(
                    `${project.name}-points.txt`,
                    formatPointText(points, "PENZ", dec),
                    "text/plain;charset=utf-8",
                  )}
                />
                <ExportButton
                  label="DXF" disabled={points.length === 0}
                  onClick={() => downloadText(
                    `${project.name}.dxf`,
                    generatePointsDxf(
                      points.map((p) => ({ name: p.name, e: p.e, n: p.n, z: p.z })),
                      { closedBoundary: false },
                    ),
                    "application/dxf;charset=utf-8",
                  )}
                />
              </span>
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t3(L("بحث في نقاط المشروع", "Rechercher dans les points", "Search project points"))}
              placeholder={t3(L("بحث بالاسم أو الرمز أو الوصف", "Recherche par nom, code ou description", "Search by name, code or description"))}
              className={inputClass}
            />
            {visiblePoints.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">
                {points.length === 0
                  ? t3(L(
                    "لا نقاط بعد. التقط أول نقطة GPS أو استورد ملفاً أسفله.",
                    "Aucun point. Capturez un premier point GPS ou importez un fichier ci-dessous.",
                    "No points yet. Capture a first GPS point or import a file below.",
                  ))
                  : t3(L("لا نقطة تطابق البحث.", "Aucun point ne correspond.", "No point matches the search."))}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {visiblePoints.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id === selectedId ? null : p.id)}
                      aria-pressed={p.id === selectedId}
                      className={`flex w-full items-center gap-2 py-2.5 text-start active:scale-[0.99] ${
                        p.id === selectedId ? "font-bold" : ""
                      }`}
                    >
                      <MapPin
                        size={17} aria-hidden
                        className={p.source === "gps"
                          ? "shrink-0 text-[var(--success)]"
                          : "shrink-0 text-[var(--dim)]"}
                      />
                      <span className="num shrink-0 font-bold">{p.name}</span>
                      {p.code && (
                        <span className="num shrink-0 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold ring-1 ring-[var(--border)]">
                          {p.code}
                        </span>
                      )}
                      <span dir="ltr" className="num min-w-0 flex-1 truncate text-sm">
                        E {fmt(p.e, dec)} · N {fmt(p.n, dec)}
                        {p.accuracy !== null && p.accuracy !== undefined
                          ? ` · ±${fmt(p.accuracy, 1)} m` : ""}
                      </span>
                    </button>
                    {p.description && (
                      <p className="pb-2 ps-6 text-sm text-[var(--dim)]">{p.description}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {project && <PointsImportPanel state={state} project={project} />}
      </div>
    </div>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <span className="rounded-xl bg-[var(--surface-alt)] px-3 py-2 ring-1 ring-[var(--border)]">
      <span className="block text-xs font-semibold text-[var(--dim)]">{label}</span>
      <span className="block truncate font-bold">{value}</span>
    </span>
  );
}

function ExportButton({
  label, disabled, onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`Export ${label}`}
      onClick={onClick}
      className="flex min-h-11 items-center gap-1 rounded-full bg-[var(--surface)] px-4 font-bold ring-1 ring-[var(--border)] disabled:opacity-40 active:scale-95"
    >
      <Download size={16} aria-hidden /> {label}
    </button>
  );
}

// ---------------- Offline schematic map ----------------

function FieldMap({
  points, track, live, accuracy, selectedId, onSelect,
}: {
  points: SurveyPoint[];
  track: TrackPoint[];
  live: { e: number; n: number } | null;
  accuracy: number | null;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const t3 = useTri();
  const [view, setView] = useState<MapView | null>(null);
  const [follow, setFollow] = useState(true);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; scale: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const fitPoints = useMemo(() => {
    const pts: { e: number; n: number }[] = points.map((p) => ({ e: p.e, n: p.n }));
    for (const t of track) pts.push({ e: t.e, n: t.n });
    if (live) pts.push(live);
    return pts;
  }, [points, track, live]);

  const fitted = useMemo(
    () => fitMapView(fitPoints, MAP_W, MAP_H),
    [fitPoints],
  );
  const effective: MapView | null = follow && live && view
    ? { ...view, centerE: live.e, centerN: live.n }
    : view ?? fitted;

  // Keep the fitted view fresh until the surveyor pans/zooms manually.
  useEffect(() => {
    if (!view && fitted) setView(fitted);
  }, [view, fitted]);

  if (!effective) {
    return (
      <Card>
        <h2 className="mb-1 text-lg font-bold">
          {t3(L("خريطة النقاط", "Carte des points", "Points map"))}
        </h2>
        <p className="text-sm text-[var(--dim)]">
          {t3(L(
            "ستظهر الخريطة هنا بعد أول نقطة أو أول موقع GPS. الخريطة تخطيطية بإحداثيات UTM وتعمل دون اتصال؛ بلاطات الخرائط المصورة تحتاج إنترنت.",
            "La carte apparaîtra après le premier point ou le premier fix GPS. Carte schématique en UTM, hors ligne ; les tuiles cartographiques exigent internet.",
            "The map appears after the first point or first GPS fix. It is a schematic UTM plot that works offline; photographic map tiles need internet.",
          ))}
        </p>
      </Card>
    );
  }

  const spacing = mapGridSpacing(effective.scale);
  const bar = mapScaleBar(effective.scale);
  const halfW = MAP_W / 2 / effective.scale;
  const halfH = MAP_H / 2 / effective.scale;
  const minE = effective.centerE - halfW;
  const maxE = effective.centerE + halfW;
  const minN = effective.centerN - halfH;
  const maxN = effective.centerN + halfH;
  const gridEs: number[] = [];
  for (let e = Math.ceil(minE / spacing) * spacing; e <= maxE; e += spacing) gridEs.push(e);
  const gridNs: number[] = [];
  for (let n = Math.ceil(minN / spacing) * spacing; n <= maxN; n += spacing) gridNs.push(n);
  const showLabels = points.length <= 80;
  const livePx = live ? projectToMap(effective, MAP_W, MAP_H, live) : null;
  const trackPath = track
    .map((t) => projectToMap(effective, MAP_W, MAP_H, t))
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const zoomBy = (factor: number) => {
    setView((v) => {
      const base = v ?? effective;
      return { ...base, scale: Math.min(50, Math.max(0.0005, base.scale * factor)) };
    });
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinchRef.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        scale: effective.scale,
      };
    }
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const rect = svgRef.current?.getBoundingClientRect();
    const pxPerUnit = rect ? MAP_W / rect.width : 1;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchRef.current.dist > 0) {
        const scale = Math.min(50, Math.max(
          0.0005, pinchRef.current.scale * (dist / pinchRef.current.dist),
        ));
        setView((v) => ({ ...(v ?? effective), scale }));
      }
      return;
    }
    if (pointers.current.size === 1) {
      const dx = (e.clientX - prev.x) * pxPerUnit;
      const dy = (e.clientY - prev.y) * pxPerUnit;
      if (dx === 0 && dy === 0) return;
      setFollow(false);
      setView((v) => {
        const base = v ?? effective;
        return {
          ...base,
          centerE: base.centerE - dx / base.scale,
          centerN: base.centerN + dy / base.scale,
        };
      });
    }
  };
  const endPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchRef.current = null;
  };

  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          {t3(L("خريطة النقاط (UTM)", "Carte des points (UTM)", "Points map (UTM)"))}
        </h2>
        <span className="flex gap-1.5">
          <MapButton label={t3(L("تكبير الخريطة", "Zoomer", "Zoom in"))} onClick={() => zoomBy(1.4)}>
            <Plus size={18} aria-hidden />
          </MapButton>
          <MapButton label={t3(L("تصغير الخريطة", "Dézoomer", "Zoom out"))} onClick={() => zoomBy(1 / 1.4)}>
            <Minus size={18} aria-hidden />
          </MapButton>
          <MapButton
            label={t3(L("ملاءمة كل النقاط", "Tout afficher", "Fit all points"))}
            onClick={() => { setFollow(false); setView(fitted); }}
          >
            <Crosshair size={18} aria-hidden />
          </MapButton>
          <MapButton
            label={t3(L("تتبع موقعي على الخريطة", "Suivre ma position", "Follow my position"))}
            active={follow}
            onClick={() => setFollow((f) => !f)}
          >
            <LocateFixed size={18} aria-hidden />
          </MapButton>
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        role="img"
        aria-label={t3(L(
          "خريطة تخطيطية لنقاط المشروع وموقع GPS",
          "Carte schématique des points du projet et de la position GPS",
          "Schematic map of project points and GPS position",
        ))}
        className="w-full touch-none select-none rounded-2xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onWheel={(e) => zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15)}
      >
        {gridEs.map((e) => {
          const x = projectToMap(effective, MAP_W, MAP_H, { e, n: effective.centerN }).x;
          return (
            <g key={`ge-${e}`}>
              <line x1={x} y1={0} x2={x} y2={MAP_H} stroke="var(--border)" strokeWidth={1} />
              <text x={x + 3} y={14} fontSize={11} fill="var(--dim)" className="num">
                {Math.round(e)}
              </text>
            </g>
          );
        })}
        {gridNs.map((n) => {
          const y = projectToMap(effective, MAP_W, MAP_H, { e: effective.centerE, n }).y;
          return (
            <g key={`gn-${n}`}>
              <line x1={0} y1={y} x2={MAP_W} y2={y} stroke="var(--border)" strokeWidth={1} />
              <text x={4} y={y - 3} fontSize={11} fill="var(--dim)" className="num">
                {Math.round(n)}
              </text>
            </g>
          );
        })}
        {track.length > 1 && (
          <path d={trackPath} fill="none" stroke="var(--accent-ink)" strokeWidth={2.5} strokeLinejoin="round" />
        )}
        {points.map((p) => {
          const px = projectToMap(effective, MAP_W, MAP_H, p);
          if (px.x < -30 || px.x > MAP_W + 30 || px.y < -30 || px.y > MAP_H + 30) return null;
          const isSelected = p.id === selectedId;
          return (
            <g
              key={p.id}
              onClick={() => onSelect(isSelected ? null : p.id)}
              className="cursor-pointer"
            >
              <circle cx={px.x} cy={px.y} r={16} fill="transparent" />
              <circle
                cx={px.x} cy={px.y} r={isSelected ? 8 : 6}
                fill={p.source === "gps" ? "var(--success)" : "var(--navy)"}
                stroke="var(--accent)" strokeWidth={isSelected ? 3.5 : 2}
              />
              {(showLabels || isSelected) && (
                <text
                  x={px.x + 10} y={px.y - 8} fontSize={13} fontWeight={700}
                  fill="var(--text)" className="num"
                >
                  {p.name}
                </text>
              )}
            </g>
          );
        })}
        {livePx && (
          <g>
            {accuracy !== null && accuracy > 0 && (
              <circle
                cx={livePx.x} cy={livePx.y}
                r={Math.max(4, accuracy * effective.scale)}
                fill="var(--success)" fillOpacity={0.14}
                stroke="var(--success)" strokeOpacity={0.55} strokeWidth={1.5}
              />
            )}
            <circle cx={livePx.x} cy={livePx.y} r={8} fill="var(--success)" stroke="#fff" strokeWidth={3} />
          </g>
        )}
        {/* North arrow + scale bar */}
        <g transform={`translate(${MAP_W - 34},30)`}>
          <polygon points="0,-16 7,8 0,2 -7,8" fill="var(--navy)" />
          <text x={0} y={24} textAnchor="middle" fontSize={13} fontWeight={800} fill="var(--text)">N</text>
        </g>
        <g transform={`translate(16,${MAP_H - 22})`}>
          <rect x={0} y={0} width={bar.px / 2} height={6} fill="var(--text)" />
          <rect x={bar.px / 2} y={0} width={bar.px / 2} height={6} fill="none" stroke="var(--text)" />
          <text x={0} y={-5} fontSize={12} fontWeight={700} fill="var(--text)" className="num">
            {bar.meters >= 1000 ? `${bar.meters / 1000} km` : `${bar.meters} m`}
          </text>
        </g>
      </svg>
      <p data-hint className="text-sm text-[var(--dim)]">
        {t3(L(
          "خريطة تخطيطية بإحداثيات UTM تعمل دون اتصال — اسحب للتحريك وقرّب بإصبعين، واضغط نقطة لعرضها. بلاطات الخرائط المصورة تحتاج إنترنت وليست مضمّنة.",
          "Carte schématique en UTM, hors ligne — glissez pour déplacer, pincez pour zoomer, touchez un point. Les tuiles cartographiques exigent internet et ne sont pas incluses.",
          "Schematic UTM map that works offline — drag to pan, pinch to zoom, tap a point. Photographic map tiles need internet and are not included.",
        ))}
      </p>
    </Card>
  );
}

function MapButton({
  label, active, onClick, children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-11 w-11 items-center justify-center rounded-full ring-1 active:scale-95 ${
        active
          ? "bg-[var(--success)] text-white ring-[var(--success)]"
          : "bg-[var(--surface)] ring-[var(--border)]"
      }`}
    >
      {children}
    </button>
  );
}
