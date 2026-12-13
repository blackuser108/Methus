"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Loader2,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Minus,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { MethusBadge, MethusButton } from "@/components/ui/MethusKit";
import {
  MascotDomeLime,
  PuzzleLockBlue,
  PuzzleMixLime,
} from "@/components/ui/MethusMascots";
import {
  formatMasteryPercentVi,
  type MasteryLevel,
} from "@/lib/learning/mastery-engine.mjs";
import {
  computeDaysUntilExam,
  formatIntervalLabelVi,
  type FsrsQueueItem,
  type FsrsRatingValue,
} from "@/lib/learning/fsrs-engine.mjs";
import type { SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type {
  StudentLearningOverviewPayload,
  SubjectOverviewBundle,
} from "@/lib/learning/types";
import { learningApi } from "@/lib/services/learning-api";
import { extractErrorMessage, formatDateTimeVi } from "@/lib/utils/format";

const LEVEL_BADGE_TONE: Record<
  MasteryLevel,
  "outline" | "pink" | "yellow" | "cyan" | "lime"
> = {
  insufficient_data: "outline",
  weak: "pink",
  needs_work: "yellow",
  developing: "cyan",
  mastered: "lime",
};

const RATING_BTN_STYLES: Record<FsrsRatingValue, string> = {
  1: "border-[#F9A8D4] bg-[#FFF1FA] text-[#9D174D] hover:bg-[#FFD6F5]",
  2: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFF04A]",
  3: "border-[#BAE6FD] bg-[#EEF9FE] text-[#075985] hover:bg-[#BAE6FD]",
  4: "border-[#BCE39D] bg-[#EEFBE8] text-[#2F6A19] hover:bg-[#CBF71F]",
};

