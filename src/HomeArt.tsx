// Original TOPOX illustration system, drawn specifically for this app.
// One visual language everywhere: clean flat vector shapes, deep total-
// station green, white field-paper surfaces and survey yellow. The only
// lettering inside artwork is the technical notation XY, m³ or N.

import type { ReactNode } from "react";

const INK = "#073B28";
const GREEN = "#0B7A4B";
const GREEN_2 = "#15945F";
const MINT = "#CDEEDB";
const MINT_2 = "#9CCDB2";
const YELLOW = "#F5C400";
const SAND = "#FFF0B3";
const WHITE = "#FFFFFF";

function Frame({
  children,
  label,
  viewBox = "0 0 240 144",
  className = "h-full w-full",
}: {
  children: ReactNode;
  label?: string;
  viewBox?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={viewBox}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      preserveAspectRatio="xMidYMid meet"
    >
      {children}
    </svg>
  );
}

function Contours({ tone = MINT_2 }: { tone?: string }) {
  return (
    <g fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" opacity="0.72">
      <path d="M-8 118 C34 92 58 126 96 104 S166 72 248 96" />
      <path d="M-8 132 C38 108 66 140 104 120 S174 90 248 112" opacity="0.72" />
      <path d="M-8 28 C42 8 76 38 116 20 S190 -4 248 20" opacity="0.48" />
      <path d="M18 58 C52 42 78 66 112 50 S178 28 222 46" opacity="0.38" />
    </g>
  );
}

function Ground({ cx = 120, rx = 82 }: { cx?: number; rx?: number }) {
  return <ellipse cx={cx} cy="130" rx={rx} ry="7" fill={INK} opacity="0.1" />;
}

function SurveyPoint({ x, y, r = 5 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r + 2.4} fill={WHITE} />
      <circle cx={x} cy={y} r={r} fill={YELLOW} stroke={INK} strokeWidth="2" />
      <circle cx={x} cy={y} r={Math.max(1.4, r * 0.32)} fill={INK} />
    </g>
  );
}

function TotalStation({
  x,
  y,
  scale = 1,
}: {
  x: number;
  y: number;
  scale?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {/* tripod */}
      <g stroke={INK} strokeWidth="6" strokeLinecap="round">
        <path d="M0 48 L-30 104" />
        <path d="M0 48 L30 104" />
        <path d="M0 48 L0 100" stroke={GREEN} />
      </g>
      <g stroke={YELLOW} strokeWidth="3" strokeLinecap="round">
        <path d="M-19 82 L-25 96" />
        <path d="M19 82 L25 96" />
      </g>
      {/* tribrach and standards */}
      <path d="M-25 48 L25 48 L17 34 L-17 34 Z" fill={INK} />
      <path d="M-24 36 V8 Q-24 -4 -12 -4 H-5 V36 Z" fill={WHITE} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M24 36 V8 Q24 -4 12 -4 H5 V36 Z" fill={MINT} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      {/* telescope body */}
      <rect x="-19" y="-30" width="38" height="38" rx="10" fill={GREEN} stroke={INK} strokeWidth="3" />
      <rect x="-13" y="-24" width="26" height="12" rx="5" fill={YELLOW} />
      <circle cx="0" cy="0" r="10" fill={INK} />
      <circle cx="0" cy="0" r="6.2" fill={MINT} />
      <circle cx="-2" cy="-2" r="2" fill={WHITE} />
      <path d="M-13 -31 Q0 -44 13 -31" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <circle cx="-25" cy="18" r="5" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
      <circle cx="25" cy="18" r="5" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
    </g>
  );
}

function PrismPole({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x="-4" y="18" width="8" height="88" rx="4" fill={WHITE} stroke={INK} strokeWidth="2.5" />
      <rect x="-4" y="42" width="8" height="16" fill={YELLOW} />
      <rect x="-4" y="76" width="8" height="16" fill={GREEN} />
      <path d="M0 106 L-8 118 M0 106 L8 118" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
      <rect x="-18" y="-14" width="36" height="34" rx="8" fill={YELLOW} stroke={INK} strokeWidth="3" />
      <path d="M0 -6 L11 3 L0 12 L-11 3 Z" fill={INK} />
      <circle cx="0" cy="3" r="4" fill={MINT} />
    </g>
  );
}

