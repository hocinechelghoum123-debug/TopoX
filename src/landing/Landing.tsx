// TOPOX marketing landing page (/landing). French first for a new
// visitor, then العربية (RTL) and English, in that selector order. Self-contained copy (no app dictionary) so marketing
// text never leaks into the product UI strings. App visuals are
// original CSS/SVG mockups; the solution card and field gallery use real total-station
// photographs by HR Surveyors / Cvstr via Wikimedia Commons under
// CC BY 4.0 (credited in place, embedded as data URIs in ./photos so
// the repo stays text-only; they ride in this lazy landing chunk).
// No invented testimonials or usage numbers.

import { useEffect, useState, type ReactNode } from "react";
import {
  Calculator, Check, ChevronDown, CloudOff, FileDown, FolderKanban,
  Layers, MessageCircle, PenTool, Route, Signal, WifiOff,
} from "lucide-react";
import { RippleCta } from "../animata/RippleCta";
import { FlowNumber } from "../motion/FlowNumber";
import { Reveal } from "../motion/Reveal";
import { TopoxLogo } from "../brand/Logo";
import {
  initialLang, LANG_EXPLICIT_KEY, LANG_STORAGE_KEY, type Lang,
} from "../i18n";
import { CALCULATOR_COUNT, PRICING } from "../pricing";

const grouped = (n: number, sep: string) =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
import {
  TOTAL_STATION_ACTIVE,
  TOTAL_STATION_HERO,
  TOTAL_STATION_SETOUT_SUNSET,
} from "./photos";

type Copy = {
  dir: "rtl" | "ltr";
  title: string;
  nav: { features: string; how: string; pricing: string; faq: string; open: string };
  heroBadge: string;
  heroTitleA: string;
  heroTitleB: string;
  heroBody: string;
  ctaTrial: string;
  ctaFeatures: string;
  heroNote: string;
  offlineBadge: string;
  trust: string[];
  problemKicker: string;
  problemTitle: string;
  problems: { title: string; body: string }[];
  solutionTitle: string;
  solutionBody: string;
  solutionPoints: string[];
  featuresKicker: string;
  featuresTitle: string;
  featuresBody: string;
  features: { title: string; body: string }[];
  showcaseTitle: string;
  showcase: { title: string; body: string }[];
  fieldKicker: string;
  fieldTitle: string;
  fieldBody: string;
  photos: { title: string; body: string; alt: string }[];
  photoCredit: string;
  photoSource: string;
  photoChanges: string;
  howKicker: string;
  howTitle: string;
  steps: { title: string; body: string }[];
  pricingKicker: string;
  pricingTitle: string;
  pricingBody: string;
  freeName: string;
  freePrice: string;
  freeNote: string;
  freePoints: string[];
  proName: string;
  proMonthly: string;
  proYearly: string;
  perMonth: string;
  perYear: string;
  proNote: string;
  proPoints: string[];
  businessName: string;
  businessMonthly: string;
  businessYearly: string;
  perUser: string;
  businessNote: string;
  businessPoints: string[];
  pricingNote: string;
  faqTitle: string;
  faqs: { q: string; a: string }[];
  finalTitle: string;
  finalBody: string;
  whatsapp: string;
  footerTagline: string;
  footerApp: string;
  footerRights: string;
  mockTabs: string[];
  mockFile: string;
  mockMeasure: string;
};

