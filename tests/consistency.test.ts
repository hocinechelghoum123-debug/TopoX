// Cross-surface consistency (2026-12-31): canonical test prices,
// calculator count, example-data labelling, generic greeting and
// platform positioning must agree on landing / help / subscription /
// home in Arabic, French and English.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CALCULATOR_COUNT, PRICING, PRO_YEARLY_MONTHLY_EQUIVALENT_DA, PRO_YEARLY_SAVING_DA } from "../src/pricing";
import { EXTRA_SPECS } from "../src/kit/ExtraCalcs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const landing = read("src/landing/Landing.tsx");
const home = read("src/home/Home.tsx");
const subscription = read("src/Subscription.tsx");
const settings = read("src/settings/Settings.tsx");
const seed = read("src/local/seed.ts");
const indexHtml = read("index.html");

describe("canonical test prices (simulation only)", () => {
  test("approved values", () => {
    expect(PRICING).toEqual({
      trialDays: 7,
      proMonthlyDA: 500,
      proYearlyDA: 4000,
      businessMonthlyPerUserDA: 1500,
      businessYearlyPerUserDA: 12000,
    });
    // Derived figures are labelled equivalents/savings, not plan prices.
    expect(PRO_YEARLY_MONTHLY_EQUIVALENT_DA).toBe(333);
    expect(PRO_YEARLY_SAVING_DA).toBe(2000);
  });
  test("every price surface reads the canonical module", () => {
    for (const src of [landing, subscription, settings]) {
      expect(src).toContain("PRICING.proMonthlyDA");
      expect(src).toContain("PRICING.proYearlyDA");
      expect(src).toContain("PRICING.businessMonthlyPerUserDA");
      expect(src).toContain("PRICING.businessYearlyPerUserDA");
    }
    expect(read("src/payment/paymentSettings.ts"))
      .toContain("BARIDIMOB_AMOUNT_DA = PRICING.proMonthlyDA");
  });
  test("landing shows Free, Pro and Business with a simulation note in 3 languages", () => {
    expect(landing).toContain("businessName");
    expect(landing).toContain("أسعار مخططة — الدفع قريباً");
    expect(landing).toContain("Tarifs prévus — paiement bientôt");
    expect(landing).toContain("Planned prices — payment coming soon");
    // No stale marketing prices.
    expect(landing).not.toMatch(/2[ ,]?000 (دج|DA)|5[ ,]?000 (دج|DA)/);
  });
});

describe("calculator count from the registry", () => {
  test("14 base + 19 extra = 33 everywhere", () => {
    const index = read("src/calculators/index.tsx");
    const base = [...index.matchAll(/\{ type: "[a-z0-9-]+", title:/g)].length;
    expect(base).toBe(14);
    expect(Object.keys(EXTRA_SPECS)).toHaveLength(19);
    expect(base + Object.keys(EXTRA_SPECS).length).toBe(CALCULATOR_COUNT);
    expect(CALCULATOR_COUNT).toBe(33);
  });
  test("help, landing and subscription say 33, never 14", () => {
    expect(home).toContain("33 حاسبة طبوغرافية");
    expect(subscription).toContain("33 أداة");
    for (const src of [home, landing, subscription, read("src/i18n-en.ts"), read("src/i18n-fr.ts")]) {
      expect(src).not.toMatch(/14 (حاسبة|calcul|topographic)/);
    }
  });
});

describe("example data is labelled, greeting is generic", () => {
  test("home: no hard-coded name or city, profile name only", () => {
    expect(home).not.toContain("يا حسين");
    expect(home).not.toContain("المدية");
    expect(home).toContain("loadLocalProfile()");
    expect(home).toContain("صباح الخير يا مسّاح");
    expect(home).toContain("Bonjour, géomètre");
    expect(home).toContain("Good morning, surveyor");
    // Demo notice in 3 languages, data never deleted.
    expect(home).toContain("مثال تدريبي");
    expect(home).toContain("Exemple");
    expect(home).toContain("Example");
  });
  test("seed example titles carry the مثال label", () => {
    const titles = [...seed.matchAll(/title: "([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(titles.length).toBeGreaterThan(10);
    for (const title of titles) expect(title.startsWith("مثال")).toBe(true);
    expect(seed).toContain("isExample: true");
  });
  test("search and calculator recents badge example items", () => {
    expect(read("src/search/Search.tsx")).toContain("ExampleBadge");
    expect(read("src/calculators/index.tsx")).toContain("c.isExample && <ExampleBadge />");
  });
});

describe("platform positioning", () => {
  test("One Platform / منصة واحدة on landing, home and meta", () => {
    expect(landing).toContain('heroTitleA: "منصة واحدة."');
    expect(landing).toContain('heroTitleA: "Une plateforme."');
    expect(landing).toContain('heroTitleA: "One Platform."');
    expect(landing).toContain("All Surveying Solutions.");
    expect(home).toContain("منصة واحدة. كل حلول المساحة.");
    // First-open meta is French (default language); the Arabic
    // tagline stays on the Arabic landing/home surfaces.
    expect(indexHtml).toContain("Une plateforme. Toutes les solutions topographiques.");
    expect(indexHtml).toContain("33 calculs topo");
    // Not positioned as a mere drawing/calculation phone tool.
    expect(landing).not.toContain("Your drawings and calculations with you");
    expect(landing).not.toContain("Vos plans et calculs avec vous");
    expect(landing).not.toContain("مخططاتك وحساباتك معك");
  });
});

describe("priorities 1-3 (2026-12-31 fix list)", () => {
  test("no unproven marketing claims on the landing page", () => {
    expect(landing).not.toMatch(/1[ ,]?000\+|4\.9\s*\/\s*5|99%|99٪/);
    expect(landing).toContain("No invented testimonials or usage numbers");
  });
  test("visitor starts free, test tools hidden, payment is coming soon", () => {
    expect(seed).toContain("previewMode: true");
    expect(subscription).toContain("الدفع قريباً");
    expect(subscription).toContain("{!sub.previewMode && <PaymentPanel ownerMode />}");
    expect(subscription).not.toContain("ادفع الآن");
    // One-sentence free/owner explanation in 3 languages.
    expect(subscription).toContain("أنت على الخطة المجانية");
    expect(subscription).toContain("Vous êtes sur le gratuit");
    expect(subscription).toContain("You are on the free plan");
    expect(subscription).toContain("Owner mode: full access for you");
  });
  test("example data deletable, backup warning, library limit, landing clarity", () => {
    expect(home).toContain("حذف بيانات المثال والبدء فارغاً");
    expect(read("src/api.ts")).toContain("deleteExampleData");
    expect(home).toContain("قبل أول مشروع");
    expect(home).toContain("لا تشمل المرفقات");
    expect(read("src/library/Library.tsx")).toContain("حتى 100 MB — حسب مساحة جهازك");
    expect(landing).toContain("للطبوغراف في الجزائر");
    expect(landing).toContain("المزامنة السحابية قادمة");
    expect(landing).toContain("cloud sync is coming");
  });
});
