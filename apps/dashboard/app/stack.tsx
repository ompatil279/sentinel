export function Stack() {
  return (
    <svg aria-hidden="true" className="stack" viewBox="0 0 480 220" fill="none">
      <defs>
        <pattern id="grid" width="64" height="32" patternUnits="userSpaceOnUse">
          <path
            d="M0 16 32 0 64 16 32 32Z"
            stroke="#239abe"
            strokeOpacity=".21"
          />
          <circle cx="32" r="1.4" fill="#46cdef" />
        </pattern>
        <linearGradient id="edge">
          <stop stopColor="#024464" />
          <stop offset=".49" stopColor="#087dac" />
          <stop offset=".51" stopColor="#023750" />
          <stop offset="1" stopColor="#06142a" />
        </linearGradient>
        <linearGradient id="top" x2="1" y2="1">
          <stop stopColor="#076691" />
          <stop offset="1" stopColor="#031930" />
        </linearGradient>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <rect width="480" height="220" fill="url(#grid)" />
      {[0, 1].map((i) => (
        <g
          key={i}
          transform={i ? "translate(512 0) scale(-1 1)" : ""}
          stroke="#00d4ff"
        >
          <path
            d="M256 160 80 72 0 72M256 128 112 200H0M256 96 144 152H64"
            opacity=".55"
          />
          {[
            [80, 72],
            [112, 200],
            [64, 152],
            [144, 152],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="3" fill="#92faff" />
          ))}
        </g>
      ))}
      {[64, 32, 0].map((y) => (
        <g
          transform={"translate(256 " + (78 + y) + ")"}
          key={y}
          strokeLinejoin="round"
        >
          <path
            d="M-88 16 0 60 88 16"
            stroke="#00d4ff"
            strokeWidth="7"
            filter="url(#glow)"
          />
          <path d="M-88 0V16L0 60 88 16V0" fill="url(#edge)" stroke="#00d4ff" />
          <path d="M-88 0 0 -44 88 0 0 44Z" fill="url(#top)" stroke="#6beaff" />
          <path d="M-74 0 0 -37 74 0 0 37Z" stroke="#06abd9" />
          {[18, 26, 34].map((x) => (
            <circle key={x} cx={x} cy={52 - x / 2} r="2" fill="#63ffe8" />
          ))}
          <path d="m-72 16 51 25" stroke="#5afcff" strokeWidth="2" />
        </g>
      ))}
      <g
        transform="translate(256 77) scale(1 .64)"
        stroke="#8fffff"
        strokeWidth="4"
      >
        <path
          d="M0 -32Q10 -23 27 -21V-4Q26 18 0 32Q-26 18 -27 -4V-21Q-10 -23 0 -32Z"
          fill="#007eaa"
        />
        <path d="m-12 -2 9 10 17 -19" />
      </g>
    </svg>
  );
}
