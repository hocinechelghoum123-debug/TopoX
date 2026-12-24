// Trilingual labels for the field features (AR source, FR, EN),
// mirroring the Surveyor's Kit pattern so new strings stay complete
// in all three languages without bloating the legacy dictionary.
import { useT, type Lang } from "../i18n";

export type Tri = [string, string, string]; // ar, fr, en
export const L = (ar: string, fr: string, en: string): Tri => [ar, fr, en];
export const tri = (lang: Lang, t: Tri): string =>
  lang === "fr" ? t[1] : lang === "en" ? t[2] : t[0];

export function useTri(): (t: Tri) => string {
  const { lang } = useT();
  return (t: Tri) => tri(lang, t);
}
