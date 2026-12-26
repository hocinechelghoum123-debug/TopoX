// Key-based UI dictionaries: Arabic (RTL, source strings are the keys),
// French and English (LTR). Components write the Arabic string and pass it
// through t(); fr/en look it up here. Composite strings (counts, names)
// fall back to longest-first fragment replacement, so `3 نقطة` becomes
// "3 points" in both fr and en. User data (project names, notes…) is never
// passed through t() and is therefore never altered.
//
// New code should prefer tk(key, params) with a dictionary key and
// {placeholder} interpolation; t() remains for the existing call sites.

export type Lang = "ar" | "fr" | "en";

export const LANGUAGES: { code: Lang; label: string; dir: "rtl" | "ltr" }[] = [
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "fr", label: "Français", dir: "ltr" },
  { code: "en", label: "English", dir: "ltr" },
];

export function isLang(value: unknown): value is Lang {
  return value === "ar" || value === "fr" || value === "en";
}


// French/English dictionaries live in lazy chunks (i18n-fr.ts /
// i18n-en.ts, ~200 KB together): Arabic is the source language, so
// the default UI never downloads or parses them. They are precached
// by the service worker, so switching language offline still works;
// until a dictionary arrives translate() falls back to the Arabic
// source string and LangProvider re-renders when it lands.
const loaded: Partial<Record<"fr" | "en", Record<string, string>>> = {};
const loading: Partial<Record<"fr" | "en", Promise<void>>> = {};
const keysCache: Partial<Record<"fr" | "en", string[]>> = {};

export function dictionaryLoaded(lang: Lang): boolean {
  return lang === "ar" || loaded[lang] !== undefined;
}

/** Load (once) the dictionary for a language; resolves when ready. */
export function loadDictionary(lang: Lang): Promise<void> {
  if (lang === "ar" || loaded[lang]) return Promise.resolve();
  loading[lang] ??= (lang === "fr"
    ? import("./i18n-fr").then((m) => { loaded.fr = m.FR; })
    : import("./i18n-en").then((m) => { loaded.en = m.EN; })
  ).catch(() => { delete loading[lang]; });
  return loading[lang];
}

/** Test hook: register a dictionary synchronously. */
export function registerDictionary(
  lang: "fr" | "en", dict: Record<string, string>,
): void {
  loaded[lang] = dict;
  delete keysCache[lang];
}

function keysLongestFirst(lang: "fr" | "en"): string[] {
  keysCache[lang] ??= Object.keys(loaded[lang] ?? {})
    .sort((a, b) => b.length - a.length);
  return keysCache[lang];
}

/** Translate one UI string. Arabic mode returns it unchanged. */
export function translate(lang: Lang, text: string): string {
  if (lang === "ar" || !text) return text;
  const dict = loaded[lang];
  if (!dict) return text;
  const exact = dict[text];
  if (exact) return exact;
  let out = text;
  for (const key of keysLongestFirst(lang)) {
    if (key.length >= 2 && out.includes(key)) {
      out = out.split(key).join(dict[key] ?? key);
    }
  }
  return out;
}

/**
 * Key-based translation with {placeholder} interpolation, e.g.
 * tk(lang, "نقطة {n}", { n: 3 }) — dictionary entries may carry the
 * placeholders; unknown keys fall back to fragment translation.
 */
export function translateKey(
  lang: Lang,
  key: string,
  params: Record<string, string | number> = {},
): string {
  let out = translate(lang, key);
  for (const [name, value] of Object.entries(params)) {
    out = out.split(`{${name}}`).join(String(value));
  }
  return out;
}
