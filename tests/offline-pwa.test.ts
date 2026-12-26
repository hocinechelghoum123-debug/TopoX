// Offline PWA upgrade: service-worker behaviour simulated against
// the actual generated template (extracted from vite.config.ts),
// multi-tab store merge, offline queue idempotency helpers, font
// caching list and manifest shortcuts. Device-only behaviour (real
// airplane mode, iOS eviction, install prompt) is NOT claimed here.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  createStoreBase, mergeStores, normalizeStore, type Store,
} from "../src/local/store";
import { normalizeQueue, removeQueued } from "../src/shared/offline";
import { parseFontUrls } from "../src/pwa";
import { routeFromHash } from "../src/shared/route";

const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const ORIGIN = "https://topox.example";
const PRECACHE = [
  "/", "/index.html", "/landing", "/manifest.webmanifest", "/favicon.svg",
  "/boot-watchdog.js", "/icon-192.png",
  "/engine/dist/libredwg-web.js", "/engine/wasm/libredwg-web.js",
  "/engine/libredwg-wasm-gzip.js",
  "/assets/index-abc123.js", "/assets/index-abc123.css",
  "/assets/DxfScreen-def456.js", "/assets/dwg-worker-ghi789.js",
];

function swSource(): string {
  const start = vite.indexOf("const template = `") + "const template = `".length;
  const end = vite.indexOf("`;\n      hash.update(template);");
  // Evaluate the template literal exactly as the build does, so
  // escape-eating by the literal (which once emitted a syntactically
  // invalid worker) fails here instead of on a phone.
  const raw = vite.slice(start, end);
  const evaluate = new Function("precache", "return `" + raw + "`") as (
    precache: string[],
  ) => string;
  return evaluate(PRECACHE)
    .replaceAll("__TOPOX_SW_VERSION__", "testver1")
    .replace("const NAV_TIMEOUT_MS = 3500;", "const NAV_TIMEOUT_MS = 25;")
    .replace("const RUNTIME_MAX = 100;", "const RUNTIME_MAX = 3;");
}

interface StoredResponse { status: number; body: string }
function cacheKey(req: unknown, ignoreSearch = false): string {
  const raw = typeof req === "string" ? req : (req as { url: string }).url;
  const url = new URL(raw, ORIGIN);
  const key = url.origin === ORIGIN ? url.pathname + url.search : url.href;
  return ignoreSearch ? key.split("?")[0] as string : key;
}

class MockCache {
  entries = new Map<string, StoredResponse>();
  async match(req: unknown, opts?: { ignoreSearch?: boolean }) {
    const hit = this.entries.get(cacheKey(req, opts?.ignoreSearch));
    return hit ? new Response(hit.body, { status: hit.status }) : undefined;
  }
  async put(req: unknown, res: Response) {
    this.entries.set(cacheKey(req), { status: res.status, body: await res.clone().text() });
  }
  async add(req: unknown) {
    throw new Error(`cache.add should not be used (${String(req)})`);
  }
  async keys() {
    return [...this.entries.keys()].map((k) => new Request(new URL(k, ORIGIN).href));
  }
  async delete(req: unknown) {
    return this.entries.delete(cacheKey(req));
  }
}

type FetchHandler = (url: string) => Promise<Response> | Response;

