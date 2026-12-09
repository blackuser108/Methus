import Link from "next/link";

interface MethusLogoProps {
  href?: string;
  size?: "sm" | "md" | "lg";
  subtitle?: string;
}

export function MethusLogo({
  href = "/",
  size = "md",
  subtitle,
}: MethusLogoProps) {
  const boxSize =
    size === "sm"
      ? "h-9 w-9 text-lg rounded-[12px]"
      : size === "lg"
        ? "h-14 w-14 text-[26px] rounded-[16px]"
        : "h-11 w-11 text-[24px] rounded-[16px]";
  const textSize = size === "sm" ? "text-lg" : "text-xl";

  const inner = (
    <span className="inline-flex items-center gap-3 select-none">
      <span
        className={`inline-grid shrink-0 place-items-center bg-[#CBF71F] font-extrabold leading-none text-[#161514] ${boxSize}`}
      >
        m
      </span>
      <span className="flex flex-col leading-tight">
        <span className={`font-bold tracking-tight text-[#161514] ${textSize}`}>
          Methus
        </span>
        {subtitle && (
          <span className="text-xs font-normal text-[#55585C]">{subtitle}</span>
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
