// First-run seed: the same clearly-labelled training data (مشروع تدريبي)
// and 12 example reports (مثال) the Muse version seeds once. Everything
// here is deletable and never re-seeded after the first run.
// The identical data is exported as seed-data.json at the project root.

import { nowIso, type Store } from "./store";

const EXAMPLE_REPORTS: {
  type: string; title: string;
  inputs: Record<string, string | number>;
  results: Record<string, string | number>;
}[] = [
  {
    type: "level-hi", title: "مثال: الميزانية HI — مناسيب أرضية",
    inputs: { "منسوب النقطة المرجعية BM1 (m)": 912.35, "قراءة الخلفية BS (m)": 1.428, "قراءة أمامية P1 (m)": 1.105, "قراءة أمامية P2 (m)": 1.642, "قراءة أمامية P3 (m)": 0.987 },
    results: { "ارتفاع الجهاز HI (m)": 913.778, "منسوب P1 (m)": 912.673, "منسوب P2 (m)": 912.136, "منسوب P3 (m)": 912.791 },
  },
  {
    type: "point-from", title: "مثال: نقطة من نقطة — غرس ركن قطعة",
    inputs: { "E النقطة المعلومة (m)": 512340.125, "N النقطة المعلومة (m)": 4056789.44, "المسافة (m)": 45.475, "الاتجاه — Gisement": "90°00′00″" },
    results: { "E النقطة الجديدة (m)": 512385.6, "N النقطة الجديدة (m)": 4056789.44 },
  },
  {
    type: "distance-bearing", title: "مثال: المسافة والاتجاه P1 ← P2",
    inputs: { "E1 (m)": 512340.125, "N1 (m)": 4056789.44, "E2 (m)": 512385.6, "N2 (m)": 4056789.44 },
    results: { "المسافة الأفقية (m)": 45.475, "الاتجاه (gisement)": "90°00′00″", "ΔE (m)": 45.475, "ΔN (m)": 0 },
  },
  {
    type: "area", title: "مثال: المساحة بالإحداثيات — قطعة مستطيلة",
    inputs: { "عدد النقاط": 4, "P1 (E / N)": "512340.125 / 4056789.440", "P2 (E / N)": "512385.600 / 4056789.440", "P3 (E / N)": "512385.600 / 4056824.900", "P4 (E / N)": "512340.125 / 4056824.900" },
    results: { "المساحة (m²)": 1612.85, "المساحة (آر)": 16.13, "المساحة (هكتار)": 0.1613, "المحيط (m)": 162.87 },
  },
  {
    type: "setup-check", title: "مثال: فحص تمركز المحطة الشاملة",
    inputs: { "المحطة": "S1", "نقطة التوجيه الخلفي": "BM1", "ارتفاع الجهاز (m)": 1.512, "ارتفاع العاكس (m)": 1.5, "المسافة المعلومة S1–BM1 (m)": 62.318, "المسافة المقاسة (m)": 62.321 },
    results: { "فرق المسافة (mm)": 3, "فرق الاتجاه (″)": 4, "فرق المنسوب (mm)": 2, "النتيجة": "التمركز صالح — الفروق داخل التسامح" },
  },
  {
    type: "slope", title: "مثال: الميل بين منسوبين — طريق ترابي",
    inputs: { "منسوب البداية Z1 (m)": 912.35, "منسوب النهاية Z2 (m)": 914.02, "المسافة الأفقية (m)": 35.46 },
    results: { "فرق المنسوب ΔZ (m)": 1.67, "الميل (%)": 4.71, "زاوية الميل": "2°41′48″", "النسبة": "1 : 21.24" },
  },
  {
    type: "area-report", title: "مثال: تقرير قياس مساحة — قطعة سكنية",
    inputs: { "المشروع": "قطعة سكنية — مثال تدريبي", "عدد الأركان": 4, "الضلع الشمالي (m)": 45.475, "الضلع الشرقي (m)": 35.46, "الضلع الجنوبي (m)": 45.475, "الضلع الغربي (m)": 35.46 },
    results: { "المساحة (m²)": 1612.85, "المساحة (آر)": 16.13, "المساحة (هكتار)": 0.1613, "المحيط (m)": 162.87, "طريقة الحساب": "الشريطية (Shoelace) من إحداثيات الأركان" },
  },
  {
    type: "survey-report", title: "مثال: تقرير رفع — موقع سكني",
    inputs: { "المشروع": "رفع موقع سكني — مثال تدريبي", "البلدية / الولاية": "المدية / المدية", "الأداة": "محطة شاملة + GPS RTK", "عدد النقاط المرفوعة": 48, "نقاط الارتكاز": "BM1، BM2" },
    results: { "المساحة المرفوعة (m²)": 1612.85, "دقة الإغلاق": "1 : 12500", "الملفات المسلّمة": "مخطط طبوغرافي PDF + نقاط CSV + DXF", "ملاحظة": "الحدود مؤكدة بحضور الجيران" },
  },
  {
    type: "quantities-report", title: "مثال: كميات بيت سكني — حفر وخرسانة",
    inputs: { "العمل": "بيت سكني — مثال تدريبي", "حفر وتسوية (m³)": 120, "سعر الحفر (دج/m³)": 450, "خرسانة الأساسات (m³)": 18.5, "سعر الخرسانة (دج/m³)": 9500, "نقل الأتربة (رحلة)": 8, "سعر الرحلة (دج)": 6000 },
    results: { "مبلغ الحفر (دج)": 54000, "مبلغ الخرسانة (دج)": 175750, "مبلغ النقل (دج)": 48000, "المجموع (دج)": 277750 },
  },
  {
    type: "benchmarks", title: "مثال: البنش ماركات ونقاط التحكم",
    inputs: { "المشروع": "قطعة سكنية — مثال تدريبي", "النظام المرجعي": "UTM 31N — WGS84" },
    results: {
      "BM1 — E / N / Z": "512340.125 / 4056789.440 / 912.350",
      "BM2 — E / N / Z": "512385.600 / 4056824.900 / 914.020",
      "BM3 — E / N / Z": "512362.400 / 4056807.100 / 913.410",
      "حالة النقاط": "مثبتة بمسامير حديدية ومصبوغة بالأحمر",
    },
  },
  {
    type: "site-notes", title: "مثال: ملاحظات الموقع — يوم الرفع",
    inputs: { "التاريخ": "2026-12-23", "الطقس": "صحو، رياح خفيفة", "الحاضرون": "الزبون + جاران" },
    results: {
      "ملاحظة 1": "الحد الشرقي مؤكد بسياج قائم",
      "ملاحظة 2": "نقطة BM2 قرب عمود الكهرباء، محمية بحجر",
      "ملاحظة 3": "إعادة قياس الضلع الشمالي بعد إزالة الأتربة",
      "المهمة التالية": "تسليم المخطط وملف DXF للزبون",
    },
  },
  {
    type: "equipment-receipt", title: "مثال: وصل تسليم أجهزة",
    inputs: { "المسلِّم": "مثال تدريبي", "المستلِم": "مثال تدريبي", "التاريخ": "2026-12-23" },
    results: {
      "محطة شاملة": "1 — مع بطارية وشاحن",
      "GPS/GNSS RTK": "1 — قاعدة + متنقل",
      "عاكس (prisme)": 2,
      "حامل ثلاثي (trépied)": 2,
      "الحالة عند التسليم": "سليمة، معايرة صالحة حتى 2027-03-15",
    },
  },
];