const COPY: Record<Lang, Copy> = {
  ar: {
    dir: "rtl",
    title: "TOPOX · مسّاحي — منصة واحدة. كل حلول المساحة.",
    nav: { features: "المزايا", how: "كيف يعمل", pricing: "الأسعار", faq: "الأسئلة الشائعة", open: "افتح التطبيق" },
    heroBadge: "للطبوغراف في الجزائر — في الميدان، حتى بلا تغطية",
    heroTitleA: "منصة واحدة.",
    heroTitleB: "كل حلول المساحة.",
    heroBody:
      "TOPOX · مسّاحي منصة مساحية متكاملة: قارئ DWG/DXF كامل الشاشة، و33 حاسبة مساحة، وتسوية المضلع، والتقارير، والمشاريع والعملاء — تعمل على هاتفك دون إنترنت بعد أول فتح، حتى بلا تغطية.",
    ctaTrial: "جرّب مجاناً 7 أيام",
    ctaFeatures: "اكتشف المزايا",
    heroNote: "تجربة Pro كاملة لمدة 7 أيام. بياناتك تبقى محفوظة على جهازك.",
    offlineBadge: "يعمل دون إنترنت",
    trust: ["يعمل دون تغطية", "Français · العربية · English", "بياناتك على جهازك", "يُثبّت على الشاشة الرئيسية"],
    problemKicker: "المشكلة",
    problemTitle: "في مناطق العمل الطبوغرافي، الشبكة لا تأتي معك",
    problems: [
      {
        title: "لا تغطية في الموقع",
        body: "تصل إلى القطعة أو الطريق فتجد الإشارة غائبة، والتطبيق الذي يحتاج إنترنت يتوقف في اللحظة التي تحتاجه فيها.",
      },
      {
        title: "المخطط في مكان والحساب في مكان",
        body: "ملف DWG على الحاسوب، والحسابات على ورقة، والنقاط في دفتر، والتقرير يُبنى من جديد عند العودة إلى المكتب.",
      },
      {
        title: "الرجوع للمكتب من أجل تفصيل صغير",
        body: "قياس مسافة على المخطط أو مراجعة طبقة واحدة قد يكلّفك تنقّلاً كاملاً ووقتاً من يوم العمل.",
      },
    ],
    solutionTitle: "الحل: مكتبك المساحي في جيبك",
    solutionBody:
      "افتح TOPOX مرة واحدة وأنت متصل، واضغط «تجهيز العمل دون اتصال»، ثم اشتغل في أي منطقة: افتح المخطط، قِس وحرّر، احسب، وسجّل نقاطك. عند عودة الشبكة، كل شيء جاهز للتصدير والمشاركة.",
    solutionPoints: [
      "المخططات والحاسبات والتقارير تعمل بعد أول فتح، بلا شبكة",
      "ملفاتك السابقة تُفتح بضغطة واحدة من القارئ",
      "واجهة نظيفة كاملة الشاشة، بلا أدوات تشخيص تزعج الزبون",
    ],
    featuresKicker: "المزايا",
    featuresTitle: "كل ما يحتاجه الطبوغراف، في منصة واحدة",
    featuresBody: "من فتح المخطط في الميدان إلى تقرير جاهز للزبون.",
    features: [
      {
        title: "قارئ DWG / DXF كامل الشاشة",
        body: "مخطط على خلفية سوداء يملأ الشاشة، تحويل DWG مباشرة على الجهاز، طبقات وقياس وأبعاد وتعليقات وتحرير، وملفات سابقة تُفتح بضغطة.",
      },
      {
        title: `${CALCULATOR_COUNT} حاسبة مساحة`,
        body: "مسافة واتجاه، تقاطعات، محطة حرة، غرس، منحنيات، مناسيب، حجوم، UTM وإحداثيات، وكل نتيجة تُحفظ في التقارير.",
      },
      {
        title: "تسوية المضلع المساحي",
        body: "زوايا DMS أو عشرية، إغلاق زاوي وخطي، تصحيح Bowditch، جدول كامل ورسم المضلع، مع استيراد Excel وCSV.",
      },
      {
        title: "Mini CAD",
        body: "ارسم نقطة وخطاً ومضلعاً ودائرة وقوساً ونصاً، حرّك وانسخ ودوّر وكبّر، ثم صدّر DXF أو صورة.",
      },
      {
        title: "تقارير PDF وExcel",
        body: "تقارير A4 بهوية مكتبك، تصدير النقاط والكميات وجدول التسوية إلى Excel، وطباعة نظيفة للزبون.",
      },
      {
        title: "مشاريع وعملاء",
        body: "مشاريع بنقاط E/N/Z ومرفقات وصور وسجل، وعملاء بمشاريعهم ومجاميعهم، وكميات ومواد بالدينار.",
      },
      {
        title: "يعمل دون إنترنت",
        body: "يُثبّت على الشاشة الرئيسية كتطبيق، وتُحفظ محركات DWG وPDF على الهاتف، فتشتغل في مناطق بلا تغطية.",
      },
      {
        title: "ثلاث لغات",
        body: "الفرنسية أولاً، ثم واجهة عربية كاملة باتجاه RTL، والإنجليزية — بمصطلحات مساحة صحيحة، وبياناتك لا تُترجم أبداً.",
      },
    ],
    showcaseTitle: "شاشات من قلب العمل",
    showcase: [
      { title: "القارئ في الميدان", body: "قياس وأبعاد وطبقات فوق المخطط، بشريط أدوات سفلي واضح." },
      { title: "تسوية مضلع", body: "جدول الإغلاق والتصحيح ورسم المضلع في شاشة واحدة." },
      { title: "تقرير جاهز", body: "نتيجة حسابك في صفحة A4 نظيفة بهوية TOPOX ومكتبك." },
    ],
    fieldKicker: "من الميدان",
    fieldTitle: "المحطة الشاملة كما تعرفها",
    fieldBody:
      "صور حقيقية من مواقع العمل: الجهاز على الحامل، والغرس عند الغروب، وقطع سكنية تُقاس قبل البناء. TOPOX يرافقك من أول نقطة إلى التقرير.",
    photos: [
      {
        title: "المحطة تعمل",
        body: "ضوء التوجيه الأخضر ظاهر في موقع مُهيّأ للبناء.",
        alt: "محطة شاملة حقيقية على حامل ثلاثي وضوء توجيه أخضر في موقع بناء",
      },
      {
        title: "الغرس عند الغروب",
        body: "تحديد مواقع الأساسات والتسليح قبل صبّ الخرسانة.",
        alt: "محطة شاملة على حامل أصفر بجانب تسليح الأساسات عند الغروب",
      },
      {
        title: "قطع تُقاس قبل البناء",
        body: "المحطة تطل على تجزئة سكنية جديدة وأعمال ترابية.",
        alt: "محطة شاملة على حامل أصفر تطل على تجزئة سكنية وأعمال ترابية",
      },
    ],
    photoCredit: "الصور: HR Surveyors / Cvstr عبر Wikimedia Commons",
    photoSource: "المصدر",
    photoChanges: "قُصّت وصُغّرت وحُوّلت إلى WebP.",
    howKicker: "كيف يعمل",
    howTitle: "ثلاث خطوات وتبدأ",
    steps: [
      {
        title: "افتح وجهّز دون اتصال",
        body: "افتح TOPOX وأنت متصل، اضغط «تجهيز العمل دون اتصال»، وأضفه إلى الشاشة الرئيسية.",
      },
      {
        title: "اشتغل في الميدان",
        body: "افتح DWG أو DXF، قِس وحرّر واحسب وسجّل نقاطك، حتى في منطقة بلا تغطية.",
      },
      {
        title: "صدّر وشارك",
        body: "عند عودة الشبكة، صدّر تقرير PDF أو Excel أو DXF وأرسله إلى زبونك أو مكتبك.",
      },
    ],
    pricingKicker: "الأسعار",
    pricingTitle: "ابدأ مجاناً، وفعّل Pro عندما تحتاجه",
    pricingBody: "تجربة Pro كاملة لمدة 7 أيام أولاً، ثم اختر ما يناسب عملك. بياناتك لا تُحذف أبداً عند الرجوع للمجاني.",
    freeName: "مجاني",
    freePrice: "0 دج",
    freeNote: "للتجربة والعمل الأساسي",
    freePoints: [`${CALCULATOR_COUNT} حاسبة مساحة`, "مشروع واحد بنقاطه", "المفكرة والمهام والمعدات", "المكتبة"],
    proName: "Pro",
    proMonthly: `${grouped(PRICING.proMonthlyDA, ",")} دج`,
    proYearly: `${grouped(PRICING.proYearlyDA, ",")} دج`,
    perMonth: "/ شهر",
    perYear: "/ سنة",
    proNote: "بعد تجربة مجانية 7 أيام",
    proPoints: [
      "كل مزايا المجاني",
      "مشاريع ونقاط غير محدودة",
      "قراءة DWG/DXF واستخراج النقاط",
      "تصدير التقارير PDF وExcel",
      "النسخ الاحتياطي",
    ],
    businessName: "Business",
    businessMonthly: `${grouped(PRICING.businessMonthlyPerUserDA, ",")} دج`,
    businessYearly: `${grouped(PRICING.businessYearlyPerUserDA, ",")} دج`,
    perUser: "لكل مستخدم",
    businessNote: "للشركات والمكاتب والفرق",
    businessPoints: [
      "كل مزايا Pro",
      "أعضاء فريق متعددون",
      "مشاريع مشتركة وتعاون الفريق",
      "هوية الشركة على التقارير",
    ],
    pricingNote: "أسعار مخططة — الدفع قريباً: لا يُخصم أي مبلغ الآن، وتجربة Pro المجانية 7 أيام متاحة. المجاني يبقى مجانياً، وبياناتك محلية على جهازك والمزامنة السحابية قادمة.",
    faqTitle: "أسئلة شائعة",
    faqs: [
      {
        q: "هل يعمل TOPOX فعلاً دون إنترنت؟",
        a: "نعم. افتحه مرة واحدة وأنت متصل واضغط «تجهيز العمل دون اتصال» لتنزيل محركات DWG وPDF على هاتفك. بعدها تفتح الشاشات والقارئ والحاسبات بلا تغطية، وبياناتك محفوظة على الجهاز.",
      },
      {
        q: "هل يفسد تحويل DWG إلى DXF ملفي؟",
        a: "لا. التحويل يصنع نسخة DXF للمعاينة والقياس واستخراج النقاط، ويبقى ملف DWG الأصلي عندك كما هو دون مساس. العمل الرسمي النهائي يبقى على الأصلي في Covadis أو AutoCAD.",
      },
      {
        q: "أين تُحفظ بياناتي؟",
        a: "على جهازك فقط حالياً: المشاريع والنقاط والملفات المحفوظة تبقى في متصفحك وتطبيقك المثبّت، والمزامنة السحابية قادمة لاحقاً. صدّر نسخة احتياطية JSON من الإعدادات متى شئت — تنبيه: لا تشمل المرفقات ولا محتوى الملفات.",
      },
      {
        q: "ما اللغات المتوفرة؟",
        a: "الفرنسية أولاً، ثم العربية باتجاه RTL كامل، والإنجليزية. بدّل اللغة من الصفحة الرئيسية أو الإعدادات، وبياناتك ومشاريعك لا تتغير.",
      },
      {
        q: "ماذا يحدث بعد انتهاء التجربة؟",
        a: "تبقى الحاسبات مجانية وبياناتك ومشاريعك محفوظة كلها، وتُقفل مزايا Pro فقط حتى تفعيل الاشتراك. لا يُحذف شيء.",
      },
    ],
    finalTitle: "جرّب TOPOX في موقعك القادم",
    finalBody: "افتح مخططك، قِس واحسب، ولو بلا تغطية. سبعة أيام كاملة من Pro لتقرر بنفسك.",
    whatsapp: "واتساب — قريباً",
    footerTagline: "منصة واحدة. كل حلول المساحة.",
    footerApp: "افتح التطبيق",
    footerRights: "TOPOX · مسّاحي — صُنع للطبوغراف في الميدان.",
    mockTabs: ["Annotation", "Draw", "Edit", "Layer", "Measure", "Dimension", "Color"],
    mockFile: "BENCHMARKS MRU.dwg",
    mockMeasure: "42.50 m",
  },
  fr: {
    dir: "ltr",
    title: "TOPOX · مسّاحي — Une plateforme. Toutes les solutions topographiques.",
    nav: { features: "Fonctions", how: "Comment ça marche", pricing: "Tarifs", faq: "FAQ", open: "Ouvrir l'app" },
    heroBadge: "Pour le topographe en Algérie — sur le terrain, même sans couverture",
    heroTitleA: "Une plateforme.",
    heroTitleB: "Toutes les solutions topographiques.",
    heroBody:
      "TOPOX est la plateforme topographique complète : lecteur DWG/DXF plein écran, 33 calculs topographiques, compensation de polygonale, rapports, projets et clients — sur votre téléphone, sans internet après la première ouverture, même sans couverture.",
    ctaTrial: "Essayer gratuitement 7 jours",
    ctaFeatures: "Découvrir les fonctions",
    heroNote: "Essai Pro complet de 7 jours. Vos données restent sur votre appareil.",
    offlineBadge: "Fonctionne hors ligne",
    trust: ["Sans couverture réseau", "Français · العربية · English", "Données sur votre appareil", "S'installe sur l'écran d'accueil"],
    problemKicker: "Le problème",
    problemTitle: "Sur les zones de travaux topographiques, le réseau ne vous suit pas",
    problems: [
      {
        title: "Aucune couverture sur site",
        body: "Vous arrivez sur la parcelle ou la route, le signal est absent, et l'application qui exige internet s'arrête au moment où vous en avez besoin.",
      },
      {
        title: "Le plan d'un côté, le calcul de l'autre",
        body: "Le DWG sur l'ordinateur, les calculs sur papier, les points dans un carnet, et le rapport à reconstruire au retour au bureau.",
      },
      {
        title: "Retourner au bureau pour un détail",
        body: "Mesurer une distance sur le plan ou vérifier un calque peut coûter un déplacement entier et une partie de la journée.",
      },
    ],
    solutionTitle: "La solution : votre bureau topo dans la poche",
    solutionBody:
      "Ouvrez TOPOX une fois en ligne, touchez « Préparer le hors ligne », puis travaillez partout : ouvrez le plan, mesurez, éditez, calculez et enregistrez vos points. Au retour du réseau, tout est prêt à exporter et partager.",
    solutionPoints: [
      "Plans, calculs et rapports disponibles après la première ouverture, sans réseau",
      "Vos fichiers récents s'ouvrent d'un seul toucher dans le lecteur",
      "Interface propre plein écran, sans outils de diagnostic pour le client",
    ],
    featuresKicker: "Fonctions",
    featuresTitle: "Tout ce qu'il faut au topographe, en une plateforme",
    featuresBody: "De l'ouverture du plan sur le terrain au rapport prêt pour le client.",
    features: [
      {
        title: "Lecteur DWG / DXF plein écran",
        body: "Plan sur fond noir plein écran, conversion DWG directe sur l'appareil, calques, mesure, cotation, annotations, édition, et fichiers récents en un toucher.",
      },
      {
        title: `${CALCULATOR_COUNT} calculs topographiques`,
        body: "Distance et gisement, intersections, station libre, implantation, courbes, nivellement, cubatures, UTM et coordonnées, chaque résultat enregistré dans les rapports.",
      },
      {
        title: "Compensation de polygonale",
        body: "Angles DMS ou décimaux, fermetures angulaire et linéaire, correction Bowditch, tableau complet et tracé, import Excel et CSV.",
      },
      {
        title: "Mini CAD",
        body: "Point, ligne, polygone, cercle, arc et texte ; déplacer, copier, pivoter, mettre à l'échelle, puis exporter en DXF ou image.",
      },
      {
        title: "Rapports PDF et Excel",
        body: "Rapports A4 à l'identité de votre bureau, export des points, quantités et tableaux de compensation vers Excel, impression propre pour le client.",
      },
      {
        title: "Projets et clients",
        body: "Projets avec points E/N/Z, pièces jointes, photos et historique ; clients avec leurs projets et totaux ; quantités et matériaux en dinars.",
      },
      {
        title: "Fonctionne hors ligne",
        body: "S'installe sur l'écran d'accueil comme une application, moteurs DWG et PDF conservés sur le téléphone, pour les zones sans couverture.",
      },
      {
        title: "Trois langues",
        body: "Français d'abord, puis arabe complet en RTL et anglais, avec les bons termes topo, et vos données ne sont jamais traduites.",
      },
    ],
    showcaseTitle: "Des écrans du vrai travail",
    showcase: [
      { title: "Le lecteur sur le terrain", body: "Mesure, cotation et calques sur le plan, barre d'outils basse claire." },
      { title: "Compensation de polygonale", body: "Tableau de fermeture et de correction et tracé sur un seul écran." },
      { title: "Rapport prêt", body: "Votre résultat sur une page A4 propre, à l'identité TOPOX et de votre bureau." },
    ],
    fieldKicker: "Sur le terrain",
    fieldTitle: "La station totale telle que vous la connaissez",
    fieldBody:
      "De vraies photos de chantier : l'appareil sur son trépied, l'implantation au coucher du soleil, et des parcelles mesurées avant construction. TOPOX vous accompagne du premier point au rapport.",
    photos: [
      {
        title: "La station en action",
        body: "Le voyant de guidage vert, sur un terrain prêt à bâtir.",
        alt: "Station totale réelle sur trépied avec voyant de guidage vert sur un chantier",
      },
      {
        title: "Implantation au couchant",
        body: "Repérage des fondations et des armatures avant le coulage.",
        alt: "Station totale sur trépied jaune près des armatures de fondation au coucher du soleil",
      },
      {
        title: "Des parcelles mesurées avant de bâtir",
        body: "La station domine un nouveau lotissement et ses terrassements.",
        alt: "Station totale sur trépied jaune dominant un lotissement et des terrassements",
      },
    ],
    photoCredit: "Photos : HR Surveyors / Cvstr via Wikimedia Commons",
    photoSource: "Source",
    photoChanges: "Recadrées, redimensionnées et converties en WebP.",
    howKicker: "Comment ça marche",
    howTitle: "Trois étapes pour commencer",
    steps: [
      {
        title: "Ouvrir et préparer le hors ligne",
        body: "Ouvrez TOPOX en ligne, touchez « Préparer le hors ligne », ajoutez-le à l'écran d'accueil.",
      },
      {
        title: "Travailler sur le terrain",
        body: "Ouvrez un DWG ou DXF, mesurez, éditez, calculez et enregistrez vos points, même sans couverture.",
      },
      {
        title: "Exporter et partager",
        body: "Au retour du réseau, exportez un rapport PDF, Excel ou DXF et envoyez-le à votre client ou bureau.",
      },
    ],
    pricingKicker: "Tarifs",
    pricingTitle: "Commencez gratuitement, activez Pro quand il le faut",
    pricingBody: "D'abord 7 jours d'essai Pro complet, puis choisissez selon votre travail. Vos données ne sont jamais supprimées au retour au gratuit.",
    freeName: "Gratuit",
    freePrice: "0 DA",
    freeNote: "Pour essayer et le travail de base",
    freePoints: [`${CALCULATOR_COUNT} calculs topographiques`, "Un projet avec ses points", "Notes, tâches et équipements", "Bibliothèque"],
    proName: "Pro",
    proMonthly: `${grouped(PRICING.proMonthlyDA, " ")} DA`,
    proYearly: `${grouped(PRICING.proYearlyDA, " ")} DA`,
    perMonth: "/ mois",
    perYear: "/ an",
    proNote: "Après l'essai gratuit de 7 jours",
    proPoints: [
      "Tout le gratuit",
      "Projets et points illimités",
      "Lecture DWG/DXF et extraction des points",
      "Export des rapports PDF et Excel",
      "Sauvegarde",
    ],
    businessName: "Business",
    businessMonthly: `${grouped(PRICING.businessMonthlyPerUserDA, " ")} DA`,
    businessYearly: `${grouped(PRICING.businessYearlyPerUserDA, " ")} DA`,
    perUser: "par utilisateur",
    businessNote: "Pour les entreprises, bureaux et équipes",
    businessPoints: [
      "Tout Pro",
      "Plusieurs membres d'équipe",
      "Projets partagés et collaboration",
      "Identité de l'entreprise sur les rapports",
    ],
    pricingNote: "Tarifs prévus — paiement bientôt : aucun montant prélevé pour l'instant, essai Pro gratuit de 7 jours disponible. Le gratuit reste gratuit, vos données sont locales et la synchronisation cloud arrive.",
    faqTitle: "Questions fréquentes",
    faqs: [
      {
        q: "TOPOX fonctionne-t-il vraiment sans internet ?",
        a: "Oui. Ouvrez-le une fois en ligne et touchez « Préparer le hors ligne » pour télécharger les moteurs DWG et PDF sur votre téléphone. Ensuite, écrans, lecteur et calculs s'ouvrent sans couverture, et vos données restent sur l'appareil.",
      },
      {
        q: "La conversion DWG vers DXF abîme-t-elle mon fichier ?",
        a: "Non. La conversion crée une copie DXF pour l'aperçu, la mesure et l'extraction des points ; votre DWG original reste intact. Le travail officiel final reste sur l'original dans Covadis ou AutoCAD.",
      },
      {
        q: "Où sont conservées mes données ?",
        a: "Sur votre appareil uniquement pour l'instant : projets, points et fichiers restent dans votre navigateur et votre application installée, la synchronisation cloud arrive plus tard. Exportez une sauvegarde JSON depuis les paramètres — attention : elle n'inclut ni les pièces jointes ni le contenu des fichiers.",
      },
      {
        q: "Quelles langues sont disponibles ?",
        a: "Le français d'abord, puis l'arabe en RTL complet et l'anglais. Changez de langue depuis l'accueil ou les paramètres, vos données et projets ne changent pas.",
      },
      {
        q: "Que se passe-t-il après l'essai ?",
        a: "Les calculs restent gratuits et vos données et projets sont tous conservés ; seules les fonctions Pro se verrouillent jusqu'à l'activation. Rien n'est supprimé.",
      },
    ],
    finalTitle: "Essayez TOPOX sur votre prochain chantier",
    finalBody: "Ouvrez votre plan, mesurez et calculez, même sans couverture. Sept jours complets de Pro pour décider vous-même.",
    whatsapp: "WhatsApp — bientôt",
    footerTagline: "Une plateforme. Toutes les solutions topographiques.",
    footerApp: "Ouvrir l'application",
    footerRights: "TOPOX · مسّاحي — conçu pour le topographe de terrain.",
    mockTabs: ["Annotation", "Draw", "Edit", "Layer", "Measure", "Dimension", "Color"],
    mockFile: "BENCHMARKS MRU.dwg",
    mockMeasure: "42.50 m",
  },
  en: {
    dir: "ltr",
    title: "TOPOX · مسّاحي — One Platform. All Surveying Solutions.",
    nav: { features: "Features", how: "How it works", pricing: "Pricing", faq: "FAQ", open: "Open the app" },
    heroBadge: "For surveyors in Algeria — in the field, even with no coverage",
    heroTitleA: "One Platform.",
    heroTitleB: "All Surveying Solutions.",
    heroBody:
      "TOPOX is the complete surveying platform: a full-screen DWG/DXF reader, 33 surveying calculators, traverse adjustment, reports, projects and clients — on your phone, without internet after the first open, even with no coverage.",
    ctaTrial: "Try free for 7 days",
    ctaFeatures: "Explore features",
    heroNote: "Full Pro trial for 7 days. Your data stays on your device.",
    offlineBadge: "Works offline",
    trust: ["Works with no coverage", "Français · العربية · English", "Data on your device", "Installs to home screen"],
    problemKicker: "The problem",
    problemTitle: "Where surveying work happens, the network doesn't follow",
    problems: [
      {
        title: "No coverage on site",
        body: "You reach the parcel or the road, the signal is gone, and the app that needs internet stops exactly when you need it.",
      },
      {
        title: "Drawing in one place, maths in another",
        body: "The DWG on the computer, calculations on paper, points in a notebook, and the report rebuilt from scratch back at the office.",
      },
      {
        title: "Back to the office for one detail",
        body: "Measuring a distance on the drawing or checking one layer can cost a whole trip and part of the working day.",
      },
    ],
    solutionTitle: "The answer: your survey office in your pocket",
    solutionBody:
      "Open TOPOX once while online, tap “Prepare offline work”, then work anywhere: open the drawing, measure and edit, calculate, and record your points. When coverage returns, everything is ready to export and share.",
    solutionPoints: [
      "Drawings, calculators and reports work after first open, with no network",
      "Previous files reopen with one tap in the reader",
      "Clean full-screen interface, no diagnostic clutter for the customer",
    ],
    featuresKicker: "Features",
    featuresTitle: "Everything the surveyor needs, in one platform",
    featuresBody: "From opening the drawing in the field to a report ready for the client.",
    features: [
      {
        title: "Full-screen DWG / DXF reader",
        body: "Drawing on a black canvas filling the screen, DWG converted directly on-device, layers, measure, dimension, annotation, editing, and recent files in one tap.",
      },
      {
        title: `${CALCULATOR_COUNT} surveying calculators`,
        body: "Distance and bearing, intersections, free station, setting out, curves, leveling, earthwork, UTM and coordinates, every result saved to reports.",
      },
      {
        title: "Traverse adjustment",
        body: "DMS or decimal angles, angular and linear closure, Bowditch correction, full table and polygon plot, with Excel and CSV import.",
      },
      {
        title: "Mini CAD",
        body: "Draw point, line, polygon, circle, arc and text; move, copy, rotate and scale; then export DXF or an image.",
      },
      {
        title: "PDF and Excel reports",
        body: "A4 reports with your office identity, points, quantities and traverse tables exported to Excel, clean printing for the client.",
      },
      {
        title: "Projects and clients",
        body: "Projects with E/N/Z points, attachments, photos and history; clients with their projects and totals; quantities and materials in dinars.",
      },
      {
        title: "Works offline",
        body: "Installs to the home screen like an app, DWG and PDF engines kept on the phone, for areas with no coverage.",
      },
      {
        title: "Three languages",
        body: "French first, then a full Arabic RTL interface and English, with correct surveying terms, and your data is never translated.",
      },
    ],
    showcaseTitle: "Screens from real work",
    showcase: [
      { title: "The reader in the field", body: "Measure, dimension and layers over the drawing, with a clear bottom toolbar." },
      { title: "Traverse adjustment", body: "Closure and correction table and polygon plot on one screen." },
      { title: "Report ready", body: "Your result on a clean A4 page with TOPOX and your office identity." },
    ],
    fieldKicker: "From the field",
    fieldTitle: "The total station as you know it",
    fieldBody:
      "Real site photographs: the instrument on its tripod, set-out at sunset, and residential plots measured before building. TOPOX stays with you from the first point to the report.",
    photos: [
      {
        title: "The station at work",
        body: "The green guide light showing on a cleared construction site.",
        alt: "Real total station on a tripod with a green guide light on a construction site",
      },
      {
        title: "Set-out at sunset",
        body: "Marking foundations and reinforcement before the pour.",
        alt: "Total station on a yellow tripod beside foundation reinforcement at sunset",
      },
      {
        title: "Plots measured before building",
        body: "The station overlooking a new residential development and earthworks.",
        alt: "Total station on a yellow tripod overlooking a residential development and earthworks",
      },
    ],
    photoCredit: "Photos: HR Surveyors / Cvstr via Wikimedia Commons",
    photoSource: "Source",
    photoChanges: "Cropped, resized and converted to WebP.",
    howKicker: "How it works",
    howTitle: "Three steps to start",
    steps: [
      {
        title: "Open and prepare offline",
        body: "Open TOPOX while online, tap “Prepare offline work”, and add it to your home screen.",
      },
      {
        title: "Work in the field",
        body: "Open a DWG or DXF, measure, edit, calculate and record your points, even with no coverage.",
      },
      {
        title: "Export and share",
        body: "When coverage returns, export a PDF, Excel or DXF report and send it to your client or office.",
      },
    ],
    pricingKicker: "Pricing",
    pricingTitle: "Start free, activate Pro when you need it",
    pricingBody: "First a full 7-day Pro trial, then choose what fits your work. Your data is never deleted when you return to free.",
    freeName: "Free",
    freePrice: "0 DA",
    freeNote: "For trying out and basic work",
    freePoints: [`${CALCULATOR_COUNT} surveying calculators`, "One project with its points", "Notes, tasks and equipment", "Library"],
    proName: "Pro",
    proMonthly: `${grouped(PRICING.proMonthlyDA, ",")} DA`,
    proYearly: `${grouped(PRICING.proYearlyDA, ",")} DA`,
    perMonth: "/ month",
    perYear: "/ year",
    proNote: "After the 7-day free trial",
    proPoints: [
      "Everything in Free",
      "Unlimited projects and points",
      "DWG/DXF reading and point extraction",
      "PDF and Excel report export",
      "Backup",
    ],
    businessName: "Business",
    businessMonthly: `${grouped(PRICING.businessMonthlyPerUserDA, ",")} DA`,
    businessYearly: `${grouped(PRICING.businessYearlyPerUserDA, ",")} DA`,
    perUser: "per user",
    businessNote: "For companies, offices and teams",
    businessPoints: [
      "Everything in Pro",
      "Multiple team members",
      "Shared projects and team collaboration",
      "Company identity on reports",
    ],
    pricingNote: "Planned prices — payment coming soon: nothing is charged now, and the 7-day free Pro trial is available. Free stays free, your data is local on your device and cloud sync is coming.",
    faqTitle: "Frequently asked questions",
    faqs: [
      {
        q: "Does TOPOX really work without internet?",
        a: "Yes. Open it once while online and tap “Prepare offline work” to download the DWG and PDF engines to your phone. After that, screens, reader and calculators open with no coverage, and your data stays on the device.",
      },
      {
        q: "Does converting DWG to DXF damage my file?",
        a: "No. Conversion makes a DXF copy for preview, measuring and point extraction; your original DWG stays untouched. Final official work stays on the original in Covadis or AutoCAD.",
      },
      {
        q: "Where is my data stored?",
        a: "On your device only for now: projects, points and kept files stay in your browser and installed app, and cloud sync is coming later. Export a JSON backup from Settings whenever you want — note it does not include attachments or file contents.",
      },
      {
        q: "Which languages are available?",
        a: "French first, then Arabic with full RTL, and English. Switch language from home or Settings; your data and projects do not change.",
      },
      {
        q: "What happens after the trial ends?",
        a: "Calculators stay free and all your data and projects are kept; only Pro features lock until you activate. Nothing is deleted.",
      },
    ],
    finalTitle: "Try TOPOX on your next site",
    finalBody: "Open your drawing, measure and calculate, even with no coverage. Seven full days of Pro to decide for yourself.",
    whatsapp: "WhatsApp — coming soon",
    footerTagline: "One Platform. All Surveying Solutions.",
    footerApp: "Open the app",
    footerRights: "TOPOX · مسّاحي — made for the field surveyor.",
    mockTabs: ["Annotation", "Draw", "Edit", "Layer", "Measure", "Dimension", "Color"],
    mockFile: "BENCHMARKS MRU.dwg",
    mockMeasure: "42.50 m",
  },
};

