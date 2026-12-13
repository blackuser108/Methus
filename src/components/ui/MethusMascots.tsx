"use client";

import React from "react";

interface MascotProps {
  className?: string;
  size?: number;
  withEyes?: boolean;
}

const FIGMA_ASSET = {
  // Base shapes (50:1882 Component: Shape + Puzzle Library)
  shapeHandCyan: "/assets/figma/5234fbf20b4e93dd.svg",
  shapeClawBlack: "/assets/figma/9ab98def8d6fddf7.svg",
  shapeDomeLime: "/assets/figma/247f34ed934a62c5.svg",
  shapeDropPink: "/assets/figma/e1e2819a11d26eb5.svg",
  shapeBeanYellow: "/assets/figma/826a961e4055689f.svg",
  shapeBeanBlue: "/assets/figma/d31cbdab6a9f5633.svg",
  shapeFlowerPink: "/assets/figma/39073e224b6dd664.svg",
  shapeWaveBlack: "/assets/figma/978b66dd13cb6548.svg",
  shapeCubeCyan: "/assets/figma/bf4e72c3e719a78b.svg",

  // Puzzles (50:1882 + screens)
  puzzleCornerLime: "/assets/figma/2c604976dd605a14.svg",
  puzzleCornerPink: "/assets/figma/e205f4ccc5337340.svg",
  puzzleCornerCream: "/assets/figma/3a03f159bd88c8dd.svg",
  puzzleEdgeYellow: "/assets/figma/f3ad8e1200dc4b91.svg",
  puzzleEdgeCream: "/assets/figma/0242669f5221773c.svg",
  puzzleLockPink: "/assets/figma/670e8777b92f255d.svg",
  puzzleLockBlue: "/assets/figma/c79962a0a0c6950c.svg",
  puzzleLockLime: "/assets/figma/26b8954c8c878fa0.svg",
  puzzleMixLime: "/assets/figma/d5e15f4d1c619e84.svg",
  puzzleMixYellow: "/assets/figma/f8f2e3797792d87c.svg",
  puzzleMixCyan: "/assets/figma/3f2a53686fc27aca.svg",
  puzzleSocketBlack: "/assets/figma/7ddeaa77df21df82.svg",

  // Eyes overlays
  eyesBlack: "/assets/figma/9a7a7cbfcfcf9e3e.svg",
  eyesWhite: "/assets/figma/2560baf06974f8fd.svg",

  // SV Dashboard 2x2 Puzzle Cluster (50:8 exact layers)
  clusterTlCyan: "/assets/figma/0c879a86a3cc544b.svg",
  clusterTrLime: "/assets/figma/61daad96d0acd077.svg",
  clusterTrEyes: "/assets/figma/34caebbeaa296ee8.svg",
  clusterBlCream: "/assets/figma/38fae5ddf9d5a8ed.svg",
  clusterBlEyes: "/assets/figma/6ef3f8af144a3d3b.svg",
  clusterBrPink: "/assets/figma/9c7af82301d15bba.svg",
  clusterBrEyes: "/assets/figma/c80c647ea973a7c3.svg",
  clusterPixelStarLime: "/assets/figma/f331b4dde352f1e7.svg",
  clusterPixelHeartPink: "/assets/figma/d651a3132d59c112.svg",

  // Doodles & pixel accents (51:3308 / 50:1033)
  doodleBolt: "/assets/figma/2da2cfa158427b39.svg",
  doodleSpark: "/assets/figma/8ea7f73782edce77.svg",
  doodleSpring: "/assets/figma/97d772275691d569.svg",
  pixelHeart: "/assets/figma/a320a303d5c31cbb.svg",
  pixelStar: "/assets/figma/104905e762b2d1d7.svg",
} as const;

interface FigmaMascotLayerProps extends MascotProps {
  src: string;
  eyeTone?: "black" | "white" | "none";
  eyeOffsetClass?: string;
}

