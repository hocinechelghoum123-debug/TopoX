import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  CONSTRAINED_CAPS, FULL_CAPS, SAFE_CAPS, capsForProfile,
  detectMemoryProfile, isConstrainedDevice, parseOpenAttempt,
} from "../src/dxf/memoryProfile";
import { parseDxfHuge } from "../src/dxf/hugeParse";

describe("memory profiles", () => {
  test("caps shrink full > constrained > safe, ~12k rendered on iOS", () => {
    const rendered = (c: typeof FULL_CAPS) => c.geo + c.text + c.pointRender;
    expect(rendered(FULL_CAPS)).toBe(32000);
    expect(rendered(CONSTRAINED_CAPS)).toBeLessThanOrEqual(12000);
    expect(rendered(SAFE_CAPS)).toBeLessThan(rendered(CONSTRAINED_CAPS));
    expect(CONSTRAINED_CAPS.collected).toBeLessThanOrEqual(8000);
    expect(capsForProfile("safe")).toBe(SAFE_CAPS);
  });

  test("iOS and low-memory devices are constrained", () => {
    expect(isConstrainedDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" })).toBe(true);
    expect(isConstrainedDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", maxTouchPoints: 5 })).toBe(true);
    expect(isConstrainedDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", deviceMemory: 8 })).toBe(false);
    expect(isConstrainedDevice({ userAgent: "Android", deviceMemory: 2 })).toBe(true);
    expect(detectMemoryProfile({ userAgent: "iPhone" }, true)).toBe("safe");
    expect(detectMemoryProfile({ userAgent: "iPhone" }, false)).toBe("constrained");
  });

  test("crash-loop flag parsing rejects stale/garbage", () => {
    const now = 1_000_000_000;
    expect(parseOpenAttempt(JSON.stringify({ name: "a.dwg", size: 9, ts: now - 1000 }), now)?.name).toBe("a.dwg");
    expect(parseOpenAttempt(JSON.stringify({ name: "a.dwg", size: 9, ts: now - 16 * 60_000 }), now)).toBeNull();
    expect(parseOpenAttempt("garbage", now)).toBeNull();
    expect(parseOpenAttempt(null, now)).toBeNull();
  });

  test("constrained caps bound a huge parse", async () => {
    const parts = ["0\nSECTION\n2\nENTITIES\n"];
    for (let i = 0; i < 40000; i++) {
      parts.push(`0\nLINE\n8\nL\n10\n${i}\n20\n0\n11\n${i + 1}\n21\n1\n`);
      parts.push(`0\nPOINT\n8\nP\n10\n${i}\n20\n${i}\n30\n1\n`);
    }
    parts.push("0\nENDSEC\n0\nEOF\n");
    const bytes = new TextEncoder().encode(parts.join(""));
    const d = await parseDxfHuge(bytes, { caps: CONSTRAINED_CAPS });
    expect(d.entities.length).toBeLessThanOrEqual(
      CONSTRAINED_CAPS.geo + CONSTRAINED_CAPS.text + CONSTRAINED_CAPS.pointRender,
    );
    expect(d.collectedPoints.length).toBeLessThanOrEqual(CONSTRAINED_CAPS.collected);
    expect(d.totalEntities).toBe(80000);
    const safe = await parseDxfHuge(bytes, { caps: SAFE_CAPS });
    expect(safe.entities.length).toBeLessThan(d.entities.length);
  });

  test("retention guards stay in source", () => {
    const screen = readFileSync("src/dxf/DxfScreen.tsx", "utf8");
    expect(screen).toContain("snapActive");
    expect(screen).toContain("drawing && showDetails ? extractPoints");
    expect(screen).toContain("armOpenAttempt(file.name, file.size)");
    expect(screen).toContain("dxfStoredKey");
    const worker = readFileSync("src/dwg-worker.ts", "utf8");
    expect(worker).toContain("storeConvertedDxf");
    expect(worker).toContain("if (!lastDxf) bytes = null");
  });
});
