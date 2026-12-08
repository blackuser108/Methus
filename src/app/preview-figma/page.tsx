"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  GraduationCap,
  Home,
  Lock,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { MethusLogo } from "@/components/ui/MethusLogo";
import { MethusBadge, MethusButton } from "@/components/ui/MethusKit";
import { UserAvatar } from "@/components/ui/UserAvatar";
import {
  DoodleBolt,
  DoodleSpark,
  DoodleSpring,
  MascotBeanYellow,
  MascotClawBlack,
  MascotCubeCyan,
  MascotDomeLime,
  MascotDropPink,
  MascotFlowerPink,
  MascotHandCyan,
  MascotWaveBlack,
  PixelStar,
  PuzzleCluster2x2,
  PuzzleCornerLime,
  PuzzleLockBlue,
  PuzzleMixYellow,
} from "@/components/ui/MethusMascots";

type FrameKey =
  | "uikit"
  | "shapes"
  | "login"
  | "signup"
  | "dashboard"
  | "khode"
  | "tracnghiem"
  | "vandap"
  | "tuluan"
  | "gvreview";

const FRAMES: Array<{
  key: FrameKey;
  label: string;
  figmaName: string;
  nodeId: string;
  realRoute: string;
}> = [
  {
    key: "uikit",
    label: "1. UI Kit",
    figmaName: "Section: UI Kit",
    nodeId: "50:1033",
    realRoute: "/",
  },
  {
    key: "shapes",
    label: "2. Shapes & Puzzle",
    figmaName: "Component: Shape + Puzzle Library",
    nodeId: "50:1882",
    realRoute: "/",
  },
  {
    key: "login",
    label: "3. Login",
    figmaName: "Screen: Login",
    nodeId: "51:3308",
    realRoute: "/dang-nhap",
  },
  {
    key: "signup",
    label: "4. Sign Up",
    figmaName: "Screen: Sign Up",
    nodeId: "51:3473",
    realRoute: "/dang-nhap?tab=signup",
  },
  {
    key: "dashboard",
    label: "5. [SV] Dashboard",
    figmaName: "[SV]: dashboard",
    nodeId: "50:8",
    realRoute: "/sv",
  },
  {
    key: "khode",
    label: "6. [SV] Kho đề",
    figmaName: "[SV]: kho đề",
    nodeId: "50:507",
    realRoute: "/sv/kip-thi",
  },
  {
    key: "tracnghiem",
    label: "7. [SV] Trắc nghiệm",
    figmaName: "[SV]: trắc nghiệm",
    nodeId: "51:2079",
    realRoute: "/sv/lop/[classId]/bai-tap/[assignmentId]/lam-bai",
  },
  {
    key: "vandap",
    label: "8. Vấn đáp AI",
    figmaName: "Section: vấn đáp AI",
    nodeId: "50:885",
    realRoute: "/sv/lop/[classId]/bai-tap/[assignmentId]/van-dap",
  },
  {
    key: "tuluan",
    label: "9. Tự luận",
    figmaName: "Section: tự luận",
    nodeId: "51:2742",
    realRoute: "/sv/lop/[classId]/bai-tap/[assignmentId]/tu-luan",
  },
  {
    key: "gvreview",
    label: "10. [GV] Chốt điểm",
    figmaName: "[GV]: giáo viên review lại + chốt điểm",
    nodeId: "51:2969",
    realRoute: "/gv/lop/[classId]/bai-tap/[assignmentId]/cham-bai/[submissionId]",
  },
];

