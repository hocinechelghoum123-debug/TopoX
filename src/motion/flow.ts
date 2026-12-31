// TOPOX motion tokens + pure helpers (2026-12-31 UI-library study).
//
// Chosen, as original implementations (no code copied, no new deps):
//  - NumberFlow (barvian/number-flow, MIT) -> digit-roll idea only,
//    reimplemented in FlowNumber.tsx for counts/stats.
//  - Bézier Easing (gre/bezier-easing, MIT) -> CSS cubic-bezier tokens
//    below; the browser evaluates the curve, no JS solver needed.
//  - Motion (motiondivision/motion, MIT) -> timing feel only
//    (fast-out expo, short press, staggered entrances) via CSS/WAAPI
//    conventions; the ~20-50 kB runtime is not worth it here.
//  - Magic UI (MIT) / React Bits + Animate UI (MIT + Commons Clause)
//    / Affect UI (MIT, AI-agent UI) -> patterns only (border glow,
//    reveal-on-scroll, calm micro-interactions), nothing copied.
//  - Liquid Glass React (rdev, MIT) -> CSS glass-lite only; the
//    WebGL/SVG-refraction package (~33 kB gz, iOS Safari risk,
//    outdoor legibility) is rejected for a field instrument.
//  - dnd kit (clauderic/dnd-kit, MIT) -> rejected for now: TOPOX has
//    no real reorder surface yet (projects/points order is data,
//    not a preference); revisit if a sortable list is ever asked for.

/** CSS custom-property values, mirrored in theme.css (:root). */
export const EASING = {
  /** Screen/modal entrances: fast start, long gentle settle. */
  outExpo: "cubic-bezier(.16,1,.3,1)",
  /** Everyday transitions (press, colour, shadow). */
  premium: "cubic-bezier(.22,.9,.28,1)",
  /** Two-way movement (indicators, toggles). */
  inOut: "cubic-bezier(.65,0,.35,1)",
  /** Tiny overshoot, only for small pops (nav indicator, badges). */
  pop: "cubic-bezier(.34,1.45,.64,1)",
} as const;

export const DURATION_MS = {
  press: 140,
  base: 220,
  screen: 380,
  digit: 560,
} as const;

export type FlowToken =
  | { kind: "digit"; digit: number; key: string }
  | { kind: "char"; char: string; key: string };

/**
 * Split a formatted number ("1 234,50", "-0.125", "33") into digit
 * columns and static characters. Digit keys are anchored from the
 * RIGHT so a value gaining a digit (9 -> 10) keeps existing columns
 * in place and only the new leading column mounts.
 */
export function tokenizeFlowValue(value: string): FlowToken[] {
  const chars = [...value];
  let digitFromRight = 0;
  const tokens: FlowToken[] = new Array(chars.length);
  for (let i = chars.length - 1; i >= 0; i--) {
    const char = chars[i] ?? "";
    if (char >= "0" && char <= "9") {
      tokens[i] = { kind: "digit", digit: Number(char), key: `d${digitFromRight}` };
      digitFromRight++;
    } else {
      tokens[i] = { kind: "char", char: char === " " ? "\u00A0" : char, key: `c${i}-${char}` };
    }
  }
  return tokens;
}

/** Per-digit stagger: units move first, capped so long numbers settle fast. */
export function digitDelayMs(token: FlowToken): number {
  if (token.kind !== "digit") return 0;
  const fromRight = Number(token.key.slice(1)) || 0;
  return Math.min(fromRight * 28, 140);
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
