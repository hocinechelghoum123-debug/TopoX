// TOPOX identity — original geometric mark: two survey sight lines
// crossing on a point marker (the X of TOPOX), instrument green +
// survey yellow. Used on home, splash, settings about and reports.

import { useT } from "../i18n";

export const TAGLINE_AR = "منصة واحدة. كل حلول المساحة.";
export const TAGLINE_KEY = "منصة واحدة. كل حلول المساحة.";

export function TopoxLogo({
  size = 44, dark = false, label,
}: {
  size?: number;
  /** On dark/green surfaces the green strokes turn white. */
  dark?: boolean;
  label?: string;
}) {
  const green = dark ? "#FFFFFF" : "#0B5D3B";
  const yellow = "#F5C400";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="shrink-0"
    >
      {/* sight lines forming the X */}
      <path d="M10 8 L54 56" stroke={green} strokeWidth="7" strokeLinecap="round" />
      <path d="M54 8 L10 56" stroke={yellow} strokeWidth="7" strokeLinecap="round" />
      {/* point marker at the crossing */}
      <circle cx="32" cy="32" r="8.5" fill={dark ? "#0B5D3B" : "#FFFFFF"} stroke={green} strokeWidth="3.5" />
      <circle cx="32" cy="32" r="3.2" fill={yellow} />
      {/* station ticks */}
      <circle cx="10" cy="8" r="3.4" fill={yellow} />
      <circle cx="54" cy="8" r="3.4" fill={green} />
      <circle cx="10" cy="56" r="3.4" fill={green} />
      <circle cx="54" cy="56" r="3.4" fill={yellow} />
    </svg>
  );
}

/** TOPOX wordmark + Arabic descriptor + tagline (translated). */
export function TopoxWordmark({
  size = 44, dark = false, tagline = true, align = "start",
}: {
  size?: number;
  dark?: boolean;
  tagline?: boolean;
  align?: "start" | "center";
}) {
  const { t, lang } = useT();
  return (
    <span
      className={`flex items-center gap-2.5 ${align === "center" ? "flex-col text-center" : ""}`}
    >
      <TopoxLogo size={size} dark={dark} label="TOPOX" />
      <span className="leading-tight">
        <span
          className={`inline-flex items-baseline gap-2 text-[22px] font-bold ${dark ? "text-white" : "text-[var(--navy)]"}`}
          style={{ fontFamily: "'IBM Plex Sans Arabic', system-ui, sans-serif" }}
        >
          <span dir="ltr" className="tracking-[0.14em]">
            TOP<span className="text-[#D9A800]">O</span>X
          </span>
          {lang === "ar" && (
            <>
              <span aria-hidden className={`text-[15px] font-bold ${dark ? "text-white/60" : "text-[var(--dim)]"}`}>
                ·
              </span>
              <span dir="rtl" className={`text-[15px] font-bold tracking-normal ${dark ? "text-white/85" : "text-[var(--dim)]"}`}>
                مسّاحي
              </span>
            </>
          )}
        </span>
        {tagline && (
          <span className={`block text-[13px] font-semibold ${dark ? "text-white/80" : "text-[var(--dim)]"}`}>
            {t(TAGLINE_KEY)}
          </span>
        )}
      </span>
    </span>
  );
}
