// CAD engine integration optimisation guards (2026-12-26 audit):
// worker full-fidelity parse above 2 MiB, converted-output cap,
// byte-search DXF validation, fast embedded-wasm decode, no
// duplicate instantiate after a load timeout, honest progress.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  HUGE_DXF_BYTES, MAX_DXF_OUTPUT_BYTES, WORKER_PARSE_BYTES,
  dxfOutputVerdict, looksLikeDxf,
} from "../src/dwg";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");
const enc = (s: string) => new TextEncoder().encode(s);

describe("converted DXF output cap", () => {
  test("512 MiB cap, observed 221 MB case passes", () => {
    expect(MAX_DXF_OUTPUT_BYTES).toBe(512 * 1024 * 1024);
    expect(dxfOutputVerdict(221 * 1024 * 1024)).toBe("ok");
    expect(dxfOutputVerdict(MAX_DXF_OUTPUT_BYTES)).toBe("ok");
    expect(dxfOutputVerdict(MAX_DXF_OUTPUT_BYTES + 1)).toBe("too-large");
  });
  test("worker enforces the cap before parsing/transferring", () => {
    expect(read("src/dwg-worker.ts")).toContain("data.maxOutputBytes");
    expect(read("src/dwg.ts")).toContain("maxOutputBytes: MAX_DXF_OUTPUT_BYTES");
  });
});

describe("looksLikeDxf byte search", () => {
  test("accepts a minimal DXF, rejects junk and section-less text", () => {
    expect(looksLikeDxf(enc("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n"))).toBe(true);
    expect(looksLikeDxf(enc("hello world"))).toBe(false);
    expect(looksLikeDxf(enc("0\nSECTION\n2\nHEADER\n0\nENDSEC\n"))).toBe(false);
    expect(looksLikeDxf(new Uint8Array(0))).toBe(false);
  });
  test("finds ENTITIES after megabytes of header/blocks", () => {
    const head = enc("0\nSECTION\n2\nBLOCKS\n");
    const pad = new Uint8Array(3 * 1024 * 1024).fill(32);
    const tail = enc("\n0\nSECTION\n2\nENTITIES\n");
    const bytes = new Uint8Array(head.length + pad.length + tail.length);
    bytes.set(head); bytes.set(pad, head.length);
    bytes.set(tail, head.length + pad.length);
    expect(looksLikeDxf(bytes)).toBe(true);
  });
  test("SECTION must be near the head", () => {
    const pad = new Uint8Array(8192).fill(32);
    const tail = enc("SECTION ENTITIES");
    const bytes = new Uint8Array(pad.length + tail.length);
    bytes.set(pad); bytes.set(tail, pad.length);
    expect(looksLikeDxf(bytes)).toBe(false);
  });
});

describe("worker parse routing", () => {
  test("full-fidelity worker parse threshold below huge threshold", () => {
    expect(WORKER_PARSE_BYTES).toBe(2 * 1024 * 1024);
    expect(WORKER_PARSE_BYTES).toBeLessThan(HUGE_DXF_BYTES);
  });
  test("screen and worker use the generalised worker parse", () => {
    expect(read("src/dxf/DxfScreen.tsx")).toContain("parseDxfFileInWorker");
    expect(read("src/dxf/DxfScreen.tsx")).toContain(
      "bytes.length > WORKER_PARSE_BYTES",
    );
    const worker = read("src/dwg-worker.ts");
    expect(worker).toContain("parseDxfBytes(bytes)");
    expect(worker).toContain('data.mode === "full" ? "full" : "huge"');
  });
});

describe("engine loader + honest progress", () => {
  test("native base64 decode with chunked fallback, no double copy", () => {
    const src = read("src/dwgEngine.ts");
    expect(src).toContain("fromBase64");
    expect(src).not.toContain("parts.push");
  });
  test("load timeout does not start a second concurrent engine", () => {
    expect(read("src/dwgEngine.ts")).toContain(
      'if (e instanceof Error && e.message.includes("timed out")) throw e;',
    );
  });
  test("no fabricated conversion percentage in the reader", () => {
    expect(read("src/dxf/DxfScreen.tsx")).not.toContain("elapsedSec * 7");
  });
});