export function seedStore(): Store {
  const now = nowIso();
  // The training calculation is calculation #1; the other 11 example
  // reports follow in reverse so newest-first listing reads Level·HI
  // first — exactly like the server seed.
  const distanceBearing = EXAMPLE_REPORTS.find((r) => r.type === "distance-bearing");
  const rest = EXAMPLE_REPORTS.filter((r) => r.type !== "distance-bearing").reverse();
  const calculations = [distanceBearing, ...rest]
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r, i) => ({
      id: i + 1, type: r.type, title: r.title, projectId: null,
      schemaVersion: 1, inputs: { ...r.inputs }, results: { ...r.results },
      isExample: true, createdAt: now,
    }));

  return {
    version: 1,
    projects: [{
      id: 1, name: "مشروع تدريبي — رفع قطعة أرض",
      wilaya: "المدية", commune: "المدية", client: "مثال تدريبي",
      clientId: null, date: "2026-12-23", status: "active",
      crs: null, datum: null, utmZone: null,
      isExample: true, createdAt: now, updatedAt: now,
    }],
    clients: [],
    attachments: [],
    projectEvents: [],
    points: [
      { id: 1, projectId: 1, name: "P1", e: 512340.125, n: 4056789.44, z: 912.35, code: null, layer: null, source: null, accuracy: null },
      { id: 2, projectId: 1, name: "P2", e: 512385.6, n: 4056789.44, z: 913.1, code: null, layer: null, source: null, accuracy: null },
      { id: 3, projectId: 1, name: "P3", e: 512385.6, n: 4056824.9, z: 914.02, code: null, layer: null, source: null, accuracy: null },
      { id: 4, projectId: 1, name: "P4", e: 512340.125, n: 4056824.9, z: 913.55, code: null, layer: null, source: null, accuracy: null },
    ],
    notes: [{
      id: 1, title: "مثال: ملاحظة تدريبية",
      body: "هذه ملاحظة مثال. احذفها واكتب ملاحظاتك الميدانية هنا: نقاط الارتكاز، حالة الطقس، أسماء الجيران عند التحديد (bornage).",
      projectId: 1, isExample: true, createdAt: now, updatedAt: now,
    }],
    tasks: [
      { id: 1, title: "مثال: مهمة تدريبية: مراجعة نقاط الارتكاز قبل الخروج", done: false, dueDate: "", projectId: 1, isExample: true, createdAt: now },
      { id: 2, title: "مثال: شحن بطاريات المحطة الشاملة (station totale)", done: true, dueDate: "", projectId: null, isExample: true, createdAt: now },
    ],
    calculations,
    jobs: [{
      id: 1, name: "عمل تدريبي — تسوية قطعة", projectId: 1,
      isExample: true, createdAt: now,
    }],
    quantityItems: [
      { id: 1, jobId: 1, name: "حفر وتسوية (terrassement)", unit: "m³", qty: 120, unitPrice: 450 },
      { id: 2, jobId: 1, name: "نقل الأتربة", unit: "رحلة", qty: 8, unitPrice: 6000 },
    ],
    equipment: [
      { id: 1, category: "total-station", name: "محطة شاملة (مثال)", model: "Station totale", serial: "EX-001", count: 1, calibrationDue: "2027-03-15", notes: "مثال تدريبي — عدّله بجهازك الحقيقي", isExample: true },
      { id: 2, category: "gps", name: "GPS/GNSS RTK (مثال)", model: "Récepteur GNSS", serial: "EX-002", count: 1, calibrationDue: "", notes: "", isExample: true },
      { id: 3, category: "prism", name: "عاكس (prisme) (مثال)", model: "", serial: "", count: 2, calibrationDue: "", notes: "", isExample: true },
      { id: 4, category: "tripod", name: "حامل ثلاثي (trépied) (مثال)", model: "", serial: "", count: 2, calibrationDue: "", notes: "", isExample: true },
    ],
    library: [
      { id: 1, name: "مثال: مخطط طبوغرافي تدريبي", folder: "examples", kind: "PDF", link: "", sizeLabel: "", blobKey: null, mimeType: null, sizeBytes: null, notesJson: null, isExample: true, deletedAt: null, createdAt: now },
      { id: 2, name: "مثال: نقاط P1–P4", folder: "points", kind: "TXT", link: "", sizeLabel: "", blobKey: null, mimeType: null, sizeBytes: null, notesJson: null, isExample: true, deletedAt: null, createdAt: now },
    ],
    sketches: [],
    benchmarks: [],
    siteNotes: [],
    expenses: [],
    settings: {
      coordDecimals: 3, angleUnit: "dms",
      // French first on a new device; existing devices keep their
      // saved language (this seed only runs on first run).
      language: "fr",
      prefs: {}, lastBackupAt: null,
      companyName: "", companyLogoBlobKey: null,
      // New visitors start on the free plan (previewMode on): free
      // limits apply, the 7-day Pro trial is one tap away, and no
      // owner/developer tools are shown. Existing devices keep their
      // stored settings untouched (the owner keeps full access).
      subscriptionStatus: "free", trialStartedAt: null,
      subscriptionPlan: "none", previewMode: true,
    },
    nextId: {
      projects: 2, clients: 1, attachments: 1, projectEvents: 1,
      points: 5, notes: 2, tasks: 3, calculations: calculations.length + 1,
      jobs: 2, quantityItems: 3, equipment: 5, library: 3,
      sketches: 1, benchmarks: 1, siteNotes: 1, expenses: 1,
    },
  };
}
