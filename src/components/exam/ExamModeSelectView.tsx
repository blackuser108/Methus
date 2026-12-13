"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { MethusLogo } from "@/components/ui/MethusLogo";
import {
  MascotDomeLime,
  PixelHeart,
  PixelStar,
  PuzzleLockBlue,
} from "@/components/ui/MethusMascots";

export type PracticeMode = "chill" | "strict";

interface ExamModeSelectViewProps {
  examTitle: string;
  examCode: string;
  questionCount: number;
  scoringSummary: string;
  hasSavedProgress?: boolean;
  savedAnsweredCount?: number;
  savedModeLabel?: string;
  activeStageLabel?: string;
  busy?: boolean;
  onSelectMode: (mode: PracticeMode) => void;
  onResumeProgress?: () => void;
  onRestartFromScratch?: () => void;
}

export function ExamModeSelectView({
  examTitle,
  examCode,
  questionCount,
  scoringSummary,
  hasSavedProgress = false,
  savedAnsweredCount = 0,
  savedModeLabel,
  activeStageLabel,
  busy = false,
  onSelectMode,
  onResumeProgress,
  onRestartFromScratch,
}: ExamModeSelectViewProps) {
  return (
    <div className="min-h-screen bg-[#F8F9F4] text-[#161514]">
      {/* Top Bar matching DOL THPT reference + Methus brand */}
      <header className="sticky top-0 z-30 border-b border-[#E9EAE5] bg-white shadow-[0_1px_8px_rgba(22,21,20,0.04)]">
        <div className="mx-auto flex h-[68px] max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <Link
            href="/sv/kip-thi"
            title="Quay lại Kho đề"
            aria-label="Quay lại Kho đề"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E9EAE5] bg-white text-[#161514] transition hover:border-[#161514] hover:bg-[#F8F9F4]"
          >
            <X className="h-5 w-5" />
          </Link>

          <div className="shrink-0">
            <MethusLogo href="/sv/kip-thi" size="sm" />
          </div>

          <span className="hidden h-6 w-px bg-[#E9EAE5] sm:block" aria-hidden="true" />

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-[#161514] sm:text-base">
              {examTitle}
            </p>
            <p className="hidden truncate text-xs text-[#55585C] sm:block">
              Mã đề {examCode} · {questionCount} câu · {scoringSummary}
            </p>
          </div>
        </div>
      </header>

      {/* Main Centered Mode Cards */}
      <main className="mx-auto flex min-h-[calc(100vh-68px)] max-w-[980px] flex-col items-center justify-center px-4 py-10 sm:px-6">
        {hasSavedProgress && onResumeProgress && (
          <div className="mb-8 flex w-full max-w-[820px] flex-col justify-between gap-4 rounded-[24px] border border-[#CBF71F] bg-[#F2FFC4] px-6 py-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#161514] text-[#CBF71F]">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-[#161514]">
                  Đã tự động lưu tiến trình làm bài trước đó
                </p>
                <p className="mt-0.5 text-xs text-[#55585C]">
                  {savedModeLabel ? `Chế độ: ${savedModeLabel}` : "Đang làm dở"}
                  {activeStageLabel ? ` · Chặng: ${activeStageLabel}` : ""}
                  {savedAnsweredCount > 0
                    ? ` · Đã lưu ${savedAnsweredCount} câu trả lời`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onRestartFromScratch && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRestartFromScratch}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#161514] bg-white px-4 text-xs font-bold text-[#161514] transition hover:bg-[#FEE2E2] hover:border-[#DC2626] hover:text-[#DC2626] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Làm lại từ đầu
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={onResumeProgress}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-5 text-xs font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-50"
              >
                Tiếp tục tiến trình cũ
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="grid w-full max-w-[820px] gap-6 md:grid-cols-2">
          {/* Card 1: Vừa học vừa chill */}
          <article className="group flex flex-col items-center rounded-[24px] border border-[#E9EAE5] bg-white px-7 py-9 text-center shadow-[0_6px_24px_rgba(22,21,20,0.04)] transition hover:border-[#161514] hover:shadow-[0_12px_32px_rgba(22,21,20,0.08)]">
            {/* Playful Multi-Color Ring Illustration */}
            <div className="relative flex h-[156px] w-[156px] items-center justify-center">
              <div
                className="absolute inset-0 rounded-full p-[9px]"
                style={{
                  background:
                    "conic-gradient(#6C63FF 0deg 115deg, #CBF71F 115deg 235deg, #FFD43B 235deg 360deg)",
                }}
                aria-hidden="true"
              >
                <div className="h-full w-full rounded-full bg-[#EEFBE8]" />
              </div>
              <div className="relative z-10 flex items-center justify-center">
                <MascotDomeLime size={94} />
              </div>
              <PixelStar
                size={20}
                className="absolute -left-2 top-4 transition-transform duration-300 group-hover:scale-110"
              />
              <PixelHeart
                size={20}
                className="absolute -right-2 bottom-5 transition-transform duration-300 group-hover:scale-110"
              />
            </div>

            <h1 className="mt-7 text-2xl font-extrabold tracking-tight text-[#161514]">
              Vừa học vừa chill
            </h1>

            <button
              type="button"
              disabled={busy}
              onClick={() => onSelectMode("chill")}
              className="mt-5 inline-flex h-11 min-w-[132px] items-center justify-center rounded-full border border-[#E9EAE5] bg-white px-7 text-sm font-bold text-[#161514] shadow-xs transition hover:border-[#161514] hover:bg-[#CBF71F] disabled:opacity-50"
            >
              {hasSavedProgress ? "Bắt đầu mới" : "Bắt đầu"}
            </button>

            <div className="mt-8 grid w-full grid-cols-2 divide-x divide-[#E9EAE5] border-t border-[#E9EAE5] pt-6 text-left">
              <div className="pr-4">
                <Clock className="h-4 w-4 text-[#2457D6]" />
                <p className="mt-2 text-xs leading-relaxed text-[#55585C]">
                  Không giới hạn thời gian làm bài
                </p>
              </div>
              <div className="pl-4">
                <ShieldCheck className="h-4 w-4 text-[#EA580C]" />
                <p className="mt-2 text-xs leading-relaxed text-[#55585C]">
                  Làm từng câu 1, tự động lưu nếu lỡ thoát
                </p>
              </div>
            </div>
          </article>

          {/* Card 2: Học thi nghiêm túc */}
          <article className="group flex flex-col items-center rounded-[24px] border border-[#E9EAE5] bg-white px-7 py-9 text-center shadow-[0_6px_24px_rgba(22,21,20,0.04)] transition hover:border-[#161514] hover:shadow-[0_12px_32px_rgba(22,21,20,0.08)]">
            {/* Focused Blue/Cyan Ring Illustration */}
            <div className="relative flex h-[156px] w-[156px] items-center justify-center">
              <div
                className="absolute inset-0 rounded-full p-[9px]"
                style={{
                  background:
                    "conic-gradient(#2457D6 0deg 120deg, #35C8F4 120deg 245deg, #6C63FF 245deg 360deg)",
                }}
                aria-hidden="true"
              >
                <div className="h-full w-full rounded-full bg-[#EEF9FE]" />
              </div>
              <div className="relative z-10 flex items-center justify-center">
                <PuzzleLockBlue size={94} />
              </div>
              <PixelStar
                size={20}
                className="absolute -right-2 top-4 transition-transform duration-300 group-hover:scale-110"
              />
              <PixelHeart
                size={20}
                className="absolute -left-2 bottom-5 transition-transform duration-300 group-hover:scale-110"
              />
            </div>

            <h2 className="mt-7 text-2xl font-extrabold tracking-tight text-[#161514]">
              Học thi nghiêm túc
            </h2>

            <button
              type="button"
              disabled={busy}
              onClick={() => onSelectMode("strict")}
              className="mt-5 inline-flex h-11 min-w-[132px] items-center justify-center rounded-full bg-[#161514] px-7 text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-50"
            >
              {hasSavedProgress ? "Bắt đầu mới" : "Bắt đầu"}
            </button>

            <div className="mt-8 grid w-full grid-cols-2 divide-x divide-[#E9EAE5] border-t border-[#E9EAE5] pt-6 text-left">
              <div className="pr-4">
                <Clock className="h-4 w-4 text-[#2457D6]" />
                <p className="mt-2 text-xs leading-relaxed text-[#55585C]">
                  Làm bài có tính thời gian (60 phút)
                </p>
              </div>
              <div className="pl-4">
                <ShieldCheck className="h-4 w-4 text-[#EA580C]" />
                <p className="mt-2 text-xs leading-relaxed text-[#55585C]">
                  Làm hết bài rồi mới vấn đáp AI &amp; xem kết quả
                </p>
              </div>
            </div>
          </article>
        </div>
      </main>
    </div>
  );
}
