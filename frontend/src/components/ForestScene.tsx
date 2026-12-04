"use client";

type Props = {
  chamber: number;
  walking: boolean;
  lantern: number;
  status: string;
};

export function ForestScene({ chamber, walking, lantern, status }: Props) {
  const tint =
    chamber >= 3 ? "#1a1208" : chamber === 2 ? "#1a2810" : chamber === 1 ? "#0c1a22" : "#0a1a12";
  const lost = status === "Lost";
  const cleared = status === "Cleared";

  return (
    <div className="relative mb-5 overflow-hidden border-3 border-[#2a4535]" style={{ borderWidth: 3 }}>
      <svg viewBox="0 0 640 220" className="block h-auto w-full" role="img" aria-label="Bosque del Velo">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#050d09" />
            <stop offset="100%" stopColor={tint} />
          </linearGradient>
          <radialGradient id="glow" cx="50%" cy="70%" r="40%">
            <stop offset="0%" stopColor={`rgba(255,210,122,${0.08 + lantern * 0.04})`} />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
        </defs>
        <rect width="640" height="220" fill="url(#sky)" />
        <ellipse cx="320" cy="200" rx="280" ry="80" fill="url(#glow)" />

        {/* canopy silhouettes */}
        <Tree x={40} h={150} />
        <Tree x={110} h={120} />
        <Tree x={500} h={140} />
        <Tree x={560} h={160} />
        <Tree x={200} h={100} dim />
        <Tree x={420} h={95} dim />

        {/* path forks */}
        <path d="M320 220 L320 140 L200 90" fill="none" stroke="#3a2a1a" strokeWidth="10" opacity="0.55" />
        <path d="M320 140 L320 70" fill="none" stroke="#3a2a1a" strokeWidth="10" opacity="0.55" />
        <path d="M320 140 L440 90" fill="none" stroke="#3a2a1a" strokeWidth="10" opacity="0.55" />

        {/* rune stones */}
        <rect x="250" y="150" width="14" height="22" fill="#2a3830" />
        <rect x="252" y="154" width="10" height="6" fill="#c9b27a" opacity="0.7" />
        <rect x="376" y="148" width="16" height="24" fill="#2a3830" />
        <rect x="379" y="153" width="10" height="8" fill="#c9b27a" opacity="0.55" />

        {/* walker + lantern */}
        <g className={walking ? "walker" : undefined} transform="translate(304,155)">
          <rect x="4" y="8" width="12" height="18" fill="#1a2e22" />
          <rect x="5" y="2" width="10" height="8" fill="#24382c" />
          <g className="lantern-glow" transform="translate(18,10)">
            <rect x="0" y="4" width="6" height="8" fill="#e6a23c" opacity={0.4 + lantern * 0.07} />
            <rect x="1" y="0" width="4" height="4" fill="#ffd27a" opacity={0.5 + lantern * 0.06} />
          </g>
        </g>

        {/* fireflies */}
        <circle className="firefly" cx="160" cy="80" r="2" fill="#ffd27a" />
        <circle className="firefly" cx="480" cy="60" r="2" fill="#ffd27a" style={{ animationDelay: "1s" }} />
        <circle className="firefly" cx="300" cy="40" r="1.5" fill="#c9b27a" style={{ animationDelay: "0.5s" }} />

        {/* fog wash */}
        <rect width="640" height="220" fill="rgba(155,181,168,0.08)" />
        {lost && <rect width="640" height="220" fill="rgba(10,20,16,0.55)" />}
        {cleared && <rect width="640" height="220" fill="rgba(255,210,122,0.12)" />}

        <text x="16" y="28" fill="#c9b27a" fontSize="10" fontFamily="monospace">
          {CHAMBER_RUNE[chamber] || "◊"}
        </text>
      </svg>
    </div>
  );
}

const CHAMBER_RUNE = ["◇", "✧", "◈", "▣"];

function Tree({ x, h, dim }: { x: number; h: number; dim?: boolean }) {
  const top = 200 - h;
  const op = dim ? 0.45 : 0.85;
  return (
    <g opacity={op}>
      <polygon points={`${x},${200} ${x + 28},${top} ${x + 56},${200}`} fill="#06140c" />
      <polygon points={`${x + 8},${170} ${x + 28},${top + 20} ${x + 48},${170}`} fill="#0a1c12" />
      <rect x={x + 24} y={190} width="8" height="16" fill="#1a120c" />
    </g>
  );
}
