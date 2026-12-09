"use client";

import React from "react";

interface MascotProps {
  className?: string;
  size?: number;
  withEyes?: boolean;
}

function Eyes({
  color = "#161514",
  cx1 = 42,
  cx2 = 58,
  cy = 48,
}: {
  color?: string;
  cx1?: number;
  cx2?: number;
  cy?: number;
}) {
  return (
    <g aria-hidden="true">
      <circle cx={cx1} cy={cy} r="3.75" fill={color} />
      <circle cx={cx2} cy={cy} r="3.75" fill={color} />
    </g>
  );
}

/** Shape Hand Cyan (50:1882) */
export function MascotHandCyan({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M23 46V27a6 6 0 0 1 12 0v14h4V18a6 6 0 0 1 12 0v23h4V22a6 6 0 0 1 12 0v22h4V34a6 6 0 0 1 12 0v25c0 17-12 28-30 28S23 76 23 59V46Z"
        fill="#35C8F4"
      />
      {withEyes && <Eyes color="#161514" cx1={43} cx2={59} cy={62} />}
    </svg>
  );
}

/** Shape Claw Black (50:1882) */
export function MascotClawBlack({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M18 28c0-9 10-14 17-8l15 13 15-13c7-6 17-1 17 8v15c0 24-13 43-32 43S18 67 18 43V28Z"
        fill="#161514"
      />
      {withEyes && <Eyes color="#FFFFFF" cx1={41} cx2={59} cy={55} />}
    </svg>
  );
}

/** Shape Dome Lime (50:1882) */
export function MascotDomeLime({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M16 62c0-24 14-44 34-44s34 20 34 44v14c0 6-5 10-11 10H27c-6 0-11-4-11-10V62Z"
        fill="#CBF71F"
      />
      {withEyes && <Eyes color="#161514" cx1={42} cx2={58} cy={55} />}
    </svg>
  );
}

/** Shape Drop Pink (50:1882) */
export function MascotDropPink({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M50 12c6 0 34 32 34 51 0 15-15 26-34 26S16 78 16 63c0-19 28-51 34-51Z"
        fill="#FF6BDD"
      />
      {withEyes && <Eyes color="#161514" cx1={42} cx2={58} cy={60} />}
    </svg>
  );
}

/** Shape Bean Yellow (50:1882) */
export function MascotBeanYellow(props: MascotProps) {
  return <MascotBean {...props} color="#FFD43B" />;
}

export function MascotBeanBlue(props: MascotProps) {
  return <MascotBean {...props} color="#0864EB" eyeColor="#FFFFFF" />;
}

function MascotBean({ className = "", size = 84, withEyes = true, color, eyeColor }: MascotProps & { color: string; eyeColor?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M46 14c17-3 34 11 36 31 2 22-8 41-29 43-19 2-36-11-36-29 0-15 8-22 12-30 4-8 7-13 17-15Z"
        fill={color}
      />
      {withEyes && <Eyes color={eyeColor} cx1={43} cx2={59} cy={53} />}
    </svg>
  );
}

/** Shape Flower Pink (50:1882) */
export function MascotFlowerPink({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M50 12c10 0 16 8 18 14 7-1 18 4 20 14 2 9-4 17-9 21 3 8-1 19-10 23-8 4-16 0-19-5-3 5-11 9-19 5-9-4-13-15-10-23-5-4-11-12-9-21 2-10 13-15 20-14 2-6 8-14 18-14Z"
        fill="#FF6BDD"
      />
      {withEyes && <Eyes color="#161514" cx1={42} cx2={58} cy={52} />}
    </svg>
  );
}

/** Shape Wave Black (50:1882) */
export function MascotWaveBlack({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M16 56c0-20 15-36 34-36 12 0 19 8 24 8 6 0 10-4 10 8v28c0 12-10 22-22 22H36c-11 0-20-10-20-30Z"
        fill="#161514"
      />
      {withEyes && <Eyes color="#FFFFFF" cx1={41} cx2={57} cy={56} />}
    </svg>
  );
}

/** Shape Cube Cyan (50:1882) */
export function MascotCubeCyan({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M22 24c0-5 5-9 10-9h36c5 0 10 4 10 9v38c0 12-7 23-18 23h-4c-4 0-6-4-6-8s-2-8-6-8-6 4-6 8-2 8-6 8h-4c-11 0-18-11-18-23V24Z"
        fill="#35C8F4"
      />
      {withEyes && <Eyes color="#161514" cx1={42} cx2={58} cy={47} />}
    </svg>
  );
}

/** Puzzle Lock Blue (50:1882 & Login 51:3308 & Exam 51:2079) */
export function PuzzleLockBlue(props: MascotProps) {
  return <PuzzleLock {...props} color="#2457D6" eyeColor="#FFFFFF" />;
}

export function PuzzleLockPink(props: MascotProps) {
  return <PuzzleLock {...props} color="#FF6BDD" />;
}

function PuzzleLock({ className = "", size = 96, withEyes = true, color, eyeColor }: MascotProps & { color: string; eyeColor?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M36 24a10 10 0 1 1 20 0h16a8 8 0 0 1 8 8v14a10 10 0 1 1 0 20v14a8 8 0 0 1-8 8H56a10 10 0 1 1-20 0H20a8 8 0 0 1-8-8V66a10 10 0 1 1 0-20V32a8 8 0 0 1 8-8h16Z"
        fill={color}
      />
      {withEyes && <Eyes color={eyeColor} cx1={40} cx2={56} cy={55} />}
    </svg>
  );
}

