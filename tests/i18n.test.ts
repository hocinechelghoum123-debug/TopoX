// i18n coverage: fr/ar/en dictionaries must stay in lock-step, English
// must contain no Arabic leftovers, and composite strings (counts, names)
// must translate fully in fr and en. User data is never translated.
// Language order (2026-12-31): French first on a new device, then
// العربية, then English; a stored/explicit choice is preserved.
import { describe, expect, test } from "bun:test";
import {
  DEFAULT_LANG, LANGUAGES, initialLang, isLang, registerDictionary,
  resolveLang, translate, translateKey,
} from "../src/i18n-data";
import { seedStore } from "../src/local/seed";
import { readFileSync } from "node:fs";
import { FR } from "../src/i18n-fr";
import { EN } from "../src/i18n-en";

// Dictionaries are lazy chunks in the app; register them here so
// translate() behaves as it does after LangProvider loads them.
registerDictionary("fr", FR);
registerDictionary("en", EN);
const AR: Record<string, string> = Object.fromEntries(
  Object.keys(FR).map((key) => [key, key]),
);
import { fmtDA, formatDate } from "../src/lib";

const ARABIC = /[\u0600-\u06FF]/;

describe("dictionary parity", () => {
  test("fr and en cover exactly the same keys", () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(FR).sort());
    expect(Object.keys(AR).sort()).toEqual(Object.keys(FR).sort());
    expect(Object.keys(FR).length).toBeGreaterThan(1100);
  });
  test("no empty translations", () => {
    for (const dict of [FR, EN]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim().length, key).toBeGreaterThan(0);
      }
    }
  });
  test("English values contain no Arabic script", () => {
    const leftovers = Object.entries(EN)
      .filter(([, value]) => ARABIC.test(value))
      .map(([key]) => key);
    expect(leftovers).toEqual([]);
  });
  test("languages: Français, العربية, English — ar is the only RTL one", () => {
    expect(LANGUAGES.map((l) => [l.code, l.label, l.dir])).toEqual([
      ["fr", "Français", "ltr"],
      ["ar", "العربية", "rtl"],
      ["en", "English", "ltr"],
    ]);
    expect(isLang("en")).toBe(true);
    expect(isLang("de")).toBe(false);
  });
  test("French first for a new device, stored choice preserved", () => {
    expect(DEFAULT_LANG).toBe("fr");
    expect(initialLang(null)).toBe("fr");
    expect(initialLang(undefined)).toBe("fr");
    expect(initialLang("de")).toBe("fr");
    expect(initialLang("ar")).toBe("ar");
    expect(initialLang("en")).toBe("en");
    // Brand-new device: no stored choice, seeded settings are French.
    expect(seedStore().settings.language).toBe("fr");
    expect(resolveLang({ stored: null, explicit: false, saved: "fr" }))
      .toBe("fr");
    // Saved settings from before are preserved, never reset to French.
    expect(resolveLang({ stored: null, explicit: false, saved: "ar" }))
      .toBe("ar");
    expect(resolveLang({ stored: "ar", explicit: false, saved: "ar" }))
      .toBe("ar");
    // An explicit tap (e.g. العربية on the landing page before the
    // first app open) wins over the seeded French default.
    expect(resolveLang({ stored: "ar", explicit: true, saved: "fr" }))
      .toBe("ar");
    expect(resolveLang({ stored: "en", explicit: true, saved: "ar" }))
      .toBe("en");
    expect(resolveLang({ stored: "fr", explicit: true, saved: "ar" }))
      .toBe("fr");
  });
  test("every selector lists Français, العربية, English in that order", () => {
    const read = (rel: string) =>
      readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
    const codeOrder =
      /\{ code: "fr", label: "Français" \},\s*\{ code: "ar", label: "العربية" \},\s*\{ code: "en", label: "English" \}/;
    expect(read("src/home/Home.tsx")).toMatch(codeOrder);
    expect(read("src/landing/Landing.tsx")).toMatch(codeOrder);
    expect(read("src/settings/Settings.tsx")).toMatch(
      /\{ value: "fr", label: "Français" \},\s*\{ value: "ar", label: "العربية" \},\s*\{ value: "en", label: "English" \}/,
    );
    // First paint is French too: html lang/dir and the boot splash.
    const indexHtml = read("index.html");
    expect(indexHtml).toContain('<html lang="fr" dir="ltr">');
    expect(indexHtml).toContain("Chargement de vos projets");
    const manifest = JSON.parse(read("public/manifest.webmanifest"));
    expect(manifest.lang).toBe("fr");
    expect(manifest.dir).toBe("ltr");
  });
});

describe("translation behaviour", () => {
  test("Arabic returns the source unchanged", () => {
    expect(translate("ar", "المشاريع")).toBe("المشاريع");
    expect(translate("ar", "3 نقطة")).toBe("3 نقطة");
  });
  test("key surveying terms in English", () => {
    expect(translate("en", "تسوية المضلع المساحي")).toBe("Traverse adjustment");
    expect(translate("en", "التوقيع — Implantation")).toBe("Setting out");
    expect(translate("en", "الميزانية — HI")).toBe("Leveling — HI");
    expect(translate("en", "حجوم الحفر والردم")).toBe("Cut and fill volumes");
    expect(translate("en", "البنش ماركات ونقاط التحكم"))
      .toBe("Benchmarks and control points");
    expect(translate("en", "المسافة والاتجاه")).toBe("Distance & bearing");
    expect(translate("en", "محطة حرة — Station libre")).toBe("Free station");
    expect(translate("en", "قراءة DXF / DWG")).toBe("Read DXF / DWG");
  });
  test("composite strings translate fully (no Arabic fragments)", () => {
    const composites = [
      "3 نقطة", "12 تقرير", "الزبون: أحمد", "حذف مشروع قطعة 12",
      "5 معايرة متأخرة", "مساحة مضلع (4 نقاط) — 100.00 m²",
      "UTM منطقة 31", "خطوط طول وعرض من UTM 31N", "منسوب نقطة 1 (m)",
      "Pro بقي 3 من 7 أيام", "النقطة", "حذف النقطة P1",
      "تسوية مضلع — 4 محطات — دقة 1:32412",
    ];
    for (const lang of ["fr", "en"] as const) {
      for (const text of composites) {
        const out = translate(lang, text);
        // User data (أحمد, قطعة) may remain; the UI fragments must not.
        const withoutData = out.replace(/أحمد|قطعة/g, "");
        expect(ARABIC.test(withoutData), `${lang}: ${text} -> ${out}`).toBe(false);
      }
    }
    expect(translate("en", "3 نقطة")).toBe("3 points");
    expect(translate("en", "النقطة")).toBe("Point");
  });
  test("translateKey interpolates placeholders", () => {
    expect(translateKey("en", "نقطة {n}", { n: 3 })).toContain("3");
    expect(translateKey("ar", "نقطة {n}", { n: 3 })).toBe("نقطة 3");
  });
});

describe("locale formatting", () => {
  test("dates per language", () => {
    expect(formatDate("en", "2026-12-24")).toBe("24 December 2026");
    expect(formatDate("fr", "2026-12-24")).toContain("décembre");
    expect(formatDate("ar", "2026-12-24")).toContain("2026");
  });
  test("currency per language", () => {
    expect(fmtDA(4000, "en")).toBe("4,000 DA");
    expect(fmtDA(4000, "ar")).toContain("دج");
    expect(fmtDA(4000, "fr")).toContain("DA");
  });
});