function GnssRover({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g fill="none" stroke={GREEN_2} strokeWidth="3" strokeLinecap="round">
        <path d="M-24 -28 Q0 -44 24 -28" opacity="0.55" />
        <path d="M-16 -18 Q0 -30 16 -18" />
      </g>
      <path d="M-22 2 Q-22 -14 0 -14 Q22 -14 22 2 L17 12 H-17 Z" fill={GREEN} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <ellipse cx="0" cy="-7" rx="13" ry="5" fill={MINT} />
      <circle cx="0" cy="-8" r="3" fill={YELLOW} />
      <rect x="-4" y="12" width="8" height="88" rx="4" fill={WHITE} stroke={INK} strokeWidth="2.5" />
      <rect x="-4" y="42" width="8" height="15" fill={YELLOW} />
      <rect x="-4" y="74" width="8" height="15" fill={GREEN} />
      <path d="M0 100 L-9 114 M0 100 L9 114" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
    </g>
  );
}

function LevelStaff({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x="-10" y="-58" width="20" height="118" rx="4" fill={WHITE} stroke={INK} strokeWidth="3" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <rect x="-10" y={-58 + i * 20} width="10" height="10" fill={i % 2 ? YELLOW : INK} />
          <rect x="0" y={-48 + i * 20} width="10" height="10" fill={i % 2 ? INK : YELLOW} />
        </g>
      ))}
      <path d="M-16 62 H16" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

function Parcel({
  points,
  fill = MINT,
  opacity = 0.72,
}: {
  points: [number, number][];
  fill?: string;
  opacity?: number;
}) {
  const d = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ") + " Z";
  return (
    <g>
      <path d={d} fill={fill} opacity={opacity} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      {points.map(([x, y]) => (
        <SurveyPoint key={`${x}-${y}`} x={x} y={y} r={4.2} />
      ))}
    </g>
  );
}

/** Surveyor's toolkit: rugged field controller, XY parcel screen and prism. */
export function SurveyorCaseArt({ label }: { label: string }) {
  return (
    <Frame label={label}>
      <Contours />
      <Ground />
      <PrismPole x={38} y={20} scale={0.82} />
      {/* controller shadow and body */}
      <rect x="74" y="22" width="112" height="108" rx="20" fill={INK} opacity="0.14" />
      <rect x="68" y="15" width="112" height="108" rx="20" fill={YELLOW} stroke={INK} strokeWidth="3.5" />
      <rect x="68" y="15" width="112" height="20" rx="10" fill={INK} />
      <circle cx="86" cy="25" r="4" fill={MINT} />
      <path d="M98 25 H132" stroke={WHITE} strokeWidth="4" strokeLinecap="round" opacity="0.75" />
      {/* XY screen */}
      <rect x="80" y="43" width="88" height="48" rx="9" fill={WHITE} stroke={INK} strokeWidth="3" />
      <g stroke={MINT} strokeWidth="2">
        <path d="M102 46 V88 M124 46 V88 M146 46 V88 M83 59 H165 M83 75 H165" />
      </g>
      <path d="M92 82 L104 55 L137 49 L154 68 L145 84 Z" fill={MINT} opacity="0.8" stroke={GREEN} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M92 82 L137 49 M104 55 L145 84" stroke={YELLOW} strokeWidth="2.2" strokeDasharray="4 3" />
      {[[92, 82], [104, 55], [137, 49], [154, 68], [145, 84]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3.4" fill={YELLOW} stroke={INK} strokeWidth="1.8" />
      ))}
      <text direction="ltr" x="86" y="55" fontSize="11" fontWeight="800" fill={INK}>XY</text>
      {/* keypad and dial */}
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={82 + i * 18} y="100" width="12" height="9" rx="3" fill={i === 3 ? GREEN : WHITE} stroke={INK} strokeWidth="1.8" />
      ))}
      <circle cx="162" cy="105" r="9" fill={INK} />
      <path d="M162 99 V105 L167 108" stroke={YELLOW} strokeWidth="2.5" strokeLinecap="round" />
      {/* GNSS puck */}
      <g transform="translate(202 48)">
        <path d="M-20 -20 Q0 -34 20 -20 M-13 -11 Q0 -21 13 -11" fill="none" stroke={GREEN_2} strokeWidth="3" strokeLinecap="round" />
        <path d="M-22 8 Q-22 -8 0 -8 Q22 -8 22 8 L16 17 H-16 Z" fill={GREEN} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <ellipse cx="0" cy="0" rx="12" ry="4.5" fill={MINT} />
        <circle cx="0" cy="-1" r="3" fill={YELLOW} />
      </g>
      <path d="M180 70 L202 82 L192 112" fill="none" stroke={GREEN} strokeWidth="3" strokeDasharray="2 6" strokeLinecap="round" />
      <SurveyPoint x={192} y={112} r={4.5} />
    </Frame>
  );
}