const FEATURE_ICONS = [Layers, Calculator, Route, PenTool, FileDown, FolderKanban, WifiOff, Signal];

// Real total-station field photographs, optimized to WebP and embedded
// as data URIs in ./photos (no hotlinking, no binary files in the repo).
// HR Surveyors / Cvstr, Wikimedia Commons, CC BY 4.0 — attribution and
// licence links render with each photo.
const FIELD_PHOTOS = [
  {
    src: TOTAL_STATION_ACTIVE,
    source: "https://commons.wikimedia.org/wiki/File:Active_total_station_on_a_construction_site.jpg",
    imgClass: "object-center",
  },
  {
    src: TOTAL_STATION_SETOUT_SUNSET,
    source: "https://commons.wikimedia.org/wiki/File:Total_station_construction_set-out_at_sunset.jpg",
    imgClass: "object-[68%_center]",
  },
  {
    src: TOTAL_STATION_HERO,
    source: "https://commons.wikimedia.org/wiki/File:Total_station_overlooking_a_residential_development.jpg",
    imgClass: "object-[28%_center]",
  },
];
const PHOTO_LICENSE = "https://creativecommons.org/licenses/by/4.0/";

function SectionHead({ kicker, title, body }: { kicker?: string; title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      {kicker && (
        <p className="text-sm font-extrabold uppercase tracking-wide text-[#0e7a4f]">{kicker}</p>
      )}
      <h2 className="mt-2 text-[28px] font-extrabold leading-snug text-[#10231a] sm:text-[34px]">{title}</h2>
      {body && <p className="mt-3 text-[16px] leading-relaxed text-[#4d6357]">{body}</p>}
    </div>
  );
}

