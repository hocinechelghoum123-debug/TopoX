// Extended Surveyor's Kit calculators — spec-driven screens with
// trilingual labels, formula, worked diagram strip and report saving.
import { useMemo, useState, type ReactNode } from "react";
import { useT, type Lang } from "../i18n";
import { fmt, parseNum } from "../lib";
import { Card, ResultRow } from "../ui";
import { DataTable, FormulaBox, MethodNote, NumField, StepsBox } from "../calculators/shared";
import type { BarFn } from "../calculators/types";
import * as M from "./math";

export type Tri = [string, string, string]; // ar, fr, en
export const tri = (lang: Lang, t: Tri) => (lang === "fr" ? t[1] : lang === "en" ? t[2] : t[0]);

interface FieldSpec { key: string; label: Tri; def: string; }
interface ResultRowSpec { label: Tri; value: string; strong?: boolean; }
interface CalcSpec {
  title: Tri; desc: Tri; formula: string; note: Tri;
  fields: FieldSpec[];
  lines?: { label: Tri; def: string; hint: Tri };
  compute: (v: Record<string, number>, lines: number[][]) =>
    { rows: ResultRowSpec[]; table?: { head: string[]; rows: (string | number)[][] } } | null;
}

const f3 = (n: number) => fmt(n, 3);
const row = (label: Tri, value: string, strong = false): ResultRowSpec => ({ label, value, strong });

