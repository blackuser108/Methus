import Link from "next/link";

interface MethusLogoProps {
  href?: string;
  size?: "sm" | "md" | "lg";
  subtitle?: string;
}

export function MethusLogoMark({ size = 44 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 drop-shadow-[0_2px_0_rgba(22,21,20,0.14)]"
      aria-hidden="true"
    >
      {/* Signature Lime Squircle Base with Ink Border */}
      <rect
        x="1.5"
        y="1.5"
        width="45"
        height="45"
        rx="14"
        fill="#CBF71F"
        stroke="#161514"
        strokeWidth="2.5"
      />
      {/* Subtle Corner Highlight Accent */}
      <path
        d="M33 6.5H35.5C38.8137 6.5 41.5 9.18629 41.5 12.5V15"
        stroke="#161514"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.2"
      />
      {/* Stylized Geometric 'M' with Interlocking Knowledge Node */}
      <path
        d="M12.5 34.5V16.2C12.5 14.4327 14.5687 13.4748 15.9255 14.6054L24 21.3342L32.0745 14.6054C33.4313 13.4748 35.5 14.4327 35.5 16.2V34.5"
        stroke="#161514"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Center Puzzle-Piece Connector Node */}
      <circle cx="24" cy="24.5" r="3.4" fill="#161514" />
      <circle cx="24" cy="24.5" r="1.4" fill="#CBF71F" />
      {/* Signature Pixel Spark Accent (Pink) */}
      <rect x="35.5" y="7.5" width="4.5" height="4.5" rx="1.2" fill="#FF6BDD" stroke="#161514" strokeWidth="1.2" />
    </svg>
  );
}

export function MethusLogo({
  href = "/",
  size = "md",
  subtitle,
}: MethusLogoProps) {
  const iconPx = size === "sm" ? 36 : size === "lg" ? 56 : 44;
  const textSize =
    size === "sm" ? "text-lg" : size === "lg" ? "text-2xl" : "text-xl";

  const inner = (
    <span className="inline-flex items-center gap-3 select-none">
      <MethusLogoMark size={iconPx} />
      <span className="flex flex-col leading-tight">
        <span className={`font-extrabold tracking-tight text-[#161514] ${textSize}`}>
          Methus
        </span>
        {subtitle && (
          <span className="text-xs font-medium text-[#55585C]">{subtitle}</span>
        )}
      </span>
    </span>
  );

  if (!href) return inner;
  return (
    <Link href={href} className="inline-flex items-center transition hover:opacity-90">
      {inner}
    </Link>
  );
}
