// React language context. Dictionaries and translation live in
// i18n-data.ts (pure, unit-tested); this file only wires them to React.

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  translate, translateKey, type Lang,
} from "./i18n-data";

export { translate, translateKey, isLang, LANGUAGES } from "./i18n-data";
export type { Lang } from "./i18n-data";

interface LangValue {
  lang: Lang;
  dir: "rtl" | "ltr";
  t: (text: string) => string;
  /** Key-based translation with {placeholder} params. */
  tk: (key: string, params?: Record<string, string | number>) => string;
}

const LangContext = createContext<LangValue>({
  lang: "ar",
  dir: "rtl",
  t: (text) => text,
  tk: (key) => key,
});

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo<LangValue>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      t: (text: string) => translate(lang, text),
      tk: (key: string, params?: Record<string, string | number>) =>
        translateKey(lang, key, params),
    }),
    [lang],
  );
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useT(): LangValue {
  return useContext(LangContext);
}