/** Original phone mockup: black-canvas DWG reader with parcel, contours,
 *  points, a dimension, and the reader's bottom tool tabs. */
function PhoneMockup({ copy }: { copy: Copy }) {
  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      <div className="overflow-hidden rounded-[36px] bg-[#0a0f0c] shadow-[0_30px_70px_rgba(6,61,39,0.35)] ring-1 ring-black/30">
        {/* top bar */}
        <div dir="ltr" className="flex items-center gap-2 bg-[#101a13] px-4 py-3 text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-sm">✕</span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-bold">{copy.mockFile}</span>
          <span className="rounded-full bg-[#f5c400] px-2 py-0.5 text-[11px] font-extrabold text-[#1a2b12]">DWG</span>
        </div>
        {/* drawing canvas */}
        <svg viewBox="0 0 320 340" className="block w-full" role="img" aria-label={copy.showcase[0]?.title}>
          <defs>
            <pattern id="lp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M20 0H0V20" fill="none" stroke="#1d2b21" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="320" height="340" fill="#050807" />
          <rect width="320" height="340" fill="url(#lp-grid)" />
          {/* contours */}
          <path d="M-10 250 C70 210 120 260 190 225 S300 190 335 215" fill="none" stroke="#7a5b12" strokeWidth="1.6" />
          <path d="M-10 285 C80 245 140 295 215 258 S305 228 335 250" fill="none" stroke="#7a5b12" strokeWidth="1.6" />
          <path d="M-10 215 C60 178 115 222 180 190 S295 155 335 180" fill="none" stroke="#5c4a16" strokeWidth="1.4" />
          {/* parcel boundary */}
          <polygon points="70,70 245,48 272,185 150,235 58,180" fill="rgba(245,196,0,0.06)" stroke="#f5c400" strokeWidth="2.6" strokeLinejoin="round" />
          {/* inner lines */}
          <path d="M70 70 L150 235 M245 48 L58 180" stroke="#2f9e63" strokeWidth="1.4" strokeDasharray="5 4" />
          <circle cx="168" cy="140" r="34" fill="none" stroke="#4cc3ff" strokeWidth="1.6" />
          {/* points */}
          {([
            [70, 70], [245, 48], [272, 185], [150, 235], [58, 180], [168, 140],
          ] as [number, number][]).map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="6" fill="#0a0f0c" stroke="#ffffff" strokeWidth="2" />
              <circle cx={x} cy={y} r="2.4" fill="#f5c400" />
            </g>
          ))}
          {/* dimension */}
          <g stroke="#ffffff" strokeWidth="1.4">
            <line x1="70" y1="42" x2="245" y2="22" />
            <line x1="70" y1="50" x2="70" y2="34" />
            <line x1="245" y1="30" x2="245" y2="14" />
          </g>
          <rect x="128" y="14" width="62" height="20" rx="10" fill="#f5c400" />
          <text x="159" y="28" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1a2b12">{copy.mockMeasure}</text>
          {/* north arrow */}
          <g transform="translate(292,34)">
            <circle r="13" fill="none" stroke="#3d5c48" />
            <path d="M0 -9 L4 5 L0 1 L-4 5 Z" fill="#f5c400" />
            <text y="-17" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">N</text>
          </g>
          {/* scale bar */}
          <g transform="translate(18,312)">
            <rect width="30" height="6" fill="#ffffff" />
            <rect x="30" width="30" height="6" fill="#0e7a4f" />
            <rect x="60" width="30" height="6" fill="#f5c400" />
            <text y="-5" fontSize="9" fill="#cfe0d4">0        10        20 m</text>
          </g>
        </svg>
        {/* bottom tool tabs */}
        <div dir="ltr" className="flex items-stretch justify-between gap-0.5 bg-[#101a13] px-1.5 py-2">
          {copy.mockTabs.map((tab, i) => (
            <span
              key={tab}
              className={`flex-1 truncate rounded-lg px-0.5 py-1.5 text-center text-[9.5px] font-bold ${
                i === 4 ? "bg-[#f5c400] text-[#1a2b12]" : "text-[#cfe0d4]"
              }`}
            >
              {tab}
            </span>
          ))}
        </div>
      </div>
      {/* floating offline badge */}
      <div className="absolute -bottom-4 start-1/2 flex -translate-x-1/2 rtl:translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-[#0b5d3b] px-4 py-2 text-sm font-extrabold text-white shadow-lg ring-2 ring-white">
        <CloudOff size={17} aria-hidden className="text-[#f5c400]" />
        {copy.offlineBadge}
      </div>
    </div>
  );
}