/** Field notebook: clipboard checklist, pencil and GNSS rover. */
export function NotebookArt({ label }: { label: string }) {
  return (
    <Frame label={label}>
      <Contours />
      <Ground cx={112} rx={76} />
      <GnssRover x={196} y={40} scale={0.78} />
      {/* clipboard */}
      <rect x="55" y="22" width="104" height="108" rx="14" fill={INK} opacity="0.13" />
      <rect x="48" y="15" width="104" height="108" rx="14" fill={WHITE} stroke={INK} strokeWidth="3.5" />
      <rect x="48" y="15" width="18" height="108" rx="9" fill={MINT} />
      <path d="M57 15 V123" stroke={MINT_2} strokeWidth="2" strokeDasharray="2 6" />
      <rect x="78" y="7" width="44" height="20" rx="8" fill={GREEN} stroke={INK} strokeWidth="3" />
      <circle cx="100" cy="17" r="4.5" fill={YELLOW} stroke={INK} strokeWidth="2" />
      {/* checklist */}
      {[48, 72, 96].map((y, i) => (
        <g key={y}>
          <rect x="76" y={y - 9} width="18" height="18" rx="5" fill={i < 2 ? GREEN : WHITE} stroke={INK} strokeWidth="2.5" />
          {i < 2 && <path d={`M80 ${y} l4 4 l7-8`} fill="none" stroke={WHITE} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
          <rect x="103" y={y - 6} width={i === 2 ? 27 : 36} height="6" rx="3" fill={i === 0 ? INK : MINT_2} />
          <rect x="103" y={y + 3} width={i === 1 ? 24 : 31} height="5" rx="2.5" fill={MINT} />
        </g>
      ))}
      {/* parcel sketch on the page */}
      <path d="M76 116 L91 108 L119 112 L132 119" fill="none" stroke={YELLOW} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {/* pencil */}
      <g transform="rotate(34 142 104)">
        <rect x="135" y="58" width="14" height="58" rx="4" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
        <rect x="135" y="58" width="14" height="10" rx="4" fill={GREEN} />
        <path d="M135 116 H149 L142 132 Z" fill={SAND} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M139 125 H145 L142 132 Z" fill={INK} />
      </g>
      <path d="M166 104 C178 94 184 104 196 96" fill="none" stroke={GREEN} strokeWidth="2.5" strokeDasharray="2 6" strokeLinecap="round" />
    </Frame>
  );
}

/** Quantities: earthwork profile, measured cube, staff and m³ badge. */
export function QuantitiesArt({ label }: { label: string }) {
  return (
    <Frame label={label}>
      <Contours />
      {/* terrain layers */}
      <path d="M8 112 C42 92 66 108 96 98 S164 82 232 104 V136 H8 Z" fill={MINT} opacity="0.82" />
      <path d="M8 122 C48 106 82 124 118 112 S184 98 232 116 V136 H8 Z" fill={GREEN} opacity="0.28" />
      <path d="M8 112 C42 92 66 108 96 98 S164 82 232 104" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      {/* transparent measured cube */}
      <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
        <path d="M62 52 L112 28 L162 52 L112 76 Z" fill={WHITE} opacity="0.94" />
        <path d="M62 52 L112 76 V122 L62 98 Z" fill={MINT} opacity="0.92" />
        <path d="M162 52 L112 76 V122 L162 98 Z" fill={GREEN_2} opacity="0.78" />
      </g>
      <g stroke={GREEN} strokeWidth="2" strokeDasharray="4 4">
        <path d="M87 40 L87 110 M137 40 L137 110 M62 75 L112 99 L162 75" />
      </g>
      {/* dimension arrows */}
      <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M48 52 V98" />
        <path d="M42 59 L48 51 L54 59 M42 91 L48 99 L54 91" />
        <path d="M70 124 L112 136 L154 124" opacity="0.72" />
      </g>
      {/* earth mound and survey marker */}
      <path d="M158 112 Q182 82 208 112 Z" fill={SAND} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M172 103 Q184 91 196 103" fill="none" stroke={YELLOW} strokeWidth="4" strokeLinecap="round" />
      <path d="M190 88 V62" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      <path d="M190 62 L212 69 L190 78 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <LevelStaff x={218} y={66} scale={0.72} />
      {/* m³ badge */}
      <rect x="142" y="12" width="54" height="32" rx="16" fill={INK} />
      <text direction="ltr" x="163" y="35" textAnchor="middle" fontSize="19" fontWeight="800" fill={WHITE}>m</text>
      <text direction="ltr" x="179" y="27" textAnchor="middle" fontSize="13" fontWeight="800" fill={YELLOW}>3</text>
      <SurveyPoint x={112} y={76} r={4.5} />
    </Frame>
  );
}

/** Equipment: total station, GNSS rover, prism and calibration check. */
export function EquipmentArt({ label }: { label: string }) {
  return (
    <Frame label={label}>
      <Contours />
      <Ground rx={92} />
      <GnssRover x={42} y={34} scale={0.78} />
      <TotalStation x={120} y={40} scale={0.8} />
      <PrismPole x={198} y={28} scale={0.82} />
      {/* sight lines */}
      <path d="M130 40 L184 34" stroke={YELLOW} strokeWidth="3" strokeDasharray="5 5" strokeLinecap="round" />
      <path d="M110 40 L58 34" stroke={GREEN_2} strokeWidth="2.5" strokeDasharray="2 6" strokeLinecap="round" />
      {/* calibration check badge */}
      <g transform="translate(166 104)">
        <circle r="17" fill={YELLOW} stroke={INK} strokeWidth="3" />
        <path d="M-8 0 L-2 6 L9 -7" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <SurveyPoint x={76} y={122} r={4} />
      <SurveyPoint x={198} y={124} r={4} />
    </Frame>
  );
}

/** DXF/DWG: layered plan, parcel boundary, contours and north arrow. */
export function DxfPlanArt({ label }: { label: string }) {
  return (
    <Frame label={label}>
      <Contours />
      {/* plan sheet */}
      <rect x="30" y="16" width="150" height="116" rx="12" fill={INK} opacity="0.13" />
      <rect x="23" y="9" width="150" height="116" rx="12" fill={WHITE} stroke={INK} strokeWidth="3.5" />
      <g stroke={MINT} strokeWidth="2">
        <path d="M53 12 V122 M83 12 V122 M113 12 V122 M143 12 V122" />
        <path d="M26 39 H170 M26 69 H170 M26 99 H170" />
      </g>
      <g fill="none" stroke={MINT_2} strokeWidth="2.2" strokeLinecap="round">
        <path d="M30 104 C58 82 82 108 108 88 S150 64 168 76" />
        <path d="M30 88 C56 68 82 92 108 74 S146 52 168 62" opacity="0.72" />
        <path d="M34 34 C62 20 88 42 116 28 S152 16 168 26" opacity="0.58" />
      </g>
      <Parcel points={[[48, 104], [52, 48], [96, 30], [146, 52], [138, 106]]} />
      <path d="M48 104 L96 30 M52 48 L138 106" stroke={YELLOW} strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" />
      <g stroke={GREEN} strokeWidth="2.5" strokeLinecap="round">
        <path d="M96 58 V82 M84 70 H108" />
        <circle cx="96" cy="70" r="9" fill="none" />
      </g>
      {/* north arrow */}
      <g transform="translate(202 34)">
        <circle r="20" fill={INK} />
        <path d="M0 -14 L7 8 L0 3 L-7 8 Z" fill={YELLOW} />
        <text direction="ltr" y="34" textAnchor="middle" fontSize="13" fontWeight="800" fill={INK}>N</text>
      </g>
      {/* layer stack */}
      <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round">
        <path d="M184 88 L204 78 L224 88 L204 98 Z" fill={GREEN} />
        <path d="M184 101 L204 91 L224 101 L204 111 Z" fill={MINT} />
        <path d="M184 114 L204 104 L224 114 L204 124 Z" fill={YELLOW} />
      </g>
    </Frame>
  );
}

/** Decorative empty-state scene used across the app. */
export function EmptyStateArt() {
  return (
    <Frame viewBox="0 0 240 120" className="mx-auto h-24 w-48 max-w-full">
      <Contours />
      <ellipse cx="120" cy="108" rx="84" ry="6" fill={INK} opacity="0.09" />
      <path d="M34 92 L62 48 L112 36 L154 58 L146 94 Z" fill={MINT} opacity="0.55" stroke={INK} strokeWidth="2.5" strokeDasharray="6 5" strokeLinejoin="round" />
      {([[34, 92], [62, 48], [112, 36], [154, 58], [146, 94]] as [number, number][]).map(([x, y]) => (
        <SurveyPoint key={`${x}-${y}`} x={x} y={y} r={4} />
      ))}
      <TotalStation x={190} y={30} scale={0.62} />
      <path d="M180 30 L122 38" stroke={YELLOW} strokeWidth="2.5" strokeDasharray="4 4" strokeLinecap="round" />
    </Frame>
  );
}

/** Subscription hero: protected total station, calendar and check seal. */
export function SubscriptionArt() {
  return (
    <Frame viewBox="0 0 240 124" className="h-full w-full">
      <Contours />
      <ellipse cx="104" cy="112" rx="76" ry="6" fill={INK} opacity="0.1" />
      <TotalStation x={92} y={34} scale={0.72} />
      <PrismPole x={34} y={24} scale={0.72} />
      {/* calendar */}
      <g transform="translate(158 24)">
        <rect width="62" height="70" rx="11" fill={WHITE} stroke={INK} strokeWidth="3" />
        <path d="M0 18 H62" stroke={INK} strokeWidth="3" />
        <rect width="62" height="18" rx="9" fill={YELLOW} />
        <path d="M14 -7 V8 M48 -7 V8" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        {[0, 1, 2].map((row) =>
          [0, 1, 2, 3].map((col) => (
            <circle
              key={`${row}-${col}`}
              cx={13 + col * 12}
              cy={32 + row * 13}
              r="3.4"
              fill={row === 1 && col === 2 ? GREEN : MINT_2}
            />
          )),
        )}
      </g>
      {/* shield seal */}
      <g transform="translate(196 92)">
        <path d="M0 -24 L20 -16 V4 Q20 22 0 30 Q-20 22 -20 4 V-16 Z" fill={GREEN} stroke={WHITE} strokeWidth="3" strokeLinejoin="round" />
        <path d="M-9 1 L-3 8 L11 -8" fill="none" stroke={YELLOW} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </Frame>
  );
}

/** Settings footer landscape in the same illustration language. */
export function SettingsFooterArt() {
  return (
    <Frame viewBox="0 0 360 96" className="mx-auto w-full max-w-sm">
      <g fill="none" stroke={MINT_2} strokeWidth="2" strokeLinecap="round">
        <path d="M-8 76 C54 42 104 86 164 58 S286 24 368 58" />
        <path d="M-8 60 C58 28 112 68 172 44 S288 10 368 42" opacity="0.72" />
        <path d="M-8 44 C62 16 120 52 180 30 S292 -2 368 28" opacity="0.48" />
      </g>
      <TotalStation x={72} y={28} scale={0.58} />
      <PrismPole x={286} y={12} scale={0.68} />
      <path d="M84 28 L272 22" stroke={YELLOW} strokeWidth="2.5" strokeDasharray="5 5" strokeLinecap="round" />
      <Parcel points={[[150, 76], [166, 42], [206, 34], [232, 58], [222, 80]]} opacity={0.5} />
      <g transform="translate(332 28)">
        <circle r="16" fill={INK} />
        <path d="M0 -11 L6 7 L0 3 L-6 7 Z" fill={YELLOW} />
        <text direction="ltr" y="29" textAnchor="middle" fontSize="11" fontWeight="800" fill={INK}>N</text>
      </g>
    </Frame>
  );
}

export type SurveyGlyphKind =
  | "projects" | "calculator" | "dxf" | "notebook" | "quantities"
  | "clients" | "library" | "report" | "level" | "point" | "bearing"
  | "area" | "setup" | "slope" | "survey" | "benchmark" | "equipment"
  | "traverse" | "angle" | "intersect" | "station" | "stakeout"
  | "curve" | "earthwork" | "utm" | "coords" | "display" | "points"
  | "cursor" | "floating" | "snaps" | "copy" | "language" | "files"
  | "subscription";

function GlyphShape({ kind }: { kind: SurveyGlyphKind }) {
  const line = {
    fill: "none",
    stroke: WHITE,
    strokeWidth: 3,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (kind) {
    case "projects":
      return (
        <g>
          <path d="M13 20 H29 L34 26 H51 V48 H13 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M20 42 L28 32 L38 36 L45 29" {...line} stroke={INK} />
          <circle cx="28" cy="32" r="3" fill={GREEN} />
          <circle cx="45" cy="29" r="3" fill={GREEN} />
        </g>
      );
    case "calculator":
    case "coords":
      return (
        <g>
          <rect x="16" y="10" width="32" height="44" rx="7" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
          <rect x="21" y="16" width="22" height="14" rx="3" fill={WHITE} />
          <text direction="ltr" x="32" y="27" textAnchor="middle" fontSize="10" fontWeight="800" fill={INK}>XY</text>
          {[0, 1, 2].map((r) => [0, 1, 2].map((c) => (
            <circle key={`${r}-${c}`} cx={24 + c * 8} cy={37 + r * 7} r="2.2" fill={r === 2 && c === 2 ? GREEN : INK} />
          )))}
        </g>
      );
    case "dxf":
    case "files":
    case "library":
      return (
        <g>
          <path d="M18 12 H40 L50 22 V52 H18 Z" fill={WHITE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M40 12 V23 H50" fill={MINT} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M24 42 L30 28 L42 34 L38 46 Z" fill={MINT} stroke={GREEN} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="30" cy="28" r="2.6" fill={YELLOW} stroke={INK} strokeWidth="1.6" />
          <circle cx="42" cy="34" r="2.6" fill={YELLOW} stroke={INK} strokeWidth="1.6" />
        </g>
      );
    case "notebook":
    case "report":
      return (
        <g>
          <rect x="17" y="11" width="30" height="42" rx="6" fill={WHITE} stroke={INK} strokeWidth="2.5" />
          <rect x="25" y="7" width="14" height="9" rx="4" fill={YELLOW} stroke={INK} strokeWidth="2.2" />
          {[24, 34, 44].map((y, i) => (
            <g key={y}>
              <path d={`M22 ${y} l3 3 l5-6`} {...line} stroke={GREEN} strokeWidth="2.6" />
              <path d={`M34 ${y} H43`} stroke={i === 0 ? INK : MINT_2} strokeWidth="3" strokeLinecap="round" />
            </g>
          ))}
        </g>
      );
    case "quantities":
    case "earthwork":
      return (
        <g>
          <path d="M16 28 L32 18 L48 28 L32 38 Z" fill={WHITE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M16 28 L32 38 V52 L16 42 Z" fill={MINT} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M48 28 L32 38 V52 L48 42 Z" fill={GREEN_2} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="35" y="8" width="22" height="15" rx="7.5" fill={YELLOW} stroke={INK} strokeWidth="2" />
          <text direction="ltr" x="44" y="19.5" textAnchor="middle" fontSize="9" fontWeight="800" fill={INK}>m</text>
          <text direction="ltr" x="51" y="15" textAnchor="middle" fontSize="6.5" fontWeight="800" fill={INK}>3</text>
        </g>
      );
    case "clients":
      return (
        <g>
          <circle cx="25" cy="24" r="8" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
          <circle cx="42" cy="27" r="6.5" fill={MINT} stroke={INK} strokeWidth="2.5" />
          <path d="M12 52 Q13 38 25 38 Q37 38 38 52 Z" fill={WHITE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M36 52 Q38 41 45 41 Q53 41 54 52 Z" fill={GREEN_2} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        </g>
      );
    case "level":
      return (
        <g>
          <path d="M14 24 H42 L50 30 H14 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="22" cy="27" r="3.5" fill={GREEN} />
          <path d="M28 34 L18 54 M28 34 L38 54 M28 34 V52" {...line} strokeWidth="3.5" />
          <path d="M52 14 V54" stroke={WHITE} strokeWidth="5" strokeLinecap="round" />
          <path d="M52 20 H57 M52 32 H57 M52 44 H57" stroke={YELLOW} strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case "point":
    case "points":
    case "stakeout":
      return (
        <g>
          <path d="M14 48 C24 34 34 50 50 30" {...line} stroke={MINT_2} strokeDasharray="2 5" />
          <path d="M32 12 Q48 12 48 28 Q48 42 32 54 Q16 42 16 28 Q16 12 32 12 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="32" cy="28" r="7" fill={WHITE} stroke={INK} strokeWidth="2.5" />
          <circle cx="32" cy="28" r="2.6" fill={GREEN} />
        </g>
      );
    case "bearing":
    case "angle":
      return (
        <g>
          <circle cx="32" cy="32" r="21" fill={WHITE} stroke={INK} strokeWidth="2.5" />
          <path d="M32 16 L39 36 L32 31 L25 36 Z" fill={YELLOW} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <path d="M32 39 V47 M18 32 H23 M41 32 H46" stroke={GREEN} strokeWidth="3" strokeLinecap="round" />
          <text direction="ltr" x="32" y="13" textAnchor="middle" fontSize="9" fontWeight="800" fill={YELLOW}>N</text>
        </g>
      );
    case "area":
    case "traverse":
    case "survey":
      return (
        <g>
          <path d="M16 46 L22 22 L40 15 L50 30 L44 48 Z" fill={MINT} stroke={WHITE} strokeWidth="3" strokeLinejoin="round" />
          <path d="M16 46 L40 15 M22 22 L44 48" stroke={YELLOW} strokeWidth="2.2" strokeDasharray="4 3" />
          {[[16, 46], [22, 22], [40, 15], [50, 30], [44, 48]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="3.4" fill={YELLOW} stroke={INK} strokeWidth="1.8" />
          ))}
        </g>
      );
    case "setup":
    case "station":
    case "equipment":
      return (
        <g transform="translate(32 22) scale(0.38)">
          <TotalStation x={0} y={0} />
        </g>
      );
    case "slope":
      return (
        <g>
          <path d="M12 48 L48 20 L52 48 Z" fill={MINT} stroke={WHITE} strokeWidth="3" strokeLinejoin="round" />
          <path d="M20 48 L48 20" stroke={YELLOW} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M48 20 V48 M14 48 H52" {...line} stroke={MINT_2} strokeDasharray="3 4" />
          <circle cx="34" cy="34" r="4" fill={YELLOW} stroke={INK} strokeWidth="2" />
        </g>
      );
    case "benchmark":
      return (
        <g>
          <path d="M20 52 L26 24 H38 L44 52 Z" fill={WHITE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M32 12 L42 24 H22 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="32" cy="38" r="5" fill={GREEN} />
          <path d="M14 54 H50" stroke={YELLOW} strokeWidth="4" strokeLinecap="round" />
        </g>
      );
    case "intersect":
    case "cursor":
    case "snaps":
      return (
        <g>
          <circle cx="32" cy="32" r="15" fill="none" stroke={WHITE} strokeWidth="3.5" />
          <path d="M32 8 V22 M32 42 V56 M8 32 H22 M42 32 H56" stroke={YELLOW} strokeWidth="4" strokeLinecap="round" />
          <circle cx="32" cy="32" r="4.5" fill={YELLOW} stroke={INK} strokeWidth="2" />
          <path d="M14 50 L25 39 M50 14 L39 25" stroke={MINT_2} strokeWidth="2.5" strokeDasharray="3 3" strokeLinecap="round" />
        </g>
      );
    case "curve":
      return (
        <g>
          <path d="M13 50 C20 22 42 18 52 42" {...line} stroke={YELLOW} strokeWidth="4" />
          <path d="M13 50 L32 14 L52 42" {...line} stroke={MINT_2} strokeDasharray="4 4" />
          {[[13, 50], [32, 14], [52, 42]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="4" fill={WHITE} stroke={INK} strokeWidth="2" />
          ))}
        </g>
      );
    case "utm":
      return (
        <g>
          <circle cx="32" cy="32" r="21" fill={MINT} stroke={WHITE} strokeWidth="3" />
          <ellipse cx="32" cy="32" rx="10" ry="21" fill="none" stroke={GREEN} strokeWidth="2.5" />
          <path d="M12 25 H52 M12 39 H52 M32 11 V53" stroke={GREEN} strokeWidth="2.5" />
          <path d="M20 20 Q32 12 44 20" fill="none" stroke={YELLOW} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="39" cy="27" r="3.5" fill={YELLOW} stroke={INK} strokeWidth="1.8" />
        </g>
      );
    case "display":
      return (
        <g>
          <circle cx="25" cy="27" r="11" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
          <g stroke={YELLOW} strokeWidth="3.5" strokeLinecap="round">
            <path d="M25 8 V13 M9 27 H14 M14 14 L18 18 M36 14 L32 18" />
          </g>
          <path d="M48 42 Q34 48 31 34 Q44 38 48 24 Q55 36 48 42 Z" fill={WHITE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        </g>
      );
    case "floating":
      return (
        <g>
          <circle cx="32" cy="32" r="19" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
          <circle cx="32" cy="32" r="10" fill={GREEN} />
          <circle cx="32" cy="32" r="3.5" fill={WHITE} />
          <path d="M32 7 V14 M32 50 V57 M7 32 H14 M50 32 H57" stroke={WHITE} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      );
    case "copy":
      return (
        <g>
          <rect x="22" y="10" width="30" height="38" rx="6" fill={MINT} stroke={INK} strokeWidth="2.5" />
          <rect x="12" y="18" width="30" height="38" rx="6" fill={WHITE} stroke={INK} strokeWidth="2.5" />
          <path d="M19 32 L26 25 L35 31 L31 43 H21 Z" fill={MINT} stroke={GREEN} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M42 42 H51 M47 37 L52 42 L47 47" {...line} stroke={YELLOW} strokeWidth="3.5" />
        </g>
      );
    case "language":
      return (
        <g>
          <path d="M12 16 H40 V38 H25 L15 48 V38 H12 Z" fill={MINT} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M28 28 H52 V48 H43 L35 56 V48 H28 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="20" cy="27" r="2.6" fill={INK} />
          <circle cx="28" cy="27" r="2.6" fill={INK} />
          <circle cx="36" cy="38" r="2.6" fill={INK} />
          <circle cx="44" cy="38" r="2.6" fill={INK} />
        </g>
      );
    case "subscription":
      return (
        <g>
          <path d="M32 9 L50 16 V31 Q50 47 32 55 Q14 47 14 31 V16 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M23 32 L29 39 L43 23" fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M20 18 Q32 12 44 18" fill="none" stroke={WHITE} strokeWidth="3" strokeLinecap="round" opacity="0.75" />
        </g>
      );
    default:
      return <circle cx="32" cy="32" r="16" fill={YELLOW} />;
  }
}

/** Small original pictogram used for help, reports, calculators and settings. */
export function SurveyGlyph({
  kind,
  className = "h-full w-full",
}: {
  kind: SurveyGlyphKind;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden preserveAspectRatio="xMidYMid meet">
      <rect width="64" height="64" rx="16" fill={INK} />
      <path d="M-4 54 C14 42 25 58 40 48 S58 38 68 44" fill="none" stroke={GREEN_2} strokeWidth="2" opacity="0.55" />
      <path d="M-4 14 C14 4 27 18 42 10 S58 2 68 8" fill="none" stroke={GREEN_2} strokeWidth="2" opacity="0.35" />
      <GlyphShape kind={kind} />
    </svg>
  );
}
