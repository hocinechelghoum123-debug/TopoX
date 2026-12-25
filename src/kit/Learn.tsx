// Learn (formulas, daily quiz, training games), device simulators
// (level + total station) and the CSV/DXF/KML points converter.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Download, Gamepad2, GraduationCap, Lightbulb, RefreshCw, Save, X } from "lucide-react";
import { api } from "../api";
import { useT } from "../i18n";
import { csvCell, downloadText, fmt, latLonToUtm, parseNum, utmToLatLon, type State } from "../lib";
import {
  extractKmzKml, formatPointText, parsePointText, type PointOrder,
} from "../field/fieldTools";
import { Card, GhostButton, PrimaryButton, ResultRow, ScreenHeader, inputClass } from "../ui";
import { tri, type Tri } from "./ExtraCalcs";
import { entitiesToDxf } from "../minicad/MiniCad";

const L = (ar: string, fr: string, en: string): Tri => [ar, fr, en];
function useTri() {
  const { lang } = useT();
  return (x: Tri) => tri(lang, x);
}

// ---------------- Formulas ----------------
const FORMULAS: { title: Tri; formula: string; example: Tri; diagram: string }[] = [
  { title: L("المسافة والاتجاه", "Distance et gisement", "Distance & bearing"),
    formula: "D=√(ΔE²+ΔN²) · G=atan2(ΔE,ΔN)",
    example: L("ΔE=30, ΔN=40 ← D=50 m, G=36.87°", "ΔE=30, ΔN=40 → D=50 m, G=36,87°", "ΔE=30, ΔN=40 → D=50 m, G=36.87°"),
    diagram: "M10 70 L70 70 L70 15 Z" },
  { title: L("المساحة بالإحداثيات", "Surface par coordonnées", "Area by coordinates"),
    formula: "2A=|Σ(Ei·Ni+1 − Ei+1·Ni)|",
    example: L("مربع 10×10 ← 100 m²", "Carré 10×10 → 100 m²", "10×10 square → 100 m²"),
    diagram: "M15 15 H65 V65 H15 Z" },
  { title: L("الميزانية HI", "Nivellement HI", "Leveling HI"),
    formula: "HI=RL+BS · RL=HI−FS",
    example: L("RL=100, BS=1.25 ← HI=101.25", "RL=100, BS=1,25 → HI=101,25", "RL=100, BS=1.25 → HI=101.25"),
    diagram: "M5 60 H75 M40 60 V25 M25 25 H55" },
  { title: L("الميل", "Pente", "Slope"),
    formula: "Pente% = ΔZ/D × 100",
    example: L("ΔZ=2, D=50 ← 4%", "ΔZ=2, D=50 → 4%", "ΔZ=2, D=50 → 4%"),
    diagram: "M10 65 L70 65 L70 30 Z" },
  { title: L("المنحنى الدائري", "Courbe circulaire", "Circular curve"),
    formula: "T=R·tan(Δ/2) · L=R·Δ(rad)",
    example: L("R=100, Δ=40° ← T=36.40 m", "R=100, Δ=40° → T=36,40 m", "R=100, Δ=40° → T=36.40 m"),
    diagram: "M10 70 Q40 10 75 55" },
  { title: L("حجم الحفر والردم", "Cubatures déblai/remblai", "Cut & fill volume"),
    formula: "V=(A1+A2)/2 × D",
    example: L("A1=12, A2=18, D=20 ← 300 m³", "A1=12, A2=18, D=20 → 300 m³", "A1=12, A2=18, D=20 → 300 m³"),
    diagram: "M10 65 L30 30 H55 L75 65 Z" },
  { title: L("التاكيومتري", "Stadia", "Stadia"),
    formula: "D=100·s·cos²v",
    example: L("s=0.85, v=0 ← D=85 m", "s=0,85, v=0 → D=85 m", "s=0.85, v=0 → D=85 m"),
    diagram: "M15 65 L60 35 M60 20 V55" },
  { title: L("الكروية والانكسار", "Courbure et réfraction", "Curvature & refraction"),
    formula: "C≈0.068·D² (D km, C m)",
    example: L("D=1 km ← C≈68 mm", "D=1 km → C≈68 mm", "D=1 km → C≈68 mm"),
    diagram: "M5 55 Q40 35 75 55" },
];

