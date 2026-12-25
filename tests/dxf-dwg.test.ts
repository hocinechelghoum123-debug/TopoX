// Golden tests for the DXF parser/writer and the offline-testable parts of
// DWG handling. The DWG→DXF conversion itself loads LibreDWG wasm from CDN
// at runtime, so it cannot run in this offline suite; version detection and
// the honest error paths are locked here instead.
import { describe, expect, test } from "bun:test";
import {
  DxfError, SAMPLE_DXF, countEntitiesInRect, entityBbox, entityKindCounts,
  extractPoints, generatePointsDxf, insunitsLabel,
  parseDxf, parseDxfBytes, robustFitBounds,
} from "../src/dxf";
import { TEST_DWG_BYTES, testDwgBuffer } from "../src/dwgSample";
import { visibleColor } from "../src/dxf/render";
import {
  DwgError, HUGE_DXF_BYTES, LARGE_CAD_FILE_BYTES, MAX_CAD_FILE_BYTES,
  cadFileSizeVerdict, convertDwgToDxf, detectDwgVersion, dwgVersionLabel,
  formatMb,
} from "../src/dwg";
import {
  HugeParseError, parseDxfHuge, parseDxfHugeCore,
} from "../src/dxf/hugeParse";

describe("DXF built-in sample", () => {
  const d = parseDxf(SAMPLE_DXF);
  test("entity / layer / bounds goldens", () => {
    expect(d.entities).toHaveLength(21);
    expect(d.layers.map((l) => l.name).sort()).toEqual(
      ["BORNES", "OUVRAGES", "PARCELLE", "POINTS", "TEXTES", "VOIRIE"],
    );
    expect(d.units).toBe(6); // meters
    expect(d.unsupported).toBe(0);
    expect(d.truncated).toBe(0);
    expect(d.bounds).toEqual({
      minE: 512330, minN: 4056780, maxE: 512396, maxN: 4056836,
    });
  });
  test("extracted points: 4 POINT entities, vertices on request", () => {
    const pts = extractPoints(d, false);
    expect(pts).toHaveLength(4);
    expect(pts[0]).toMatchObject({ e: 512340, n: 4056790, z: 912.35, layer: "POINTS" });
    expect(extractPoints(d, true).length).toBeGreaterThan(4);
  });
  test("insunits labels", () => {
    expect(insunitsLabel(6)).toBe("متر");
    expect(insunitsLabel(null)).toBeNull();
    expect(insunitsLabel(99)).toBeNull();
  });
});

describe("DXF writer round trip", () => {
  test("generated points DXF re-parses with same points and boundary", () => {
    const text = generatePointsDxf([
      { name: "P1", e: 512340, n: 4056790, z: 912.35 },
      { name: "P2", e: 512386, n: 4056790, z: 913.1 },
      { name: "P3", e: 512386, n: 4056825, z: null },
    ], { closedBoundary: true });
    const d = parseDxf(text);
    const pts = extractPoints(d, false);
    expect(pts).toHaveLength(3);
    expect(pts[0]).toMatchObject({ e: 512340, n: 4056790, z: 912.35 });
    expect(d.entities.some((e) => e.kind === "polyline" && e.closed)).toBe(true);
    expect(d.units).toBe(6);
  });
});

describe("DXF error paths", () => {
  test("binary DXF is rejected as binary", () => {
    const binary = "AutoCAD Binary DXF\r\n\x1a\x00rest";
    try {
      parseDxf(binary);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DxfError);
      expect((e as DxfError).code).toBe("binary");
    }
  });
  test("garbage text is rejected as invalid", () => {
    try {
      parseDxf("not a dxf at all");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DxfError);
      expect((e as DxfError).code).toBe("invalid");
    }
  });
});

