export function Radar() {
  return (
    <svg
      className="radar"
      viewBox="-300 -285 600 570"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <radialGradient id="aura">
          <stop stopColor="#007aff" stopOpacity=".46" />
          <stop offset="1" stopColor="#007aff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sweep">
          <stop stopColor="#0cf" stopOpacity="0" />
          <stop offset="1" stopColor="#0cf" stopOpacity=".46" />
        </linearGradient>
        <pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle r="1" cx="4" cy="4" fill="#23bcff" opacity=".4" />
        </pattern>
        <filter id="blur" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <path
          id="shield"
          d="M0 -78Q35 -56 64 -53V-10Q64 42 0 78Q-64 42 -64 -10V-53Q-35 -56 0 -78Z"
        />
      </defs>
      <circle r="282" fill="url(#aura)" />
      <circle r="228" fill="url(#dots)" />
      <g stroke="currentColor">
        {[98, 134, 173, 214, 230, 252].map((r, i) => (
          <circle
            key={r}
            r={r}
            opacity={i % 2 ? 0.35 : 0.6}
            strokeDasharray={i % 2 ? "3 6" : "none"}
          />
        ))}
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? "M0 -237V-242" : "M0 -232V-245"}
            transform={"rotate(" + i * 3 + ")"}
            opacity={i % 5 ? 0.42 : 0.86}
          />
        ))}
        <path
          opacity=".3"
          d="M-275 0H275M0 -268V268M-180 -180 180 180M180 -180 -180 180"
        />
        <g className="scan">
          <path
            d="M0 0 -90 -194 A214 214 0 0 1 190 -98Z"
            stroke="none"
            fill="url(#sweep)"
          />
          <path d="M0 0 190 -98" strokeWidth="2" />
        </g>
        <circle r="110" strokeWidth="3" strokeDasharray="85 88" />
        <circle r="96" fill="#051930" />
        <use href="#shield" strokeWidth="10" filter="url(#blur)" />
        <use href="#shield" strokeWidth="3" fill="#062b52" />
        <use href="#shield" transform="scale(.83)" fill="url(#dots)" />
        <path
          d="M-38 2H-19L-8 -21 6 24 19 -4 25 2H39"
          stroke="#9fffff"
          strokeWidth="5"
          strokeLinejoin="round"
        />
      </g>
      {[
        [-160, -66],
        [126, -119],
        [140, 90],
        [-77, 110],
        [35, -211],
        [-178, 119],
      ].map(([x, y], i) => (
        <g
          transform={"translate(" + x + " " + y + ")"}
          key={x}
          fill={i === 1 ? "#ff856f" : "currentColor"}
        >
          <circle r="14" opacity=".22" />
          <circle r="5" />
          <circle r="9" filter="url(#blur)" />
        </g>
      ))}
      <path d="M126 -119 168 -161H264" stroke="#ff856f" />
      <text
        x="172"
        y="-171"
        fill="var(--foreground)"
        fontSize="13"
        fontFamily="monospace"
      >
        EVT-024
      </text>
    </svg>
  );
}
