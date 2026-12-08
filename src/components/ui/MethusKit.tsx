"use client";

import React from "react";

export type MethusButtonVariant = "primary" | "secondary" | "outline" | "ghost";
export type MethusBadgeTone = "lime" | "pink" | "yellow" | "dark" | "outline" | "mint" | "cyan" | "cream";

interface MethusButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MethusButtonVariant;
  size?: "sm" | "md" | "lg";
}

const BUTTON_VARIANTS: Record<MethusButtonVariant, string> = {
  primary:
    "bg-[#161514] text-white hover:bg-[#3A3834] active:text-[#CBF71F] active:ring-2 active:ring-[#CBF71F] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]",
  secondary:
    "bg-[#CBF71F] text-[#161514] hover:bg-[#B7E010] active:ring-2 active:ring-[#161514] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]",
  outline:
    "border-[1.5px] border-[#161514] bg-white text-[#161514] hover:bg-[#F2FFC4] active:bg-[#FF6BDD] disabled:border-[#E9EAE5] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]",
  ghost:
    "bg-transparent text-[#161514] hover:bg-[#EEFBE8] active:bg-[#F2FFC4] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]",
};

const BUTTON_SIZES = {
  sm: "h-9 px-4 text-xs",
  md: "h-11 px-5 text-sm",
  lg: "h-13 px-6 text-sm sm:text-[15px]",
};

export function MethusButton({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: MethusButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-bold transition ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
      {...props}
    />
  );
}

const BADGE_TONES: Record<MethusBadgeTone, string> = {
  lime: "bg-[#CBF71F] text-[#161514]",
  pink: "bg-[#FFD6F5] text-[#161514]",
  yellow: "bg-[#FFF04A] text-[#161514]",
  dark: "bg-[#161514] text-white",
  outline: "border border-[#161514] bg-white text-[#161514]",
  mint: "bg-[#EEFBE8] text-[#161514]",
  cyan: "bg-[#EEF9FE] text-[#161514]",
  cream: "bg-[#FFF6E0] text-[#161514]",
};

export function MethusBadge({
  tone = "lime",
  className = "",
  children,
}: {
  tone?: MethusBadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${BADGE_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
