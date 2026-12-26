// Hocine's request (2026-12-26): tapping «رسم» in the bottom bar
// opens the DWG workspace directly — no sketch menu. Quick sketch
// remains reachable from the floating quick-actions button.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, root), "utf8");

describe("bottom nav «رسم» opens DWG directly", () => {
  const app = read("src/App.tsx");

  test("draw tab routes to dxf, sketch menu is gone", () => {
    expect(app).toContain(
      '{item("sketch", t("قراءة DXF / DWG"), <PenLine size={22} aria-hidden />, { kind: "dxf" }, false)}',
    );
    expect(app).not.toContain("sketch-menu-pop");
    expect(app).not.toContain("menuOpen");
    expect(app).not.toContain('aria-haspopup="menu"');
  });

  test("quick sketch stays reachable from quick actions", () => {
    const home = read("src/home/Home.tsx");
    expect(home).toContain(
      '{ label: t("رسم سريع"), icon: <PenLine size={21} aria-hidden />, run: () => go({ kind: "sketch", id: null }) }',
    );
  });
});
