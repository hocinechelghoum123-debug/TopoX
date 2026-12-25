// Lightweight BiDi isolation helper for Arabic UI strings that mix
// RTL Arabic copy with LTR Latin acronyms/names (e.g. AutoCAD, Covadis,
// DWG, PDF, OCR, KML/KMZ, UTM). Isolating each Latin token with <bdi dir="ltr">
// and adding a space after the Arabic conjunction "و" when attached directly
// to a Latin word prevents awkward BiDi reordering and glyph collisions.

import { Fragment } from "react";
import { useT } from "../i18n";

export interface BidiPart {
  text: string;
  ltr: boolean;
}

// Match Latin words/acronyms/paths like "DXF / DWG", "KML/KMZ", "AutoCAD",
// "R13", "ASCII", "END/MID/CEN/INT", without swallowing trailing sentence punctuation.
const LATIN_RUN = /[A-Za-z](?:[A-Za-z0-9._+\-/]*[A-Za-z0-9])?(?:\s*\/\s*[A-Za-z](?:[A-Za-z0-9._+\-/]*[A-Za-z0-9])?)*/g;

// Ensure a space after Arabic "و" when it sits directly before a Latin letter
// at the start of a word (e.g. "وCovadis" -> "و Covadis", "وPDF" -> "و PDF").
const WAW_LATIN = /(^|[\s،.(«—-])و(?=[A-Za-z])/g;

/** Normalize mixed Arabic+Latin spacing and split into plain vs. LTR-isolated parts. */
export function tokenizeArabicBidi(input: string): BidiPart[] {
  const normalized = input.replace(WAW_LATIN, "$1و ");
  const parts: BidiPart[] = [];
  let lastIndex = 0;
  for (const match of normalized.matchAll(LATIN_RUN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      parts.push({ text: normalized.slice(lastIndex, start), ltr: false });
    }
    parts.push({ text: match[0], ltr: true });
    lastIndex = start + match[0].length;
  }
  if (lastIndex < normalized.length) {
    parts.push({ text: normalized.slice(lastIndex), ltr: false });
  }
  return parts;
}

/** Render mixed Arabic/Latin text cleanly in RTL mode; pass through in FR/EN. */
export function BidiText({ text }: { text: string }) {
  const { lang } = useT();
  if (lang !== "ar") return <>{text}</>;
  const parts = tokenizeArabicBidi(text);
  return (
    <>
      {parts.map((part, i) =>
        part.ltr ? (
          <bdi key={i} dir="ltr">
            {part.text}
          </bdi>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