/** Puzzle Mix Yellow (50:1882 & Sign Up 51:3473 & Viva 50:885) */
export function PuzzleMixYellow({ className = "", size = 96, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M38 22a11 11 0 1 1 22 0h14a8 8 0 0 1 8 8v15a11 11 0 1 1 0 22v11a8 8 0 0 1-8 8H24a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8h14Z"
        fill="#FFD43B"
      />
      {withEyes && <Eyes color="#161514" cx1={42} cx2={58} cy={54} />}
    </svg>
  );
}

/** Puzzle Corner Lime (50:1882 & Kho đề 50:507) */
export function PuzzleCornerLime({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path
        d="M22 22h50a8 8 0 0 1 8 8v14a11 11 0 1 1 0 22v12a8 8 0 0 1-8 8H58a11 11 0 1 1-22 0H22a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8Z"
        fill="#CBF71F"
      />
      {withEyes && <Eyes color="#161514" cx1={41} cx2={57} cy={52} />}
    </svg>
  );
}

const creamPuzzlePath = "M14 10h18a11 11 0 1 1 22 0h28a8 8 0 0 1 8 8v28a11 11 0 1 0 0 22v22a8 8 0 0 1-8 8H14a8 8 0 0 1-8-8V18a8 8 0 0 1 8-8Z";

export function PuzzleCream({ className = "", size = 84, withEyes = true }: MascotProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 110 110" fill="none" className={className} aria-hidden="true">
      <path d={creamPuzzlePath} fill="#FFF6E0" />
      {withEyes && <Eyes cx1={40} cx2={56} cy={56} />}
    </svg>
  );
}

/** Puzzle 2x2 Cluster (50:8 Student Dashboard Hero Card) */
export function PuzzleCluster2x2({ className = "", size = 210 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 220 220"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* TL Cyan */}
      <g transform="translate(14, 9) rotate(-14 48 52)">
        <path
          d="M14 14h68a8 8 0 0 1 8 8v18a11 11 0 1 1 0 22v28a8 8 0 0 1-8 8H54a11 11 0 1 0-22 0H14a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8Z"
          fill="#35C8F4"
        />
        <Eyes color="#161514" cx1={40} cx2={56} cy={54} />
      </g>
      {/* TR Lime */}
      <g transform="translate(104, 18) rotate(11 48 52)">
        <path
          d="M12 14h72a8 8 0 0 1 8 8v68a8 8 0 0 1-8 8H62a11 11 0 1 1-22 0H12a8 8 0 0 1-8-8V62a11 11 0 1 0 0-22V22a8 8 0 0 1 8-8Z"
          fill="#CBF71F"
        />
        <Eyes color="#161514" cx1={44} cx2={60} cy={54} />
      </g>
      {/* BL Cream */}
      <g transform="translate(12, 108)">
        <path
          d={creamPuzzlePath}
          fill="#FFF6E0"
        />
        <Eyes color="#161514" cx1={40} cx2={56} cy={56} />
      </g>
      {/* BR Pink */}
      <g transform="translate(106, 108)">
        <path
          d="M12 10h28a11 11 0 1 0 22 0h22a8 8 0 0 1 8 8v72a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8V68a11 11 0 1 1 0-22V18a8 8 0 0 1 8-8Z"
          fill="#FF6BDD"
        />
        <Eyes color="#161514" cx1={44} cx2={60} cy={56} />
      </g>
    </svg>
  );
}

/** Doodles from 50:1033 */
export function DoodleSpark({ className = "", size = 34, color = "#161514" }: { className?: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <path
        d="M20 4C21.5 14 26 18.5 36 20C26 21.5 21.5 26 20 36C18.5 26 14 21.5 4 20C14 18.5 18.5 14 20 4Z"
        stroke={color}
        strokeWidth="2.5"
        strokeLinejoin="round"
        fill="#FFF04A"
      />
    </svg>
  );
}

export function DoodleBolt({ className = "", size = 34, color = "#161514" }: { className?: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <path
        d="M23 5L10 22h9l-2 13 13-17h-9l2-13Z"
        stroke={color}
        strokeWidth="2.5"
        strokeLinejoin="round"
        fill="#CBF71F"
      />
    </svg>
  );
}

export function DoodleSpring({ className = "", size = 40, color = "#161514" }: { className?: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 34c4-10 12-10 12-2 0 6-6 6-6 0 0-12 14-16 18-6 3 7-4 10-6 4-3-9 8-18 16-14"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Pixel Accent Dot-Star (used next to UI Kit headings & banners) */
export function PixelStar({ className = "", size = 16, color = "#FF6BDD" }: { className?: string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <rect x="7" y="1" width="2" height="4" fill={color} />
      <rect x="7" y="11" width="2" height="4" fill={color} />
      <rect x="1" y="7" width="4" height="2" fill={color} />
      <rect x="11" y="7" width="4" height="2" fill={color} />
      <rect x="5" y="5" width="6" height="6" fill={color} />
    </svg>
  );
}