export const EXTRA_SPECS: Record<string, CalcSpec> = {
  "level-book": {
    title: ["دفتر الميزانية", "Carnet de nivellement", "Level book"],
    desc: ["BS / IS / FS مع فحص الإغلاق", "BS / IS / FS avec contrôle", "BS / IS / FS with closure check"],
    formula: "HI = RL + BS · RL = HI − FS · ΣBS − ΣFS = RLend − RLstart",
    note: ["سطر لكل نقطة: BS,IS,FS — اترك الخانة فارغة بـ - . أول سطر BS وآخر سطر FS.",
      "Une ligne par point : BS,IS,FS — « - » si vide.", "One line per point: BS,IS,FS — use - when empty."],
    fields: [
      { key: "start", label: ["منسوب البداية RL (m)", "Cote de départ (m)", "Start RL (m)"], def: "100.000" },
      { key: "end", label: ["منسوب الإغلاق المعلوم (اختياري)", "Cote de fermeture connue (optionnel)", "Known closing RL (optional)"], def: "" },
    ],
    lines: { label: ["القراءات BS,IS,FS", "Lectures BS,IS,FS", "Readings BS,IS,FS"],
      def: "1.250,-,-\n-,-,0.850\n1.100,-,-\n-,1.400,-\n-,-,0.620",
      hint: ["BS خلفية · IS وسطى · FS أمامية", "BS arrière · IS intermédiaire · FS avant", "BS back · IS intermediate · FS fore"] },
    compute: (v, lines) => {
      const rows = lines.map((l) => ({
        bs: Number.isFinite(l[0]) ? (l[0] ?? null) : null,
        is: Number.isFinite(l[1]) ? (l[1] ?? null) : null,
        fs: Number.isFinite(l[2]) ? (l[2] ?? null) : null,
      }));
      if (rows.length < 2 || rows[0]?.bs === null) return null;
      if (rows[rows.length - 1]?.fs === null) return null;
      if (rows.some((r) => r.bs === null && r.is === null && r.fs === null)) return null;
      const r = M.levelBook(v.start ?? 0, rows, Number.isFinite(v.end) ? v.end : undefined);
      return {
        rows: [
          row(["ΣBS", "ΣBS", "ΣBS"], f3(r.sumBs)),
          row(["ΣFS", "ΣFS", "ΣFS"], f3(r.sumFs)),
          row(["فحص الحساب (يجب 0)", "Contrôle arithmétique (=0)", "Arithmetic check (=0)"], fmt(r.riseFallCheck, 4)),
          ...(Number.isFinite(v.end)
            ? [row(["خطأ الإغلاق (m)", "Erreur de fermeture (m)", "Misclosure (m)"], fmt(r.misclose, 4), true)] : []),
        ],
        table: { head: ["#", "HI (m)", "RL (m)"],
          rows: r.levels.map((rl, i) => [i + 1, r.his[i] != null ? f3(r.his[i] ?? 0) : "—", f3(rl)]) },
      };
    },
  },
  "two-peg": {
    title: ["فحص الليفل Two-Peg", "Test des deux piquets", "Two-peg test"],
    desc: ["خطأ خط النظر وتصحيح القراءة", "Erreur de collimation", "Collimation error & correction"],
    formula: "True Δ = aMid − bMid · Error = (aNear − bNear) − True Δ",
    note: ["قراءات قرب A ثم من المنتصف بين الوتدين.", "Lectures près de A puis au milieu.", "Readings near A, then midway."],
    fields: [
      { key: "aNear", label: ["قراءة A قرب A", "Lecture A près de A", "Staff A near A"], def: "1.420" },
      { key: "bNear", label: ["قراءة B قرب A", "Lecture B près de A", "Staff B near A"], def: "1.185" },
      { key: "aMid", label: ["قراءة A من المنتصف", "Lecture A au milieu", "Staff A midway"], def: "1.310" },
      { key: "bMid", label: ["قراءة B من المنتصف", "Lecture B au milieu", "Staff B midway"], def: "1.080" },
      { key: "dist", label: ["المسافة A–B (m)", "Distance A–B (m)", "Distance A–B (m)"], def: "60" },
    ],
    compute: (v) => {
      if ((v.dist ?? 0) <= 0) return null;
      const r = M.twoPeg(v.aNear ?? 0, v.bNear ?? 0, v.aMid ?? 0, v.bMid ?? 0, v.dist ?? 0);
      return { rows: [
        row(["الفرق الحقيقي (m)", "Différence vraie (m)", "True difference (m)"], f3(r.trueDiff)),
        row(["الخطأ عند B (mm)", "Erreur en B (mm)", "Error at B (mm)"], fmt(r.errorAtB * 1000, 1), true),
        row(["الخطأ لكل متر (mm/m)", "Erreur par mètre (mm/m)", "Error per metre (mm/m)"], fmt(r.errorPerM * 1000, 3)),
        row(["قراءة B المصححة", "Lecture B corrigée", "Corrected B reading"], f3(r.correctedB), true),
      ] };
    },
  },
  "grid-leveling": {
    title: ["الميزانية الشبكية", "Nivellement en grille", "Grid leveling"],
    desc: ["حجوم حفر/ردم من شبكة مناسيب", "Volumes depuis une grille de cotes", "Cut/fill from a level grid"],
    formula: "V = Σ cell triangles × mean depth vs design level",
    note: ["سطر لكل صف شبكة، المناسيب مفصولة بفواصل.", "Une ligne par rangée, cotes séparées par virgules.", "One line per grid row, levels comma-separated."],
    fields: [
      { key: "sx", label: ["تباعد الشبكة X (m)", "Pas grille X (m)", "Grid spacing X (m)"], def: "10" },
      { key: "sy", label: ["تباعد الشبكة Y (m)", "Pas grille Y (m)", "Grid spacing Y (m)"], def: "10" },
      { key: "design", label: ["منسوب التصميم (m)", "Cote projet (m)", "Design level (m)"], def: "100.000" },
    ],
    lines: { label: ["مناسيب الشبكة", "Cotes de la grille", "Grid levels"],
      def: "101.2,101.0,100.8\n100.9,100.6,100.4\n100.5,100.2,99.9",
      hint: ["صفوف متساوية الطول", "Rangées de même longueur", "Equal-length rows"] },
    compute: (v, lines) => {
      if (lines.length < 2 || (lines[0]?.length ?? 0) < 2) return null;
      if ((v.sx ?? 0) <= 0 || (v.sy ?? 0) <= 0) return null;
      if (lines.some((l) => l.length !== lines[0]?.length || l.some((x) => !Number.isFinite(x)))) return null;
      const r = M.gridVolume(lines, v.sx ?? 0, v.sy ?? 0, v.design ?? 0);
      return { rows: [
        row(["حجم الحفر (m³)", "Déblai (m³)", "Cut volume (m³)"], fmt(r.cut, 2), true),
        row(["حجم الردم (m³)", "Remblai (m³)", "Fill volume (m³)"], fmt(r.fill, 2), true),
        row(["الصافي حفر−ردم (m³)", "Net déblai−remblai (m³)", "Net cut−fill (m³)"], fmt(r.net, 2)),
      ] };
    },
  },
  "profile-grade": {
    title: ["المقطع الطولي وخط التصميم", "Profil en long + ligne de projet", "Profile + grade line"],
    desc: ["منسوب التصميم وعمق الحفر/الردم", "Cote projet et profondeur", "Design level & cut/fill depth"],
    formula: "Design = Z0 + (chainage − ch0) × grade%",
    note: ["سطر لكل نقطة: التسلسل,منسوب الأرض.", "Une ligne par point : chaînage,cote terrain.", "One line per point: chainage,ground level."],
    fields: [
      { key: "ch0", label: ["تسلسل البداية (m)", "Chaînage de départ (m)", "Start chainage (m)"], def: "0" },
      { key: "z0", label: ["منسوب التصميم عند البداية", "Cote projet au départ", "Design level at start"], def: "100.000" },
      { key: "grade", label: ["الميل (%)", "Pente (%)", "Grade (%)"], def: "1.5" },
    ],
    lines: { label: ["التسلسل,منسوب الأرض", "Chaînage,cote terrain", "Chainage,ground level"],
      def: "0,100.42\n20,100.85\n40,101.30\n60,101.10\n80,101.65",
      hint: ["+ عمق = حفر · − = ردم", "+ = déblai · − = remblai", "+ = cut · − = fill"] },
    compute: (v, lines) => {
      const pts = lines.filter((l) => l.length >= 2).map((l) => ({ chainage: l[0] ?? 0, ground: l[1] ?? 0 }));
      if (pts.length === 0) return null;
      const r = M.profileGrade(pts, v.ch0 ?? 0, v.z0 ?? 0, v.grade ?? 0);
      return { rows: [row(["عدد النقاط", "Points", "Points"], String(r.length))],
        table: { head: ["Ch.", "Ground", "Design", "Depth"],
          rows: r.map((p) => [M.formatChainage(p.chainage), f3(p.ground), f3(p.design), fmt(p.depth, 3)]) } };
    },
  },
  "link-traverse": {
    title: ["الترافيرس الرابط", "Polygonale rattachée", "Link traverse"],
    desc: ["بين نقطتين معلومتين + Bowditch", "Entre deux points connus + Bowditch", "Between two known points + Bowditch"],
    formula: "ΣΔE, ΣΔN vs known Δ · correction ∝ distance (Bowditch)",
    note: ["سطر لكل ضلع: الاتجاه° , المسافة.", "Une ligne par côté : gisement°,distance.", "One line per leg: bearing°,distance."],
    fields: [
      { key: "e1", label: ["E البداية", "E départ", "Start E"], def: "500000" },
      { key: "n1", label: ["N البداية", "N départ", "Start N"], def: "4056000" },
      { key: "e2", label: ["E النهاية المعلومة", "E arrivée connue", "Known end E"], def: "500180" },
      { key: "n2", label: ["N النهاية المعلومة", "N arrivée connue", "Known end N"], def: "4056120" },
    ],
    lines: { label: ["الاتجاه°,المسافة", "Gisement°,distance", "Bearing°,distance"],
      def: "45,120.50\n80,95.25\n20,60.10",
      hint: ["الاتجاه بالدرجات العشرية من الشمال", "Gisement décimal depuis le nord", "Decimal bearing from north"] },
    compute: (v, lines) => {
      const legs = lines.filter((l) => l.length >= 2).map((l) => ({ bearingDeg: l[0] ?? 0, distance: l[1] ?? 0 }));
      if (legs.length === 0 || legs.some((l) => !(l.distance > 0))) return null;
      const r = M.linkTraverse({ e: v.e1 ?? 0, n: v.n1 ?? 0 }, { e: v.e2 ?? 0, n: v.n2 ?? 0 }, legs);
      return { rows: [
        row(["خطأ الإغلاق (m)", "Erreur de fermeture (m)", "Misclosure (m)"], fmt(r.misclose, 4), true),
        row(["الدقة النسبية", "Précision relative", "Relative precision"],
          Number.isFinite(r.precision) ? `1:${Math.round(r.precision).toLocaleString("en-US")}` : "∞", true),
        row(["الطول الكلي (m)", "Longueur totale (m)", "Total length (m)"], f3(r.total)),
      ], table: { head: ["#", "E", "N"],
        rows: r.adjusted.map((p, i) => [i, f3(p.e), f3(p.n)]) } };
    },
  },
  "two-face": {
    title: ["الزوايا بالوجهين", "Angles en double retournement", "Two-face angles"],
    desc: ["FL / FR ومتوسط الزاوية", "FL / FR et angle moyen", "FL / FR mean angle"],
    formula: "Angle = mean(FL_B−FL_A, FR_B−FR_A)",
    note: ["قراءات الدائرة الأفقية بالدرجات العشرية.", "Lectures du cercle horizontal en degrés décimaux.", "Horizontal circle readings, decimal degrees."],
    fields: [
      { key: "flA", label: ["FL اتجاه A °", "FL visée A °", "FL direction A °"], def: "10.0000" },
      { key: "flB", label: ["FL اتجاه B °", "FL visée B °", "FL direction B °"], def: "85.5000" },
      { key: "frA", label: ["FR اتجاه A °", "FR visée A °", "FR direction A °"], def: "190.0010" },
      { key: "frB", label: ["FR اتجاه B °", "FR visée B °", "FR direction B °"], def: "265.5020" },
    ],
    compute: (v) => {
      const r = M.twoFace(v.flA ?? 0, v.flB ?? 0, v.frA ?? 0, v.frB ?? 0);
      return { rows: [
        row(["زاوية FL °", "Angle FL °", "FL angle °"], fmt(r.fl, 5)),
        row(["زاوية FR °", "Angle FR °", "FR angle °"], fmt(r.fr, 5)),
        row(["المتوسط °", "Moyenne °", "Mean angle °"], fmt(r.mean, 5), true),
        row(["الفرق بين الوجهين ″", "Écart entre faces ″", "Face spread ″"], fmt(r.spreadArcsec, 1)),
      ] };
    },
  },
  "building-height": {
    title: ["ارتفاع مبنى أو برج", "Hauteur de bâtiment", "Building height"],
    desc: ["من زاويتين رأسيتين ومسافة", "Deux angles verticaux + distance", "Two vertical angles + distance"],
    formula: "H = D·(tan αtop − tan αbase)",
    note: ["زاوية القاعدة سالبة إن كانت تحت الأفق.", "Angle de base négatif sous l'horizon.", "Base angle negative below horizon."],
    fields: [
      { key: "d", label: ["المسافة الأفقية (m)", "Distance horizontale (m)", "Horizontal distance (m)"], def: "50" },
      { key: "top", label: ["زاوية القمة °", "Angle du sommet °", "Top angle °"], def: "28.5" },
      { key: "base", label: ["زاوية القاعدة °", "Angle de la base °", "Base angle °"], def: "-2.0" },
      { key: "hi", label: ["ارتفاع الجهاز (m)", "Hauteur instrument (m)", "Instrument height (m)"], def: "1.55" },
    ],
    compute: (v) => {
      if ((v.d ?? 0) <= 0 || Math.abs(v.top ?? 0) >= 90 || Math.abs(v.base ?? 0) >= 90) return null;
      const r = M.buildingHeight(v.d ?? 0, v.top ?? 0, v.base ?? 0, v.hi ?? 0);
      return { rows: [
        row(["الارتفاع الكلي (m)", "Hauteur totale (m)", "Total height (m)"], f3(r.height), true),
        row(["القمة فوق الجهاز (m)", "Sommet au-dessus instrument (m)", "Top above instrument (m)"], f3(r.topAboveInstrument)),
        row(["القمة فوق الأرض عند الجهاز (m)", "Sommet au-dessus du sol (m)", "Top above ground at setup (m)"], f3(r.topLevelAboveGround)),
      ] };
    },
  },
  "vertical-curve": {
    title: ["المنحنى الرأسي", "Courbe verticale", "Vertical curve"],
    desc: ["منسوب على منحنى قطع مكافئ", "Cote sur parabole", "Level on a parabolic curve"],
    formula: "Z(x) = Z_BVC + g1·x + (g2−g1)·x²/(2L)",
    note: ["x المسافة من بداية المنحنى BVC.", "x = distance depuis le début (BVC).", "x = distance from BVC."],
    fields: [
      { key: "len", label: ["طول المنحنى L (m)", "Longueur L (m)", "Curve length L (m)"], def: "120" },
      { key: "g1", label: ["الميل الداخل (%)", "Pente entrante (%)", "Incoming grade (%)"], def: "2.0" },
      { key: "g2", label: ["الميل الخارج (%)", "Pente sortante (%)", "Outgoing grade (%)"], def: "-1.5" },
      { key: "zbvc", label: ["منسوب BVC (m)", "Cote BVC (m)", "BVC level (m)"], def: "100.000" },
      { key: "x", label: ["المسافة x من BVC (m)", "Distance x depuis BVC (m)", "Distance x from BVC (m)"], def: "60" },
    ],
    compute: (v) => {
      if ((v.len ?? 0) <= 0 || (v.x ?? -1) < 0 || (v.x ?? 0) > (v.len ?? 0)) return null;
      const r = M.verticalCurve(v.len ?? 0, v.g1 ?? 0, v.g2 ?? 0, v.zbvc ?? 0, v.x ?? 0);
      return { rows: [
        row(["المنسوب عند x (m)", "Cote en x (m)", "Level at x (m)"], f3(r.level), true),
        row(["منسوب EVC (m)", "Cote EVC (m)", "EVC level (m)"], f3(r.evcLevel)),
        row(["نقطة القمة/القاع x (m)", "Sommet/creux x (m)", "High/low point x (m)"],
          Number.isFinite(r.extremumLevel) ? f3(r.extremumX) : "—"),
        row(["منسوب القمة/القاع (m)", "Cote sommet/creux (m)", "High/low level (m)"],
          Number.isFinite(r.extremumLevel) ? f3(r.extremumLevel) : "—"),
        row(["معامل K (m/%)", "Coefficient K (m/%)", "K value (m/%)"], fmt(r.kValue, 2)),
      ] };
    },
  },
  subdivide: {
    title: ["تقسيم الأراضي", "Division de parcelle", "Land subdivide"],
    desc: ["قطع مساحة هدف بخط موازٍ للواجهة", "Découper une surface cible", "Cut off a target area"],
    formula: "A(x) = a·x + (b−a)·x²/(2d)  (trapezoid parcel)",
    note: ["قطعة شبه منحرف: واجهة a وقاعدة b وعمق d.", "Parcelle trapézoïdale : front a, fond b, profondeur d.", "Trapezoid parcel: front a, back b, depth d."],
    fields: [
      { key: "a", label: ["عرض الواجهة a (m)", "Largeur front a (m)", "Front width a (m)"], def: "40" },
      { key: "b", label: ["عرض القاعدة b (m)", "Largeur fond b (m)", "Back width b (m)"], def: "60" },
      { key: "d", label: ["العمق d (m)", "Profondeur d (m)", "Depth d (m)"], def: "80" },
      { key: "target", label: ["المساحة الهدف (m²)", "Surface cible (m²)", "Target area (m²)"], def: "1500" },
    ],
    compute: (v) => {
      const r = M.subdivideTrapezoid(v.a ?? 0, v.b ?? 0, v.d ?? 0, v.target ?? 0);
      if (!r.valid) return null;
      return { rows: [
        row(["مساحة القطعة الكلية (m²)", "Surface totale (m²)", "Total parcel area (m²)"], fmt(r.totalArea, 2)),
        row(["بعد خط القطع عن الواجهة (m)", "Distance de la ligne de coupe (m)", "Cut line distance from front (m)"], f3(r.cutDistance), true),
        row(["عرض القطعة عند خط القطع (m)", "Largeur à la coupe (m)", "Width at cut line (m)"], f3(r.widthAtCut), true),
        row(["المساحة المتبقية (m²)", "Surface restante (m²)", "Remaining area (m²)"], fmt(r.remainingArea, 2)),
      ] };
    },
  },
  contours: {
    title: ["خطوط الكنتور", "Courbes de niveau", "Contours"],
    desc: ["موضع عبور كنتور بين نقطتين", "Passage d'une courbe entre deux points", "Contour crossing between two points"],
    formula: "f = (Zc − Z1)/(Z2 − Z1) · P = P1 + f·(P2−P1)",
    note: ["استيفاء خطي بين نقطتي رفع.", "Interpolation linéaire entre deux points levés.", "Linear interpolation between two surveyed points."],
    fields: [
      { key: "e1", label: ["E1", "E1", "E1"], def: "0" }, { key: "n1", label: ["N1", "N1", "N1"], def: "0" },
      { key: "z1", label: ["Z1 (m)", "Z1 (m)", "Z1 (m)"], def: "98.40" },
      { key: "e2", label: ["E2", "E2", "E2"], def: "40" }, { key: "n2", label: ["N2", "N2", "N2"], def: "30" },
      { key: "z2", label: ["Z2 (m)", "Z2 (m)", "Z2 (m)"], def: "101.60" },
      { key: "zc", label: ["منسوب الكنتور (m)", "Cote de la courbe (m)", "Contour level (m)"], def: "100.00" },
    ],
    compute: (v) => {
      const r = M.contourCrossing(
        { e: v.e1 ?? 0, n: v.n1 ?? 0, z: v.z1 ?? 0 },
        { e: v.e2 ?? 0, n: v.n2 ?? 0, z: v.z2 ?? 0 }, v.zc ?? 0);
      if (!r.crosses) return null;
      return { rows: [
        row(["نسبة المسافة من P1", "Fraction depuis P1", "Fraction from P1"], fmt(r.fraction, 4), true),
        row(["E نقطة العبور", "E du passage", "Crossing E"], f3(r.e), true),
        row(["N نقطة العبور", "N du passage", "Crossing N"], f3(r.n), true),
      ] };
    },
  },
  stockpile: {
    title: ["حجم الستاكات", "Volume de stock (tas)", "Stockpile volume"],
    desc: ["مخروط مقطوع: قاعدة وقمة وارتفاع", "Tronc de cône", "Frustum of a cone"],
    formula: "V = π·h·(R² + R·r + r²)/3",
    note: ["r=0 لكومة مخروطية كاملة.", "r=0 pour un cône complet.", "r=0 for a full cone."],
    fields: [
      { key: "R", label: ["نصف قطر القاعدة R (m)", "Rayon base R (m)", "Base radius R (m)"], def: "12" },
      { key: "r", label: ["نصف قطر القمة r (m)", "Rayon sommet r (m)", "Top radius r (m)"], def: "4" },
      { key: "h", label: ["الارتفاع h (m)", "Hauteur h (m)", "Height h (m)"], def: "5" },
    ],
    compute: (v) => {
      if ((v.R ?? 0) <= 0 || (v.r ?? -1) < 0 || (v.h ?? 0) <= 0) return null;
      const r = M.stockpile(v.R ?? 0, v.r ?? 0, v.h ?? 0);
      return { rows: [
        row(["الحجم (m³)", "Volume (m³)", "Volume (m³)"], fmt(r.volume, 2), true),
        row(["طول الميل الجانبي (m)", "Longueur du talus (m)", "Slope length (m)"], f3(r.slopeLength)),
        row(["زاوية الميل °", "Angle du talus °", "Slope angle °"], fmt(r.slopeAngleDeg, 2)),
        row(["مساحة القاعدة (m²)", "Surface de base (m²)", "Base area (m²)"], fmt(r.baseArea, 2)),
      ] };
    },
  },
  "units-scale": {
    title: ["الوحدات ومقياس الرسم", "Unités et échelle", "Units & scale"],
    desc: ["m ↔ ft/in/yd ومسافة أرضية من المخطط", "m ↔ ft/in/yd, distance terrain", "m ↔ ft/in/yd, ground from plan"],
    formula: "1 ft = 0.3048 m · Ground = paper(mm) × scale / 1000",
    note: ["أدخل القيمة بالمتر ومسافة الورق بالمليمتر.", "Valeur en mètres, distance papier en mm.", "Value in metres, paper distance in mm."],
    fields: [
      { key: "m", label: ["القيمة (m)", "Valeur (m)", "Value (m)"], def: "25.4" },
      { key: "paper", label: ["مسافة على الورق (mm)", "Distance papier (mm)", "Paper distance (mm)"], def: "62" },
      { key: "scale", label: ["مقام المقياس 1:X", "Dénominateur d'échelle 1:X", "Scale denominator 1:X"], def: "500" },
    ],
    compute: (v) => ((v.scale ?? 0) <= 0 || (v.paper ?? -1) < 0 ? null : { rows: [
      row(["بالقدم ft", "En pieds ft", "In feet ft"], fmt(M.convertUnit(v.m ?? 0, "m", "ft"), 4), true),
      row(["بالبوصة in", "En pouces in", "In inches in"], fmt(M.convertUnit(v.m ?? 0, "m", "in"), 3)),
      row(["بالياردة yd", "En yards yd", "In yards yd"], fmt(M.convertUnit(v.m ?? 0, "m", "yd"), 4)),
      row(["المسافة الأرضية من المخطط (m)", "Distance terrain du plan (m)", "Ground distance from plan (m)"],
        f3(M.scaleDistance(v.paper ?? 0, v.scale ?? 0)), true),
    ] }),
  },
  "tape-corrections": {
    title: ["تصحيحات الشريط", "Corrections de ruban", "Tape corrections"],
    desc: ["حرارة، شد، ترهل، ميل", "Température, tension, flèche, pente", "Temperature, tension, sag, slope"],
    formula: "Ct=αΔT·L · Cp=(P−P0)L/AE · Cs=−w²L³/24P² · Csl=√(L²−h²)−L",
    note: ["قيم افتراضية لشريط فولاذي 30 m.", "Valeurs par défaut : ruban acier 30 m.", "Defaults for a 30 m steel tape."],
    fields: [
      { key: "L", label: ["المسافة المقاسة (m)", "Distance mesurée (m)", "Measured distance (m)"], def: "100" },
      { key: "temp", label: ["حرارة القياس °C", "Température °C", "Field temperature °C"], def: "35" },
      { key: "t0", label: ["حرارة المعايرة °C", "Température d'étalonnage °C", "Standard temperature °C"], def: "20" },
      { key: "alpha", label: ["α لكل °C (×1e-6 أدخل الرقم)", "α par °C (×1e-6)", "α per °C (×1e-6 value)"], def: "11.6" },
      { key: "p", label: ["الشد المطبق (N)", "Tension appliquée (N)", "Applied tension (N)"], def: "80" },
      { key: "p0", label: ["شد المعايرة (N)", "Tension d'étalonnage (N)", "Standard tension (N)"], def: "50" },
      { key: "area", label: ["مقطع الشريط (mm²)", "Section du ruban (mm²)", "Tape cross-section (mm²)"], def: "2.5" },
      { key: "mass", label: ["كتلة الشريط (kg/m)", "Masse du ruban (kg/m)", "Tape mass (kg/m)"], def: "0.02" },
      { key: "span", label: ["طول البحر غير المسند (m)", "Portée libre (m)", "Unsupported span (m)"], def: "30" },
      { key: "h", label: ["فرق الارتفاع بين الطرفين (m)", "Dénivelée entre extrémités (m)", "Height difference (m)"], def: "1.2" },
    ],
    compute: (v) => {
      if ((v.L ?? 0) <= 0 || (v.p ?? 0) <= 0 || (v.area ?? 0) <= 0
        || (v.span ?? 0) <= 0 || (v.mass ?? -1) < 0
        || Math.abs(v.h ?? 0) > (v.L ?? 0)) return null;
      const r = M.tapeCorrections({
        measured: v.L ?? 0, tempC: v.temp ?? 0, standardTempC: v.t0 ?? 0,
        alpha: (v.alpha ?? 0) * 1e-6, tensionN: v.p ?? 0, standardTensionN: v.p0 ?? 0,
        areaMm2: v.area ?? 0, youngsGpa: 200, massPerM: v.mass ?? 0,
        spanM: v.span ?? 0, heightDiff: v.h ?? 0,
      });
      const mm = (x: number) => `${fmt(x * 1000, 2)} mm`;
      return { rows: [
        row(["تصحيح الحرارة", "Correction température", "Temperature correction"], mm(r.temp)),
        row(["تصحيح الشد", "Correction tension", "Tension correction"], mm(r.tension)),
        row(["تصحيح الترهل", "Correction flèche", "Sag correction"], mm(r.sag)),
        row(["تصحيح الميل", "Correction pente", "Slope correction"], mm(r.slope)),
        row(["المسافة المصححة (m)", "Distance corrigée (m)", "Corrected distance (m)"], fmt(r.corrected, 4), true),
      ] };
    },
  },
  "curvature-refraction": {
    title: ["الكروية والانكسار", "Courbure et réfraction", "Curvature & refraction"],
    desc: ["تصحيح الميزانية للمسافات الطويلة", "Correction de nivellement longue portée", "Leveling correction, long sights"],
    formula: "C = √(R²+D²)−R · Rfr = k·C · Combined = C − Rfr (k≈0.13)",
    note: ["يُطرح التصحيح المجمع من القراءة البعيدة.", "À retrancher de la lecture lointaine.", "Subtract combined correction from the far reading."],
    fields: [
      { key: "d", label: ["المسافة (m)", "Distance (m)", "Distance (m)"], def: "800" },
      { key: "k", label: ["معامل الانكسار k", "Coefficient de réfraction k", "Refraction coefficient k"], def: "0.13" },
    ],
    compute: (v) => {
      if ((v.d ?? -1) < 0 || (v.k ?? -1) < 0 || (v.k ?? 1) > 1) return null;
      const r = M.curvatureRefraction(v.d ?? 0, v.k ?? 0.13);
      return { rows: [
        row(["الكروية (mm)", "Courbure (mm)", "Curvature (mm)"], fmt(r.curvature * 1000, 2)),
        row(["الانكسار (mm)", "Réfraction (mm)", "Refraction (mm)"], fmt(r.refraction * 1000, 2)),
        row(["المجمع (mm)", "Combinée (mm)", "Combined (mm)"], fmt(r.combined * 1000, 2), true),
      ] };
    },
  },
  stadia: {
    title: ["التاكيومتري Stadia", "Stadia (tachéométrie)", "Stadia & EDM"],
    desc: ["مسافة وفرق منسوب من قراءة المسطرة", "Distance et dénivelée depuis la mire", "Distance & height from staff intercept"],
    formula: "D = K·s·cos²v · ΔZ = K·s·sin(2v)/2",
    note: ["s الفرق بين الشعيرتين العلوي والسفلي.", "s = intervalle entre fils stadimétriques.", "s = intercept between stadia hairs."],
    fields: [
      { key: "s", label: ["الفرق على المسطرة s (m)", "Intervalle s (m)", "Staff intercept s (m)"], def: "0.845" },
      { key: "v", label: ["الزاوية الرأسية °", "Angle vertical °", "Vertical angle °"], def: "4.5" },
      { key: "k", label: ["ثابت K", "Constante K", "Constant K"], def: "100" },
    ],
    compute: (v) => {
      if ((v.s ?? -1) < 0 || (v.k ?? 0) <= 0 || Math.abs(v.v ?? 0) >= 90) return null;
      const r = M.stadia(v.s ?? 0, v.v ?? 0, v.k ?? 100);
      return { rows: [
        row(["المسافة الأفقية (m)", "Distance horizontale (m)", "Horizontal distance (m)"], f3(r.horizontal), true),
        row(["فرق المنسوب (m)", "Dénivelée (m)", "Height difference (m)"], f3(r.vertical), true),
        row(["المسافة المائلة (m)", "Distance inclinée (m)", "Slope distance (m)"], f3(r.slopeDistance)),
      ] };
    },
  },
  compass: {
    title: ["البوصلة والانحراف", "Boussole et déclinaison", "Compass & declination"],
    desc: ["اتجاه مغناطيسي ← اتجاه حقيقي", "Azimut magnétique → vrai", "Magnetic → true bearing"],
    formula: "True = Magnetic + Declination (E +)",
    note: ["الانحراف المغناطيسي موجب شرقاً.", "Déclinaison positive vers l'est.", "Declination positive east."],
    fields: [
      { key: "mag", label: ["الاتجاه المغناطيسي °", "Azimut magnétique °", "Magnetic bearing °"], def: "132.5" },
      { key: "dec", label: ["الانحراف المغناطيسي °", "Déclinaison °", "Declination °"], def: "1.2" },
    ],
    compute: (v) => {
      const r = M.compassBearing(v.mag ?? 0, v.dec ?? 0);
      return { rows: [
        row(["الاتجاه الحقيقي °", "Azimut vrai °", "True bearing °"], fmt(r.trueBearing, 3), true),
        row(["الاتجاه العكسي °", "Azimut inverse °", "Back bearing °"], fmt(r.backBearing, 3)),
        row(["الاتجاه الأساسي", "Point cardinal", "Cardinal point"], r.cardinal),
      ] };
    },
  },
  "pipe-invert": {
    title: ["الأنابيب — مناسيب القعر", "Canalisation — fil d'eau", "Pipe invert levels"],
    desc: ["قعر، غطاء، عمق حفر", "Fil d'eau, couverture, profondeur", "Invert, cover, trench depth"],
    formula: "Fall = L × grade% · Cover = Ground − (Invert + Ø)",
    note: ["الميل موجب باتجاه الجريان.", "Pente positive dans le sens d'écoulement.", "Grade positive in flow direction."],
    fields: [
      { key: "inv", label: ["منسوب القعر عند البداية (m)", "Fil d'eau départ (m)", "Start invert (m)"], def: "98.500" },
      { key: "len", label: ["طول المقطع (m)", "Longueur (m)", "Run length (m)"], def: "45" },
      { key: "grade", label: ["الميل (%)", "Pente (%)", "Grade (%)"], def: "1.0" },
      { key: "g1", label: ["منسوب الأرض بداية (m)", "Terrain départ (m)", "Ground at start (m)"], def: "100.200" },
      { key: "g2", label: ["منسوب الأرض نهاية (m)", "Terrain arrivée (m)", "Ground at end (m)"], def: "100.050" },
      { key: "dia", label: ["قطر الأنبوب (mm)", "Diamètre (mm)", "Pipe diameter (mm)"], def: "300" },
    ],
    compute: (v) => {
      if ((v.len ?? -1) < 0 || (v.dia ?? -1) < 0) return null;
      const r = M.pipeInvert(v.inv ?? 0, v.len ?? 0, v.grade ?? 0, v.g1 ?? 0, v.g2 ?? 0, v.dia ?? 0);
      return { rows: [
        row(["الهبوط الكلي (m)", "Chute totale (m)", "Total fall (m)"], f3(r.fall)),
        row(["منسوب القعر عند النهاية (m)", "Fil d'eau arrivée (m)", "End invert (m)"], f3(r.endInvert), true),
        row(["الغطاء بداية / نهاية (m)", "Couverture départ / arrivée (m)", "Cover start / end (m)"],
          `${f3(r.coverStart)} / ${f3(r.coverEnd)}`, true),
        row(["عمق الحفر بداية / نهاية (m)", "Profondeur départ / arrivée (m)", "Trench depth start / end (m)"],
          `${f3(r.depthStart)} / ${f3(r.depthEnd)}`),
      ] };
    },
  },
  "road-section": {
    title: ["المقطع العرضي للطريق", "Profil en travers route", "Road cross-section"],
    desc: ["عرض علوي ومساحة وحجم", "Largeur, surface, volume", "Top width, area, volume"],
    formula: "Top = W + 2·s·h · A = (W + Top)/2 × h",
    note: ["الميول الجانبية 1:s — أدخل s.", "Talus 1:s — saisir s.", "Side slopes 1:s — enter s."],
    fields: [
      { key: "w", label: ["عرض التكوين (m)", "Largeur de plateforme (m)", "Formation width (m)"], def: "7" },
      { key: "h", label: ["عمق الحفر/الردم (m)", "Hauteur déblai/remblai (m)", "Cut/fill depth (m)"], def: "2.5" },
      { key: "s", label: ["الميل الجانبي s (1:s)", "Talus s (1:s)", "Side slope s (1:s)"], def: "1.5" },
    ],
    compute: (v) => {
      if ((v.w ?? 0) <= 0 || (v.h ?? -1) < 0 || (v.s ?? -1) < 0) return null;
      const r = M.roadSection(v.w ?? 0, v.h ?? 0, v.s ?? 0);
      return { rows: [
        row(["العرض العلوي (m)", "Largeur en crête (m)", "Top width (m)"], f3(r.topWidth), true),
        row(["مساحة المقطع (m²)", "Surface du profil (m²)", "Section area (m²)"], fmt(r.area, 2), true),
        row(["الحجم لكل 100 m (m³)", "Volume pour 100 m (m³)", "Volume per 100 m (m³)"], fmt(r.volumePer100m, 1)),
      ] };
    },
  },
  chainage: {
    title: ["التسلسل والإزاحة Chainage", "Chaînage et déport", "Chainage & offset"],
    desc: ["موضع نقطة بالنسبة لمحور مستقيم", "Position par rapport à un axe droit", "Point position vs straight alignment"],
    formula: "Ch = (P−A)·û · Offset = (P−A)×û  (+ right)",
    note: ["الإزاحة موجبة يمين اتجاه A←B.", "Déport positif à droite de A→B.", "Offset positive right of A→B."],
    fields: [
      { key: "ea", label: ["EA", "EA", "EA"], def: "500000" }, { key: "na", label: ["NA", "NA", "NA"], def: "4056000" },
      { key: "eb", label: ["EB", "EB", "EB"], def: "500300" }, { key: "nb", label: ["NB", "NB", "NB"], def: "4056400" },
      { key: "ep", label: ["E النقطة", "E du point", "Point E"], def: "500150" },
      { key: "np", label: ["N النقطة", "N du point", "Point N"], def: "4056180" },
    ],
    compute: (v) => {
      if (Math.hypot((v.eb ?? 0) - (v.ea ?? 0), (v.nb ?? 0) - (v.na ?? 0)) === 0) return null;
      const r = M.chainageOffset({ e: v.ea ?? 0, n: v.na ?? 0 }, { e: v.eb ?? 0, n: v.nb ?? 0 },
        { e: v.ep ?? 0, n: v.np ?? 0 });
      return { rows: [
        row(["التسلسل", "Chaînage", "Chainage"], M.formatChainage(r.chainage), true),
        row(["الإزاحة (m)", "Déport (m)", "Offset (m)"], f3(r.offset), true),
        row(["نقطة الإسقاط E / N", "Projection E / N", "Foot point E / N"], `${f3(r.footE)} / ${f3(r.footN)}`),
        row(["طول المحور (m)", "Longueur de l'axe (m)", "Alignment length (m)"], f3(r.alignmentLength)),
      ] };
    },
  },
};

