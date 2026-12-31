// Reveal — original scroll-reveal (Magic UI / React Bits pattern,
// no code copied). One IntersectionObserver per group, fires once,
// transform/opacity only. Children stagger via CSS (.reveal-group).
//
// Safety: content is visible by default in CSS; the hidden state is
// only applied after JS mounts AND IntersectionObserver exists AND
// motion is allowed — so no-JS, old Safari, reduced-motion and
// print all show everything immediately.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "./flow";

export function Reveal({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "armed" | "shown">("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setState("shown");
      return;
    }
    // Already on screen at mount (hero-adjacent): don't hide/flash.
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) {
      setState("shown");
      return;
    }
    setState("armed");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("shown");
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal-group ${state === "armed" ? "reveal-armed" : ""} ${state === "shown" ? "reveal-shown" : ""} ${className}`}
    >
      {children}
    </div>
  );
}
