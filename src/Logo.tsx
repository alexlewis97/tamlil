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
          <rect x="156" y="8" width="78" height="86" />
        </clipPath>
      </defs>
      <path d="M14 172h214" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" opacity="0.28" />
      <g clipPath={`url(#${clipId})`}>
        <g className="logo-paper">
          <path d="M172 92V22h40l16 16v54" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
          <path d="M212 22v16h16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
          <path d="M182 44h26M182 56h18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.35" />
        </g>
      </g>
      <g className="logo-machine" fill="currentColor">
        <rect x="118" y="96" width="108" height="14" rx="7" />
        <circle cx="122" cy="103" r="7" />
        <circle cx="222" cy="103" r="7" />
        <path d="M112 110h120c6 0 10 4 10 10v36c0 8-6 14-14 14H116c-8 0-14-6-14-14v-36c0-6 4-10 10-10z" />
        <rect x="128" y="122" width="92" height="28" rx="6" fill="var(--bg)" />
        <rect x="154" y="156" width="44" height="5" rx="2.5" fill="var(--bg)" opacity="0.45" />
      </g>
      <g className="logo-keys" fill="currentColor">
        <circle className="key key-a" cx="140" cy="132" r="3.5" />
        <circle className="key key-b" cx="152" cy="132" r="3.5" />
        <circle className="key key-c" cx="164" cy="132" r="3.5" />
        <circle className="key key-d" cx="176" cy="132" r="3.5" />
        <circle className="key key-e" cx="188" cy="132" r="3.5" />
        <circle className="key key-f" cx="200" cy="132" r="3.5" />
        <circle className="key key-g" cx="212" cy="132" r="3.5" />
        <circle className="key" cx="146" cy="142" r="3.2" />
        <circle className="key" cx="158" cy="142" r="3.2" />
        <circle className="key" cx="170" cy="142" r="3.2" />
        <circle className="key" cx="182" cy="142" r="3.2" />
        <circle className="key" cx="194" cy="142" r="3.2" />
        <circle className="key" cx="206" cy="142" r="3.2" />
      </g>
      <g className="logo-figure" fill="currentColor">
        <path d="M46 50c2-16 14-28 30-28 14 0 24 9 26 22-8-3-16-2-22 2-8 5-16 8-34 4z" />
        <circle cx="70" cy="58" r="20" />
        <path d="M88 54c9 1 15 7 12 13-6 2-11-2-15-7 1-2 2-4 3-6z" />
        <circle cx="62" cy="60" r="3.2" fill="var(--bg)" />
        <path d="M60 76h18v14H60z" />
        <path d="M26 110c7-20 24-30 44-30 18 0 34 9 42 26l8 54H20c-3-16 1-34 6-50z" />
        <path d="M52 92l18 24 18-24c-5-3-11-4-18-4s-13 1-18 4z" fill="var(--bg)" />
        <path d="M66 102l4 8 4-8-2 28h-4z" />
      </g>
      <g className="logo-arms" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path className="arm arm-l" d="M86 124c18 8 38 16 56 22" stroke="currentColor" strokeWidth="8" />
        <path className="arm arm-r" d="M100 132c16 6 32 12 46 16" stroke="currentColor" strokeWidth="7" />
      </g>
      <g className="logo-hands" fill="currentColor" stroke="var(--bg)" strokeWidth="3.2">
        <ellipse className="hand hand-l" cx="146" cy="148" rx="14" ry="7.6" />
        <ellipse className="hand hand-r" cx="176" cy="150" rx="13" ry="7" />
      </g>
      <g className="logo-ding" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M230 96c6 2 8 8 5 13" />
        <path d="M236 92c8 3 11 10 7 17" opacity="0.4" />
      </g>
    </>
  );
}

function CompactMark() {
  return (
    <>
      <path d="M3 54h58" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.28" />
      <g className="logo-paper">
        <path d="M40 28V8h13l5 5v15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M53 8v5h5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
      </g>
      <g className="logo-machine" fill="currentColor">
        <rect x="28" y="30" width="32" height="6" rx="3" />
        <circle cx="29" cy="33" r="2.4" />
        <circle cx="59" cy="33" r="2.4" />
        <rect x="24" y="35" width="38" height="16" rx="4" />
        <rect x="28" y="39" width="30" height="8" rx="2" fill="var(--bg)" />
      </g>
      <g className="logo-figure" fill="currentColor">
        <path d="M8 20c1-6 5-10 11-10 5 0 9 3 10 8-3-1-6-1-8 1-3 2-6 3-13 1z" />
        <circle cx="17" cy="22" r="7.4" />
        <path d="M23.6 21c3.2.4 5 2.4 4 4.4-1.9.6-3.8-.6-5-2.2.3-.8.6-1.5 1-2.2z" />
        <path d="M13.5 28h6.2v4.6h-6.2z" />
        <path d="M4 38.5c2-7 7.2-10.2 13.6-10.2 6 0 10.8 3 13.2 8.2l2.2 15.5H3.2c-1-4.6 0-9.2.8-13.5z" />
        <path d="M12.2 34.2l4.6 6.2 4.6-6.2c-1.2-.6-2.8-1-4.6-1s-3.4.4-4.6 1z" fill="var(--bg)" />
      </g>
      <g className="logo-arms" fill="none" strokeLinecap="round">
        <path className="arm arm-l" d="M22 42c7 3 13 5.4 18 7.2" stroke="currentColor" strokeWidth="2.8" />
        <path className="arm arm-r" d="M27 45c6 2.2 11 4 15 5.2" stroke="currentColor" strokeWidth="2.4" />
      </g>
      <g className="logo-hands" fill="currentColor" stroke="var(--bg)" strokeWidth="1.4">
        <ellipse className="hand hand-l" cx="41.5" cy="48.2" rx="4.6" ry="2.5" />
        <ellipse className="hand hand-r" cx="50.5" cy="48.6" rx="4.2" ry="2.3" />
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
      height={mark ? Math.round(size * 0.92) : Math.round(size * 0.78)}
      viewBox={mark ? "0 0 64 58" : "0 0 240 184"}
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {mark ? <CompactMark /> : <FullMark clipId={`paper-${clipId}`} />}
    </svg>
  );
}