function FigmaMascot({
  src,
  size = 84,
  withEyes = true,
  eyeTone = "black",
  eyeOffsetClass = "inset-[20%]",
  className = "",
}: FigmaMascotLayerProps) {
  const showEyes = withEyes && eyeTone !== "none";
  const eyeSrc = eyeTone === "white" ? FIGMA_ASSET.eyesWhite : FIGMA_ASSET.eyesBlack;
  const hasExplicitSizeClass = /\b(?:w-|h-|size-)/.test(className);

  return (
    <span
      className={`relative inline-block shrink-0 select-none ${className}`}
      style={hasExplicitSizeClass ? undefined : { width: size, height: size }}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        draggable={false}
        className="block h-full w-full object-contain"
      />
      {showEyes && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={eyeSrc}
          alt=""
          draggable={false}
          className={`pointer-events-none absolute object-contain ${eyeOffsetClass}`}
        />
      )}
    </span>
  );
}

/** Shape Hand Cyan (Figma 50:1882) */
export function MascotHandCyan(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeHandCyan}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[28%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Claw Black (Figma 50:1882) */
export function MascotClawBlack(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeClawBlack}
      eyeTone="white"
      eyeOffsetClass="left-[20%] top-[22%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Dome Lime (Figma 50:1882) */
export function MascotDomeLime(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeDomeLime}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[22%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Drop Pink (Figma 50:1882) */
export function MascotDropPink(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeDropPink}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[24%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Bean Yellow (Figma 50:1882) */
export function MascotBeanYellow(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeBeanYellow}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Bean Blue (Figma 51:3473 Sign Up) */
export function MascotBeanBlue(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeBeanBlue}
      eyeTone="white"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Flower Pink (Figma 50:1882) */
export function MascotFlowerPink(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeFlowerPink}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Wave Black (Figma 50:1882) */
export function MascotWaveBlack(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeWaveBlack}
      eyeTone="white"
      eyeOffsetClass="left-[20%] top-[22%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Shape Cube Cyan (Figma 50:1882) */
export function MascotCubeCyan(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.shapeCubeCyan}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[16%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Lock Blue (Figma 50:1882 & Login 51:3308 & Exam 51:2079) */
export function PuzzleLockBlue({ size = 96, ...props }: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleLockBlue}
      size={size}
      eyeTone="white"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Lock Pink (Figma 50:1882) */
export function PuzzleLockPink({ size = 96, ...props }: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleLockPink}
      size={size}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Lock Lime (Figma 50:8 & GV Dashboard 106:5) */
export function PuzzleLockLime({ size = 96, ...props }: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleLockLime}
      size={size}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[18%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Mix Yellow (Figma 50:1882 & Sign Up 51:3473 & Viva 50:885) */
export function PuzzleMixYellow({ size = 96, ...props }: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleMixYellow}
      size={size}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Mix Lime (Figma 50:507 Kho đề hero) */
export function PuzzleMixLime({ size = 96, ...props }: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleMixLime}
      size={size}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[18%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Corner Lime (Figma 50:1882 & Kho đề 50:507) */
export function PuzzleCornerLime(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleCornerLime}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Corner Pink (Figma 50:507 Kho đề footer banner) */
export function PuzzleCornerPink(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleCornerPink}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/** Puzzle Corner Cream (Figma 50:1882 & Tự luận 51:2742) */
export function PuzzleCream(props: MascotProps) {
  return (
    <FigmaMascot
      src={FIGMA_ASSET.puzzleCornerCream}
      eyeTone="black"
      eyeOffsetClass="left-[20%] top-[20%] h-[60%] w-[60%]"
      {...props}
    />
  );
}

/**
 * Puzzle 2x2 Cluster (Figma 50:8 Student Dashboard Hero Card)
 * Exact multi-layer composition extracted from Figma node 50:236..50:320:
 * - Floating lime pixel sparkle (left) & pink pixel heart (top-right)
 * - Tilted cyan piece (-23deg) & tilted lime piece (+12deg)
 * - Interlocking cream (bottom-left) & pink (bottom-right) pieces
 */
export function PuzzleCluster2x2({
  className = "",
  size = 240,
}: {
  className?: string;
  size?: number;
}) {
  const scale = size / 304;
  return (
    <div
      className={`relative shrink-0 select-none ${className}`}
      style={{ width: size, height: Math.round(292 * scale) }}
      aria-hidden="true"
    >
      <div
        className="relative origin-top-left"
        style={{
          width: 304,
          height: 292,
          transform: `scale(${scale})`,
        }}
      >
        {/* Pixel Lime Star (left gap) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={FIGMA_ASSET.clusterPixelStarLime}
          alt=""
          draggable={false}
          className="absolute left-[2px] top-[130px] h-[24px] w-[24px]"
        />

        {/* Pixel Pink Heart (top-right) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={FIGMA_ASSET.clusterPixelHeartPink}
          alt=""
          draggable={false}
          className="absolute left-[242px] top-[6px] h-[24px] w-[28px]"
        />

        {/* Top-Left Cyan Puzzle with built-in eyes (-18deg, separated) */}
        <div className="absolute left-[20px] top-[12px] h-[104px] w-[104px] -rotate-[18deg]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterTlCyan}
            alt=""
            draggable={false}
            className="block h-full w-full object-contain"
          />
        </div>

        {/* Top-Right Lime Puzzle + Eyes (+12deg, separated from Cyan & Pink) */}
        <div className="absolute left-[168px] top-[26px] h-[104px] w-[90px] rotate-[12deg]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterTrLime}
            alt=""
            draggable={false}
            className="block h-full w-full object-contain"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterTrEyes}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-[4px] top-[8px] h-[78px] w-[78px] object-contain"
          />
        </div>

        {/* Bottom-Left Cream Puzzle + Eyes (separated from Cyan & Pink) */}
        <div className="absolute left-[14px] top-[154px] h-[122px] w-[122px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterBlCream}
            alt=""
            draggable={false}
            className="block h-full w-full object-contain"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterBlEyes}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-[24px] top-[22px] h-[74px] w-[74px] object-contain"
          />
        </div>

        {/* Bottom-Right Pink Puzzle + Eyes (separated from Cream & Lime) */}
        <div className="absolute left-[164px] top-[160px] h-[122px] w-[122px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterBrPink}
            alt=""
            draggable={false}
            className="block h-full w-full object-contain"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={FIGMA_ASSET.clusterBrEyes}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-[24px] top-[22px] h-[74px] w-[74px] object-contain"
          />
        </div>
      </div>
    </div>
  );
}

/** Doodles from Figma 50:1033 / 51:3308 */
export function DoodleSpark({
  className = "",
  size = 38,
}: {
  className?: string;
  size?: number;
  color?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={FIGMA_ASSET.doodleSpark}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function DoodleBolt({
  className = "",
  size = 38,
}: {
  className?: string;
  size?: number;
  color?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={FIGMA_ASSET.doodleBolt}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function DoodleSpring({
  className = "",
  size = 44,
}: {
  className?: string;
  size?: number;
  color?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={FIGMA_ASSET.doodleSpring}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

/** Pixel Accent Dot-Star (Figma 51:3308 / 50:8) */
export function PixelStar({
  className = "",
  size = 24,
}: {
  className?: string;
  size?: number;
  color?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={FIGMA_ASSET.pixelStar}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

/** Pixel Heart (Figma 51:3308 / 50:8) */
export function PixelHeart({
  className = "",
  size = 28,
}: {
  className?: string;
  size?: number;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={FIGMA_ASSET.pixelHeart}
      alt=""
      draggable={false}
      width={size}
      height={Math.round((size * 36) / 42)}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: Math.round((size * 36) / 42) }}
      aria-hidden="true"
    />
  );
}
