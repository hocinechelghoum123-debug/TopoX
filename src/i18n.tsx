// React language context. Dictionaries and translation live in
// i18n-data.ts (pure, unit-tested); this file only wires them to React.
// FR/EN dictionaries are lazy chunks: Arabic (source) never pays for
// them, and switching language re-renders once the chunk lands
// (precached, so this also works offline).

import {
  createContext, useContext, useEffect, useMemo, useState, type ReactNode,
} from "react";
import {
  dictionaryLoaded, loadDictionary, translate, translateKey, type Lang,
} from "./i18n-data";

export {
  translate, translateKey, isLang, LANGUAGES, DEFAULT_LANG, initialLang,
  resolveLang, LANG_STORAGE_KEY, LANG_EXPLICIT_KEY,
} from "./i18n-data";
export type { Lang } from "./i18n-data";

interface LangValue {
  lang: Lang;
  dir: "rtl" | "ltr";
  t: (text: string) => string;
  /** Key-based translation with {placeholder} params. */
  tk: (key: string, params?: Record<string, string | number>) => string;
}

const LangContext = createContext<LangValue>({
  lang: "fr",
  dir: "ltr",
  t: (text) => text,
  tk: (key) => key,
});

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [, setDictTick] = useState(0);
  useEffect(() => {
    if (dictionaryLoaded(lang)) return;
    let live = true;
    void loadDictionary(lang).then(() => {
      if (live) setDictTick((n) => n + 1);
    });
    return () => { live = false; };
  }, [lang]);
  const ready = dictionaryLoaded(lang);
  const value = useMemo<LangValue>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      t: (text: string) => translate(lang, text),
      tk: (key: string, params?: Record<string, string | number>) =>
        translateKey(lang, key, params),
    }),
    // `ready` flips when the lazy dictionary lands, forcing every
    // consumer to re-translate.
    [lang, ready],
  );
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useT(): LangValue {
  return useContext(LangContext);
}