describe("DWG detection (offline)", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  test("version tags and labels", () => {
    expect(detectDwgVersion(bytes("AC1032rest"))).toBe("AC1032");
    expect(dwgVersionLabel("AC1032")).toBe("2018");
    expect(detectDwgVersion(bytes("AC1015rest"))).toBe("AC1015");
    expect(dwgVersionLabel("AC1015")).toBe("2000");
    expect(detectDwgVersion(bytes("hello world"))).toBeNull();
    expect(detectDwgVersion(bytes("AC1"))).toBeNull();
  });
  test("non-DWG bytes → not-dwg, pre-R13 → unsupported-version", async () => {
    await expect(convertDwgToDxf(bytes("not a dwg file").buffer as ArrayBuffer))
      .rejects.toMatchObject({ code: "not-dwg" });
    const old = bytes("AC1009old dwg content here");
    await expect(convertDwgToDxf(old.buffer as ArrayBuffer))
      .rejects.toBeInstanceOf(DwgError);
    await expect(convertDwgToDxf(old.buffer as ArrayBuffer))
      .rejects.toMatchObject({ code: "unsupported-version", version: "AC1009" });
  });
});

describe("large CAD files (100 MB limit, capped render, full extraction)", () => {
  test("size policy: ok ≤50 MB < large ≤100 MB < too-large", () => {
    expect(MAX_CAD_FILE_BYTES).toBe(100 * 1024 * 1024);
    expect(LARGE_CAD_FILE_BYTES).toBe(50 * 1024 * 1024);
    expect(cadFileSizeVerdict(42 * 1024 * 1024)).toBe("ok");
    expect(cadFileSizeVerdict(LARGE_CAD_FILE_BYTES)).toBe("ok");
    expect(cadFileSizeVerdict(60 * 1024 * 1024)).toBe("large");
    expect(cadFileSizeVerdict(MAX_CAD_FILE_BYTES)).toBe("large");
    expect(cadFileSizeVerdict(MAX_CAD_FILE_BYTES + 1)).toBe("too-large");
    expect(formatMb(42 * 1024 * 1024)).toBe("42");
    expect(formatMb(Math.round(42.36 * 1024 * 1024))).toBe("42.4");
    expect(formatMb(MAX_CAD_FILE_BYTES)).toBe("100");
  });

  test("points past the render cap are still extracted; layer totals are whole-file", () => {
    // 35k lines exhaust the 30k render cap before the 3k points arrive.
    const parts = ["0\nSECTION\n2\nENTITIES\n"];
    for (let i = 0; i < 35000; i++) {
      parts.push(`0\nLINE\n8\nVOIRIE\n10\n${500000 + i}\n20\n${4000000 + i}\n11\n${500010 + i}\n21\n${4000010 + i}\n`);
    }
    for (let i = 0; i < 3000; i++) {
      parts.push(`0\nPOINT\n8\nPOINTS\n10\n${510000 + i}\n20\n${4010000 + i}\n30\n${900 + i / 100}\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const d = parseDxf(parts.join(""));
    expect(d.totalEntities).toBe(38000);
    expect(d.entities.length).toBeLessThanOrEqual(30000);
    expect(d.truncated).toBeGreaterThan(0);
    expect(d.pointsTruncated).toBe(0);
    const pts = extractPoints(d, false);
    expect(pts).toHaveLength(3000);
    expect(pts[0]).toMatchObject({ e: 510000, n: 4010000, layer: "POINTS" });
    expect(pts[2999]).toMatchObject({ e: 512999, n: 4012999 });
    const voirie = d.layers.find((l) => l.name === "VOIRIE");
    const pointsLayer = d.layers.find((l) => l.name === "POINTS");
    expect(voirie?.totalCount).toBe(35000);
    expect(voirie?.count).toBeLessThan(35000);
    expect(pointsLayer?.totalCount).toBe(3000);
    expect(pointsLayer?.count).toBe(3000); // points render first
    expect(d.typeCounts).toEqual({ LINE: 35000, POINT: 3000 });
  });

  test("points-only file under the render cap renders every point", () => {
    const parts = ["0\nSECTION\n2\nENTITIES\n"];
    for (let i = 0; i < 6000; i++) {
      parts.push(`0\nPOINT\n8\nPOINTS\n10\n${510000 + i}\n20\n${4010000 + i}\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const d = parseDxf(parts.join(""));
    expect(d.entities).toHaveLength(6000);
    expect(d.truncated).toBe(0);
    expect(extractPoints(d, false)).toHaveLength(6000);
  });
});

describe("silent-blank preview variants", () => {
  const dxf = (entities: string) =>
    `0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;
  const line = (layer: string, e1: number, n1: number, e2: number, n2: number, paper = false) =>
    `0\nLINE\n8\n${layer}\n${paper ? "67\n1\n" : ""}10\n${e1}\n20\n${n1}\n11\n${e2}\n21\n${n2}\n`;

  test("parseDxfBytes matches parseDxf on the sample", () => {
    const fromBytes = parseDxfBytes(new TextEncoder().encode(SAMPLE_DXF));
    const fromText = parseDxf(SAMPLE_DXF);
    expect(fromBytes.entities).toHaveLength(fromText.entities.length);
    expect(fromBytes.bounds).toEqual(fromText.bounds);
    expect(fromBytes.paperSpaceOnly).toBe(false);
  });

  test("paper-space title block does not wreck a model-space plan", () => {
    // Model plan at UTM coords + paper border at millimetre coords.
    const d = parseDxf(dxf(
      line("PARCELLE", 512330, 4056780, 512396, 4056780)
      + line("PARCELLE", 512396, 4056780, 512396, 4056836)
      + line("CADRE", 0, 0, 420, 297, true)
      + line("CADRE", 420, 297, 0, 297, true),
    ));
    expect(d.paperSpaceEntities).toBe(2);
    expect(d.paperSpaceOnly).toBe(false);
    // Only the model geometry is rendered, framed on the plan itself.
    expect(d.entities).toHaveLength(2);
    const fit = robustFitBounds(d.entities);
    expect(fit?.bounds.minE).toBe(512330);
    expect(fit?.bounds.maxN).toBe(4056836);
  });

  test("layouts are listed and paper entities retained for Model/Layout toggle", () => {
    const text =
      "0\nSECTION\n2\nTABLES\n0\nBLOCK_RECORD\n2\n*Model_Space\n"
      + "0\nBLOCK_RECORD\n2\n*Paper_Space\n0\nENDSEC\n"
      + "0\nSECTION\n2\nENTITIES\n"
      + line("PARCELLE", 512330, 4056780, 512396, 4056836)
      + "0\nLINE\n8\nCADRE\n67\n1\n410\nPlan A3\n10\n0\n20\n0\n11\n420\n21\n297\n"
      + "0\nENDSEC\n0\nSECTION\n2\nOBJECTS\n"
      + "0\nLAYOUT\n1\nModel\n0\nLAYOUT\n1\nPlan A3\n"
      + "0\nENDSEC\n0\nEOF\n";
    const d = parseDxf(text);
    expect(d.layouts).toEqual(["Plan A3"]);
    expect(d.entities).toHaveLength(1); // model only in the main view
    expect(d.paperEntities).toHaveLength(1);
    expect(d.paperEntities?.[0]?.layout).toBe("Plan A3");
    expect(d.paperBounds).toEqual({ minE: 0, minN: 0, maxE: 420, maxN: 297 });
  });

  test("paper-space-only file still renders, flagged as such", () => {
    const d = parseDxf(dxf(
      line("CADRE", 0, 0, 420, 0, true) + line("CADRE", 420, 0, 420, 297, true),
    ));
    expect(d.paperSpaceOnly).toBe(true);
    expect(d.entities).toHaveLength(2);
    expect(d.bounds).toEqual({ minE: 0, minN: 0, maxE: 420, maxN: 297 });
  });

  test("empty model space is an explicit invalid error, never blank", () => {
    expect(() => parseDxf(dxf(""))).toThrow(DxfError);
    // Only unsupported entities: also explicit, not a silent empty view.
    expect(() => parseDxf(dxf("0\n3DSOLID\n8\nX\n"))).toThrow(DxfError);
  });

  test("huge coordinates with one far outlier still frame the plan", () => {
    const parts: string[] = [];
    for (let i = 0; i < 200; i++) {
      parts.push(line("VOIRIE", 512000 + i, 4056000 + i, 512010 + i, 4056010 + i));
    }
    parts.push(line("VOIRIE", 0, 0, 10, 10)); // stray entity at origin
    const d = parseDxf(dxf(parts.join("")));
    const fit = robustFitBounds(d.entities);
    expect(fit?.outliersTrimmed).toBe(true);
    expect(fit?.bounds.minE).toBeGreaterThan(500000);
    expect(fit?.bounds.minN).toBeGreaterThan(4000000);
  });

  test("NaN coordinates are dropped instead of blanking the preview", () => {
    const d = parseDxf(dxf(
      line("A", 100, 200, 300, 200)
      + "0\nLINE\n8\nA\n10\nNaN\n20\n200\n11\n300\n21\n200\n",
    ));
    expect(d.entities).toHaveLength(1);
    expect(d.bounds).toEqual({ minE: 100, minN: 200, maxE: 300, maxN: 200 });
  });
});

describe("blank-preview diagnosis (UTM scale + block-heavy)", () => {
  const dxf = (entities: string, blocks = "") =>
    `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n`
    + `0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;
  const line = (layer: string, e1: number, n1: number, e2: number, n2: number) =>
    `0\nLINE\n8\n${layer}\n10\n${e1}\n20\n${n1}\n11\n${e2}\n21\n${n2}\n`;

  test("UTM drawing (E~500000, N~4000000) fits and fills the viewport", () => {
    const parts: string[] = [];
    for (let i = 0; i < 50; i++) {
      parts.push(line("VOIRIE", 500000 + i * 4, 4000000 + i * 3, 500040 + i * 4, 4000030 + i * 3));
    }
    parts.push("0\nPOINT\n8\nPOINTS\n10\n500100\n20\n4000100\n30\n812.5\n");
    parts.push("0\nTEXT\n8\nTEXTES\n10\n500050\n20\n4000050\n40\n2.5\n1\nP1\n");
    const d = parseDxf(dxf(parts.join("")));
    expect(d.entities.length).toBe(52);
    expect(entityKindCounts(d.entities)).toEqual({ point: 1, polyline: 50, text: 1 });
    const fit = robustFitBounds(d.entities);
    expect(fit).not.toBeNull();
    // The fitted viewport must actually contain the drawing.
    const bboxes = d.entities.map(entityBbox);
    const inView = countEntitiesInRect(d.entities, bboxes, fit!.bounds);
    expect(inView).toBe(52);
    // A viewport far away contains nothing (the auto-recovery trigger).
    expect(countEntitiesInRect(d.entities, bboxes, {
      minE: 0, minN: 0, maxE: 100, maxN: 100,
    })).toBe(0);
    // Hidden layers are excluded from the viewport count.
    expect(countEntitiesInRect(
      d.entities, bboxes, fit!.bounds, new Set(["VOIRIE"]),
    )).toBe(2);
  });

  test("block-heavy drawing: 200 INSERTs expand into the viewport", () => {
    const block =
      "0\nBLOCK\n8\n0\n2\nBORNE\n70\n0\n10\n0\n20\n0\n"
      + line("0", -1, 0, 1, 0)
      + line("0", 0, -1, 0, 1)
      + "0\nCIRCLE\n8\n0\n10\n0\n20\n0\n40\n0.5\n"
      + "0\nENDBLK\n8\n0\n";
    const inserts: string[] = [];
    for (let i = 0; i < 200; i++) {
      inserts.push(
        `0\nINSERT\n8\nBORNES\n2\nBORNE\n10\n${512000 + (i % 20) * 10}\n`
        + `20\n${4056000 + Math.floor(i / 20) * 10}\n41\n2\n42\n2\n`,
      );
    }
    const d = parseDxf(dxf(inserts.join(""), block));
    expect(d.typeCounts.INSERT).toBe(200);
    // 3 entities per block instance, scaled x2 around UTM insertion points.
    expect(d.entities.length).toBe(600);
    expect(d.bounds).toEqual({
      minE: 511998, minN: 4055998, maxE: 512192, maxN: 4056092,
    });
    const bboxes = d.entities.map(entityBbox);
    expect(countEntitiesInRect(d.entities, bboxes, d.bounds!)).toBe(600);
    expect(d.entities.every((e) => e.layer === "BORNES")).toBe(true);
  });

  test("light CAD colours are darkened for the light preview", () => {
    expect(visibleColor("#ffffff")).not.toBe("#ffffff");
    expect(visibleColor("#ffff00")).not.toBe("#ffff00"); // yellow
    expect(visibleColor("#00ffff")).not.toBe("#00ffff"); // cyan
    expect(visibleColor("#dc2626")).toBe("#dc2626"); // already readable
    expect(visibleColor("#334155")).toBe("#334155");
  });

  test("embedded engine-test DWG sample is a real DWG 2018", () => {
    const buffer = testDwgBuffer();
    expect(buffer.byteLength).toBe(TEST_DWG_BYTES);
    expect(detectDwgVersion(new Uint8Array(buffer))).toBe("AC1032");
    // Fresh copy each call: conversion may transfer/consume the buffer.
    expect(testDwgBuffer()).not.toBe(buffer);
  });
});

describe("huge DXF streaming parser (221 MB converted DXF case)", () => {
  test("threshold is well below the 221 MB output that killed iOS", () => {
    expect(HUGE_DXF_BYTES).toBe(24 * 1024 * 1024);
    expect(HUGE_DXF_BYTES).toBeLessThan(221 * 1024 * 1024);
  });

  test("sample parses with whole-file summary, points and bounds", async () => {
    const d = await parseDxfHuge(new TextEncoder().encode(SAMPLE_DXF));
    expect(d.hugeMode).toBe(true);
    expect(d.units).toBe(6);
    expect(d.totalPoints).toBe(4);
    expect(d.collectedPoints).toHaveLength(4);
    expect(d.layers.map((l) => l.name).sort()).toEqual(
      ["BORNES", "OUVRAGES", "PARCELLE", "POINTS", "TEXTES", "VOIRIE"],
    );
    // HATCH elevation 0,0 / ELLIPSE relative axis must not wreck bounds.
    expect(d.bounds?.minE).toBe(512330);
    expect(d.bounds?.minN).toBe(4056780);
    expect(d.bounds?.maxE).toBe(512396);
    expect(d.degraded).toContain("hatch-skipped");
  });

  test("caps render/points but counts cover the whole file", async () => {
    const parts = ["0\nSECTION\n2\nENTITIES\n"];
    for (let i = 0; i < 40000; i++) {
      parts.push(`0\nLINE\n8\nVOIRIE\n10\n${500000 + i}\n20\n${4000000 + i}\n11\n${500010 + i}\n21\n${4000010 + i}\n`);
    }
    for (let i = 0; i < 60000; i++) {
      parts.push(`0\nPOINT\n8\nPOINTS\n10\n${510000 + i}\n20\n${4010000 + i}\n30\n${900 + i / 100}\n`);
    }
    for (let i = 0; i < 5000; i++) {
      parts.push(`0\nTEXT\n8\nTEXTES\n10\n${520000 + i}\n20\n${4020000 + i}\n40\n2.5\n1\nP${i}\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const progress: number[] = [];
    const d = await parseDxfHuge(
      new TextEncoder().encode(parts.join("")),
      { onProgress: (pct) => progress.push(pct) },
    );
    expect(d.totalEntities).toBe(105000);
    expect(d.typeCounts).toEqual({ LINE: 40000, POINT: 60000, TEXT: 5000 });
    expect(d.totalPoints).toBe(60000);
    expect(d.collectedPoints).toHaveLength(50000); // collected cap
    expect(d.pointsTruncated).toBe(10000);
    expect(d.entities.length).toBeLessThanOrEqual(24000 + 3000 + 5000);
    expect(d.truncated).toBeGreaterThan(0);
    expect(d.degraded).toContain("render-cap");
    expect(d.degraded).toContain("points-cap");
    expect(d.degraded).toContain("text-cap");
    const voirie = d.layers.find((l) => l.name === "VOIRIE");
    expect(voirie?.totalCount).toBe(40000);
    expect(progress[progress.length - 1]).toBe(100);
  });

  test("giant polyline is decimated, vertex budget honoured", async () => {
    const parts = ["0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\nCOURBES\n90\n100000\n70\n0\n"];
    for (let i = 0; i < 100000; i++) {
      parts.push(`10\n${500000 + i}\n20\n${4000000 + i}\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const d = await parseDxfHuge(new TextEncoder().encode(parts.join("")));
    const poly = d.entities.find((e) => e.kind === "polyline");
    expect(poly?.kind).toBe("polyline");
    if (poly?.kind === "polyline") {
      expect(poly.pts.length).toBeLessThanOrEqual(1025);
      expect(poly.pts[0]?.e).toBe(500000);
    }
    expect(d.degraded).toContain("vertex-decimation");
  });

  test("block INSERTs expand; paper space set aside", async () => {
    const dxf = [
      "0\nSECTION\n2\nBLOCKS\n",
      "0\nBLOCK\n8\n0\n2\nBORNE\n70\n0\n10\n0\n20\n0\n",
      "0\nCIRCLE\n8\n0\n10\n0\n20\n0\n40\n0.5\n",
      "0\nPOINT\n8\n0\n10\n0\n20\n0\n30\n812.5\n",
      "0\nENDBLK\n8\n0\n0\nENDSEC\n",
      "0\nSECTION\n2\nENTITIES\n",
      "0\nINSERT\n8\nBORNES\n2\nBORNE\n10\n512000\n20\n4056000\n41\n2\n42\n2\n",
      "0\nLINE\n8\nCADRE\n67\n1\n10\n0\n20\n0\n11\n420\n21\n297\n",
      "0\nENDSEC\n0\nEOF\n",
    ].join("");
    const d = await parseDxfHuge(new TextEncoder().encode(dxf));
    expect(d.paperSpaceEntities).toBe(1);
    expect(d.paperSpaceOnly).toBe(false);
    expect(d.entities.some((e) => e.kind === "circle" && e.layer === "BORNES")).toBe(true);
    expect(d.totalPoints).toBe(1); // point inside block, placed
    expect(d.collectedPoints[0]).toMatchObject({ e: 512000, n: 4056000, z: 812.5 });
    expect(d.bounds?.minE).toBeGreaterThan(500000);
  });

  test("cancel and invalid/binary are explicit errors", async () => {
    const parts = ["0\nSECTION\n2\nENTITIES\n"];
    for (let i = 0; i < 200000; i++) {
      parts.push(`0\nLINE\n8\nX\n10\n${i}\n20\n${i}\n11\n${i + 1}\n21\n${i + 1}\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const bytes = new TextEncoder().encode(parts.join(""));
    expect(bytes.length).toBeGreaterThan(4 * 1024 * 1024); // progress checkpoint
    await expect(parseDxfHuge(bytes, { isCancelled: () => true }))
      .rejects.toMatchObject({ code: "cancelled" });
    await expect(parseDxfHuge(new TextEncoder().encode("garbage")))
      .rejects.toBeInstanceOf(HugeParseError);
    await expect(parseDxfHuge(new TextEncoder().encode("AutoCAD Binary DXF\r\n\x1a\x00x")))
      .rejects.toMatchObject({ code: "binary" });
  });

  test("core serialises self-contained for the worker source", async () => {
    // dwg.ts embeds parseDxfHugeCore.toString() in the worker; it must
    // not reference module scope. Evaluate it standalone and parse.
    const src = parseDxfHugeCore.toString();
    expect(src).not.toContain("HUGE_DXF_BYTES");
    // dwg.ts embeds it as `const parseDxfHugeCore = (<fn>);` because
    // the minifier renames the declaration.
    // biome-ignore lint/security/noGlobalEval: test-only, evaluates our own serialised worker core to prove it is self-contained
    const fn = eval(`(function () { const parseDxfHugeCore = (${src}); return parseDxfHugeCore; })()`) as typeof parseDxfHugeCore;
    const d = await fn(new TextEncoder().encode(SAMPLE_DXF), {});
    expect(d.entities.length).toBeGreaterThan(10);
    expect(d.totalPoints).toBe(4);
  });
});