function ShowcaseArt({ index }: { index: number }) {
  if (index === 0) {
    return (
      <svg viewBox="0 0 320 190" className="block w-full" role="img" aria-hidden>
        <rect width="320" height="190" fill="#050807" />
        <polygon points="60,45 240,30 262,130 140,160 48,122" fill="rgba(245,196,0,0.07)" stroke="#f5c400" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M0 150 C80 120 150 165 230 132 S310 108 320 118" fill="none" stroke="#7a5b12" strokeWidth="1.6" />
        <circle cx="160" cy="95" r="26" fill="none" stroke="#4cc3ff" strokeWidth="1.6" />
        {([[60, 45], [240, 30], [262, 130], [140, 160], [48, 122]] as [number, number][]).map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="5" fill="#0a0f0c" stroke="#fff" strokeWidth="2" />
            <circle cx={x} cy={y} r="2" fill="#f5c400" />
          </g>
        ))}
        <g>
          <rect x="0" y="162" width="320" height="28" fill="#101a13" />
          {["Annotation", "Draw", "Edit", "Layer", "Measure", "Dimension"].map((tab, i) => (
            <text key={tab} x={27 + i * 53} y="180" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={i === 4 ? "#f5c400" : "#cfe0d4"}>
              {tab}
            </text>
          ))}
        </g>
      </svg>
    );
  }
  if (index === 1) {
    return (
      <svg viewBox="0 0 320 190" className="block w-full" role="img" aria-hidden>
        <rect width="320" height="190" fill="#f3f8f3" />
        <polygon points="52,140 120,52 205,38 258,105 190,152" fill="rgba(14,122,79,0.10)" stroke="#0b5d3b" strokeWidth="2.4" strokeLinejoin="round" />
        {([[52, 140], [120, 52], [205, 38], [258, 105], [190, 152]] as [number, number][]).map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="6" fill="#fff" stroke="#0b5d3b" strokeWidth="2.4" />
            <text x={x + 10} y={y - 8} fontSize="11" fontWeight="800" fill="#10231a">P{i + 1}</text>
          </g>
        ))}
        <path d="M160 22 L166 40 L160 34 L154 40 Z" fill="#d9a800" />
        <text x="160" y="16" textAnchor="middle" fontSize="11" fontWeight="800" fill="#10231a">N</text>
        <g fontSize="10.5" fill="#4d6357">
          <rect x="18" y="158" width="284" height="22" rx="8" fill="#ffffff" stroke="#cfe0d4" />
          <text x="30" y="173">ΣΔE ≈ 0.000</text>
          <text x="128" y="173">ΣΔN ≈ 0.000</text>
          <text x="226" y="173" fontWeight="800" fill="#0b5d3b">1 : 32 412</text>
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 320 190" className="block w-full" role="img" aria-hidden>
      <rect width="320" height="190" fill="#e7f0e8" />
      <rect x="86" y="14" width="148" height="168" rx="6" fill="#ffffff" stroke="#cfe0d4" />
      <rect x="86" y="14" width="148" height="30" rx="6" fill="#0b5d3b" />
      <text x="160" y="34" textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="2" fill="#ffffff">
        TOP<tspan fill="#f5c400">O</tspan>X
      </text>
      {[58, 74, 90, 106].map((y, i) => (
        <rect key={y} x="102" y={y} width={i % 2 ? 92 : 116} height="7" rx="3.5" fill="#d8e6db" />
      ))}
      <rect x="102" y="124" width="116" height="26" rx="8" fill="#fff8d6" stroke="#f5c400" />
      <text x="160" y="141" textAnchor="middle" fontSize="12" fontWeight="800" fill="#7c6200">1 248.36 m²</text>
      <path d="M102 168 q18 -10 34 0 t34 0" fill="none" stroke="#0e7a4f" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CtaButton({ children, href = "/" }: { children: ReactNode; href?: string }) {
  // Animata Ripple Button (MIT), adapted in src/animata — landing only.
  return <RippleCta href={href}>{children}</RippleCta>;
}

