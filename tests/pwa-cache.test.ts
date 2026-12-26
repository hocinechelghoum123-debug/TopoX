import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// R0 subset C: service-worker cache versioning + HTTP cache headers.
// The worker is generated inside vite.config.ts, so these pin the
// generation logic and the vercel.json header contract; the built
// dist/sw.js is checked by the build itself.

const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
  rewrites: { source: string; destination: string }[];
}
const vercel = JSON.parse(
  readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
) as VercelConfig;

function cacheControl(source: string): string | undefined {
  return vercel.headers
    .find((rule) => rule.source === source)
    ?.headers.find((header) => header.key === "Cache-Control")?.value;
}

describe("SW shell version is a content hash", () => {
  test("hashes file bytes (bundle, public dir, icons, shell HTML), not names", () => {
    expect(vite).toContain('createHash("sha256")');
    // Bundle chunk/asset contents.
    expect(vite).toContain('"code" in entry ? entry.code : entry.source');
    // Unhashed public files (embedded DWG engine, manifest, watchdog).
    expect(vite).toMatch(/readFileSync\(`\$\{publicDir\}\$\{url\}`\)/);
    // Shell HTML and embedded icons.
    expect(vite).toMatch(/readFileSync\(`\$\{root\}\/index\.html`\)/);
    expect(vite).toContain("ICONS[url.slice(1)]");
    // The old name-only FNV hash over the precache list is gone.
    expect(vite).not.toContain("0x811c9dc5");
    expect(vite).not.toContain('precache.join("|")');
  });

  test("worker template itself feeds the version", () => {
    expect(vite).toContain("hash.update(template)");
    expect(vite).toContain(
      'template.replaceAll("__TOPOX_SW_VERSION__", version)',
    );
    expect(vite).toContain('hash.digest("hex").slice(0, 16)');
  });

  test("offline precache still includes the embedded DWG engine", () => {
    for (const url of [
      "/engine/dist/libredwg-web.js",
      "/engine/wasm/libredwg-web.js",
      "/engine/libredwg-wasm-gzip.js",
      "/boot-watchdog.js",
      "/manifest.webmanifest",
      "/landing",
    ]) {
      expect(vite).toContain(`"${url}"`);
    }
  });
});

describe("navigation handler caches only ok responses", () => {
  test("error pages cannot poison the cached shell", () => {
    const guard = vite.indexOf("if (res.ok) {");
    const put = vite.indexOf('cache.put("/index.html"');
    expect(guard).toBeGreaterThan(-1);
    expect(put).toBeGreaterThan(guard);
    // Exactly one place writes the cached shell.
    expect(vite.split('cache.put("/index.html"')).toHaveLength(2);
  });
});

describe("CACHE_URLS allowlist", () => {
  test("only same-origin /engine/ and pinned https engine hosts", () => {
    expect(vite).toContain('parsed.pathname.startsWith("/engine/")');
    expect(vite).toContain(
      'parsed.protocol === "https:" && ENGINE_HOSTS.includes(parsed.hostname)',
    );
    expect(vite).toContain('throw new Error("URL not allowed")');
    expect(vite).toContain("data.urls.slice(0, 32)");
    // The validated URL, not the raw message value, is fetched/cached.
    expect(vite).toContain("await cache.put(target, res)");
    expect(vite).not.toContain("await cache.put(url, res)");
  });
});

describe("vercel.json cache headers", () => {
  test("service worker and shell always revalidate", () => {
    expect(cacheControl("/sw.js")).toContain("no-store");
    for (const source of ["/", "/index.html", "/landing", "/(.*)"]) {
      expect(cacheControl(source)).toContain("max-age=0");
      expect(cacheControl(source)).toContain("must-revalidate");
    }
  });

  test("hashed assets are immutable, unhashed precache revalidates", () => {
    expect(cacheControl("/assets/(.*)")).toBe(
      "public, max-age=31536000, immutable",
    );
    // Engine files keep fixed names: immutable would strand updates.
    expect(cacheControl("/engine/(.*)")).toContain("must-revalidate");
    expect(cacheControl("/engine/(.*)")).not.toContain("immutable");
    for (const source of [
      "/manifest.webmanifest",
      "/boot-watchdog.js",
      "/favicon.svg",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
      "/apple-touch-icon.png",
    ]) {
      expect(cacheControl(source)).toContain("must-revalidate");
    }
  });

  test("specific rules come after the generic rule so they override it", () => {
    const order = vercel.headers.map((rule) => rule.source);
    expect(order.indexOf("/(.*)")).toBeLessThan(order.indexOf("/assets/(.*)"));
    expect(order.indexOf("/(.*)")).toBeLessThan(order.indexOf("/sw.js"));
  });

  test("security headers and SPA rewrite are preserved", () => {
    const generic = vercel.headers.find((rule) => rule.source === "/(.*)");
    const keys = generic?.headers.map((header) => header.key) ?? [];
    expect(keys).toContain("Content-Security-Policy");
    expect(keys).toContain("X-Content-Type-Options");
    expect(vercel.rewrites).toEqual([
      { destination: "/index.html", source: "/(.*)" },
    ]);
  });
});
