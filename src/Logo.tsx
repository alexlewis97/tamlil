import { useId } from "react";

type LogoProps = {
  size?: number;
  animated?: boolean;
  title?: string;
  variant?: "full" | "mark";
};

function FullMark({ clipId }: { clipId: string }) {
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x="124" y="8" width="100" height="90" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g className="logo-paper">
          <path d="M142 94V26h50l18 18v50" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinejoin="round" />
          <path d="M192 26v18h18" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinejoin="round" />
          <path d="M154 48h30M154 60h20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" opacity="0.28" />
        </g>
      </g>
      <g className="logo-figure" fill="currentColor">
        <path d="M32 126C32 90 42 56 58 54c16-2 26 12 26 32 0 16-4 32-10 40-12 8-28 8-36 2-6-4-6-12-6-22z" />
        <circle cx="58" cy="49" r="15.2" />
        <path d="M36 126c11.5 9.2 29 13.2 45.5 10 9.6-1.6 17.8 2.4 19.2 8.8.8 4.1-3.5 8.4-12.4 10H43c-9.4-.8-13.2-7.2-11.4-14.2.8-2.3 2.6-3.8 4.4-4.6z" />
      </g>
      <g className="logo-machine">
        <circle cx="90" cy="96" r="6.6" fill="currentColor" />
        <circle cx="220" cy="96" r="6.6" fill="currentColor" />
        <rect x="94" y="86.5" width="122" height="19" rx="9.5" fill="currentColor" />
        <rect x="78" y="104" width="150" height="72" rx="14" fill="currentColor" />
        <rect x="92" y="118" width="122" height="40" rx="9" fill="var(--bg)" />
        <rect x="122" y="162" width="54" height="6" rx="3" fill="var(--bg)" opacity="0.38" />
      </g>
      <g className="logo-keys" fill="currentColor">
        <circle className="key key-a" cx="108" cy="130" r="4.8" />
        <circle className="key key-b" cx="123" cy="130" r="4.8" />
        <circle className="key key-c" cx="138" cy="130" r="4.8" />
        <circle className="key key-d" cx="153" cy="130" r="4.8" />
        <circle className="key key-e" cx="168" cy="130" r="4.8" />
        <circle className="key key-f" cx="183" cy="130" r="4.8" />
        <circle className="key key-g" cx="198" cy="130" r="4.8" />
        <circle className="key" cx="115.5" cy="144.5" r="4.8" />
        <circle className="key" cx="130.5" cy="144.5" r="4.8" />
        <circle className="key" cx="145.5" cy="144.5" r="4.8" />
        <circle className="key" cx="160.5" cy="144.5" r="4.8" />
        <circle className="key" cx="175.5" cy="144.5" r="4.8" />
        <circle className="key" cx="190.5" cy="144.5" r="4.8" />
      </g>
      <g className="logo-arms" fill="none" strokeLinecap="round">
        <path className="arm arm-l" d="M76 90c15 10 30 22 44 36" stroke="var(--bg)" strokeWidth="13" />
        <path className="arm arm-l" d="M76 90c15 10 30 22 44 36" stroke="currentColor" strokeWidth="5.8" />
      </g>
      <g className="logo-hands" fill="var(--bg)" stroke="currentColor" strokeWidth="2.4">
        <ellipse className="hand hand-l" cx="126" cy="128.5" rx="16.2" ry="9" />
        <ellipse className="hand hand-r" cx="161" cy="132.5" rx="14.6" ry="8.2" />
      </g>
      <g className="logo-ding" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
        <path d="M226 86c6 2.4 8.6 8.2 5.6 14.4" />
        <path d="M233 81c8.4 3.2 12 11.2 8 19.6" opacity="0.4" />
      </g>
    </>
  );
}

function CompactMark() {
  return (
    <>
      <g className="logo-paper">
        <path d="M37 28V10h13l6 6v12" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinejoin="round" />
        <path d="M50 10v6h6" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinejoin="round" />
      </g>
      <g className="logo-figure" fill="currentColor">
        <path d="M7.5 37c.2-9.5 3.2-16 8.6-16.6 4.2-.5 7.2 2.6 8 8.2.4 2.8.5 6 .2 8.8-2.8 2-6.8 3-10.8 3S8.4 39.4 7.5 37z" />
        <circle cx="15.5" cy="18.2" r="6" />
      </g>
      <g className="logo-machine">
        <rect x="24" y="27" width="34" height="7" rx="3.5" fill="currentColor" />
        <rect x="20" y="33.5" width="40" height="20" rx="5" fill="currentColor" />
        <rect x="25" y="38" width="30" height="9" rx="2.4" fill="var(--bg)" />
      </g>
      <g className="logo-hands" fill="currentColor">
        <ellipse className="hand hand-l" cx="34" cy="42.4" rx="5.2" ry="2.8" />
        <ellipse className="hand hand-r" cx="46.5" cy="42.6" rx="4.8" ry="2.6" />
      </g>
    </>
  );
}

export function Logo({ size = 32, animated = false, title, variant = "full" }: LogoProps) {
  const mark = variant === "mark";
  const clipId = useId().replace(/:/g, "");
  return (
    <svg
      className={`logo${mark ? " logo-mark" : ""}${animated ? " is-live" : ""}`}
      width={size}
      height={mark ? Math.round(size * 0.9) : Math.round(size * 0.82)}
      viewBox={mark ? "0 0 64 58" : "0 0 240 196"}
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {mark ? <CompactMark /> : <FullMark clipId={`paper-${clipId}`} />}
    </svg>
  );
}