export const EXTRA_TYPES = Object.keys(EXTRA_SPECS);

export function ExtraCalc({ type, header, bar, touch }: {
  type: string; header: ReactNode; bar: BarFn; touch: () => void;
}) {
  const { lang } = useT();
  const spec = EXTRA_SPECS[type];
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries((spec?.fields ?? []).map((f) => [f.key, f.def])));
  const [linesText, setLinesText] = useState(spec?.lines?.def ?? "");
  const result = useMemo(() => {
    if (!spec) return null;
    const v: Record<string, number> = {};
    for (const f of spec.fields) v[f.key] = parseNum(vals[f.key] ?? "");
    const required = spec.fields.filter((f) => f.def !== "" || f.key !== "end");
    if (required.some((f) => !Number.isFinite(v[f.key]) && f.key !== "end")) return null;
    const lines = linesText.split("\n").map((l) => l.trim()).filter(Boolean)
      .map((l) => l.split(/[,\s;]+/).map((x) => (x === "-" ? NaN : parseNum(x))));
    try { return spec.compute(v, lines); } catch { return null; }
  }, [spec, vals, linesText]);
  if (!spec) return null;
  return (
    <div className="space-y-4">
      {header}
      <Card className="space-y-3">
        <FormulaBox>{spec.formula}</FormulaBox>
        <MethodNote>{tri(lang, spec.note)}</MethodNote>
        <div className="grid gap-3 sm:grid-cols-2">
          {spec.fields.map((f) => (
            <NumField key={f.key} label={tri(lang, f.label)} value={vals[f.key] ?? ""}
              onChange={(x) => { setVals((s) => ({ ...s, [f.key]: x })); touch(); }} />
          ))}
        </div>
        {spec.lines && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-[var(--text)]">
              {tri(lang, spec.lines.label)} · <span className="font-normal text-[var(--dim)]">{tri(lang, spec.lines.hint)}</span>
            </span>
            <textarea dir="ltr" rows={6} aria-label={tri(lang, spec.lines.label)} value={linesText}
              onChange={(e) => { setLinesText(e.target.value); touch(); }}
              className="num w-full rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-left ring-1 ring-[var(--border)]" />
          </label>
        )}
      </Card>
      {result && (
        <Card className="space-y-1">
          <div className="pb-2"><StepsBox steps={[
            spec.formula,
            spec.fields.map((f) => `${tri(lang, f.label)} = ${vals[f.key] ?? ""}`).join(" · "),
            ...(spec.lines ? [`${tri(lang, spec.lines.label)}: ${linesText.split("\n").filter(Boolean).length}`] : []),
          ]} /></div>
          {result.rows.map((r, i) => (
            <ResultRow key={i} label={tri(lang, r.label)} value={r.value} strong={r.strong} />
          ))}
          {result.table && <div className="pt-2"><DataTable head={result.table.head} rows={result.table.rows} /></div>}
        </Card>
      )}
      {bar(result !== null, () => ({
        type, title: tri(lang, spec.title),
        inputs: { ...vals, ...(spec.lines ? { lines: linesText } : {}) },
        results: Object.fromEntries((result?.rows ?? []).map((r) => [tri(lang, r.label), r.value])),
      }))}
    </div>
  );
}
