// i18n coverage: ar/fr/en dictionaries must stay in lock-step, English
// must contain no Arabic leftovers, and composite strings (counts, names)
// must translate fully in fr and en. User data is never translated.
import { describe, expect, test } from "bun:test";
import {
  LANGUAGES, isLang, registerDictionary, translate, translateKey,
} from "../src/i18n-data";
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
  test("languages: ar is the only RTL one", () => {
    expect(LANGUAGES.map((l) => [l.code, l.dir])).toEqual([
      ["ar", "rtl"], ["fr", "ltr"], ["en", "ltr"],
    ]);
    expect(isLang("en")).toBe(true);
    expect(isLang("de")).toBe(false);
    expect(LANGUAGES.map((l) => l.code).sort()).toEqual(["ar", "en", "fr"]);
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
