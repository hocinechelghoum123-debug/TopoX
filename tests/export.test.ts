// P1 golden tests: XLSX writer + PDF assembler structure.
import { describe, expect, test } from "bun:test";
import { buildXlsx, crc32, zipStore } from "../src/export/xlsx";
import { assemblePdf } from "../src/export/pdf";

function unzipNames(data: Uint8Array): string[] {
  const names: string[] = [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;
  while (pos + 30 <= data.length && view.getUint32(pos, true) === 0x04034b50) {
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const size = view.getUint32(pos + 18, true);
    names.push(new TextDecoder().decode(data.subarray(pos + 30, pos + 30 + nameLen)));
    pos += 30 + nameLen + extraLen + size;
  }
  return names;
}

describe("xlsx writer", () => {
  test("crc32 matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  test("zip store round-trips entry names", () => {
    const zip = zipStore([
      { name: "a.txt", data: new TextEncoder().encode("hello") },
      { name: "dir/b.txt", data: new TextEncoder().encode("world!") },
    ]);
    expect(unzipNames(zip)).toEqual(["a.txt", "dir/b.txt"]);
  });

  test("workbook has the OOXML parts, numeric cells and RTL sheet", () => {
    const xlsx = buildXlsx([{
      name: "النقاط",
      rtl: true,
      rows: [
        ["Name", "E (m)", "N (m)"],
        ["P1", 512340.125, 4056789.44],
        ["P2", 512385.6, null],
      ],
    }]);
    expect(unzipNames(xlsx)).toEqual([
      "[Content_Types].xml", "_rels/.rels", "docProps/core.xml",
      "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    const text = new TextDecoder().decode(xlsx);
    expect(text).toContain('rightToLeft="1"');
    expect(text).toContain("<v>512340.125</v>");
    expect(text).toContain("<v>4056789.44</v>");
    expect(text).toContain("النقاط");
    // Header style (green fill) is present in styles.
    expect(text).toContain("FF0B5D3B");
  });

  test("sheet names are sanitised to Excel rules", () => {
    const xlsx = buildXlsx([{
      name: "a/b:c*d?e[f]g\\h very long sheet name over the limit",
      rows: [["x"]],
    }]);
    const text = new TextDecoder().decode(xlsx);
    expect(text).not.toContain("a/b");
  });
});

describe("pdf assembler", () => {
  test("produces a valid PDF header, xref and EOF", () => {
    // Minimal JPEG SOI/EOI bytes; assembler does not decode the image.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = assemblePdf([
      { data: jpeg, w: 100, h: 140, landscape: false },
      { data: jpeg, w: 140, h: 100, landscape: true },
    ]);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Type /Catalog");
    expect(text).toContain("/Count 2");
    expect(text).toContain("/MediaBox [0 0 595 842]");
    expect(text).toContain("/MediaBox [0 0 842 595]");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // startxref points at the xref table.
    const m = text.match(/startxref\n(\d+)/);
    expect(m).not.toBeNull();
    const at = Number(m?.[1]);
    expect(text.slice(at, at + 4)).toBe("xref");
  });
});