// ---------------- Quiz ----------------
const QUIZ: { q: Tri; options: Tri[]; answer: number }[] = [
  { q: L("اتجاه الشرق تماماً؟", "Gisement plein est ?", "Bearing due east?"),
    options: [L("0°", "0°", "0°"), L("90°", "90°", "90°"), L("180°", "180°", "180°")], answer: 1 },
  { q: L("HI إذا RL=250.00 و BS=1.350؟", "HI si RL=250,00 et BS=1,350 ?", "HI if RL=250.00 and BS=1.350?"),
    options: [L("248.650", "248,650", "248.650"), L("251.350", "251,350", "251.350"), L("250.135", "250,135", "250.135")], answer: 1 },
  { q: L("مساحة مثلث قاعدة 20 وارتفاع 15؟", "Surface triangle base 20 hauteur 15 ?", "Triangle area base 20 height 15?"),
    options: [L("300 m²", "300 m²", "300 m²"), L("150 m²", "150 m²", "150 m²"), L("175 m²", "175 m²", "175 m²")], answer: 1 },
  { q: L("ميل 1:20 يساوي؟", "Pente 1:20 = ?", "Grade 1:20 equals?"),
    options: [L("2%", "2%", "2%"), L("5%", "5%", "5%"), L("20%", "20%", "20%")], answer: 1 },
  { q: L("مجموع زوايا مضلع خماسي؟", "Somme des angles d'un pentagone ?", "Sum of pentagon interior angles?"),
    options: [L("360°", "360°", "360°"), L("540°", "540°", "540°"), L("720°", "720°", "720°")], answer: 1 },
  { q: L("تصحيح الكروية عند 500 m تقريباً؟", "Courbure à 500 m ≈ ?", "Curvature at 500 m ≈ ?"),
    options: [L("2 mm", "2 mm", "2 mm"), L("17 mm", "17 mm", "17 mm"), L("68 mm", "68 mm", "68 mm")], answer: 1 },
  { q: L("الاتجاه العكسي لـ 45°؟", "Gisement inverse de 45° ?", "Back bearing of 45°?"),
    options: [L("135°", "135°", "135°"), L("225°", "225°", "225°"), L("315°", "315°", "315°")], answer: 1 },
  { q: L("حجم مخروط R=3 و h=4؟", "Volume cône R=3 h=4 ?", "Cone volume R=3, h=4?"),
    options: [L("37.7 m³", "37,7 m³", "37.7 m³"), L("113 m³", "113 m³", "113 m³"), L("28.3 m³", "28,3 m³", "28.3 m³")], answer: 0 },
];

