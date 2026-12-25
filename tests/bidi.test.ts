import { describe, expect, test } from "bun:test";
import { tokenizeArabicBidi } from "../src/shared/BidiText";

describe("tokenizeArabicBidi", () => {
  test("isolates Latin names and adds space after Arabic waw conjunction", () => {
    const parts = tokenizeArabicBidi("مخططات AutoCAD وCovadis — DWG يُحوَّل مباشرة");
    expect(parts).toEqual([
      { text: "مخططات ", ltr: false },
      { text: "AutoCAD", ltr: true },
      { text: " و ", ltr: false },
      { text: "Covadis", ltr: true },
      { text: " — ", ltr: false },
      { text: "DWG", ltr: true },
      { text: " يُحوَّل مباشرة", ltr: false },
    ]);
  });

  test("handles DWG/PDF/OCR engine list cleanly", () => {
    const parts = tokenizeArabicBidi("محركات DWG وPDF وOCR الآن");
    expect(parts).toEqual([
      { text: "محركات ", ltr: false },
      { text: "DWG", ltr: true },
      { text: " و ", ltr: false },
      { text: "PDF", ltr: true },
      { text: " و ", ltr: false },
      { text: "OCR", ltr: true },
      { text: " الآن", ltr: false },
    ]);
  });

  test("keeps slash-joined acronyms together as one LTR token", () => {
    const parts = tokenizeArabicBidi("قارئ PDF وKML/KMZ");
    expect(parts).toEqual([
      { text: "قارئ ", ltr: false },
      { text: "PDF", ltr: true },
      { text: " و ", ltr: false },
      { text: "KML/KMZ", ltr: true },
    ]);
  });

  test("does not insert spaces into normal Arabic words starting with waw", () => {
    const parts = tokenizeArabicBidi("واحد ومشاريعك والمخططات");
    expect(parts).toEqual([{ text: "واحد ومشاريعك والمخططات", ltr: false }]);
  });

  test("handles DXF / DWG with spaces around slash", () => {
    const parts = tokenizeArabicBidi("قراءة DXF / DWG");
    expect(parts).toEqual([
      { text: "قراءة ", ltr: false },
      { text: "DXF / DWG", ltr: true },
    ]);
  });

  test("handles Arabic waw attached to UTM after comma or space", () => {
    const parts = tokenizeArabicBidi("منحنيات وUTM. النتائج");
    expect(parts).toEqual([
      { text: "منحنيات و ", ltr: false },
      { text: "UTM", ltr: true },
      { text: ". النتائج", ltr: false },
    ]);
  });
});