function makeSw(fetchHandler: FetchHandler, shared?: Map<string, MockCache>) {
  const cachesMap = shared ?? new Map<string, MockCache>();
  const listeners = new Map<string, (event: never) => void>();
  const self = {
    location: { origin: ORIGIN },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, fn: (event: never) => void) => {
      listeners.set(type, fn);
    },
  };
  const caches = {
    open: async (name: string) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new MockCache());
      return cachesMap.get(name) as MockCache;
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name: string) => cachesMap.delete(name),
    match: async (req: unknown, opts?: { ignoreSearch?: boolean }) => {
      for (const cache of cachesMap.values()) {
        const hit = await cache.match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const fetchMock = async (input: unknown) => {
    const url = typeof input === "string" ? input : (input as { url: string }).url;
    return fetchHandler(new URL(url, ORIGIN).href);
  };
  const run = new Function(
    "self", "caches", "fetch", "Response", "URL", "setTimeout", "clearTimeout",
    swSource(),
  );
  run(self, caches, fetchMock, Response, URL, setTimeout, clearTimeout);

  const dispatch = async (type: string, event: Record<string, unknown>) => {
    let waited: Promise<unknown> = Promise.resolve();
    let responded: Promise<Response> | null = null;
    const fn = listeners.get(type);
    if (!fn) throw new Error(`no ${type} listener`);
    fn({
      ...event,
      waitUntil: (p: Promise<unknown>) => { waited = p; },
      respondWith: (p: Promise<Response>) => { responded = p; },
    } as never);
    await waited;
    return responded as Promise<Response> | null;
  };
  const message = async (data: Record<string, unknown>) => {
    const replies: unknown[] = [];
    await dispatch("message", {
      data,
      ports: [{ postMessage: (msg: unknown) => replies.push(msg) }],
    });
    return replies[0] as Record<string, unknown> | undefined;
  };
  const fetchEvent = (url: string, init: Record<string, unknown> = {}) =>
    dispatch("fetch", {
      request: {
        method: "GET", url: new URL(url, ORIGIN).href, mode: "cors",
        headers: new Headers(), ...init,
      },
    });
  return { cachesMap, dispatch, message, fetchEvent };
}

const onlineFetch: FetchHandler = (url) =>
  new Response(`body:${new URL(url).pathname}`, { status: 200 });
const offlineFetch: FetchHandler = () => {
  throw new TypeError("network down (airplane mode)");
};

describe("service worker: install + airplane mode", () => {
  test("complete precache, then navigation/assets/DWG engine serve offline", async () => {
    let handler: FetchHandler = onlineFetch;
    const sw = makeSw((url) => handler(url));
    await sw.dispatch("install", {});
    const status = await sw.message({ type: "GET_OFFLINE_STATUS" });
    expect(status?.complete).toBe(true);
    expect(status?.missing).toEqual([]);
    expect(status?.total).toBe(PRECACHE.length);

    handler = offlineFetch; // airplane mode + browser restart
    const nav = await sw.fetchEvent("/", { mode: "navigate" });
    expect(await (await nav)?.text()).toContain("body:/");
    const chunk = await sw.fetchEvent("/assets/DxfScreen-def456.js");
    expect(await (await chunk)?.text()).toBe("body:/assets/DxfScreen-def456.js");
    const worker = await sw.fetchEvent("/assets/dwg-worker-ghi789.js");
    expect((await worker)?.status).toBe(200);
    const wasm = await sw.fetchEvent("/engine/libredwg-wasm-gzip.js");
    expect(await (await wasm)?.text()).toBe("body:/engine/libredwg-wasm-gzip.js");
    const css = await sw.fetchEvent("/assets/index-abc123.css");
    expect((await css)?.status).toBe(200);
    const icon = await sw.fetchEvent("/icon-192.png");
    expect((await icon)?.status).toBe(200);
  });

  test("partial precache is recorded, reported and repairable", async () => {
    let broken = true;
    const sw = makeSw((url) =>
      broken && url.endsWith("/icon-192.png")
        ? new Response("nope", { status: 404 })
        : onlineFetch(url));
    await sw.dispatch("install", {}); // optional file: install stands
    let status = await sw.message({ type: "GET_OFFLINE_STATUS" });
    expect(status?.complete).toBe(false);
    expect(status?.missing).toEqual(["/icon-192.png"]);
    broken = false;
    status = await sw.message({ type: "REPAIR_PRECACHE" });
    expect(status?.complete).toBe(true);
    expect(status?.missing).toEqual([]);
  });

  test("a shell that cannot boot refuses to install", async () => {
    const sw = makeSw((url) =>
      url.endsWith("/index.html") || url.endsWith("/assets/index-abc123.js")
        ? new Response("nope", { status: 500 })
        : onlineFetch(url));
    await expect(sw.dispatch("install", {})).rejects.toThrow(/precache incomplete/);
  });

  test("weak coverage: navigation falls back to cached shell on timeout", async () => {
    let handler: FetchHandler = onlineFetch;
    const sw = makeSw((url) => handler(url));
    await sw.dispatch("install", {});
    handler = () => new Promise<Response>(() => undefined); // hangs
    const nav = await sw.fetchEvent("/", { mode: "navigate" });
    expect(await (await nav)?.text()).toContain("body:/");
  });

  test("activate keeps current + previous shell, drops older", async () => {
    const shared = new Map<string, MockCache>([
      ["topox-shell-old1", new MockCache()],
      ["topox-shell-old2", new MockCache()],
      ["topox-runtime-v1", new MockCache()],
      ["topox-engines-v1", new MockCache()],
      ["other-app", new MockCache()],
    ]);
    const sw = makeSw(onlineFetch, shared);
    await sw.dispatch("install", {});
    await sw.dispatch("activate", {});
    expect([...shared.keys()].sort()).toEqual([
      "other-app", "topox-engines-v1", "topox-runtime-v1",
      "topox-shell-old2", "topox-shell-testver1",
    ]);
  });

  test("version probe and range requests bypass the worker", async () => {
    const sw = makeSw(onlineFetch);
    expect(await sw.fetchEvent("/version.json")).toBeNull();
    expect(await sw.fetchEvent("/sw.js")).toBeNull();
    const ranged = await sw.fetchEvent("/assets/index-abc123.js", {
      headers: new Headers({ range: "bytes=0-99" }),
    });
    expect(ranged).toBeNull();
  });

  test("CACHE_URLS allowlist still enforced; runtime cache is bounded", async () => {
    const sw = makeSw(onlineFetch);
    const reply = await sw.message({
      type: "CACHE_URLS",
      urls: [
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
        "https://evil.example/x.js",
        "/engine/dist/libredwg-web.js",
      ],
    });
    const results = reply?.results as { ok: boolean }[];
    expect(results.map((r) => r.ok)).toEqual([true, false, true]);

    for (let i = 0; i < 5; i++) await sw.fetchEvent(`/extra-${i}.txt`);
    await new Promise((r) => setTimeout(r, 10));
    const runtime = sw.cachesMap.get("topox-runtime-v1");
    expect(runtime?.entries.size).toBeLessThanOrEqual(3);
  });
});

function emptyStore(): Store {
  return {
    version: 1, rev: 1,
    projects: [], clients: [], attachments: [], projectEvents: [],
    points: [], notes: [], tasks: [], calculations: [], jobs: [],
    quantityItems: [], equipment: [], library: [], sketches: [],
    benchmarks: [], siteNotes: [], expenses: [],
    settings: {
      coordDecimals: 3, angleUnit: "dms", language: "ar", prefs: {},
      lastBackupAt: null, companyName: "", companyLogoBlobKey: null,
      subscriptionStatus: "free", trialStartedAt: null,
      subscriptionPlan: "none", previewMode: false,
    },
    nextId: {},
  };
}
const project = (id: number, name: string, updatedAt: string) => ({
  id, name, wilaya: "", commune: "", client: "", clientId: null,
  date: "2026-12-26", status: "active" as const, crs: null, datum: null,
  utmZone: null, isExample: false,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt,
});

describe("multi-tab store merge (no silent overwrite)", () => {
  test("adds survive, edit beats delete, untouched delete stands", () => {
    const baseStore = emptyStore();
    baseStore.projects = [project(1, "A", "2026-12-01T00:00:00Z"), project(2, "B", "2026-12-01T00:00:00Z")];
    baseStore.notes = [{
      id: 1, title: "n", body: "", projectId: null, isExample: false,
      createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
    }];
    const base = createStoreBase(structuredClone(baseStore));

    const local = structuredClone(baseStore); // this tab
    local.projects[0] = project(1, "A edited here", "2026-12-26T10:00:00Z");
    local.projects.push(project(3, "C new here", "2026-12-26T10:00:00Z"));
    local.notes = []; // deleted here, untouched there

    const persisted = structuredClone(baseStore); // other tab saved first
    persisted.rev = 2;
    persisted.projects = [project(2, "B edited there", "2026-12-26T09:00:00Z")]; // deleted A there
    persisted.settings = { ...persisted.settings, companyName: "There Co" };

    const merged = mergeStores(local, persisted, base);
    expect(merged.projects.map((p) => p.name).sort()).toEqual([
      "A edited here", "B edited there", "C new here",
    ]);
    expect(merged.notes).toEqual([]);
    // Settings changed only on the persisted side: kept.
    expect(merged.settings.companyName).toBe("There Co");
    expect(merged.nextId.projects).toBeGreaterThan(3);
  });

  test("same row edited both sides: later updatedAt wins", () => {
    const baseStore = emptyStore();
    baseStore.projects = [project(1, "A", "2026-12-01T00:00:00Z")];
    const base = createStoreBase(structuredClone(baseStore));
    const local = structuredClone(baseStore);
    local.projects[0] = project(1, "local older", "2026-12-26T09:00:00Z");
    const persisted = structuredClone(baseStore);
    persisted.projects[0] = project(1, "persisted newer", "2026-12-26T11:00:00Z");
    expect(mergeStores(local, persisted, base).projects[0]?.name)
      .toBe("persisted newer");
  });

  test("restart persistence: store survives a serialize/parse round-trip", () => {
    const store = emptyStore();
    store.projects = [project(1, "Field project", "2026-12-26T10:00:00Z")];
    const revived = normalizeStore(JSON.parse(JSON.stringify(store)) as unknown);
    expect(revived?.projects[0]?.name).toBe("Field project");
    expect(revived?.rev).toBe(1);
  });
});

describe("offline calculation queue", () => {
  test("normalize drops malformed, dedupes, ids legacy entries", () => {
    const queue = normalizeQueue([
      { id: "a", type: "area", title: "A", inputs: {}, results: {}, queuedAt: "t1" },
      { id: "a", type: "area", title: "dup", inputs: {}, results: {}, queuedAt: "t2" },
      { type: "slope", title: "legacy", inputs: {}, results: {}, queuedAt: "t3" },
      { type: 42, title: "bad", inputs: {}, results: {} },
      null, "junk",
    ]);
    expect(queue).toHaveLength(2);
    expect(queue[0]?.id).toBe("a");
    expect(queue[1]?.id).toBe("legacy-t3-slope-legacy");
    expect(removeQueued(queue, "a").map((q) => q.title)).toEqual(["legacy"]);
    expect(normalizeQueue("not-an-array")).toEqual([]);
  });

  test("font stylesheet parsing extracts only gstatic font files", () => {
    const css = [
      "@font-face{src:url(https://fonts.gstatic.com/s/x/a.woff2) format('woff2')}",
      "@font-face{src:url(https://fonts.gstatic.com/s/x/b.woff2) format('woff2')}",
      "@font-face{src:url(https://evil.example/c.woff2)}",
      "@font-face{src:url(https://fonts.gstatic.com/s/x/a.woff2)}",
    ].join("\n");
    expect(parseFontUrls(css)).toEqual([
      "https://fonts.gstatic.com/s/x/a.woff2",
      "https://fonts.gstatic.com/s/x/b.woff2",
    ]);
  });
});

describe("manifest + version probe", () => {
  test("manifest has stable id and shortcuts to real hash routes", () => {
    const manifest = JSON.parse(readFileSync(
      new URL("../public/manifest.webmanifest", import.meta.url), "utf8",
    )) as { id: string; shortcuts: { url: string }[] };
    expect(manifest.id).toBe("/");
    const kinds = manifest.shortcuts.map(
      (s) => routeFromHash(s.url.slice(1)).kind,
    );
    expect(kinds).toEqual(["dxf", "field", "projects"]);
  });

  test("version.json is emitted, never precached, served no-store", () => {
    expect(vite).toContain('fileName: "version.json"');
    expect(vite).not.toContain('"/version.json",');
    const vercel = JSON.parse(readFileSync(
      new URL("../vercel.json", import.meta.url), "utf8",
    )) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const rule = vercel.headers.find((r) => r.source === "/version.json");
    expect(rule?.headers[0]?.value).toContain("no-store");
  });
});