export function LearnScreen({ onBack }: { onBack: () => void }) {
  const t3 = useTri();
  const [tab, setTab] = useState<"formulas" | "quiz" | "games">("formulas");
  const chip = (a: boolean) => `rounded-full px-4 py-2 font-bold ring-1 active:scale-95 ${
    a ? "bg-[var(--navy)] text-[var(--on-navy)] ring-[var(--navy)]" : "bg-[var(--surface)] ring-[var(--border)]"}`;
  return (
    <div className="space-y-4">
      <ScreenHeader title={t3(L("تعلّم وطوّر نفسك", "Apprendre et progresser", "Learn & improve"))}
        subtitle={t3(L("قوانين، اختبار يومي، ساحة تدريب", "Formules, quiz quotidien, entraînement", "Formulas, daily quiz, training field"))}
        onBack={onBack} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Learn">
        <button type="button" role="tab" aria-selected={tab === "formulas"} className={chip(tab === "formulas")} onClick={() => setTab("formulas")}>
          <GraduationCap size={16} aria-hidden className="me-1 inline" />{t3(L("القوانين", "Formules", "Formulas"))}
        </button>
        <button type="button" role="tab" aria-selected={tab === "quiz"} className={chip(tab === "quiz")} onClick={() => setTab("quiz")}>
          <Lightbulb size={16} aria-hidden className="me-1 inline" />{t3(L("اختبار اليوم", "Quiz du jour", "Daily quiz"))}
        </button>
        <button type="button" role="tab" aria-selected={tab === "games"} className={chip(tab === "games")} onClick={() => setTab("games")}>
          <Gamepad2 size={16} aria-hidden className="me-1 inline" />{t3(L("ساحة التدريب", "Terrain d'entraînement", "Training field"))}
        </button>
      </div>
      {tab === "formulas" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {FORMULAS.map((f, i) => (
            <Card key={i} className="space-y-2">
              <div className="flex items-start gap-3">
                <svg viewBox="0 0 80 80" className="h-16 w-16 shrink-0 rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
                  <path d={f.diagram} fill="none" stroke="var(--navy-2)" strokeWidth="2.5" strokeLinejoin="round" />
                </svg>
                <div className="min-w-0">
                  <p className="font-bold">{t3(f.title)}</p>
                  <p dir="ltr" className="num text-left text-sm font-semibold text-[var(--accent-ink)]">{f.formula}</p>
                  <p className="text-sm text-[var(--dim)]">{t3(f.example)}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {tab === "quiz" && <DailyQuiz />}
      {tab === "games" && <TrainingGames />}
    </div>
  );
}

function DailyQuiz() {
  const t3 = useTri();
  const today = new Date().toISOString().slice(0, 10);
  const seed = [...today].reduce((a, c) => a + c.charCodeAt(0), 0);
  const questions = useMemo(() =>
    [0, 1, 2, 3, 4].map((i) => QUIZ[(seed + i * 3) % QUIZ.length]!), [seed]);
  const [answers, setAnswers] = useState<(number | null)[]>(Array(5).fill(null));
  const [savedScore, setSavedScore] = useState<string | null>(() => {
    try { return localStorage.getItem(`topox-quiz-${today}`); } catch { return null; }
  });
  const done = answers.every((a) => a !== null);
  const score = answers.filter((a, i) => a === questions[i]?.answer).length;
  return (
    <div className="space-y-3">
      {savedScore !== null && (
        <p role="status" className="rounded-xl bg-[var(--surface-alt)] px-3 py-2 font-semibold ring-1 ring-[var(--border)]">
          {t3(L("نتيجتك المحفوظة اليوم", "Votre score du jour", "Your saved score today"))}: {savedScore}/5
        </p>
      )}
      {questions.map((q, qi) => (
        <Card key={qi} className="space-y-2">
          <p className="font-bold">{qi + 1}. {t3(q.q)}</p>
          <div className="grid gap-2">
            {q.options.map((opt, oi) => {
              const picked = answers[qi] === oi;
              const correct = done && oi === q.answer;
              return (
                <button key={oi} type="button" aria-pressed={picked}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-start font-semibold ring-1 active:scale-[0.99] ${
                    correct ? "bg-[var(--success)]/15 ring-[var(--success)]"
                      : picked ? "bg-[var(--accent)]/25 ring-[var(--accent)]" : "ring-[var(--border)]"}`}
                  onClick={() => setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)))}>
                  {done && correct && <Check size={17} aria-hidden />}
                  {done && picked && !correct && <X size={17} aria-hidden />}
                  {t3(opt)}
                </button>
              );
            })}
          </div>
        </Card>
      ))}
      {done && (
        <PrimaryButton onClick={() => {
          try {
            localStorage.setItem(`topox-quiz-${today}`, String(score));
            const days = JSON.parse(localStorage.getItem("topox-quiz-days") ?? "[]") as string[];
            if (!days.includes(today)) localStorage.setItem("topox-quiz-days", JSON.stringify([...days, today]));
          } catch { /* storage unavailable */ }
          setSavedScore(String(score));
        }}>
          <Save size={18} aria-hidden />
          {t3(L("حفظ النتيجة", "Enregistrer le score", "Save score"))} — {score}/5
        </PrimaryButton>
      )}
    </div>
  );
}

function TrainingGames() {
  const t3 = useTri();
  const [round, setRound] = useState(0);
  const targetAngle = useMemo(() => 20 + ((round * 37 + 53) % 140), [round]);
  const targetBearing = useMemo(() => (round * 71 + 128) % 360, [round]);
  const staffTrue = useMemo(() => 0.4 + ((round * 29 + 17) % 220) / 100, [round]);
  const [angleGuess, setAngleGuess] = useState("90");
  const [bearingGuess, setBearingGuess] = useState("0");
  const [staffGuess, setStaffGuess] = useState("1.500");
  const [feedback, setFeedback] = useState("");
  const check = (guess: number, target: number, tol: number, unit: string) => {
    const diff = Math.abs(guess - target);
    setFeedback(diff <= tol
      ? `✓ ${t3(L("أحسنت!", "Bravo !", "Well done!"))} ${fmt(target, 2)}${unit}`
      : `✗ ${t3(L("الصحيح", "Correct", "Correct"))}: ${fmt(target, 2)}${unit} · Δ ${fmt(diff, 2)}${unit}`);
  };
  return (
    <div className="space-y-3">
      <Card className="space-y-2">
        <p className="font-bold">{t3(L("لعبة تقدير الزاوية", "Estimer l'angle", "Estimate the angle"))}</p>
        <svg viewBox="0 0 200 110" className="w-full rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
          <line x1="30" y1="95" x2="180" y2="95" stroke="var(--navy-2)" strokeWidth="3" />
          <line x1="30" y1="95" x2={30 + 140 * Math.cos((targetAngle * Math.PI) / 180)}
            y2={95 - 140 * Math.sin((targetAngle * Math.PI) / 180)} stroke="#b45309" strokeWidth="3" />
          <circle cx="30" cy="95" r="5" fill="var(--navy)" />
        </svg>
        <div className="flex gap-2">
          <input aria-label={t3(L("تقدير الزاوية بالدرجات", "Angle estimé °", "Angle guess °"))}
            inputMode="decimal" dir="ltr" value={angleGuess} onChange={(e) => setAngleGuess(e.target.value)}
            className={`${inputClass} num`} />
          <PrimaryButton onClick={() => check(parseNum(angleGuess), targetAngle, 5, "°")}>
            {t3(L("تحقق", "Vérifier", "Check"))}
          </PrimaryButton>
        </div>
      </Card>
      <Card className="space-y-2">
        <p className="font-bold">{t3(L("لعبة الاتجاه على البوصلة", "Gisement à la boussole", "Compass bearing"))}</p>
        <svg viewBox="0 0 160 160" className="mx-auto w-44 rounded-full bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
          <circle cx="80" cy="80" r="72" fill="none" stroke="var(--border)" strokeWidth="2" />
          <text x="80" y="20" textAnchor="middle" fontWeight="bold" fill="var(--text)">N</text>
          <line x1="80" y1="80" x2={80 + 62 * Math.sin((targetBearing * Math.PI) / 180)}
            y2={80 - 62 * Math.cos((targetBearing * Math.PI) / 180)} stroke="#be123c" strokeWidth="3.5" />
          <circle cx="80" cy="80" r="5" fill="var(--navy)" />
        </svg>
        <div className="flex gap-2">
          <input aria-label={t3(L("تقدير الاتجاه بالدرجات", "Gisement estimé °", "Bearing guess °"))}
            inputMode="decimal" dir="ltr" value={bearingGuess} onChange={(e) => setBearingGuess(e.target.value)}
            className={`${inputClass} num`} />
          <PrimaryButton onClick={() => {
            const g = parseNum(bearingGuess);
            const diff = Math.min(Math.abs(g - targetBearing), 360 - Math.abs(g - targetBearing));
            setFeedback(diff <= 10 ? `✓ ${fmt(targetBearing, 0)}°` : `✗ ${fmt(targetBearing, 0)}° · Δ ${fmt(diff, 0)}°`);
          }}>{t3(L("تحقق", "Vérifier", "Check"))}</PrimaryButton>
        </div>
      </Card>
      <Card className="space-y-2">
        <p className="font-bold">{t3(L("لعبة قراءة المسطرة", "Lire la mire", "Read the staff"))}</p>
        <svg viewBox="0 0 200 90" className="w-full rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
          <rect x="90" y="5" width="20" height="80" fill="#fff" stroke="var(--border)" />
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x="90" y={5 + i * 10} width="20" height="5" fill={i % 2 ? "#111" : "#dc2626"} />
          ))}
          <line x1="10" y1={85 - (staffTrue / 3) * 80} x2="190" y2={85 - (staffTrue / 3) * 80}
            stroke="var(--navy-2)" strokeWidth="2.5" />
          <text x="14" y={80 - (staffTrue / 3) * 80} fontWeight="bold" fill="var(--text)">HI</text>
        </svg>
        <div className="flex gap-2">
          <input aria-label={t3(L("قراءة المسطرة بالمتر", "Lecture mire m", "Staff reading m"))}
            inputMode="decimal" dir="ltr" value={staffGuess} onChange={(e) => setStaffGuess(e.target.value)}
            className={`${inputClass} num`} />
          <PrimaryButton onClick={() => check(parseNum(staffGuess), staffTrue, 0.05, " m")}>
            {t3(L("تحقق", "Vérifier", "Check"))}
          </PrimaryButton>
        </div>
      </Card>
      {feedback && <p role="status" className="num text-center font-bold">{feedback}</p>}
      <GhostButton onClick={() => { setRound((r) => r + 1); setFeedback(""); }}>
        <RefreshCw size={17} aria-hidden /> {t3(L("جولة جديدة", "Nouvelle manche", "New round"))}
      </GhostButton>
    </div>
  );
}

// ---------------- Simulators ----------------
export function SimulatorScreen({ kind, onBack }: { kind: "level" | "total-station"; onBack: () => void }) {
  const t3 = useTri();
  const [rl, setRl] = useState(100);
  const [bs, setBs] = useState(1.25);
  const [fs, setFs] = useState(0.85);
  const [az, setAz] = useState(45);
  const [dist, setDist] = useState(60);
  const [targetE, setTargetE] = useState(45);
  const [targetN, setTargetN] = useState(45);
  const slider = (label: string, value: number, set: (n: number) => void,
    min: number, max: number, step: number, unit: string) => (
    <label className="block">
      <span className="mb-1 flex justify-between text-sm font-semibold">
        <span>{label}</span><span className="num">{fmt(value, step < 0.1 ? 3 : 1)} {unit}</span>
      </span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onChange={(e) => set(Number(e.target.value))} className="w-full accent-[var(--navy-2)]" dir="ltr" />
    </label>
  );
  if (kind === "level") {
    const hi = rl + bs;
    return (
      <div className="space-y-4">
        <ScreenHeader title={t3(L("محاكي الميزان", "Simulateur de niveau", "Level simulator"))}
          subtitle={t3(L("حرّك القراءات وراقب المنسوب", "Déplacez les lectures", "Move the readings, watch the level"))} onBack={onBack} />
        <Card className="space-y-3">
          <svg viewBox="0 0 320 150" className="w-full rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
            <line x1="20" y1="130" x2="300" y2="130" stroke="var(--dim)" strokeWidth="2" />
            <rect x="45" y={130 - bs * 35} width="10" height={bs * 35} fill="#dc2626" />
            <rect x="265" y={130 - fs * 35} width="10" height={fs * 35} fill="#1d4ed8" />
            <path d="M160 130 L145 95 H175 Z" fill="var(--navy-2)" />
            <rect x="138" y="82" width="44" height="14" rx="4" fill="#f5c400" />
            <line x1="50" y1={130 - bs * 35} x2="270" y2={130 - fs * 35} stroke="var(--navy-2)" strokeDasharray="5 4" strokeWidth="2" />
            <text x="38" y="146" fontSize="11" fill="var(--text)">BS</text>
            <text x="258" y="146" fontSize="11" fill="var(--text)">FS</text>
          </svg>
          {slider("RL (m)", rl, setRl, 90, 110, 0.5, "m")}
          {slider(t3(L("القراءة الخلفية BS", "Lecture arrière BS", "Backsight BS")), bs, setBs, 0.1, 3, 0.005, "m")}
          {slider(t3(L("القراءة الأمامية FS", "Lecture avant FS", "Foresight FS")), fs, setFs, 0.1, 3, 0.005, "m")}
          <ResultRow label="HI = RL + BS" value={`${fmt(hi, 3)} m`} />
          <ResultRow label={t3(L("منسوب النقطة الأمامية", "Cote du point avant", "Foresight point level"))}
            value={`${fmt(hi - fs, 3)} m`} strong />
          <ResultRow label={t3(L("فرق المنسوب", "Dénivelée", "Height difference"))} value={`${fmt(bs - fs, 3)} m`} />
        </Card>
      </div>
    );
  }
  const pE = dist * Math.sin((az * Math.PI) / 180);
  const pN = dist * Math.cos((az * Math.PI) / 180);
  const dE = targetE - pE; const dN = targetN - pN;
  return (
    <div className="space-y-4">
      <ScreenHeader title={t3(L("محاكي المحطة الشاملة", "Simulateur station totale", "Total station simulator"))}
        subtitle={t3(L("اتجاه ومسافة ← إحداثيات وتوقيع", "Gisement + distance → coordonnées", "Bearing + distance → coordinates & stakeout"))} onBack={onBack} />
      <Card className="space-y-3">
        <svg viewBox="0 0 320 220" className="w-full rounded-xl bg-[var(--surface-alt)] ring-1 ring-[var(--border)]" aria-hidden>
          <circle cx="160" cy="190" r="7" fill="var(--navy)" />
          <text x="160" y="212" textAnchor="middle" fontSize="11" fill="var(--text)">STN</text>
          <line x1="160" y1="190" x2="160" y2="15" stroke="var(--dim)" strokeDasharray="4 4" />
          <text x="168" y="24" fontWeight="bold" fill="var(--text)">N</text>
          <line x1="160" y1="190" x2={160 + pE * 1.4} y2={190 - pN * 1.4} stroke="#b45309" strokeWidth="3" />
          <circle cx={160 + pE * 1.4} cy={190 - pN * 1.4} r="6" fill="#b45309" />
          <circle cx={160 + targetE * 1.4} cy={190 - targetN * 1.4} r="7" fill="none" stroke="#be123c" strokeWidth="2.5" />
          <text x={168 + targetE * 1.4} y={186 - targetN * 1.4} fontSize="11" fill="#be123c">TARGET</text>
        </svg>
        {slider(t3(L("الاتجاه °", "Gisement °", "Bearing °")), az, setAz, 0, 359, 1, "°")}
        {slider(t3(L("المسافة (m)", "Distance (m)", "Distance (m)")), dist, setDist, 1, 120, 0.5, "m")}
        {slider(t3(L("هدف التوقيع E", "Cible E", "Stakeout target E")), targetE, setTargetE, -80, 80, 1, "m")}
        {slider(t3(L("هدف التوقيع N", "Cible N", "Stakeout target N")), targetN, setTargetN, -20, 120, 1, "m")}
        <ResultRow label={t3(L("إحداثيات العاكس ΔE / ΔN", "Prisme ΔE / ΔN", "Prism ΔE / ΔN"))}
          value={`${fmt(pE, 3)} / ${fmt(pN, 3)} m`} strong />
        <ResultRow label={t3(L("للوصول للهدف: حرّك ΔE / ΔN", "Vers la cible : ΔE / ΔN", "To reach target move ΔE / ΔN"))}
          value={`${fmt(dE, 3)} / ${fmt(dN, 3)} m`} strong />
        <ResultRow label={t3(L("المسافة المتبقية للهدف", "Distance restante", "Remaining distance"))}
          value={`${fmt(Math.hypot(dE, dN), 3)} m`} />
      </Card>
    </div>
  );
}

// ---------------- Data converter ----------------
interface ConvPoint { name: string; e: number; n: number; z: number | null; }
export function parsePointsCsv(text: string): ConvPoint[] {
  // Space/comma/semicolon/tab, P E N Z variants, headers, decimal commas.
  return parsePointText(text, "auto").map((p) => ({
    name: p.name, e: p.e, n: p.n, z: p.z,
  }));
}
export function pointsToKml(points: ConvPoint[], zone = 31): string {
  const marks = points.map((p) => {
    const ll = utmToLatLon(zone, "N", p.e, p.n);
    return `  <Placemark><name>${p.name}</name><Point><coordinates>${ll.lon.toFixed(8)},${ll.lat.toFixed(8)},${p.z ?? 0}</coordinates></Point></Placemark>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>TOPOX points</name>\n${marks}\n</Document></kml>`;
}
export function parseKmlPoints(text: string, zone = 31): ConvPoint[] {
  const out: ConvPoint[] = [];
  const re = /<Placemark>[\s\S]*?(?:<name>([^<]*)<\/name>)?[\s\S]*?<coordinates>([^<]+)<\/coordinates>[\s\S]*?<\/Placemark>/g;
  let m = re.exec(text);
  while (m !== null) {
    const [lon, lat, z] = (m[2] ?? "").trim().split(",").map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      const utm = latLonToUtm(lat ?? 0, lon ?? 0, zone);
      out.push({ name: (m[1] ?? `P${out.length + 1}`).trim() || `P${out.length + 1}`,
        e: utm.easting, n: utm.northing, z: Number.isFinite(z) ? (z ?? null) : null });
    }
    m = re.exec(text);
  }
  return out;
}

export function ConverterScreen({ state, onBack }: { state: State; onBack: () => void }) {
  const t3 = useTri();
  const [text, setText] = useState("P1,500100.250,4056100.500,812.40\nP2,500145.800,4056148.200,813.10\nP3,500190.000,4056090.750,811.85");
  const [status, setStatus] = useState("");
  const [projectId, setProjectId] = useState<number | "">(state.projects[0]?.id ?? "");
  const [txtOrder, setTxtOrder] = useState<PointOrder>("PENZ");
  const queryClient = useQueryClient();
  const points = useMemo(() => (text.includes("<kml") || text.includes("<Placemark")
    ? parseKmlPoints(text) : parsePointsCsv(text)), [text]);
  const importMut = useMutation({
    mutationFn: () => api.importPoints({
      projectId: projectId === "" ? null : projectId,
      newProjectName: projectId === "" ? "Data Converter" : null,
      points: points.slice(0, 5000).map((p) => ({ name: p.name.slice(0, 40), e: p.e, n: p.n, z: p.z, code: null, layer: null })),
    }),
    onSuccess: (r) => { setStatus(`${t3(L("استُوردت النقاط", "Points importés", "Points imported"))}: ${r.count}`);
      void queryClient.invalidateQueries({ queryKey: ["state"] }); },
    onError: () => setStatus(t3(L("تعذّر الاستيراد", "Échec d'import", "Import failed"))),
  });
  return (
    <div className="space-y-4">
      <ScreenHeader title={t3(L("محول البيانات", "Convertisseur de données", "Data converter"))}
        subtitle="TXT/CSV ↔ DXF ↔ KML/KMZ (UTM 31N)" onBack={onBack} />
      <Card className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">
            {t3(L("الصق نقاط TXT/CSV (P E N Z ومتغيراتها) أو KML", "Collez des points TXT/CSV (P E N Z et variantes) ou KML", "Paste TXT/CSV points (P E N Z variants) or KML"))}
          </span>
          <textarea dir="ltr" rows={7} aria-label="TXT / CSV / KML points" value={text}
            onChange={(e) => setText(e.target.value)}
            className="num w-full rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-left ring-1 ring-[var(--border)]" />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t3(L("أو اختر ملفاً", "Ou choisissez un fichier", "Or pick a file"))}</span>
          <input type="file" accept=".csv,.txt,.kml,.kmz" aria-label={t3(L("ملف نقاط", "Fichier de points", "Points file"))}
            className={inputClass}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (/\.kmz$/i.test(file.name)) {
                void file.arrayBuffer()
                  .then((buf) => extractKmzKml(new Uint8Array(buf)))
                  .then(setText)
                  .catch(() => setStatus(t3(L(
                    "تعذّرت قراءة KMZ.", "Lecture KMZ impossible.", "Could not read the KMZ.",
                  ))));
              } else {
                void file.text().then(setText);
              }
            }} />
        </label>
        <p role="status" className="font-semibold">
          {points.length} {t3(L("نقطة صالحة", "points valides", "valid points"))}
        </p>
        {points.length > 0 && (
          <div className="max-h-44 overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-[var(--dim)]"><th className="text-start">Name</th><th className="text-start">E</th><th className="text-start">N</th><th className="text-start">Z</th></tr></thead>
              <tbody>{points.slice(0, 50).map((p, i) => (
                <tr key={i} className="num border-t border-[var(--border)]/60">
                  <td className="py-1 font-bold">{p.name}</td><td>{fmt(p.e, 3)}</td><td>{fmt(p.n, 3)}</td>
                  <td>{p.z !== null ? fmt(p.z, 3) : "—"}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">
            {t3(L("ترتيب أعمدة TXT", "Ordre des colonnes TXT", "TXT column order"))}
          </span>
          <select aria-label={t3(L("ترتيب أعمدة TXT", "Ordre des colonnes TXT", "TXT column order"))}
            value={txtOrder} onChange={(e) => setTxtOrder(e.target.value as PointOrder)}
            className={`${inputClass} num`}>
            <option value="PENZ">P E N Z</option>
            <option value="PNEZ">P N E Z</option>
            <option value="ENZ">E N Z</option>
            <option value="NEZ">N E Z</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <GhostButton disabled={points.length === 0} onClick={() => downloadText("topox-points.csv",
            ["name,E,N,Z", ...points.map((p) => `${csvCell(p.name)},${p.e},${p.n},${p.z ?? ""}`)].join("\n"), "text/csv")}>
            <Download size={17} aria-hidden /> CSV
          </GhostButton>
          <GhostButton disabled={points.length === 0} onClick={() => downloadText("topox-points.txt",
            formatPointText(points, txtOrder, 3), "text/plain;charset=utf-8")}>
            <Download size={17} aria-hidden /> TXT
          </GhostButton>
          <GhostButton disabled={points.length === 0} onClick={() => downloadText("topox-points.dxf",
            entitiesToDxf(points.map((p, i) => ({ id: i + 1, kind: "point" as const,
              pts: [{ x: p.e, y: p.n }], text: p.name, layer: "POINTS" })),
              [{ name: "POINTS", color: "#b45309", visible: true }]), "application/dxf")}>
            <Download size={17} aria-hidden /> DXF
          </GhostButton>
          <GhostButton disabled={points.length === 0} onClick={() => downloadText("topox-points.kml",
            pointsToKml(points), "application/vnd.google-earth.kml+xml")}>
            <Download size={17} aria-hidden /> KML
          </GhostButton>
        </div>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t3(L("استيراد إلى مشروع", "Importer vers un projet", "Import to project"))}</span>
          <select aria-label={t3(L("المشروع", "Projet", "Project"))} value={projectId}
            onChange={(e) => setProjectId(e.target.value === "" ? "" : Number(e.target.value))} className={inputClass}>
            <option value="">{t3(L("مشروع جديد", "Nouveau projet", "New project"))}</option>
            {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <PrimaryButton disabled={points.length === 0 || importMut.isPending} onClick={() => importMut.mutate()}>
          <Save size={18} aria-hidden /> {t3(L("استيراد النقاط للمشروع", "Importer les points", "Import points to project"))}
        </PrimaryButton>
        {status && <p role="status" className="text-sm font-semibold text-[var(--success)]">{status}</p>}
      </Card>
    </div>
  );
}
