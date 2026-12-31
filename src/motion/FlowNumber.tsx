// FlowNumber — original digit-roll for counts and headline stats,
// inspired by NumberFlow (barvian/number-flow, MIT); no code copied.
//
// Deliberately NOT used for live calculator coordinates/results:
// those must stay instantly readable while typing (ResultRow gets a
// subtle settle instead). Use this where the number itself is the
// message: project/client counts, landing stats.
//
// - LTR-isolated (.num) so Arabic RTL text never reorders digits.
// - Screen readers hear the final value once (aria-label); the
//   rolling columns are aria-hidden.
// - Reduced motion: value appears immediately (JS + CSS guards).
// - Transform-only animation: no layout thrash on iPhone.

import { useEffect, useState } from "react";
import { digitDelayMs, prefersReducedMotion, tokenizeFlowValue } from "./flow";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function FlowNumber({
  value,
  className = "",
}: {
  /** Pre-formatted value, e.g. "33", "1 500", "-0,125". */
  value: string;
  className?: string;
}) {
  // Start at zero-columns on first paint, then roll to the value on
  // the next frame. Later value changes roll from the previous digit.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setSettled(true);
      return;
    }
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => setSettled(true)),
    );
    return () => cancelAnimationFrame(raf);
  }, []);

  const tokens = tokenizeFlowValue(value);
  return (
    <span className={`num flow-num ${className}`} aria-label={value}>
      <span aria-hidden className="flow-num-inner">
        {tokens.map((token) =>
          token.kind === "digit" ? (
            <span key={token.key} className="flow-digit">
              <span
                className="flow-digit-strip"
                style={{
                  transform: `translateY(-${settled ? token.digit : 0}em)`,
                  transitionDelay: `${digitDelayMs(token)}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="flow-digit-cell">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span key={token.key} className="flow-char">
              {token.char}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