export default function PreviewFigmaPage() {
  const [active, setActive] = useState<FrameKey>("dashboard");

  // Interactive demo state for Trắc nghiệm, Vấn đáp AI, Kho đề, GV Chốt điểm
  const [selectedSubject, setSelectedSubject] = useState<"gt1" | "dstt">("gt1");
  const [selectedTopic, setSelectedTopic] = useState("Tích phân & Chuỗi");
  const [mcqPicked, setMcqPicked] = useState<Record<number, string>>({
    1: "B",
    2: "A",
  });
  const [tfPicked, setTfPicked] = useState<Record<string, boolean>>({
    a: true,
    b: false,
    c: true,
  });
  const [vivaDraft, setVivaDraft] = useState(
    "Đặt u = ln(x) => du = dx/x, dv = x dx => v = x²/2..."
  );
  const [vivaScore, setVivaScore] = useState(1.75);
  const [essay1Score, setEssay1Score] = useState(1.25);
  const [essay2Score, setEssay2Score] = useState(1.25);

  const currentMeta = FRAMES.find((f) => f.key === active) ?? FRAMES[0];
  const totalGvScore = Number((4.7 + vivaScore + essay1Score + essay2Score).toFixed(2));

  return (
    <div className="min-h-screen bg-[#F8F9F4] text-[#161514]">
      {/* Top Preview Controls */}
      <header className="sticky top-0 z-50 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1320px] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link href="/">
                <MethusLogo size="sm" subtitle="Figma Preview · 10 Screens" />
              </Link>
              <span className="hidden rounded-full bg-[#FFF6E0] px-3 py-1 text-[11px] font-bold text-[#92400E] md:inline-flex">
                Dữ liệu mẫu trực quan — Các route thật vẫn giữ nguyên xác thực Supabase
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/dang-nhap"
                className="rounded-full border border-[#E9EAE5] bg-white px-3.5 py-1.5 text-xs font-bold text-[#161514] hover:border-[#161514]"
              >
                Mở /dang-nhap thật
              </Link>
              <Link
                href="/"
                className="rounded-full bg-[#161514] px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-[#3A3834]"
              >
                Trang chủ
              </Link>
            </div>
          </div>

          {/* 10-Frame Switcher Pills */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {FRAMES.map((frame) => {
              const isSelected = active === frame.key;
              return (
                <button
                  key={frame.key}
                  type="button"
                  onClick={() => setActive(frame.key)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                    isSelected
                      ? "bg-[#CBF71F] text-[#161514] ring-1 ring-[#161514]/15"
                      : "bg-[#F8F9F4] text-[#55585C] hover:bg-[#E9EAE5]/70 hover:text-[#161514]"
                  }`}
                >
                  {frame.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Frame Info Bar */}
      <div className="mx-auto max-w-[1320px] px-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[#E9EAE5] bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#161514] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#CBF71F]">
              node {currentMeta.nodeId}
            </span>
            <strong className="text-[#161514]">{currentMeta.figmaName}</strong>
            <span className="text-[#55585C]">→</span>
            <code className="rounded bg-[#F8F9F4] px-2 py-0.5 font-mono text-[11px] text-[#4D6300]">
              {currentMeta.realRoute}
            </code>
          </div>
          <span className="text-[11px] font-semibold text-[#55585C]">
            Sample Showcase Mode
          </span>
        </div>
      </div>

      {/* Main Frame Canvas */}
      <main className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6">
        {/* 1. SECTION: UI KIT (50:1033) */}
        {active === "uikit" && (
          <div className="space-y-6 rounded-[28px] bg-[#161514] p-6 text-white sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold tracking-wider text-[#CBF71F] uppercase">
                  Design System · Methus
                </p>
                <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                  Methus UI Kit
                </h1>
              </div>
              <div className="flex items-center gap-2">
                <PixelStar className="h-6 w-6" color="#FF6BDD" />
                <PixelStar className="h-6 w-6" color="#CBF71F" />
                <DoodleBolt className="h-6 w-6" color="#35C8F4" />
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* Color Tokens */}
              <div className="rounded-[24px] bg-white p-6 text-[#161514]">
                <h2 className="text-sm font-extrabold tracking-wider text-[#55585C] uppercase">
                  Color Palette
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { name: "Ink", hex: "#161514", dark: true },
                    { name: "Lime", hex: "#CBF71F", dark: false },
                    { name: "Pale Lime", hex: "#F2FFC4", dark: false },
                    { name: "Canvas", hex: "#F8F9F4", dark: false },
                    { name: "Yellow", hex: "#FFD43B", dark: false },
                    { name: "Cyan", hex: "#35C8F4", dark: false },
                    { name: "Sky", hex: "#EEF9FE", dark: false },
                    { name: "Magenta", hex: "#FF6BDD", dark: false },
                  ].map((c) => (
                    <div
                      key={c.name}
                      className="rounded-[16px] border border-[#E9EAE5] p-2.5"
                    >
                      <div
                        className="h-12 w-full rounded-[12px] border border-black/5"
                        style={{ backgroundColor: c.hex }}
                      />
                      <p className="mt-2 text-xs font-extrabold">{c.name}</p>
                      <p className="font-mono text-[11px] text-[#55585C]">
                        {c.hex}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Typography */}
              <div className="rounded-[24px] bg-white p-6 text-[#161514]">
                <h2 className="text-sm font-extrabold tracking-wider text-[#55585C] uppercase">
                  Typography · Plus Jakarta Sans
                </h2>
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="text-[11px] font-bold text-[#55585C]">
                      Display / H1 · ExtraBold 800
                    </p>
                    <p className="text-3xl font-extrabold tracking-tight">
                      Tiến thêm một bước
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-[#55585C]">
                      H2 · Section Heading · 24/800
                    </p>
                    <p className="text-xl font-extrabold">
                      Hôm nay mình luyện gì?
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-[#55585C]">
                      Body · Regular 15px · Muted #55585C
                    </p>
                    <p className="text-sm leading-relaxed text-[#55585C]">
                      Hệ thống đánh giá năng lực học tập tích hợp AI Vấn đáp và OCR bài tự luận viết tay.
                    </p>
                  </div>
                </div>
              </div>

              {/* Buttons & Badges */}
              <div className="rounded-[24px] bg-white p-6 text-[#161514]">
                <h2 className="text-sm font-extrabold tracking-wider text-[#55585C] uppercase">
                  Buttons &amp; Badges
                </h2>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <MethusButton variant="primary">Primary Pill</MethusButton>
                  <MethusButton variant="secondary">Lime Action</MethusButton>
                  <MethusButton variant="outline">Outline</MethusButton>
                  <MethusButton variant="ghost">Ghost</MethusButton>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <MethusBadge tone="lime">Khá tốt</MethusBadge>
                  <MethusBadge tone="pink">Cần cải thiện</MethusBadge>
                  <MethusBadge tone="yellow">Đang làm dở</MethusBadge>
                  <MethusBadge tone="cyan">Vấn đáp AI</MethusBadge>
                  <MethusBadge tone="dark">PRO · SV</MethusBadge>
                </div>
              </div>

              {/* Inputs & Radii */}
              <div className="rounded-[24px] bg-white p-6 text-[#161514]">
                <h2 className="text-sm font-extrabold tracking-wider text-[#55585C] uppercase">
                  Inputs &amp; Surface Radii
                </h2>
                <div className="mt-4 space-y-3">
                  <input
                    readOnly
                    value="thao.nt234567@sis.hust.edu.vn"
                    className="h-11 w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-medium text-[#161514]"
                  />
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-[24px] bg-[#F2FFC4] px-4 py-2">
                      Card 24px
                    </span>
                    <span className="rounded-[16px] bg-[#EEF9FE] px-4 py-2">
                      Input/Nav 16px
                    </span>
                    <span className="rounded-full bg-[#FFD6F5] px-4 py-2">
                      Pill 9999px
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. COMPONENT: SHAPE + PUZZLE LIBRARY (50:1882) */}
        {active === "shapes" && (
          <div className="rounded-[28px] border border-[#E9EAE5] bg-white p-6 sm:p-8">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514]">
              Shape + Puzzle Library
            </h1>
            <p className="mt-1 text-sm text-[#55585C]">
              Toàn bộ 8 nhân vật hình khối, mảnh ghép puzzle và họa tiết doodle dùng xuyên suốt Methus.
            </p>

            <h2 className="mt-6 text-xs font-extrabold tracking-wider text-[#55585C] uppercase">
              8 Mascot Shapes
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                { name: "Hand Cyan", comp: <MascotHandCyan className="h-16 w-16" /> },
                { name: "Claw Black", comp: <MascotClawBlack className="h-16 w-16" /> },
                { name: "Dome Lime", comp: <MascotDomeLime className="h-16 w-16" /> },
                { name: "Drop Pink", comp: <MascotDropPink className="h-16 w-16" /> },
                { name: "Bean Yellow", comp: <MascotBeanYellow className="h-16 w-16" /> },
                { name: "Flower Pink", comp: <MascotFlowerPink className="h-16 w-16" /> },
                { name: "Wave Black", comp: <MascotWaveBlack className="h-16 w-16" /> },
                { name: "Cube Cyan", comp: <MascotCubeCyan className="h-16 w-16" /> },
              ].map((m) => (
                <div
                  key={m.name}
                  className="flex flex-col items-center justify-center gap-3 rounded-[22px] border border-[#E9EAE5] bg-[#F8F9F4] p-5"
                >
                  {m.comp}
                  <span className="text-xs font-extrabold text-[#161514]">
                    {m.name}
                  </span>
                </div>
              ))}
            </div>

            <h2 className="mt-7 text-xs font-extrabold tracking-wider text-[#55585C] uppercase">
              Puzzle Pieces &amp; Doodles
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
              {[
                { name: "Puzzle Lock Blue", comp: <PuzzleLockBlue className="h-14 w-14" /> },
                { name: "Puzzle Mix Yellow", comp: <PuzzleMixYellow className="h-14 w-14" /> },
                { name: "Puzzle Corner Lime", comp: <PuzzleCornerLime className="h-14 w-14" /> },
                { name: "Cluster 2x2", comp: <PuzzleCluster2x2 className="h-16 w-16" /> },
                { name: "Doodle Spark", comp: <DoodleSpark className="h-10 w-10" /> },
                { name: "Doodle Spring", comp: <DoodleSpring className="h-10 w-10" /> },
              ].map((p) => (
                <div
                  key={p.name}
                  className="flex flex-col items-center justify-center gap-2.5 rounded-[20px] border border-[#E9EAE5] bg-[#F8F9F4] p-4"
                >
                  {p.comp}
                  <span className="text-[11px] font-bold text-[#161514]">
                    {p.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3 & 4. LOGIN (51:3308) & SIGN UP (51:3473) */}
        {(active === "login" || active === "signup") && (
          <div
            className={`relative overflow-hidden rounded-[28px] border border-[#E9EAE5] px-6 py-10 sm:py-14 ${
              active === "login" ? "bg-[#F2FFC4]" : "bg-[#EEF9FE]"
            }`}
          >
            <div className="mx-auto grid max-w-[1040px] items-center gap-8 lg:grid-cols-[1fr_460px_1fr]">
              <div className="hidden flex-col items-center gap-12 lg:flex">
                {active === "login" ? (
                  <>
                    <PuzzleLockBlue className="h-20 w-20" />
                    <DoodleSpark className="h-8 w-8" />
                    <MascotDomeLime className="h-20 w-20" />
                  </>
                ) : (
                  <>
                    <MascotClawBlack className="h-20 w-20" />
                    <DoodleSpring className="h-9 w-9" />
                    <PuzzleMixYellow className="h-20 w-20" />
                  </>
                )}
              </div>

              <div className="rounded-[28px] border border-white/80 bg-white p-7 shadow-[0_24px_60px_rgba(22,21,20,0.08)]">
                <div className="flex flex-col items-center text-center">
                  <MethusLogo href="" size="md" />
                  <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#161514]">
                    {active === "login" ? "Đăng nhập" : "Tạo tài khoản"}
                  </h2>
                  <p className="mt-1 text-xs text-[#55585C]">
                    {active === "login"
                      ? "Chào mừng bạn quay lại không gian học tập Methus"
                      : "Bắt đầu hành trình luyện thi và vấn đáp AI cùng Methus"}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-2 rounded-full bg-[#F8F9F4] p-1">
                  <button
                    type="button"
                    onClick={() => setActive("login")}
                    className={`rounded-full py-2 text-xs font-extrabold transition ${
                      active === "login"
                        ? "bg-[#CBF71F] text-[#161514]"
                        : "text-[#55585C]"
                    }`}
                  >
                    Đăng nhập
                  </button>
                  <button
                    type="button"
                    onClick={() => setActive("signup")}
                    className={`rounded-full py-2 text-xs font-extrabold transition ${
                      active === "signup"
                        ? "bg-[#CBF71F] text-[#161514]"
                        : "text-[#55585C]"
                    }`}
                  >
                    Đăng ký
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {active === "signup" && (
                    <input
                      readOnly
                      value="Nguyễn Thị Thảo"
                      className="h-11 w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-medium"
                    />
                  )}
                  <input
                    readOnly
                    value="thao.nt234567@sis.hust.edu.vn"
                    className="h-11 w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-medium"
                  />
                  <input
                    readOnly
                    type="password"
                    value="••••••••••"
                    className="h-11 w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-medium"
                  />
                  <Link
                    href={active === "login" ? "/dang-nhap" : "/dang-nhap?tab=signup"}
                    className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-sm font-extrabold text-white transition hover:bg-[#3A3834]"
                  >
                    {active === "login" ? "Đi tới trang Đăng nhập thật" : "Đi tới trang Đăng ký thật"}
                    <ArrowRight className="h-4 w-4 text-[#CBF71F]" />
                  </Link>
                </div>
              </div>

              <div className="hidden flex-col items-center gap-12 lg:flex">
                {active === "login" ? (
                  <>
                    <MascotDropPink className="h-20 w-20" />
                    <DoodleBolt className="h-8 w-8" />
                    <MascotBeanYellow className="h-20 w-20" />
                  </>
                ) : (
                  <>
                    <MascotFlowerPink className="h-20 w-20" />
                    <PixelStar className="h-8 w-8" color="#35C8F4" />
                    <MascotCubeCyan className="h-20 w-20" />
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 5. [SV]: DASHBOARD (50:8) */}
        {active === "dashboard" && (
          <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
            {/* Mini Sidebar Preview */}
            <aside className="hidden flex-col justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-4 lg:flex">
              <div>
                <MethusLogo size="sm" subtitle="Sinh viên" />
                <nav className="mt-6 space-y-1.5 text-sm font-bold">
                  {[
                    { icon: Home, label: "Tổng quan", active: true },
                    { icon: BookOpen, label: "Kho đề & Luyện tập", active: false },
                    { icon: GraduationCap, label: "Lớp học", active: false },
                    { icon: AlertCircle, label: "Câu sai", active: false },
                    { icon: Settings, label: "Cài đặt", active: false },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className={`flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5 ${
                        item.active
                          ? "bg-[#CBF71F] font-extrabold text-[#161514]"
                          : "text-[#55585C]"
                      }`}
                    >
                      <item.icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </div>
                  ))}
                </nav>
              </div>
              <div className="flex items-center gap-2.5 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] p-2">
                <UserAvatar name="Nguyễn Thị Thảo" size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold">Nguyễn Thị Thảo</p>
                  <p className="text-[10px] text-[#55585C]">MSSV 20234567</p>
                </div>
              </div>
            </aside>

            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                  Chào Thảo, tiến thêm một bước nhé!
                </h1>
                <p className="mt-1 text-sm text-[#55585C]">
                  Học kỳ 2025.1 · Lộ trình chẩn đoán &amp; luyện tập cá nhân hóa
                </p>
              </div>

              <div className="grid gap-5 lg:grid-cols-12">
                {/* 8-col Dark Hero */}
                <div className="methus-dark-hero flex flex-col justify-between gap-6 p-6 sm:flex-row sm:items-center lg:col-span-8">
                  <div>
                    <span className="inline-flex rounded-full bg-[#CBF71F]/20 px-3 py-1 text-xs font-bold text-[#CBF71F]">
                      Độ thành thạo tổng quan
                    </span>
                    <p className="mt-3 text-5xl font-extrabold tracking-tight text-[#CBF71F] sm:text-6xl">
                      62%
                    </p>
                    <p className="mt-2 max-w-sm text-sm text-white/80">
                      Bạn đã hoàn thành 14/22 bài luyện tập &amp; vấn đáp AI trong học kỳ này.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActive("khode")}
                      className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#CBF71F] px-5 py-2.5 text-xs font-extrabold text-[#161514] hover:bg-[#B7E010]"
                    >
                      Luyện tiếp ngay
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <PuzzleCluster2x2 className="h-32 w-32 shrink-0 self-end sm:self-center" />
                </div>

                {/* 4-col Profile Card */}
                <div className="flex flex-col justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-5 lg:col-span-4">
                  <div className="flex items-center gap-3">
                    <UserAvatar name="Nguyễn Thị Thảo" size="md" />
                    <div>
                      <p className="text-base font-extrabold">Nguyễn Thị Thảo</p>
                      <p className="text-xs text-[#55585C]">Sinh viên · ĐHBK Hà Nội</p>
                    </div>
                  </div>
                  <div className="mt-4 rounded-[18px] bg-[#F2FFC4] p-4">
                    <p className="text-[11px] font-bold text-[#4D6300] uppercase">
                      Mã số sinh viên
                    </p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-[#161514]">
                      20234567
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-5 lg:grid-cols-12">
                {/* 5-col Subject Progress */}
                <div className="space-y-3 lg:col-span-5">
                  {[
                    { name: "Giải tích 1", pct: 68, badge: "Khá tốt", lime: true },
                    { name: "Đại số tuyến tính", pct: 45, badge: "Cần cải thiện", lime: false },
                  ].map((s) => (
                    <div
                      key={s.name}
                      className="rounded-[24px] border border-[#E9EAE5] bg-white p-5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-extrabold">{s.name}</h3>
                        <span
                          className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                            s.lime
                              ? "bg-[#CBF71F] text-[#161514]"
                              : "bg-[#FFD6F5] text-[#9D174D]"
                          }`}
                        >
                          {s.badge}
                        </span>
                      </div>
                      <p className="mt-2 text-2xl font-extrabold">{s.pct}%</p>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#F8F9F4]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${s.pct}%`,
                            backgroundColor: s.lime ? "#CBF71F" : "#FF6BDD",
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* 7-col Class Assignments */}
                <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 lg:col-span-7">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-extrabold">Bài tập &amp; Kíp thi sắp tới</h3>
                    <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-xs font-bold text-[#55585C]">
                      3 bài
                    </span>
                  </div>
                  <div className="mt-4 space-y-3">
                    {[
                      {
                        title: "Kiểm tra Giữa kỳ — Giải tích 1",
                        sub: "10 TN + 2 Đ/S + Vấn đáp AI + 2 Tự luận",
                        cta: "Vào thi",
                        target: "tracnghiem" as FrameKey,
                      },
                      {
                        title: "Vấn đáp bổ sung — Tích phân suy rộng",
                        sub: "Bước 2/3 · Đang mở đến 23:59",
                        cta: "Tiếp tục",
                        target: "vandap" as FrameKey,
                      },
                      {
                        title: "Bài tập Tự luận viết tay — Tuần 6",
                        sub: "Chụp ảnh bài làm & xác nhận OCR",
                        cta: "Nộp bài",
                        target: "tuluan" as FrameKey,
                      },
                    ].map((a) => (
                      <div
                        key={a.title}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-[#F8F9F4] p-4"
                      >
                        <div>
                          <p className="text-sm font-extrabold">{a.title}</p>
                          <p className="text-xs text-[#55585C]">{a.sub}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActive(a.target)}
                          className="rounded-full bg-[#161514] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#3A3834]"
                        >
                          {a.cta}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Yellow CTA Banner */}
              <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-xl font-extrabold text-[#161514]">
                    Ôn lại 4 câu sai gần nhất để tăng +15% điểm!
                  </h3>
                  <p className="mt-1 text-sm font-medium text-[#161514]/80">
                    Mỗi ngày 15 phút cùng AI trợ giảng giúp bạn nắm chắc bản chất công thức.
                  </p>
                </div>
                <div className="flex items-center gap-3 self-end sm:self-center">
                  <MascotDomeLime className="h-14 w-14" />
                  <MascotClawBlack className="h-14 w-14" />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 6. [SV]: KHO ĐỀ (50:507) */}
        {active === "khode" && (
          <div className="space-y-6">
            <div>
              <span className="rounded-full bg-[#F2FFC4] px-3 py-1 text-xs font-extrabold text-[#4D6300]">
                Kho đề &amp; Chẩn đoán kiến thức
              </span>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
                Hôm nay mình luyện gì?
              </h1>
            </div>

            {/* Step 1: Subject Cards */}
            <div className="grid gap-4 md:grid-cols-2">
              <button
                type="button"
                onClick={() => setSelectedSubject("gt1")}
                className={`flex items-center justify-between rounded-[24px] p-6 text-left transition ${
                  selectedSubject === "gt1"
                    ? "bg-[#161514] text-white"
                    : "border border-[#E9EAE5] bg-white text-[#161514]"
                }`}
              >
                <div>
                  <span className="rounded-full bg-[#CBF71F] px-3 py-0.5 text-[11px] font-extrabold text-[#161514]">
                    BƯỚC 1 · CHỌN MÔN
                  </span>
                  <h2 className="mt-2.5 text-xl font-extrabold">Giải tích 1</h2>
                  <p
                    className={`mt-1 text-xs ${
                      selectedSubject === "gt1" ? "text-white/75" : "text-[#55585C]"
                    }`}
                  >
                    12 đề chẩn đoán · Giới hạn, Đạo hàm, Tích phân, Chuỗi số
                  </p>
                </div>
                <PuzzleCornerLime className="h-16 w-16 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubject("dstt")}
                className={`flex items-center justify-between rounded-[24px] p-6 text-left transition ${
                  selectedSubject === "dstt"
                    ? "bg-[#161514] text-white"
                    : "border border-[#E9EAE5] bg-white text-[#161514]"
                }`}
              >
                <div>
                  <span className="rounded-full bg-[#EEF9FE] px-3 py-0.5 text-[11px] font-extrabold text-[#2457D6]">
                    BƯỚC 1 · CHỌN MÔN
                  </span>
                  <h2 className="mt-2.5 text-xl font-extrabold">Đại số tuyến tính</h2>
                  <p
                    className={`mt-1 text-xs ${
                      selectedSubject === "dstt" ? "text-white/75" : "text-[#55585C]"
                    }`}
                  >
                    9 đề chẩn đoán · Ma trận, Định thức, Không gian Vector
                  </p>
                </div>
                <PuzzleLockBlue className="h-16 w-16 shrink-0" />
              </button>
            </div>

            {/* Step 2: Topic Pills */}
            <div className="flex flex-wrap gap-2">
              {[
                "Tất cả chủ đề",
                "Tích phân & Chuỗi",
                "Giới hạn & Liên tục",
                "Đạo hàm & Vi phân",
                "Đề thi Giữa kỳ",
              ].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedTopic(t)}
                  className={`rounded-full px-4 py-2 text-xs font-extrabold transition ${
                    selectedTopic === t
                      ? "bg-[#161514] text-[#CBF71F]"
                      : "border border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Step 3: Pastel Exam Cards */}
            <div className="grid gap-4 md:grid-cols-3">
              {[
                {
                  title: "Đề chẩn đoán #01 — Tích phân bất định",
                  meta: "10 câu · 20 phút · Kèm AI giải thích",
                  bg: "bg-[#F2FFC4]",
                  tag: "Phổ biến nhất",
                },
                {
                  title: "Đề luyện tập #02 — Tích phân suy rộng",
                  meta: "12 câu · 25 phút · 3 mức độ",
                  bg: "bg-[#EEFBE8]",
                  tag: "Nên làm ngay",
                },
                {
                  title: "Đề mô phỏng Giữa kỳ — Giải tích 1",
                  meta: "15 câu + Vấn đáp AI · 45 phút",
                  bg: "bg-[#FFF6E0]",
                  tag: "Thi thử chuẩn",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className={`flex flex-col justify-between rounded-[24px] p-5 ${card.bg}`}
                >
                  <div>
                    <span className="inline-flex rounded-full bg-white px-3 py-1 text-[11px] font-extrabold text-[#161514]">
                      {card.tag}
                    </span>
                    <h3 className="mt-3 text-base font-extrabold text-[#161514]">
                      {card.title}
                    </h3>
                    <p className="mt-1.5 text-xs font-medium text-[#55585C]">
                      {card.meta}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActive("tracnghiem")}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#161514] py-2.5 text-xs font-extrabold text-white hover:bg-[#3A3834]"
                  >
                    Bắt đầu luyện ngay
                    <ArrowRight className="h-3.5 w-3.5 text-[#CBF71F]" />
                  </button>
                </div>
              ))}
            </div>

            {/* Bottom Reassurance Banner */}
            <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#EEFBE8] p-6 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-lg font-extrabold text-[#161514]">
                  Chưa chắc phần nào? Cứ làm thử — không tính điểm chuyên cần!
                </h3>
                <p className="mt-1 text-xs font-medium text-[#55585C]">
                  Methus tự động gom các câu làm sai vào sổ ôn tập để bạn củng cố đúng chỗ hổng.
                </p>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center">
                <MascotDropPink className="h-14 w-14" />
                <MascotCubeCyan className="h-14 w-14" />
              </div>
            </div>
          </div>
        )}

        {/* 7. [SV]: TRẮC NGHIỆM (51:2079) */}
        {active === "tracnghiem" && (
          <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
            <div className="space-y-5">
              {/* Yellow Hero Banner */}
              <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center">
                <div>
                  <span className="inline-flex rounded-full bg-[#161514] px-3 py-1 text-[11px] font-extrabold text-[#CBF71F]">
                    BƯỚC 1/3 · TRẮC NGHIỆM &amp; ĐÚNG/SAI
                  </span>
                  <h2 className="mt-2.5 text-2xl font-extrabold text-[#161514]">
                    Kiểm tra Giữa kỳ — Giải tích 1
                  </h2>
                  <p className="mt-1 text-xs font-semibold text-[#161514]/80">
                    Thi Tập trung (0/3 vi phạm) · Chọn đáp án tối ưu cho mỗi câu hỏi
                  </p>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center">
                  <MascotClawBlack className="h-16 w-16" />
                  <PuzzleLockBlue className="h-16 w-16" />
                </div>
              </div>

              {/* Section I Header */}
              <div className="flex items-center justify-between rounded-[20px] bg-[#F2FFC4] px-5 py-3.5">
                <h3 className="text-sm font-extrabold">
                  Phần I · Trắc nghiệm khách quan (Câu 1 – Câu 2)
                </h3>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-extrabold">
                  Đã làm {Object.keys(mcqPicked).length}/2 câu
                </span>
              </div>

              {[
                {
                  num: 1,
                  q: "Tính giới hạn L = lim (x → 0) [sin(3x) / x]:",
                  opts: [
                    { label: "A", text: "L = 1" },
                    { label: "B", text: "L = 3" },
                    { label: "C", text: "L = 1/3" },
                    { label: "D", text: "L = 0" },
                  ],
                },
                {
                  num: 2,
                  q: "Nguyên hàm của hàm số f(x) = x · e^(x²) là:",
                  opts: [
                    { label: "A", text: "(1/2) e^(x²) + C" },
                    { label: "B", text: "e^(x²) + C" },
                    { label: "C", text: "2 e^(x²) + C" },
                    { label: "D", text: "x · e^(x²) + C" },
                  ],
                },
              ].map((item) => (
                <article
                  key={item.num}
                  className="rounded-[24px] border border-[#E9EAE5] bg-white p-6"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold">
                      CÂU {item.num}
                    </span>
                    <span className="rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold">
                      Đã chọn {mcqPicked[item.num] ?? "—"}
                    </span>
                  </div>
                  <p className="mt-3 text-base font-semibold">{item.q}</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {item.opts.map((opt) => {
                      const isSel = mcqPicked[item.num] === opt.label;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            setMcqPicked((p) => ({ ...p, [item.num]: opt.label }))
                          }
                          className={`flex items-center gap-3 rounded-[16px] border px-4 py-3 text-left text-sm transition ${
                            isSel
                              ? "border-[#161514] bg-[#161514] font-bold text-white"
                              : "border-[#E9EAE5] bg-[#F8F9F4] text-[#161514] hover:border-[#161514]"
                          }`}
                        >
                          <span
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold ${
                              isSel
                                ? "bg-[#CBF71F] text-[#161514]"
                                : "border border-[#E9EAE5] bg-white text-[#161514]"
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span>{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              ))}

              {/* Section II: True/False */}
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[#EEFBE8] px-3 py-1 text-xs font-extrabold text-[#2F6A19]">
                    Phần II · Đúng / Sai · Câu 3
                  </span>
                  <span className="rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold">
                    Đã chọn {Object.keys(tfPicked).length}/3 ý
                  </span>
                </div>
                <p className="mt-3 text-base font-semibold">
                  Xét tính hội tụ của các tích phân suy rộng sau:
                </p>
                <div className="mt-4 space-y-2.5">
                  {[
                    { key: "a", text: "∫ từ 1 đến +∞ của (1 / x²) dx hội tụ." },
                    { key: "b", text: "∫ từ 1 đến +∞ của (1 / x) dx hội tụ." },
                    { key: "c", text: "∫ từ 0 đến 1 của (1 / √x) dx hội tụ." },
                  ].map((st) => (
                    <div
                      key={st.key}
                      className="flex flex-col justify-between gap-2 rounded-[16px] bg-[#F8F9F4] px-4 py-3 sm:flex-row sm:items-center"
                    >
                      <span className="text-sm font-medium">
                        <strong>{st.key}.</strong> {st.text}
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setTfPicked((p) => ({ ...p, [st.key]: true }))
                          }
                          className={`rounded-full border px-4 py-1 text-xs font-extrabold ${
                            tfPicked[st.key] === true
                              ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                              : "border-[#E9EAE5] bg-white text-[#55585C]"
                          }`}
                        >
                          Đúng
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTfPicked((p) => ({ ...p, [st.key]: false }))
                          }
                          className={`rounded-full border px-4 py-1 text-xs font-extrabold ${
                            tfPicked[st.key] === false
                              ? "border-[#161514] bg-[#FF6BDD] text-[#161514]"
                              : "border-[#E9EAE5] bg-white text-[#55585C]"
                          }`}
                        >
                          Sai
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Sticky Nav */}
            <aside>
              <div className="sticky top-28 rounded-[24px] border border-[#E9EAE5] bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold">Tổng quan (12 câu)</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#161514] px-3 py-1 font-mono text-xs font-extrabold text-white">
                    <Clock className="h-3.5 w-3.5 text-[#CBF71F]" /> 34:18
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-5 gap-1.5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <span
                      key={i}
                      className={`flex h-9 items-center justify-center rounded-[12px] text-xs font-extrabold ${
                        i === 0
                          ? "bg-[#161514] text-[#CBF71F]"
                          : i < 7
                            ? "bg-[#CBF71F] text-[#161514]"
                            : i === 7
                              ? "bg-[#FFD43B] text-[#161514]"
                              : "border border-[#E9EAE5] bg-[#F8F9F4] text-[#55585C]"
                      }`}
                    >
                      {i + 1}
                    </span>
                  ))}
                </div>
                <div className="mt-3 rounded-[16px] bg-[#F8F9F4] p-3 text-xs text-[#55585C]">
                  <div className="flex items-center gap-1.5 font-bold text-[#161514]">
                    <Lock className="h-3.5 w-3.5" /> Phần III · Tự luận (2 câu)
                  </div>
                  <p className="mt-1 text-[11px]">
                    Mở khóa ngay sau khi hoàn thành Vấn đáp AI.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActive("vandap")}
                  className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-xs font-extrabold text-white hover:bg-[#3A3834]"
                >
                  Chuyển sang Vấn đáp AI <ArrowRight className="h-4 w-4 text-[#CBF71F]" />
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* 8. SECTION: VẤN ĐÁP AI (50:885) */}
        {active === "vandap" && (
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="space-y-5">
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="rounded-full bg-[#EEF9FE] px-3 py-1 text-xs font-extrabold text-[#2457D6]">
                      Bước 2/3 · Vấn đáp AI xác minh hiểu bài
                    </span>
                    <h2 className="mt-2 text-xl font-extrabold">
                      Hội thoại kiểm tra tư duy — Tích phân từng phần
                    </h2>
                  </div>
                  <span className="rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-extrabold">
                    Câu 2 / 4
                  </span>
                </div>

                {/* Chat Thread */}
                <div className="mt-5 space-y-3.5">
                  <div className="rounded-[20px] bg-[#F8F9F4] p-4 text-sm leading-relaxed">
                    <p className="text-xs font-extrabold text-[#4D6300]">
                      Trợ giảng AI Methus
                    </p>
                    <p className="mt-1">
                      Bạn vừa chọn đáp án đúng cho bài tích phân{" "}
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">
                        ∫ x · ln(x) dx
                      </code>
                      . Hãy giải thích nhanh vì sao bạn ưu tiên đặt{" "}
                      <strong>u = ln(x)</strong> thay vì đặt <strong>u = x</strong>?
                    </p>
                  </div>

                  <div className="ml-auto max-w-[85%] rounded-[20px] bg-[#161514] p-4 text-sm text-white">
                    <p className="text-[11px] font-bold text-[#CBF71F]">Bạn</p>
                    <p className="mt-1">
                      Vì đạo hàm của ln(x) là 1/x làm mất logarit và kết hợp với x²/2 rút gọn thành tích phân đa thức đơn giản!
                    </p>
                  </div>

                  <div className="rounded-[20px] bg-[#F2FFC4] p-4 text-sm">
                    <p className="text-xs font-extrabold text-[#161514]">
                      AI xác nhận: Hiểu đúng bản chất ✓
                    </p>
                    <p className="mt-1 text-xs text-[#161514]/80">
                      Bây giờ hãy thử viết nhanh bước kế tiếp của công thức tích phân từng phần nhé:
                    </p>
                  </div>
                </div>

                {/* Quick Math Symbols */}
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {["∫", "lim", "→", "+∞", "ln|x|", "du", "dx"].map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setVivaDraft((prev) => `${prev} ${sym}`)}
                      className="rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-3 py-1 font-mono text-xs font-extrabold hover:border-[#161514] hover:bg-[#F2FFC4]"
                    >
                      {sym}
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex gap-2">
                  <input
                    value={vivaDraft}
                    onChange={(e) => setVivaDraft(e.target.value)}
                    className="h-11 flex-1 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm outline-none focus:border-[#161514] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setActive("tuluan")}
                    className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#161514] px-5 text-xs font-extrabold text-white hover:bg-[#3A3834]"
                  >
                    Gửi <Send className="h-3.5 w-3.5 text-[#CBF71F]" />
                  </button>
                </div>
              </div>

              {/* Bottom Yellow Reassurance Banner */}
              <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#FFD43B] p-5 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-base font-extrabold text-[#161514]">
                    Giữ bình tĩnh — làm từng bước một nhé!
                  </h3>
                  <p className="mt-0.5 text-xs font-semibold text-[#161514]/80">
                    Mọi câu trả lời đều được ghi nhận đầy đủ để giảng viên review khách quan.
                  </p>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center">
                  <MascotWaveBlack className="h-12 w-12" />
                  <PuzzleMixYellow className="h-12 w-12" />
                </div>
              </div>
            </div>

            {/* Right Sticky Sky Blue Mascot Card */}
            <aside>
              <div className="sticky top-28 space-y-4">
                <div className="rounded-[24px] bg-[#EEF9FE] p-6 text-center">
                  <div className="flex justify-center">
                    <MascotHandCyan className="h-20 w-20" />
                  </div>
                  <h3 className="mt-3 text-base font-extrabold text-[#161514]">
                    Tình huống toán học hiện tại
                  </h3>
                  <div className="mt-3 rounded-[16px] bg-white p-3.5 font-mono text-sm font-bold text-[#161514]">
                    I = ∫ x · ln(x) dx
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#55585C]">
                    Trình bày ngắn gọn định hướng giải — không cần gõ LaTeX phức tạp.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* 9. SECTION: TỰ LUẬN (51:2742) */}
        {active === "tuluan" && (
          <div className="space-y-5">
            {/* Cyan Hero Banner */}
            <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#35C8F4] p-6 sm:flex-row sm:items-center">
              <div>
                <span className="inline-flex rounded-full bg-[#161514] px-3 py-1 text-[11px] font-extrabold text-[#CBF71F]">
                  BƯỚC 3/3 · TỰ LUẬN VIẾT TAY + AI OCR
                </span>
                <h2 className="mt-2.5 text-2xl font-extrabold text-[#161514]">
                  Chụp ảnh bài tự luận &amp; Xác nhận bản đọc công thức
                </h2>
                <p className="mt-1 text-xs font-semibold text-[#161514]/80">
                  Minh họa đầy đủ 3 trạng thái: Đã xác nhận · Cần kiểm tra OCR · Lỗi tải ảnh
                </p>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center">
                <MascotDomeLime className="h-16 w-16" />
                <MascotCubeCyan className="h-16 w-16" />
              </div>
            </div>

            {/* State 1: Confirmed */}
            <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-xs font-extrabold">
                  CÂU 11 (1.5 ĐIỂM)
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đã tải 1 ảnh &amp; Xác nhận bản đọc
                </span>
              </div>
              <p className="mt-3 text-sm font-semibold">
                Tính tích phân suy rộng I = ∫ từ 0 đến +∞ của x · e^(-2x) dx.
              </p>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-4">
                  <p className="text-[11px] font-extrabold text-[#55585C]">
                    1. ẢNH BÀI LÀM VIẾT TAY · ĐÃ TẢI 1 ẢNH
                  </p>
                  <div className="mt-3 flex items-center justify-between rounded-[14px] bg-white p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-grid h-10 w-10 place-items-center rounded-[10px] bg-[#F2FFC4] text-xs font-extrabold">
                        JPG
                      </span>
                      <div>
                        <p className="text-xs font-bold">bai_lam_cau_11_trang_1.jpg</p>
                        <p className="text-[11px] text-[#55585C]">1.2 MB · OCR 98% · Supabase Cloud</p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="rounded-[18px] border border-[#D9E8A5] bg-[#F2FFC4]/45 p-4">
                  <p className="text-[11px] font-extrabold text-[#4D6300]">
                    2. BẢN ĐỌC CÔNG THỨC (OCR / LATEX) · ĐÃ XÁC NHẬN ✓
                  </p>
                  <div className="mt-3 rounded-[14px] bg-white p-3 font-mono text-xs leading-relaxed">
                    Đặt u = x, dv = e^(-2x) dx → du = dx, v = -1/2 e^(-2x){"\n"}
                    I = [-x/2 · e^(-2x)]_0^(+∞) + 1/2 ∫_0^(+∞) e^(-2x) dx = 1/4
                  </div>
                </div>
              </div>
            </section>

            {/* State 2: OCR Needs Review Warning */}
            <section className="rounded-[24px] border-2 border-[#FFD43B] bg-[#FFFDF5] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#FFF6E0] px-3 py-1 text-xs font-extrabold text-[#92400E]">
                  CÂU 12 (1.5 ĐIỂM)
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD43B] px-3 py-1 text-xs font-extrabold">
                  <AlertTriangle className="h-3.5 w-3.5" /> Cần kiểm tra &amp; sửa bản đọc công thức
                </span>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="flex flex-col items-center justify-center gap-2 rounded-[18px] border-2 border-dashed border-[#FF6BDD] bg-[#FFF1FA] p-5 text-center">
                  <XCircle className="h-5 w-5 text-[#9D174D]" />
                  <p className="text-xs font-extrabold text-[#9D174D]">
                    Trạng thái mẫu: Lỗi tải ảnh trang 2 — Thử tải lại
                  </p>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#161514] px-3.5 py-1.5 text-xs font-bold text-white">
                    <Upload className="h-3.5 w-3.5" /> Tải lại ảnh
                  </span>
                </div>
                <div className="rounded-[18px] border border-[#FFD43B] bg-[#FFF6E0] p-4">
                  <div className="flex items-center gap-1.5 rounded-[10px] bg-white px-3 py-1.5 text-xs text-[#92400E]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    OCR nghi ngờ ký hiệu:{" "}
                    <mark className="rounded bg-[#FFF04A] px-1 font-mono font-extrabold text-[#161514]">
                      -1/2 vs +1/2
                    </mark>
                  </div>
                  <div className="mt-2.5 rounded-[12px] bg-white p-3 font-mono text-xs">
                    lim_(x→+∞) (1 + 2/x)^x = e^2
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* 10. [GV]: GIÁO VIÊN REVIEW LẠI + CHỐT ĐIỂM (51:2969) */}
        {active === "gvreview" && (
          <div className="space-y-6">
            {/* Soft Lime Header Banner */}
            <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#F2FFC4] p-6 sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#161514] px-3 py-1 text-[11px] font-extrabold text-[#CBF71F]">
                    AI chỉ đề xuất, giảng viên quyết định
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-extrabold text-[#2F6A19]">
                    <ShieldCheck className="h-3.5 w-3.5" /> Thi Tập trung · 0/3 vi phạm
                  </span>
                </div>
                <h1 className="mt-3 text-xl font-extrabold sm:text-2xl">
                  Review bài làm &amp; Chốt điểm — Nguyễn Thị Thảo (MSSV: 20234567)
                </h1>
                <p className="mt-1 text-xs font-medium text-[#55585C]">
                  Kiểm tra Giữa kỳ · Giải tích 1 (MI1111) · Trạng thái:{" "}
                  <strong className="text-[#B45309]">Chờ giảng viên chốt điểm</strong>
                </p>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center">
                <MascotDropPink className="h-16 w-16" />
                <MascotBeanYellow className="h-16 w-16" />
              </div>
            </div>

            <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
              <div className="space-y-5">
                {/* 1. Objective Score Grid */}
                <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-extrabold">
                      1. Kết quả tự động: 8 Trắc nghiệm &amp; 2 Đúng/Sai
                    </h2>
                    <span className="rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-extrabold">
                      4.7 / 5 điểm
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {[
                      { n: 1, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 2, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 3, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 4, t: "TN", s: "wrong", v: "0/0.5" },
                      { n: 5, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 6, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 7, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 8, t: "TN", s: "correct", v: "0.5/0.5" },
                      { n: 9, t: "Đ/S", s: "partial", v: "0.7/0.5" },
                      { n: 10, t: "Đ/S", s: "correct", v: "0.5/0.5" },
                    ].map((tile) => (
                      <div
                        key={tile.n}
                        className={`rounded-[16px] border p-2.5 text-center ${
                          tile.s === "correct"
                            ? "border-[#BCE39D] bg-[#EEFBE8] text-[#2F6A19]"
                            : tile.s === "partial"
                              ? "border-[#FFD43B] bg-[#FFF6E0] text-[#92400E]"
                              : "border-[#F9A8D4] bg-[#FFD6F5]/75 text-[#9D174D]"
                        }`}
                      >
                        <p className="text-xs font-extrabold text-[#161514]">
                          Câu {tile.n} ({tile.t})
                        </p>
                        <p className="mt-0.5 text-xs font-extrabold">
                          {tile.s === "correct" ? "✓" : tile.s === "partial" ? "~" : "✕"}{" "}
                          {tile.v}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 2. Viva Summary */}
                <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-extrabold">
                      2. Lịch sử Vấn đáp AI (10/10 câu)
                    </h2>
                    <span className="rounded-full bg-[#EEF9FE] px-3.5 py-1 text-xs font-extrabold text-[#2457D6]">
                      Hiểu bản chất: 88%
                    </span>
                  </div>
                  <div className="mt-4 rounded-[18px] bg-[#F8F9F4] p-4 text-xs leading-relaxed">
                    <div className="flex items-center justify-between">
                      <strong>Hỏi 2 (Tích phân từng phần):</strong>
                      <span className="rounded-full bg-[#CBF71F] px-2.5 py-0.5 font-extrabold">
                        Đạt ✓
                      </span>
                    </div>
                    <p className="mt-1.5 text-[#55585C]">
                      Sinh viên giải thích chính xác lý do chọn u = ln(x) và rút gọn đúng tích phân đa thức.
                    </p>
                  </div>
                </section>
              </div>

              {/* Right Sticky Grading Panel */}
              <aside>
                <div className="sticky top-28 overflow-hidden rounded-[24px] border border-[#E9EAE5] bg-white shadow-[0_8px_30px_rgba(22,21,20,0.06)]">
                  <div className="border-b border-[#E9EAE5] px-5 py-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-extrabold">Bảng Chấm &amp; Chốt điểm</h2>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF9FE] px-2.5 py-1 text-[11px] font-extrabold text-[#2457D6]">
                        <Sparkles className="h-3 w-3" /> AI gợi ý
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 p-4">
                    <div className="flex items-center justify-between rounded-[16px] bg-[#EEFBE8] p-3.5">
                      <div>
                        <p className="text-xs font-extrabold">1. TN &amp; Đúng/Sai</p>
                        <p className="text-[11px] text-[#55585C]">Tự động khóa đáp án</p>
                      </div>
                      <span className="text-lg font-extrabold text-[#2F6A19]">
                        4.7 / 5đ
                      </span>
                    </div>

                    <div className="flex items-center justify-between rounded-[16px] bg-[#EEF9FE] p-3.5">
                      <div>
                        <p className="text-xs font-extrabold">2. Vấn đáp AI</p>
                        <p className="text-[11px] text-[#2457D6]">AI gợi ý: 1.75 / 2đ</p>
                      </div>
                      <input
                        type="number"
                        step="0.25"
                        min={0}
                        max={2}
                        value={vivaScore}
                        onChange={(e) => setVivaScore(Number(e.target.value) || 0)}
                        className="w-16 rounded-[12px] border border-[#161514]/30 bg-white py-1 text-center text-sm font-extrabold"
                      />
                    </div>

                    <div className="space-y-2 rounded-[16px] bg-[#FFF6E0] p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">3a. Tự luận Câu 11 (/1.5đ)</span>
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          max={1.5}
                          value={essay1Score}
                          onChange={(e) => setEssay1Score(Number(e.target.value) || 0)}
                          className="w-16 rounded-[12px] border border-[#161514]/30 bg-white py-1 text-center text-sm font-extrabold"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">3b. Tự luận Câu 12 (/1.5đ)</span>
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          max={1.5}
                          value={essay2Score}
                          onChange={(e) => setEssay2Score(Number(e.target.value) || 0)}
                          className="w-16 rounded-[12px] border border-[#161514]/30 bg-white py-1 text-center text-sm font-extrabold"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[#D9E8A5] bg-[#F2FFC4] p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-bold text-[#55585C]">
                          Tổng điểm cuối cùng
                        </p>
                        <p className="text-2xl font-extrabold text-[#161514]">
                          {totalGvScore}{" "}
                          <span className="text-xs font-bold text-[#55585C]">/ 10đ</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#161514] px-5 text-xs font-extrabold text-white hover:bg-[#3A3834]"
                      >
                        <Check className="h-4 w-4 text-[#CBF71F]" />
                        Xác nhận &amp; Chốt điểm
                      </button>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
