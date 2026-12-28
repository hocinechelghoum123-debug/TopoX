// Ripple Button — adapted from Animata (https://animata.design),
// registry item https://animata.design/r/button/ripple-button.json
// MIT licence © Animata; full notice in LICENSE-animata.txt beside
// this file. Adaptations for TOPOX: anchor instead of <button> (the
// landing CTA navigates), pointer events so touch works on phones,
// no `cn`/clsx dependency, deep-green ripple on the survey-yellow
// CTA, and prefers-reduced-motion respected. Landing page only —
// never imported by the CAD workspace.

import { useCallback, useRef, type ReactNode } from "react";
import "./ripple-cta.css";

export function RippleCta({
  children,
  href = "/",
  className = "",
}: {
  children: ReactNode;
  href?: string;
  className?: string;
}) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const rippleRef = useRef<HTMLSpanElement>(null);
  const activeRef = useRef(false);

  const place = useCallback((clientX: number, clientY: number) => {
    const link = linkRef.current;
    const ripple = rippleRef.current;
    if (!link || !ripple) return;
    const rect = link.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${clientX - rect.left - size / 2}px`;
    ripple.style.top = `${clientY - rect.top - size / 2}px`;
  }, []);

  const enter = useCallback(
    (e: React.PointerEvent<HTMLAnchorElement>) => {
      if (activeRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      activeRef.current = true;
      place(e.clientX, e.clientY);
      rippleRef.current?.classList.remove("topox-ripple-leave");
      rippleRef.current?.classList.add("topox-ripple-enter");
    },
    [place],
  );

  const leave = useCallback(
    (e: React.PointerEvent<HTMLAnchorElement>) => {
      if (!activeRef.current) return;
      activeRef.current = false;
      place(e.clientX, e.clientY);
      const ripple = rippleRef.current;
      if (!ripple) return;
      ripple.classList.remove("topox-ripple-enter");
      ripple.classList.add("topox-ripple-leave");
      ripple.addEventListener(
        "animationend",
        () => ripple.classList.remove("topox-ripple-leave"),
        { once: true },
      );
    },
    [place],
  );

  return (
    <a
      ref={linkRef}
      href={href}
      onPointerEnter={enter}
      onPointerDown={enter}
      onPointerLeave={leave}
      onPointerUp={leave}
      onPointerMove={(e) => {
        if (activeRef.current) place(e.clientX, e.clientY);
      }}
      className={`relative inline-flex min-h-12 items-center justify-center overflow-hidden rounded-full bg-[#f5c400] px-7 py-3 text-[16px] font-extrabold text-[#1a2b12] shadow-[0_10px_26px_rgba(245,196,0,0.45)] transition hover:text-white active:scale-[0.98] ${className}`}
    >
      <span className="relative z-[2]">{children}</span>
      <span ref={rippleRef} className="topox-ripple" aria-hidden />
    </a>
  );
}