export function Landing() {
  // French first for a new visitor; a stored choice is preserved.
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return initialLang(window.localStorage.getItem(LANG_STORAGE_KEY));
    } catch {
      return initialLang(null);
    }
  });
  const copy = COPY[lang];
  // Only a tap is an explicit choice: it must survive into the app
  // and never be overridden by the app's seeded default language.
  const chooseLang = (next: Lang) => {
    setLang(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
      window.localStorage.setItem(LANG_EXPLICIT_KEY, "1");
    } catch {
      // storage unavailable; language still applies to this page
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = copy.dir;
    document.title = copy.title;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // storage unavailable; language still applies to this page
    }
  }, [lang, copy.dir, copy.title]);

  return (
    <div dir={copy.dir} className="min-h-dvh bg-[#f4f8f4] text-[#10231a]">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-[#d8e6db] bg-white/92 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <a href="/landing" className="flex items-center gap-2.5" aria-label="TOPOX">
            <TopoxLogo size={40} label="TOPOX" />
            <span className="leading-tight">
              <span dir="ltr" className="block text-[19px] font-extrabold tracking-[0.14em] text-[#0b5d3b]">
                TOP<span className="text-[#d9a800]">O</span>X
                <span dir="rtl" className="ms-2 text-[14px] font-bold tracking-normal text-[#4d6357]">· مسّاحي</span>
              </span>
              <span className="block text-[12px] font-semibold text-[#4d6357]">{copy.footerTagline}</span>
            </span>
          </a>
          <nav className="ms-auto hidden items-center gap-5 text-[15px] font-bold text-[#33503f] md:flex" aria-label="TOPOX">
            <a className="hover:text-[#0b5d3b]" href="#features">{copy.nav.features}</a>
            <a className="hover:text-[#0b5d3b]" href="#how">{copy.nav.how}</a>
            <a className="hover:text-[#0b5d3b]" href="#pricing">{copy.nav.pricing}</a>
            <a className="hover:text-[#0b5d3b]" href="#faq">{copy.nav.faq}</a>
          </nav>
          <div className="ms-auto flex items-center gap-2 md:ms-0">
            <div role="group" aria-label="Language" className="flex items-center gap-0.5 rounded-full bg-[#0b5d3b] p-1">
              {([
                { code: "fr", label: "Français" },
                { code: "ar", label: "العربية" },
                { code: "en", label: "English" },
              ] as { code: Lang; label: string }[]).map((option) => (
                <button
                  key={option.code}
                  type="button"
                  onClick={() => chooseLang(option.code)}
                  aria-pressed={lang === option.code}
                  className={`flex h-9 min-w-11 items-center justify-center rounded-full px-2.5 text-[13px] font-extrabold active:scale-95 ${
                    lang === option.code ? "bg-[#f5c400] text-[#1a2b12]" : "text-[#f5c400]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <a
              href="/"
              className="hidden min-h-11 items-center rounded-full bg-[#0b5d3b] px-5 font-extrabold text-white transition hover:bg-[#0e7a4f] active:scale-[0.98] sm:inline-flex"
            >
              {copy.nav.open}
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#07130d] text-white">
        {/* Real total station over a residential development (credited
            below and in the field gallery), under a CAD Dark veil. */}
        <img
          src={TOTAL_STATION_HERO}
          alt=""
          aria-hidden
          loading="eager"
          className="absolute inset-0 h-full w-full object-cover object-[30%_center] opacity-60"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#07130d] via-[#04120b]/45 to-[#04120b]/70"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden
          style={{
            backgroundImage:
              "linear-gradient(rgba(245,196,0,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(245,196,0,0.07) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-2 lg:pt-16">
          <div className="text-center lg:text-start">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-extrabold text-[#ffe27a] shadow-sm ring-1 ring-white/25 backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-[#f5c400]" aria-hidden />
              {copy.heroBadge}
            </p>
            <h1 className="mt-5 text-[36px] font-extrabold leading-[1.25] sm:text-[46px]">
              {copy.heroTitleA}
              <span className="block text-[#f5c400]">
                {copy.heroTitleB}
                <span className="mt-1 block h-2 w-40 rounded-full bg-[#2f9e63] max-lg:mx-auto" aria-hidden />
              </span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-[17px] leading-relaxed text-white/85 lg:mx-0">
              {copy.heroBody}
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
              <CtaButton>{copy.ctaTrial}</CtaButton>
              <a
                href="#features"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-white/10 px-6 py-3 font-extrabold text-white ring-2 ring-white/35 backdrop-blur transition hover:bg-white/20 active:scale-[0.98]"
              >
                {copy.ctaFeatures}
              </a>
            </div>
            <p className="mt-4 text-sm font-semibold text-white/70">{copy.heroNote}</p>
            <ul className="mt-7 flex flex-wrap justify-center gap-2 lg:justify-start">
              {copy.trust.map((item) => (
                <li
                  key={item}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-bold text-white ring-1 ring-white/20 backdrop-blur"
                >
                  <Check size={15} aria-hidden className="text-[#f5c400]" />
                  {item}
                </li>
              ))}
            </ul>
            {/* Factual stats only (registry/pricing constants), digit-roll. */}
            <dl className="mt-7 grid max-w-md grid-cols-3 gap-2 max-lg:mx-auto">
              {[
                { value: String(CALCULATOR_COUNT), label: lang === "fr" ? "calculs topo" : lang === "en" ? "survey calculators" : "حاسبة مساحة" },
                { value: "3", label: lang === "fr" ? "langues FR·AR·EN" : lang === "en" ? "languages FR·AR·EN" : "لغات FR·عربي·EN" },
                { value: String(PRICING.trialDays), label: lang === "fr" ? "jours d'essai Pro" : lang === "en" ? "days Pro trial" : "أيام تجربة Pro" },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-white/10 px-2 py-3 text-center ring-1 ring-white/20 backdrop-blur">
                  <dd className="text-[26px] font-extrabold leading-none text-[#f5c400]">
                    <FlowNumber value={stat.value} />
                  </dd>
                  <dt className="mt-1.5 text-[12px] font-bold leading-snug text-white/80">{stat.label}</dt>
                </div>
              ))}
            </dl>
          </div>
          <div className="pb-6">
            <PhoneMockup copy={copy} />
          </div>
        </div>
        <p dir="ltr" className="relative pb-3 text-center text-[11px] font-semibold text-white/55">
          <a
            href="https://commons.wikimedia.org/wiki/File:Total_station_overlooking_a_residential_development.jpg"
            target="_blank"
            rel="noreferrer"
            className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
          >
            HR Surveyors / Cvstr
          </a>
          {" · "}
          <a
            href={PHOTO_LICENSE}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
          >
            CC BY 4.0
          </a>
        </p>
      </section>

      {/* Problem / solution */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <SectionHead kicker={copy.problemKicker} title={copy.problemTitle} />
        <Reveal className="mt-10 grid gap-4 md:grid-cols-3">
          {copy.problems.map((problem) => (
            <article key={problem.title} className="rounded-[24px] bg-white p-6 shadow-[0_8px_28px_rgba(11,93,59,0.08)] ring-1 ring-[#d8e6db]">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff3c4] text-[#7c6200]">
                <Signal size={24} aria-hidden />
              </span>
              <h3 className="mt-4 text-[18px] font-extrabold leading-snug">{problem.title}</h3>
              <p className="mt-2 leading-relaxed text-[#4d6357]">{problem.body}</p>
            </article>
          ))}
        </Reveal>
        <div className="mt-6 grid items-center gap-8 overflow-hidden rounded-[28px] bg-[#0b5d3b] p-7 text-white shadow-[0_18px_44px_rgba(11,93,59,0.30)] sm:p-10 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <h3 className="text-[26px] font-extrabold leading-snug">{copy.solutionTitle}</h3>
            <p className="mt-3 leading-relaxed text-white/85">{copy.solutionBody}</p>
            <ul className="mt-5 space-y-2.5">
              {copy.solutionPoints.map((point) => (
                <li key={point} className="flex items-start gap-2.5 font-semibold">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f5c400] text-[#1a2b12]">
                    <Check size={15} aria-hidden />
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>
          {/* Real total station at work (same photo as the field
              gallery's first card), cropped to the illustration's
              original 320×240 footprint. HR Surveyors / Cvstr,
              Wikimedia Commons, CC BY 4.0 — credited in place. */}
          <figure className="mx-auto w-full max-w-[320px]">
            <img
              src={TOTAL_STATION_ACTIVE}
              alt={copy.photos[0]?.alt ?? ""}
              loading="lazy"
              className="aspect-[4/3] w-full rounded-[24px] object-cover object-[center_55%] shadow-[0_16px_38px_rgba(0,0,0,0.35)] ring-1 ring-white/25"
            />
            <figcaption className="mt-2.5 text-center text-[12px] font-semibold text-white/60">
              HR Surveyors / Cvstr ·{" "}
              <a
                href="https://commons.wikimedia.org/wiki/File:Active_total_station_on_a_construction_site.jpg"
                target="_blank"
                rel="noreferrer"
                className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
              >
                {copy.photoSource}
              </a>
              {" · "}
              <a
                href={PHOTO_LICENSE}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
              >
                CC BY 4.0
              </a>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-24 bg-white py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead kicker={copy.featuresKicker} title={copy.featuresTitle} body={copy.featuresBody} />
          <Reveal className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {copy.features.map((feature, i) => {
              const Icon = FEATURE_ICONS[i % FEATURE_ICONS.length] ?? Layers;
              return (
                <article
                  key={feature.title}
                  className="rounded-[24px] bg-[#f4f8f4] p-6 ring-1 ring-[#d8e6db] transition hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(11,93,59,0.12)]"
                  style={{ borderBottom: `4px solid ${i % 2 ? "#0e7a4f" : "#f5c400"}` }}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0b5d3b] text-[#f5c400]">
                    <Icon size={24} aria-hidden />
                  </span>
                  <h3 className="mt-4 text-[17px] font-extrabold leading-snug">{feature.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#4d6357]">{feature.body}</p>
                </article>
              );
            })}
          </Reveal>

          {/* Showcase mockups */}
          <h3 className="mt-16 text-center text-[24px] font-extrabold">{copy.showcaseTitle}</h3>
          <Reveal className="mt-8 grid gap-5 md:grid-cols-3">
            {copy.showcase.map((item, i) => (
              <article key={item.title} className="overflow-hidden rounded-[24px] bg-white shadow-[0_10px_32px_rgba(11,93,59,0.10)] ring-1 ring-[#d8e6db]">
                <ShowcaseArt index={i} />
                <div className="p-5">
                  <h4 className="font-extrabold">{item.title}</h4>
                  <p className="mt-1 text-[15px] leading-relaxed text-[#4d6357]">{item.body}</p>
                </div>
              </article>
            ))}
          </Reveal>
        </div>
      </section>

      {/* Field gallery: real total-station photographs (CC BY 4.0) */}
      <section id="field" className="relative overflow-hidden bg-[#07130d] py-16 text-white">
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden
          style={{
            backgroundImage:
              "linear-gradient(rgba(245,196,0,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(245,196,0,0.06) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-extrabold uppercase tracking-wide text-[#f5c400]">{copy.fieldKicker}</p>
            <h2 className="mt-2 text-[28px] font-extrabold leading-snug sm:text-[34px]">{copy.fieldTitle}</h2>
            <p className="mt-3 text-[16px] leading-relaxed text-white/75">{copy.fieldBody}</p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {FIELD_PHOTOS.map((photo, i) => {
              const caption = copy.photos[i];
              if (!caption) return null;
              return (
                <figure
                  key={photo.source}
                  className="overflow-hidden rounded-[24px] bg-[#0d1f15] ring-1 ring-white/10"
                >
                  <img
                    src={photo.src}
                    alt={caption.alt}
                    loading="lazy"
                    className={`aspect-[4/5] w-full object-cover ${photo.imgClass}`}
                  />
                  <figcaption className="p-5">
                    <h3 className="font-extrabold">{caption.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-white/70">{caption.body}</p>
                    <p className="mt-3 text-[12px] font-semibold text-white/55">
                      HR Surveyors / Cvstr ·{" "}
                      <a
                        href={photo.source}
                        target="_blank"
                        rel="noreferrer"
                        className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
                      >
                        {copy.photoSource}
                      </a>
                      {" · "}
                      <a
                        href={PHOTO_LICENSE}
                        target="_blank"
                        rel="noreferrer"
                        className="underline decoration-[#f5c400]/60 underline-offset-2 hover:text-white"
                      >
                        CC BY 4.0
                      </a>
                    </p>
                  </figcaption>
                </figure>
              );
            })}
          </div>
          <p className="mt-6 text-center text-[13px] font-semibold text-white/55">
            {copy.photoCredit} · CC BY 4.0 — {copy.photoChanges}
          </p>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6">
        <SectionHead kicker={copy.howKicker} title={copy.howTitle} />
        <ol className="relative mt-12 grid gap-10 md:grid-cols-3 md:gap-6">
          <span className="absolute start-[16%] end-[16%] top-7 hidden border-t-4 border-dashed border-[#bcd8c2] md:block" aria-hidden />
          {copy.steps.map((step, i) => (
            <li key={step.title} className="relative text-center">
              <span className="relative z-10 mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#f5c400] text-[22px] font-extrabold text-[#1a2b12] shadow-[0_10px_24px_rgba(245,196,0,0.45)] ring-4 ring-[#f4f8f4]">
                {i + 1}
              </span>
              <h3 className="mt-4 text-[18px] font-extrabold">{step.title}</h3>
              <p className="mx-auto mt-2 max-w-xs leading-relaxed text-[#4d6357]">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-24 bg-[#e9f4ec] py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead kicker={copy.pricingKicker} title={copy.pricingTitle} body={copy.pricingBody} />
          <Reveal className="mx-auto mt-10 grid max-w-5xl gap-5 md:grid-cols-3">
            <article className="rounded-[28px] bg-white p-7 shadow-[0_10px_32px_rgba(11,93,59,0.08)] ring-1 ring-[#d8e6db]">
              <h3 className="text-[18px] font-extrabold text-[#33503f]">{copy.freeName}</h3>
              <p className="mt-3 text-[36px] font-extrabold leading-none text-[#10231a]">{copy.freePrice}</p>
              <p className="mt-2 text-sm font-semibold text-[#4d6357]">{copy.freeNote}</p>
              <ul className="mt-6 space-y-3">
                {copy.freePoints.map((point) => (
                  <li key={point} className="flex items-start gap-2.5 font-semibold text-[#33503f]">
                    <Check size={19} aria-hidden className="mt-0.5 shrink-0 text-[#0e7a4f]" />
                    {point}
                  </li>
                ))}
              </ul>
              <a
                href="/"
                className="mt-7 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-white px-6 py-3 font-extrabold text-[#0b5d3b] ring-2 ring-[#0b5d3b]/30 transition hover:ring-[#0b5d3b]/60 active:scale-[0.98]"
              >
                {copy.nav.open}
              </a>
            </article>
            <article className="relative rounded-[28px] bg-[#0b5d3b] p-7 text-white shadow-[0_20px_48px_rgba(11,93,59,0.35)]">
              <span className="absolute -top-3.5 start-6 rounded-full bg-[#f5c400] px-3.5 py-1 text-[13px] font-extrabold text-[#1a2b12] shadow">
                {copy.ctaTrial}
              </span>
              <h3 className="text-[18px] font-extrabold text-[#f5c400]">{copy.proName}</h3>
              <p className="mt-3 text-[36px] font-extrabold leading-none">
                {copy.proMonthly}
                <span className="text-[16px] font-bold text-white/75"> {copy.perMonth}</span>
              </p>
              <p className="mt-2 font-bold text-white/90">
                {copy.proYearly}
                <span className="text-sm font-semibold text-white/75"> {copy.perYear}</span>
              </p>
              <p className="mt-1 text-sm font-semibold text-white/75">{copy.proNote}</p>
              <ul className="mt-6 space-y-3">
                {copy.proPoints.map((point) => (
                  <li key={point} className="flex items-start gap-2.5 font-semibold">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f5c400] text-[#1a2b12]">
                      <Check size={13} aria-hidden />
                    </span>
                    {point}
                  </li>
                ))}
              </ul>
              <a
                href="/"
                className="mt-7 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#f5c400] px-6 py-3 font-extrabold text-[#1a2b12] shadow-[0_10px_26px_rgba(245,196,0,0.40)] transition hover:brightness-105 active:scale-[0.98]"
              >
                {copy.ctaTrial}
              </a>
            </article>
            <article className="rounded-[28px] bg-white p-7 shadow-[0_10px_32px_rgba(11,93,59,0.08)] ring-1 ring-[#d8e6db]">
              <h3 className="text-[18px] font-extrabold text-[#33503f]">{copy.businessName}</h3>
              <p className="mt-3 text-[36px] font-extrabold leading-none text-[#10231a]">
                {copy.businessMonthly}
                <span className="text-[16px] font-bold text-[#4d6357]"> {copy.perMonth} · {copy.perUser}</span>
              </p>
              <p className="mt-2 font-bold text-[#33503f]">
                {copy.businessYearly}
                <span className="text-sm font-semibold text-[#4d6357]"> {copy.perYear} · {copy.perUser}</span>
              </p>
              <p className="mt-1 text-sm font-semibold text-[#4d6357]">{copy.businessNote}</p>
              <ul className="mt-6 space-y-3">
                {copy.businessPoints.map((point) => (
                  <li key={point} className="flex items-start gap-2.5 font-semibold text-[#33503f]">
                    <Check size={19} aria-hidden className="mt-0.5 shrink-0 text-[#0e7a4f]" />
                    {point}
                  </li>
                ))}
              </ul>
              <a
                href="/"
                className="mt-7 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-white px-6 py-3 font-extrabold text-[#0b5d3b] ring-2 ring-[#0b5d3b]/30 transition hover:ring-[#0b5d3b]/60 active:scale-[0.98]"
              >
                {copy.nav.open}
              </a>
            </article>
          </Reveal>
          <p className="mx-auto mt-6 max-w-3xl text-center text-sm font-bold text-[#33503f]">
            {copy.pricingNote}
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-4 py-16 sm:px-6">
        <SectionHead title={copy.faqTitle} />
        <div className="mt-9 space-y-3">
          {copy.faqs.map((faq) => (
            <details
              key={faq.q}
              className="group rounded-[20px] bg-white px-5 py-1 shadow-[0_6px_22px_rgba(11,93,59,0.06)] ring-1 ring-[#d8e6db]"
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 font-extrabold text-[#10231a] [&::-webkit-details-marker]:hidden">
                {faq.q}
                <ChevronDown size={20} aria-hidden className="shrink-0 text-[#0e7a4f] transition group-open:rotate-180" />
              </summary>
              <p className="pb-4 leading-relaxed text-[#4d6357]">{faq.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-16 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[32px] bg-[#063d27] px-6 py-14 text-center text-white shadow-[0_24px_56px_rgba(6,61,39,0.40)]">
          <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-40" aria-hidden preserveAspectRatio="none" viewBox="0 0 1200 360">
            <path d="M-40 290 C240 225 420 325 680 265 S1060 195 1260 250" fill="none" stroke="#0e7a4f" strokeWidth="2" />
            <path d="M-40 330 C260 265 460 360 720 305 S1080 240 1260 290" fill="none" stroke="#145c3c" strokeWidth="2" />
          </svg>
          <div className="relative">
            <TopoxLogo size={64} dark label="TOPOX" />
            <h2 className="mx-auto mt-4 max-w-2xl text-[30px] font-extrabold leading-snug sm:text-[36px]">{copy.finalTitle}</h2>
            <p className="mx-auto mt-3 max-w-xl leading-relaxed text-white/85">{copy.finalBody}</p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <CtaButton>{copy.ctaTrial}</CtaButton>
              {/* Placeholder until Hocine provides the real WhatsApp number. */}
              <span
                aria-disabled="true"
                className="inline-flex min-h-12 cursor-not-allowed items-center justify-center gap-2 rounded-full bg-white/10 px-6 py-3 font-extrabold text-white/70 ring-2 ring-white/25"
              >
                <MessageCircle size={20} aria-hidden className="text-[#f5c400]" />
                {copy.whatsapp}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#d8e6db] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-7 sm:px-6">
          <span className="flex items-center gap-2.5">
            <TopoxLogo size={34} label="TOPOX" />
            <span className="leading-tight">
              <span dir="ltr" className="block font-extrabold tracking-[0.14em] text-[#0b5d3b]">
                TOP<span className="text-[#d9a800]">O</span>X
              </span>
              <span className="block text-[12px] font-semibold text-[#4d6357]">{copy.footerTagline}</span>
            </span>
          </span>
          <nav className="ms-auto flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-bold text-[#33503f]" aria-label="TOPOX">
            <a className="hover:text-[#0b5d3b]" href="#features">{copy.nav.features}</a>
            <a className="hover:text-[#0b5d3b]" href="#pricing">{copy.nav.pricing}</a>
            <a className="hover:text-[#0b5d3b]" href="#faq">{copy.nav.faq}</a>
            <a className="text-[#0b5d3b] hover:underline" href="/">{copy.footerApp}</a>
          </nav>
          <p className="w-full text-[13px] font-semibold text-[#4d6357]">{copy.footerRights}</p>
        </div>
      </footer>
    </div>
  );
}