function formatDeltaVi(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${String(delta).replace(".", ",")}%`;
}

export default function StudentLearningLoopPage() {
  const { profile } = useAuth();
  const toast = useToast();

  const [overview, setOverview] = useState<StudentLearningOverviewPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeSubject, setActiveSubject] = useState<"all" | SubjectId>("all");
  const [dateDrafts, setDateDrafts] = useState<Record<SubjectId, string>>({
    calculus_1: "",
    linear_algebra: "",
  });
  const [savingDateSubject, setSavingDateSubject] = useState<SubjectId | null>(null);
  const [reviewingKey, setReviewingKey] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const data = await learningApi.getOverview();
      setOverview(data);
      setDateDrafts({
        calculus_1: data.targetExamDates.calculus_1 ?? "",
        linear_algebra: data.targetExamDates.linear_algebra ?? "",
      });
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSaveTargetDate = async (subject: SubjectId, value: string | null) => {
    setSavingDateSubject(subject);
    try {
      const res = await learningApi.setTargetExamDate({
        subject,
        targetExamDate: value,
      });
      setOverview(res.overview);
      setDateDrafts({
        calculus_1: res.overview.targetExamDates.calculus_1 ?? "",
        linear_algebra: res.overview.targetExamDates.linear_algebra ?? "",
      });
      toast.showSuccess(
        value
          ? "Đã lưu ngày thi mục tiêu và cập nhật nhịp ôn FSRS."
          : "Đã xóa ngày thi mục tiêu."
      );
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setSavingDateSubject(null);
    }
  };

  const handleFsrsReview = async (item: FsrsQueueItem, rating: FsrsRatingValue) => {
    setReviewingKey(item.key);
    try {
      const res = await learningApi.submitFsrsReview({
        subject: item.subject,
        topicId: item.topicId,
        rating,
      });
      setOverview(res.overview);
      toast.showSuccess(
        `Đã ghi nhận lượt ôn "${item.topicLabel}" · Hẹn ôn lại sau ${formatIntervalLabelVi(
          res.card.scheduledDays
        )}.`
      );
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setReviewingKey(null);
    }
  };

  if (!profile) return null;

  const visibleSubjects: SubjectOverviewBundle[] = overview
    ? activeSubject === "all"
      ? overview.subjects
      : overview.subjects.filter((s) => s.subject === activeSubject)
    : [];

  const visibleQueue: FsrsQueueItem[] = overview
    ? activeSubject === "all"
      ? overview.fsrs.queue
      : overview.fsrs.queue.filter((c) => c.subject === activeSubject)
    : [];

  return (
    <StudentShell onRefresh={() => void loadOverview()} isRefreshing={isLoading}>
      <div className="space-y-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
              Bản đồ lỗ hổng &amp; Lịch ôn FSRS
            </h1>
            <p className="mt-1.5 text-sm text-[#55585C]">
              Tổng hợp dữ liệu thật từ Kíp thi, Bài tập lớp và Bài kiểm tra tổng theo 2 môn{" "}
              <strong className="text-[#161514]">Giải tích 1</strong> &amp;{" "}
              <strong className="text-[#161514]">Đại số tuyến tính</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/sv/kiem-tra-tong"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
            >
              <ClipboardCheck className="h-4 w-4 text-[#CBF71F]" />
              Bài kiểm tra tổng
            </Link>
            <Link
              href="/sv/lich-su"
              className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
            >
              <History className="h-4 w-4" />
              Lịch sử đề đã làm
            </Link>
          </div>
        </div>

        {/* Dark Hero Summary */}
        <section className="methus-dark-hero relative flex flex-col justify-between gap-6 overflow-hidden rounded-[24px] p-6 text-white sm:flex-row sm:items-center sm:p-8">
          <div className="relative z-10 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <MethusBadge tone="lime">
                <Sparkles className="h-3.5 w-3.5" />
                {overview?.overall.status === "measured"
                  ? `${overview.overall.evaluated}/${overview.overall.planned} mục đã đánh giá`
                  : "Phân biệt 0% & Chưa đủ dữ liệu"}
              </MethusBadge>
              {overview && overview.overall.unverifiedCount > 0 && (
                <MethusBadge tone="cream">
                  {overview.overall.unverifiedCount} mục chưa xác minh (không tính vào mẫu số)
                </MethusBadge>
              )}
            </div>
            <p className="text-sm font-semibold text-white/85">
              Mức hiểu tổng hợp 2 môn (chỉ tính mục đã chấm hợp lệ)
            </p>
            <div className="flex flex-wrap items-baseline gap-4">
              <p className="text-4xl font-extrabold tracking-tight text-[#CBF71F] sm:text-6xl">
                {isLoading
                  ? "Đang tải…"
                  : formatMasteryPercentVi(
                      overview?.overall.percent ?? null,
                      overview?.overall.status
                    )}
              </p>
              {!isLoading && overview && (
                <span className="rounded-full bg-white/10 px-3.5 py-1 text-xs font-bold text-white">
                  {overview.overall.label}
                </span>
              )}
            </div>
            <p className="max-w-xl text-xs leading-relaxed text-white/80 sm:text-sm">
              {isLoading
                ? "Đang đồng bộ kết quả Kíp thi, Bài tập lớp và Bài kiểm tra tổng…"
                : overview && overview.fsrs.eligibleCount > 0
                  ? `Hiện có ${overview.fsrs.dueNowCount} chuyên đề đến hạn ôn FSRS ngay trên tổng ${overview.fsrs.eligibleCount} chuyên đề đủ dữ liệu.`
                  : "Chưa có dữ liệu đã chấm để tạo lịch FSRS. Hãy làm một đề trong Ngân hàng đề hoặc Bài kiểm tra tổng để mở bản đồ lỗ hổng."}
            </p>
          </div>
          <div className="relative z-10 hidden shrink-0 items-center gap-2 sm:flex" aria-hidden="true">
            <PuzzleMixLime size={92} />
            <MascotDomeLime size={96} />
          </div>
        </section>

        {/* Subject Filter Tabs */}
        <div
          role="tablist"
          aria-label="Lọc theo môn học"
          className="flex flex-wrap items-center gap-2.5"
        >
          {(
            [
              { id: "all", label: "Cả 2 môn" },
              { id: "calculus_1", label: "Giải tích 1" },
              { id: "linear_algebra", label: "Đại số tuyến tính" },
            ] as const
          ).map((tab) => {
            const active = activeSubject === tab.id;
            const subjStats =
              tab.id !== "all"
                ? overview?.subjects.find((s) => s.subject === tab.id)
                : null;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSubject(tab.id)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-bold transition ${
                  active
                    ? "bg-[#161514] text-white"
                    : "border border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514]"
                }`}
              >
                <span>{tab.label}</span>
                {subjStats && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                      active
                        ? "bg-[#CBF71F] text-[#161514]"
                        : "bg-[#F8F9F4] text-[#55585C]"
                    }`}
                  >
                    {formatMasteryPercentVi(
                      subjStats.mastery.percent,
                      subjStats.mastery.status
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-[24px] border border-[#E9EAE5] bg-white py-16 text-sm text-[#55585C]">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
            Đang tổng hợp dữ liệu thật của bạn...
          </div>
        ) : !overview ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-8 text-center">
            <p className="text-sm font-semibold text-[#55585C]">
              Không thể tải dữ liệu lúc này.
            </p>
            <MethusButton className="mt-4" onClick={() => void loadOverview()}>
              Thử tải lại
            </MethusButton>
          </div>
        ) : (
          <>
            {/* ==============================================================
                SECTION 1: LỊCH ÔN GIÃN CÁCH FSRS & NGÀY THI MỤC TIÊU (AC3)
               ============================================================== */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-[#161514]">
                    Lịch ôn giãn cách FSRS &amp; Ngày thi mục tiêu
                  </h2>
                  <p className="mt-0.5 text-xs text-[#55585C] sm:text-sm">
                    Chỉ lập lịch cho các chuyên đề có dữ liệu đã chấm hợp lệ. Đánh giá 4 mức nhớ để
                    thuật toán FSRS tự giãn hoặc rút khoảng ôn tiếp theo.
                  </p>
                </div>
                {overview.fsrs.eligibleCount > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <MethusBadge tone="pink">
                      Đến hạn ngay: {overview.fsrs.dueNowCount}
                    </MethusBadge>
                    <MethusBadge tone="mint">
                      Sắp tới: {overview.fsrs.upcomingCount}
                    </MethusBadge>
                    <MethusBadge tone="lime">
                      Đã ôn FSRS: {overview.fsrs.reviewedCount}
                    </MethusBadge>
                  </div>
                )}
              </div>

              {/* Optional Target Exam Dates per Subject */}
              <div className="grid gap-4 md:grid-cols-2">
                {visibleSubjects.map((subj) => {
                  const savedDate = subj.targetExamDate;
                  const daysLeft = computeDaysUntilExam(savedDate);
                  const isSaving = savingDateSubject === subj.subject;
                  return (
                    <div
                      key={subj.subject}
                      className="flex flex-col justify-between gap-3 rounded-[24px] border border-[#E9EAE5] bg-white p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F2FFC4] text-[#161514]">
                            <CalendarDays className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-sm font-extrabold text-[#161514]">
                              Ngày thi mục tiêu · {subj.title}
                            </p>
                            <p className="text-xs text-[#55585C]">
                              Tùy chọn — giúp FSRS siết nhịp ôn trước ngày thi
                            </p>
                          </div>
                        </div>
                        {savedDate && daysLeft !== null && (
                          <MethusBadge tone={daysLeft <= 7 ? "pink" : "yellow"}>
                            {daysLeft > 0
                              ? `Còn ${daysLeft} ngày`
                              : daysLeft === 0
                                ? "Thi hôm nay"
                                : "Đã qua ngày thi"}
                          </MethusBadge>
                        )}
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveTargetDate(
                            subj.subject,
                            dateDrafts[subj.subject] || null
                          );
                        }}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="date"
                          aria-label={`Ngày thi mục tiêu môn ${subj.title}`}
                          value={dateDrafts[subj.subject]}
                          onChange={(e) =>
                            setDateDrafts((prev) => ({
                              ...prev,
                              [subj.subject]: e.target.value,
                            }))
                          }
                          className="h-10 min-w-[160px] flex-1 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-semibold text-[#161514] outline-none focus:border-[#161514] focus:bg-white"
                        />
                        <MethusButton
                          type="submit"
                          size="sm"
                          disabled={isSaving}
                        >
                          {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Lưu ngày thi
                        </MethusButton>
                        {savedDate && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleSaveTargetDate(subj.subject, null)}
                            title="Xóa ngày thi mục tiêu"
                            aria-label={`Xóa ngày thi mục tiêu môn ${subj.title}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E9EAE5] bg-white text-[#55585C] transition hover:border-[#161514] hover:text-[#161514]"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </form>
                    </div>
                  );
                })}
              </div>

              {/* FSRS Review Queue or Clean Empty State */}
              {visibleQueue.length === 0 ? (
                <div className="flex flex-col items-center justify-between gap-5 rounded-[24px] border border-dashed border-[#D5D7CF] bg-white p-7 text-center sm:flex-row sm:text-left">
                  <div className="space-y-2">
                    <MethusBadge tone="outline">Chưa có dữ liệu đủ điều kiện</MethusBadge>
                    <h3 className="text-lg font-extrabold text-[#161514]">
                      Chưa tạo lịch ôn FSRS vì chưa có chuyên đề nào được chấm hợp lệ
                    </h3>
                    <p className="max-w-xl text-sm text-[#55585C]">
                      Hệ thống không sinh lịch giả khi thiếu minh chứng. Hãy làm một kíp thi chẩn
                      đoán, bài tập lớp có chấm điểm hoặc chủ động làm Bài kiểm tra tổng — lịch ôn
                      FSRS sẽ tự động xuất hiện ngay cho từng chuyên đề đủ điều kiện.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2.5 pt-2 sm:justify-start">
                      <Link
                        href="/sv/kip-thi"
                        className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
                      >
                        <BookOpenCheck className="h-4 w-4 text-[#CBF71F]" />
                        Mở Ngân hàng đề / Chẩn đoán
                      </Link>
                      <Link
                        href="/sv/kiem-tra-tong"
                        className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
                      >
                        Làm Bài kiểm tra tổng sớm
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                  <div className="shrink-0" aria-hidden="true">
                    <PuzzleLockBlue size={96} />
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  {visibleQueue.map((card) => {
                    const isBusy = reviewingKey === card.key;
                    const primaryPractice = card.practiceLinks[0];
                    return (
                      <article
                        key={card.key}
                        className={`flex flex-col justify-between gap-4 rounded-[24px] border bg-white p-5 transition ${
                          card.isDue
                            ? "border-[#161514] shadow-[0_6px_20px_rgba(22,21,20,0.05)]"
                            : "border-[#E9EAE5]"
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MethusBadge tone="dark">{card.subjectShortLabel}</MethusBadge>
                              <MethusBadge tone={LEVEL_BADGE_TONE[card.masteryLevel]}>
                                {formatMasteryPercentVi(card.masteryPercent, "measured")} ·{" "}
                                {card.masteryLabel}
                              </MethusBadge>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                                card.isDue
                                  ? "bg-[#FFD6F5] text-[#9D174D]"
                                  : "bg-[#EEFBE8] text-[#2F6A19]"
                              }`}
                            >
                              <Clock className="h-3.5 w-3.5" />
                              {card.isDue
                                ? card.overdueDays >= 1
                                  ? `Quá hạn ${Math.round(card.overdueDays)} ngày`
                                  : "Đến hạn ôn hôm nay"
                                : `Ôn lại sau ${formatIntervalLabelVi(card.daysUntilDue)}`}
                            </span>
                          </div>

                          <div>
                            <h3 className="text-base font-extrabold text-[#161514]">
                              {card.topicLabel}
                            </h3>
                            <p className="mt-1 text-xs text-[#55585C]">
                              Độ bền nhớ S ={" "}
                              <strong className="font-mono text-[#161514]">
                                {card.stability} ngày
                              </strong>{" "}
                              · Độ khó D ={" "}
                              <strong className="font-mono text-[#161514]">
                                {card.difficulty}
                              </strong>{" "}
                              · {card.reps} lượt ôn · {card.evaluated} mục đã chấm
                              {card.lastReviewAt
                                ? ` · Ôn gần nhất: ${formatDateTimeVi(card.lastReviewAt)}`
                                : ""}
                            </p>
                          </div>

                          {/* 4 FSRS Recall Rating Buttons */}
                          <div className="rounded-[16px] bg-[#F8F9F4] p-3.5">
                            <p className="text-xs font-bold text-[#161514]">
                              Đánh giá mức nhớ sau khi tự ôn chuyên đề này:
                            </p>
                            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                              {card.previewIntervals.map((prev) => (
                                <button
                                  key={prev.rating}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleFsrsReview(card, prev.rating)}
                                  className={`flex min-h-[54px] flex-col items-center justify-center rounded-[14px] border px-2 py-1.5 text-center transition disabled:opacity-50 ${RATING_BTN_STYLES[prev.rating]}`}
                                >
                                  <span className="text-xs font-extrabold">{prev.label}</span>
                                  <span className="mt-0.5 font-mono text-[11px] font-semibold opacity-85">
                                    {prev.intervalLabel}
                                  </span>
                                </button>
                              ))}
                            </div>
                            {card.targetExamDate && (
                              <p className="mt-2 text-[11px] text-[#55585C]">
                                Đang đồng bộ với ngày thi mục tiêu{" "}
                                <strong className="font-mono">{card.targetExamDate}</strong>.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Direct links to practice */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E9EAE5] pt-3">
                          {primaryPractice ? (
                            <Link
                              href={primaryPractice.href}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#161514] hover:underline"
                            >
                              <Target className="h-3.5 w-3.5 text-[#4D6300]" />
                              {primaryPractice.label}
                            </Link>
                          ) : (
                            <Link
                              href="/sv/kip-thi"
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#161514] hover:underline"
                            >
                              <BookOpenCheck className="h-3.5 w-3.5 text-[#4D6300]" />
                              Luyện đề trong Ngân hàng đề
                            </Link>
                          )}
                          <Link
                            href={`/sv/kiem-tra-tong?subject=${card.subject}`}
                            className="inline-flex items-center gap-1 rounded-full bg-[#F2FFC4] px-3 py-1.5 text-xs font-bold text-[#161514] transition hover:bg-[#CBF71F]"
                          >
                            Kiểm tra tổng {card.subjectShortLabel}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* ==============================================================
                SECTION 2: BẢN ĐỒ LỖ HỔNG & % MỨC HIỂU THEO MÔN / CHUYÊN ĐỀ (AC2)
               ============================================================== */}
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight text-[#161514]">
                  Bản đồ lỗ hổng theo môn &amp; chuyên đề
                </h2>
                <p className="mt-0.5 text-xs text-[#55585C] sm:text-sm">
                  Phân biệt rõ <strong className="text-[#9D174D]">0%</strong> (đã chấm 0 điểm) với{" "}
                  <strong className="text-[#161514]">Chưa đủ dữ liệu</strong> (chưa làm hoặc chưa
                  xác minh, không đưa vào mẫu số).
                </p>
              </div>

              <div className="space-y-6">
                {visibleSubjects.map((subj) => {
                  const isMeasured = subj.mastery.status === "measured";
                  return (
                    <div
                      key={subj.subject}
                      className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-7"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E9EAE5] pb-5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-xl font-extrabold text-[#161514]">
                              {subj.title}
                            </h3>
                            <MethusBadge tone={LEVEL_BADGE_TONE[subj.mastery.level]}>
                              {subj.mastery.label}
                            </MethusBadge>
                          </div>
                          <p className="mt-1 text-xs text-[#55585C] sm:text-sm">
                            {subj.description}
                          </p>
                          <p className="mt-2 text-xs font-semibold text-[#55585C]">
                            Đã đánh giá {subj.mastery.evaluated}/{subj.mastery.planned} mục
                            {subj.mastery.unverifiedCount > 0
                              ? ` · ${subj.mastery.unverifiedCount} mục chưa xác minh`
                              : ""}
                            {subj.priorityGaps.length > 0
                              ? ` · ${subj.priorityGaps.length} chuyên đề ưu tiên cần ôn`
                              : ""}
                          </p>
                        </div>

                        <div className="text-left sm:text-right">
                          <p className="text-xs font-semibold text-[#55585C]">Mức hiểu tổng môn</p>
                          <p
                            className={`mt-0.5 text-3xl font-extrabold tracking-tight ${
                              !isMeasured
                                ? "text-[#55585C]"
                                : (subj.mastery.percent ?? 0) < 50
                                  ? "text-[#9D174D]"
                                  : "text-[#161514]"
                            }`}
                          >
                            {formatMasteryPercentVi(
                              subj.mastery.percent,
                              subj.mastery.status
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                        {subj.topics.map((topic) => {
                          const measured = topic.status === "measured";
                          const pctVal = topic.percent ?? 0;
                          const barColor = !measured
                            ? "bg-transparent"
                            : pctVal < 50
                              ? "bg-[#FF6BDD]"
                              : pctVal < 70
                                ? "bg-[#FFD43B]"
                                : pctVal < 85
                                  ? "bg-[#35C8F4]"
                                  : "bg-[#CBF71F]";
                          const firstLink = topic.practiceLinks[0];

                          return (
                            <div
                              key={topic.topicId}
                              className={`flex flex-col justify-between gap-3 rounded-[20px] border p-4 ${
                                measured && pctVal < 50
                                  ? "border-[#F9A8D4] bg-[#FFF8FC]"
                                  : "border-[#E9EAE5] bg-[#F8F9F4]"
                              }`}
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="text-sm font-extrabold leading-snug text-[#161514]">
                                    {topic.topicLabel}
                                  </h4>
                                  <MethusBadge
                                    tone={LEVEL_BADGE_TONE[topic.level]}
                                    className="shrink-0 text-[11px]"
                                  >
                                    {topic.shortLabel}
                                  </MethusBadge>
                                </div>

                                <div className="flex items-baseline justify-between gap-2">
                                  <span
                                    className={`font-mono text-2xl font-extrabold ${
                                      !measured
                                        ? "text-sm font-bold text-[#55585C]"
                                        : pctVal === 0
                                          ? "text-[#B91C1C]"
                                          : "text-[#161514]"
                                    }`}
                                  >
                                    {formatMasteryPercentVi(topic.percent, topic.status)}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#55585C]">
                                    {measured
                                      ? `${topic.evaluated} mục đã chấm`
                                      : topic.unverifiedCount > 0
                                        ? `${topic.unverifiedCount} chưa xác minh`
                                        : "Chưa làm"}
                                  </span>
                                </div>

                                {measured ? (
                                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E9EAE5]">
                                    <div
                                      className={`h-full rounded-full transition-all ${barColor}`}
                                      style={{
                                        width: `${Math.max(pctVal === 0 ? 4 : 0, Math.min(100, pctVal))}%`,
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <div className="h-2.5 w-full rounded-full border border-dashed border-[#D5D7CF] bg-white" />
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                                {firstLink ? (
                                  <Link
                                    href={firstLink.href}
                                    className="truncate font-bold text-[#4D6300] hover:underline"
                                  >
                                    {firstLink.label}
                                  </Link>
                                ) : (
                                  <Link
                                    href="/sv/kip-thi"
                                    className="font-semibold text-[#55585C] hover:text-[#161514] hover:underline"
                                  >
                                    Chẩn đoán qua kho đề
                                  </Link>
                                )}
                                <Link
                                  href={`/sv/kiem-tra-tong?subject=${subj.subject}`}
                                  className="shrink-0 font-bold text-[#161514] hover:underline"
                                >
                                  Kiểm tra →
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ==============================================================
                SECTION 3: SO SÁNH TRƯỚC / SAU & ĐIỂM YẾU CÒN LẠI (AC5)
               ============================================================== */}
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold tracking-tight text-[#161514]">
                  So sánh Trước / Sau &amp; Điểm yếu còn lại
                </h2>
                <p className="mt-0.5 text-xs text-[#55585C] sm:text-sm">
                  Đối chiếu tiến bộ giữa mốc đo đầu tiên (Trước) và mốc đo mới nhất (Sau) khi môn đã
                  có đủ ít nhất 2 mốc được chấm hợp lệ.
                </p>
              </div>

              <div className="space-y-6">
                {visibleSubjects.map((subj) => {
                  const ba = subj.beforeAfter;
                  return (
                    <div
                      key={`ba-${subj.subject}`}
                      className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-7"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-extrabold text-[#161514]">
                              {subj.title}
                            </h3>
                            <MethusBadge
                              tone={
                                !ba.hasComparison
                                  ? "outline"
                                  : (ba.overallDelta ?? 0) > 0
                                    ? "lime"
                                    : (ba.overallDelta ?? 0) < 0
                                      ? "pink"
                                      : "yellow"
                              }
                            >
                              {ba.hasComparison
                                ? `${ba.milestoneCount} mốc đo · Đã đủ đối chiếu`
                                : `${ba.milestoneCount}/2 mốc đo · Chưa đủ đối chiếu`}
                            </MethusBadge>
                          </div>
                          <p className="mt-1 text-sm text-[#55585C]">{ba.message}</p>
                        </div>

                        <Link
                          href={`/sv/kiem-tra-tong?subject=${subj.subject}`}
                          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#161514] px-5 text-xs font-bold text-white transition hover:bg-[#3A3834]"
                        >
                          Làm Bài kiểm tra tổng {subj.shortLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>

                      {!ba.hasComparison ? (
                        <div className="mt-5 grid gap-4 sm:grid-cols-2">
                          <div className="rounded-[18px] bg-[#F8F9F4] p-4">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#55585C]">
                              Mốc Trước (Ban đầu)
                            </p>
                            {ba.baseline ? (
                              <div className="mt-2 space-y-1">
                                <p className="text-2xl font-extrabold text-[#161514]">
                                  {formatMasteryPercentVi(ba.baseline.overallPercent, "measured")}
                                </p>
                                <p className="text-xs font-bold text-[#161514]">
                                  {ba.baseline.title}
                                </p>
                                <p className="text-xs text-[#55585C]">
                                  {formatDateTimeVi(ba.baseline.timestamp)} ·{" "}
                                  {ba.baseline.evaluated} mục đã chấm
                                </p>
                              </div>
                            ) : (
                              <p className="mt-2 text-sm text-[#55585C]">
                                Chưa có mốc đo ban đầu.
                              </p>
                            )}
                          </div>

                          <div className="rounded-[18px] border border-dashed border-[#D5D7CF] bg-white p-4">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#55585C]">
                              Mốc Sau (Kiểm tra lại)
                            </p>
                            <p className="mt-2 text-sm font-semibold text-[#161514]">
                              Chưa có mốc Sau để đối chiếu
                            </p>
                            <p className="mt-1 text-xs text-[#55585C]">
                              Hoàn thành thêm một Bài kiểm tra tổng hoặc Kíp thi mới để hệ thống
                              tính chính xác độ tăng/giảm từng chuyên đề.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-5 space-y-5">
                          {/* Overall Before / After Cards */}
                          <div className="grid gap-3.5 sm:grid-cols-3">
                            <div className="rounded-[18px] bg-[#F8F9F4] p-4">
                              <p className="text-xs font-bold text-[#55585C]">Mốc Trước</p>
                              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                                {formatMasteryPercentVi(ba.overallBeforePercent, "measured")}
                              </p>
                              <p className="mt-1 truncate text-xs font-semibold text-[#161514]">
                                {ba.baseline?.title}
                              </p>
                              <p className="text-[11px] text-[#55585C]">
                                {formatDateTimeVi(ba.baseline?.timestamp)}
                              </p>
                            </div>

                            <div className="rounded-[18px] bg-[#F2FFC4] p-4">
                              <p className="text-xs font-bold text-[#4D6300]">Mốc Sau (Mới nhất)</p>
                              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                                {formatMasteryPercentVi(ba.overallAfterPercent, "measured")}
                              </p>
                              <p className="mt-1 truncate text-xs font-semibold text-[#161514]">
                                {ba.latest?.title}
                              </p>
                              <p className="text-[11px] text-[#55585C]">
                                {formatDateTimeVi(ba.latest?.timestamp)}
                              </p>
                            </div>

                            <div className="rounded-[18px] border border-[#E9EAE5] bg-white p-4">
                              <p className="text-xs font-bold text-[#55585C]">Thay đổi &amp; Tiến bộ</p>
                              <div className="mt-1 flex items-center gap-2">
                                {(ba.overallDelta ?? 0) > 0 ? (
                                  <TrendingUp className="h-5 w-5 text-[#16A34A]" />
                                ) : (ba.overallDelta ?? 0) < 0 ? (
                                  <TrendingDown className="h-5 w-5 text-[#DC2626]" />
                                ) : (
                                  <Minus className="h-5 w-5 text-[#55585C]" />
                                )}
                                <span className="font-mono text-2xl font-extrabold text-[#161514]">
                                  {formatDeltaVi(ba.overallDelta)}
                                </span>
                              </div>
                              <p className="mt-1 text-xs font-semibold text-[#161514]">
                                {ba.improvedTopicsCount} chuyên đề cải thiện ·{" "}
                                {ba.remainingWeaknesses.length} điểm yếu còn lại
                              </p>
                            </div>
                          </div>

                          {/* Per-Topic Before / After Comparison List */}
                          {ba.topicComparisons.length > 0 && (
                            <div className="space-y-2">
                              <h4 className="text-sm font-extrabold text-[#161514]">
                                Chi tiết theo từng chuyên đề
                              </h4>
                              <div className="divide-y divide-[#E9EAE5] overflow-hidden rounded-[18px] border border-[#E9EAE5]">
                                {ba.topicComparisons.map((row) => (
                                  <div
                                    key={row.topicId}
                                    className="flex flex-col gap-2 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-bold text-[#161514]">
                                        {row.topicLabel}
                                      </p>
                                      <p className="text-xs text-[#55585C]">
                                        Trước:{" "}
                                        <strong className="font-mono text-[#161514]">
                                          {formatMasteryPercentVi(row.beforePercent)}
                                        </strong>{" "}
                                        → Sau:{" "}
                                        <strong className="font-mono text-[#161514]">
                                          {formatMasteryPercentVi(row.afterPercent)}
                                        </strong>
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {row.delta !== null ? (
                                        <MethusBadge
                                          tone={
                                            row.delta > 0
                                              ? "lime"
                                              : row.delta < 0
                                                ? "pink"
                                                : "outline"
                                          }
                                        >
                                          {formatDeltaVi(row.delta)}
                                        </MethusBadge>
                                      ) : (
                                        <MethusBadge tone="outline">
                                          {row.trend === "newly_measured"
                                            ? "Mới đo ở mốc Sau"
                                            : "Chưa kiểm tra lại"}
                                        </MethusBadge>
                                      )}
                                      <MethusBadge tone={LEVEL_BADGE_TONE[row.latestLevel]}>
                                        {row.latestLabel}
                                      </MethusBadge>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Remaining Weaknesses */}
                          <div className="rounded-[20px] border border-[#E9EAE5] bg-[#F8F9F4] p-4 sm:p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="flex items-center gap-2 text-sm font-extrabold text-[#161514]">
                                {ba.remainingWeaknesses.length > 0 ? (
                                  <AlertTriangle className="h-4 w-4 text-[#BE185D]" />
                                ) : (
                                  <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                                )}
                                Điểm yếu còn lại ({ba.remainingWeaknesses.length})
                              </h4>
                            </div>

                            {ba.remainingWeaknesses.length === 0 ? (
                              <p className="mt-2 text-sm text-[#2F6A19]">
                                Chưa còn chuyên đề yếu dưới 70% ở môn {subj.title}. Hãy duy trì
                                nhịp ôn giãn cách FSRS để giữ độ bền nhớ!
                              </p>
                            ) : (
                              <ul className="mt-3 space-y-2.5">
                                {ba.remainingWeaknesses.map((weak) => (
                                  <li
                                    key={weak.topicId}
                                    className="flex flex-col justify-between gap-3 rounded-[16px] border border-[#F9A8D4] bg-white p-3.5 sm:flex-row sm:items-center"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-extrabold text-[#161514]">
                                          {weak.topicLabel}
                                        </span>
                                        <MethusBadge tone="pink">
                                          {formatMasteryPercentVi(
                                            weak.afterPercent ?? weak.currentPercent
                                          )}
                                        </MethusBadge>
                                      </div>
                                      <p className="mt-1 text-xs text-[#55585C]">
                                        {weak.recommendation}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                      <Link
                                        href={
                                          weak.practiceLinks[0]?.href ??
                                          `/sv/kiem-tra-tong?subject=${subj.subject}`
                                        }
                                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition hover:bg-[#3A3834]"
                                      >
                                        Ôn tiếp
                                        <ArrowRight className="h-3.5 w-3.5" />
                                      </Link>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </StudentShell>
  );
}
