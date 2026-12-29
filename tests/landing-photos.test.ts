import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import {
  TOTAL_STATION_ACTIVE,
  TOTAL_STATION_HERO,
  TOTAL_STATION_SETOUT_SUNSET,
} from "../src/landing/photos";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const exists = (p: string) => existsSync(new URL(`../${p}`, import.meta.url));

// Photos are embedded as base64 WebP data URIs (src/landing/photos.ts)
// because the GitHub push route accepts UTF-8 text files only — binary
// WebP under public/ was rejected. They ride in the lazy landing chunk.
const PHOTOS = [TOTAL_STATION_HERO, TOTAL_STATION_ACTIVE, TOTAL_STATION_SETOUT_SUNSET];
const PREFIX = "data:image/webp;base64,";

describe("landing real total-station photos", () => {
  test("embedded WebP data URIs decode to real, light photos", () => {
    let total = 0;
    for (const photo of PHOTOS) {
      expect(photo.startsWith(PREFIX)).toBe(true);
      const bytes = Buffer.from(photo.slice(PREFIX.length), "base64");
      // RIFF....WEBP magic
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
      expect(bytes.length).toBeGreaterThan(10_000);
      expect(bytes.length).toBeLessThan(200_000);
      total += bytes.length;
    }
    expect(total).toBeLessThan(400_000);
  });

  test("no binary WebP files left under public/", () => {
    expect(exists("public/landing/total-station-hero.webp")).toBe(false);
    expect(exists("public/landing/total-station-active.webp")).toBe(false);
    expect(exists("public/landing/total-station-setout-sunset.webp")).toBe(false);
  });

  test("landing imports the data URIs, never hotlinks or serves /landing/*.webp", () => {
    const landing = read("src/landing/Landing.tsx");
    expect(landing).toContain('from "./photos"');
    expect(landing).toContain("TOTAL_STATION_HERO");
    expect(landing).toContain("TOTAL_STATION_ACTIVE");
    expect(landing).toContain("TOTAL_STATION_SETOUT_SUNSET");
    expect(landing).not.toContain("/landing/total-station");
    expect(landing).not.toContain(".webp");
    expect(landing).not.toContain("thumb.wikimedia.org");
    expect(landing).not.toContain("upload.wikimedia.org");
    expect(landing).not.toMatch(/src=\{?["']https?:\/\//);
  });

  test("CC BY 4.0 attribution with source and licence links", () => {
    const landing = read("src/landing/Landing.tsx");
    expect(landing).toContain("HR Surveyors / Cvstr");
    expect(landing).toContain("CC BY 4.0");
    expect(landing).toContain("https://creativecommons.org/licenses/by/4.0/");
    expect(landing).toContain(
      "https://commons.wikimedia.org/wiki/File:Active_total_station_on_a_construction_site.jpg",
    );
    expect(landing).toContain(
      "https://commons.wikimedia.org/wiki/File:Total_station_construction_set-out_at_sunset.jpg",
    );
    expect(landing).toContain(
      "https://commons.wikimedia.org/wiki/File:Total_station_overlooking_a_residential_development.jpg",
    );
  });

  test("captions in Arabic, French and English", () => {
    const landing = read("src/landing/Landing.tsx");
    expect(landing).toContain("المحطة الشاملة كما تعرفها");
    expect(landing).toContain("La station totale telle que vous la connaissez");
    expect(landing).toContain("The total station as you know it");
  });

  test("photos stay out of the offline precache and the main bundle", () => {
    expect(read("vite.config.ts")).not.toContain("total-station");
    // Landing (and therefore photos.ts) is lazy-loaded from main.tsx.
    expect(read("src/main.tsx")).toContain('import("./landing/Landing")');
    expect(read("src/main.tsx")).not.toContain("landing/photos");
  });
});
