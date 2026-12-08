"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Lock,
  BarChart3,
  MessageSquareText,
  ArrowRight,
  LogIn,
  CheckCircle2,
  XCircle,
  LayoutDashboard,
  Sparkles,
} from "lucide-react";
import { MethusLogo } from "@/components/ui/MethusLogo";
import { Modal } from "@/components/ui/Modal";
import { useAuth } from "@/components/providers/AuthProvider";
import { isLecturerRole } from "@/lib/models/domain";
import {
  DoodleSpark,
  MascotDomeLime,
  MascotDropPink,
  PuzzleCluster2x2,
} from "@/components/ui/MethusMascots";

const TRIAL_OPTIONS = ["0", "1", "3", "Không tồn tại"];
const TRIAL_CORRECT_INDEX = 2;

export default function LandingPage() {
  const router = useRouter();
  const { session, profile } = useAuth();
  const [trialOpen, setTrialOpen] = useState(false);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [trialSubmitted, setTrialSubmitted] = useState(false);

  const openTrial = () => {
    setSelectedOption(null);
    setTrialSubmitted(false);
    setTrialOpen(true);
  };

  const dashboardHref = profile
    ? isLecturerRole(profile.role)
      ? "/gv"
      : "/sv"
    : "/home";

  return (
    <div className="min-h-screen bg-[#F8F9F4] text-[#161514]">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[76px] max-w-[1160px] items-center justify-between gap-4 px-5 sm:px-8">
          <MethusLogo href="/" />
          <div className="flex items-center gap-2.5">
            <Link
              href="/preview-figma"
              className="hidden items-center gap-1.5 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-4 py-2.5 text-xs font-bold text-[#161514] transition hover:border-[#161514] hover:bg-[#F2FFC4] sm:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5" />
              UI Preview
            </Link>
            {session && profile ? (
              <Link
                href={dashboardHref}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
              >
                <LayoutDashboard className="h-4 w-4" />
                Vào không gian của tôi
              </Link>
            ) : (
              <>
                <Link
                  href="/dang-nhap"
                  className="inline-flex h-11 items-center gap-2 rounded-full border-[1.5px] border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
                >
                  Đăng nhập
                </Link>
                <Link
                  href="/dang-nhap?tab=signup"
                  className="hidden h-11 items-center gap-2 rounded-full bg-[#CBF71F] px-5 text-sm font-bold text-[#161514] transition hover:bg-[#B7E010] sm:inline-flex"
                >
                  Đăng ký
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-5 pb-20 pt-8 sm:px-8">
        {/* Hero Banner (Figma Methus Dark Card + Puzzle Cluster) */}
        <section className="methus-dark-hero relative overflow-hidden rounded-[24px] p-7 text-white md:grid md:grid-cols-[1.2fr_0.8fr] md:items-center md:gap-8 md:p-12">
          <div className="relative z-10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
              GIẢI TÍCH &amp; ĐẠI SỐ TUYẾN TÍNH
            </span>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
              Ôn đúng chỗ hổng.
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-white/80">
              Luyện thi tập trung, chẩn đoán lỗ hổng kiến thức, vấn đáp AI và
              chấm tự luận viết tay cho Toán đại cương.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href={session && profile ? dashboardHref : "/dang-nhap"}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-[#CBF71F] px-6 text-sm font-bold text-[#161514] transition hover:bg-[#B7E010]"
              >
                Bắt đầu ngay
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={openTrial}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
              >
                Thi thử 1 câu
              </button>
            </div>
          </div>

          <div className="mt-8 flex flex-col items-center justify-center md:mt-0">
            <PuzzleCluster2x2 size={215} />
            <div className="mt-4 grid w-full max-w-sm grid-cols-3 gap-2 text-center text-xs font-bold">
              <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-[#CBF71F]">
                1. Trắc nghiệm
              </div>
              <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-[#35C8F4]">
                2. Vấn đáp AI
              </div>
              <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-[#FF6BDD]">
                3. Tự luận OCR
              </div>
            </div>
          </div>
        </section>

        {/* Tính năng chính */}
        <section className="mt-12">
          <div className="flex items-center gap-2">
            <DoodleSpark size={24} />
            <h2 className="text-2xl font-extrabold tracking-tight text-[#161514]">
              Tính năng chính
            </h2>
          </div>
          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <div className="rounded-[24px] border border-[#E9EAE5] bg-[#F2FFC4] p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#161514] text-[#CBF71F]">
                <Lock className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold text-[#161514]">
                Thi Tập trung
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#55585C]">
                Chế độ toàn màn hình, đếm ngược thời gian thực và cảnh báo khi
                rời tab (0/3 vi phạm).
              </p>
            </div>

            <div className="rounded-[24px] border border-[#E9EAE5] bg-[#EEFBE8] p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#161514] text-[#CBF71F]">
                <BarChart3 className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold text-[#161514]">
                Chẩn đoán lỗ hổng
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#55585C]">
                Đo mức độ hiểu bài theo từng chuyên đề Giải tích &amp; Đại số
                tuyến tính và gợi ý ôn trọng tâm.
              </p>
            </div>

            <div className="rounded-[24px] border border-[#E9EAE5] bg-[#FFF6E0] p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#161514] text-[#FFF04A]">
                <MessageSquareText className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold text-[#161514]">
                Vấn đáp AI &amp; Chấm OCR
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#55585C]">
                AI hỏi truy vấn hiểu bản chất, nhận diện bài tự luận viết tay và
                đề xuất điểm để giảng viên chốt.
              </p>
            </div>
          </div>
        </section>

        {/* Đánh giá + Mascot CTA */}
        <section className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            {
              quote:
                "“Thi tập trung giúp mình giữ mạch làm bài Giải tích mà không bị phân tâm.”",
              author: "Minh Anh",
              role: "SV Kỹ thuật",
            },
            {
              quote:
                "“Vấn đáp AI chỉ ra ngay bước đổi cận mình hay quên khi tính tích phân.”",
              author: "Hoàng Nam",
              role: "SV Năm 1",
            },
            {
              quote:
                "“Bảng đối chiếu ảnh viết tay và bản đọc OCR giúp giảng viên chấm điểm nhanh và minh bạch.”",
              author: "Ngọc Hân",
              role: "SV KHDL",
            },
          ].map((item) => (
            <div
              key={item.author}
              className="flex flex-col justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-6"
            >
              <p className="text-sm leading-relaxed text-[#161514]">
                {item.quote}
              </p>
              <p className="mt-4 text-xs text-[#55585C]">
                <strong className="font-bold text-[#161514]">
                  {item.author}
                </strong>{" "}
                · {item.role}
              </p>
            </div>
          ))}
        </section>

        {/* Bottom Playful Banner */}
        <section className="mt-10 flex flex-col items-start justify-between gap-5 rounded-[24px] bg-[#FFD43B] p-7 sm:flex-row sm:items-center sm:px-9">
          <div>
            <h2 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
              Sẵn sàng kiểm tra năng lực Toán đại cương?
            </h2>
            <p className="mt-1 text-sm text-[#161514]/80">
              Đăng nhập để vào không gian Sinh viên hoặc Giảng viên, hoặc xem
              trước bộ giao diện Figma.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/dang-nhap"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
              >
                Vào Methus
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/preview-figma"
                className="inline-flex h-11 items-center gap-2 rounded-full border-[1.5px] border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
              >
                Xem bản đối chiếu Figma
              </Link>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2" aria-hidden="true">
            <MascotDomeLime size={76} />
            <MascotDropPink size={76} />
          </div>
        </section>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-[#E9EAE5] pt-6 text-xs text-[#55585C]">
          <span>Methus · Ôn đúng chỗ hổng</span>
          <span>Toán đại cương — Sinh viên &amp; Giảng viên</span>
        </footer>
      </main>

      {/* Quick Trial Modal */}
      <Modal
        open={trialOpen}
        onClose={() => setTrialOpen(false)}
        title="Thi thử nhanh"
        subtitle="Trải nghiệm 1 câu hỏi Giải tích"
      >
        <div className="space-y-3.5">
          <p className="text-[15.5px] font-bold text-[#161514]">
            Câu hỏi: Tính giới hạn lim(x→0) sin(3x) / x =
          </p>

          <div className="space-y-2.5">
            {TRIAL_OPTIONS.map((opt, idx) => {
              const isSelected = selectedOption === idx;
              const isRight = idx === TRIAL_CORRECT_INDEX;
              let cls = "border-[#E9EAE5] bg-[#F8F9F4] hover:border-[#161514]";
              if (trialSubmitted && isRight) {
                cls = "border-[#161514] bg-[#CBF71F] text-[#161514]";
              } else if (trialSubmitted && isSelected && !isRight) {
                cls = "border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]";
              } else if (isSelected) {
                cls = "border-[#161514] bg-[#161514] text-white";
              }

              return (
                <button
                  key={opt}
                  type="button"
                  disabled={trialSubmitted}
                  onClick={() => setSelectedOption(idx)}
                  className={`flex w-full items-center gap-3 rounded-[16px] border px-4 py-3 text-left text-sm font-bold transition ${cls}`}
                >
                  <span>{String.fromCharCode(65 + idx)}.</span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>

          {trialSubmitted && (
            <div
              className={`flex items-start gap-2.5 rounded-[16px] p-3.5 text-sm font-medium ${
                selectedOption === TRIAL_CORRECT_INDEX
                  ? "bg-[#EEFBE8] text-[#161514]"
                  : "bg-[#FEF2F2] text-[#991B1B]"
              }`}
            >
              {selectedOption === TRIAL_CORRECT_INDEX ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              )}
              <p>
                {selectedOption === TRIAL_CORRECT_INDEX
                  ? "Chính xác! lim(x→0) sin(3x)/x = 3 · lim(u→0) sin(u)/u = 3."
                  : "Chưa đúng. Đáp án đúng là C (3), do sin(3x)/x = 3·sin(3x)/(3x) → 3."}
              </p>
            </div>
          )}

          <div className="pt-2">
            {!trialSubmitted ? (
              <button
                type="button"
                disabled={selectedOption === null}
                onClick={() => setTrialSubmitted(true)}
                className="flex h-12 w-full items-center justify-center rounded-full bg-[#161514] text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]"
              >
                Kiểm tra đáp án
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTrialOpen(false);
                  router.push("/dang-nhap");
                }}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#CBF71F] text-sm font-bold text-[#161514] transition hover:bg-[#B7E010]"
              >
                <LogIn className="h-4 w-4" />
                Đăng nhập để lưu tiến độ &amp; luyện thêm
              </button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
