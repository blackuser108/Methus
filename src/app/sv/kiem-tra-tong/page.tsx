"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { LatexText } from "@/components/ui/LatexText";
import { MethusBadge, MethusButton } from "@/components/ui/MethusKit";
import {
  MascotClawBlack,
  MascotDomeLime,
  PuzzleLockBlue,
  PuzzleLockLime,
} from "@/components/ui/MethusMascots";
import { Modal } from "@/components/ui/Modal";
import { formatMasteryPercentVi } from "@/lib/learning/mastery-engine.mjs";
import { isTrackedSubject, type SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type { PublicComprehensiveQuestion } from "@/lib/learning/comprehensive-builder.mjs";
import type {
  StoredComprehensiveAttempt,
  StudentLearningOverviewPayload,
} from "@/lib/learning/types";
import { learningApi } from "@/lib/services/learning-api";
import { extractErrorMessage, formatDateTimeVi } from "@/lib/utils/format";

type AnswerValue = string | Record<string, string | null> | null;

function isGroupedTrueFalse(
  q: PublicComprehensiveQuestion
): q is PublicComprehensiveQuestion & { options: { statements: Array<{ label: string; text: string }> } } {
  return (
    q.submissionType === "true_false" &&
    q.options != null &&
    !Array.isArray(q.options) &&
    Array.isArray(q.options.statements)
  );
}

function isQuestionAnswered(q: PublicComprehensiveQuestion, val: AnswerValue | undefined): boolean {
  if (!val) return false;
  if (isGroupedTrueFalse(q)) {
    if (typeof val !== "object") return false;
    return q.options.statements.some((st) => Boolean(val[st.label]));
  }
  return typeof val === "string" && val.trim().length > 0;
}

function formatSubmittedAnswerVi(val: AnswerValue | undefined): string {
  if (!val) return "Chưa chọn";
  if (typeof val === "string") {
    if (val === "true") return "Đúng";
    if (val === "false") return "Sai";
    return val;
  }
  const parts = Object.entries(val)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}: ${v === "true" ? "Đúng" : "Sai"}`);
  return parts.length > 0 ? parts.join(" · ") : "Chưa chọn";
}

function ComprehensiveTestContent() {
  const { profile } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const attemptParam = searchParams.get("attempt");
  const subjectParam = searchParams.get("subject");
  const preferredSubject: SubjectId | null = isTrackedSubject(subjectParam)
    ? subjectParam
    : null;

  const [overview, setOverview] = useState<StudentLearningOverviewPayload | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<StoredComprehensiveAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [startingSubject, setStartingSubject] = useState<SubjectId | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const ov = await learningApi.getOverview();
      setOverview(ov);

      if (attemptParam) {
        try {
          const res = await learningApi.getComprehensiveAttempt(attemptParam);
          setActiveAttempt(res.attempt);
          setAnswers(res.attempt.answers ?? {});
        } catch (err) {
          toast.showError(extractErrorMessage(err));
          setActiveAttempt(null);
        }
      } else {
        setActiveAttempt(null);
      }
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [attemptParam, profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleStartTest = async (subject: SubjectId, forceNew = false) => {
    setStartingSubject(subject);
    try {
      const res = await learningApi.startComprehensiveTest({ subject, forceNew });
      setActiveAttempt(res.attempt);
      setAnswers(res.attempt.answers ?? {});
      router.replace(`/sv/kiem-tra-tong?attempt=${res.attempt.id}`);
      toast.showSuccess(
        res.resumed
          ? `Tiếp tục ${res.attempt.title}.`
          : `Đã tạo ${res.attempt.title} (${res.attempt.questions.length} câu).`
      );
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setStartingSubject(null);
    }
  };

  const handleSubmitTest = async () => {
    if (!activeAttempt) return;
    setSubmitting(true);
    setConfirmSubmitOpen(false);
    try {
      const res = await learningApi.submitComprehensiveTest({
        attemptId: activeAttempt.id,
        answers,
      });
      setActiveAttempt(res.attempt);
      setOverview(res.overview);
      toast.showSuccess("Đã nộp và chấm bài kiểm tra tổng! Tiến độ Trước / Sau đã cập nhật.");
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const setScalarAnswer = (questionId: string, val: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
  };

  const setGroupSubAnswer = (questionId: string, label: string, val: "true" | "false") => {
    setAnswers((prev) => {
      const existing = prev[questionId];
      const map: Record<string, string | null> =
        existing && typeof existing === "object" ? { ...existing } : {};
      map[label] = val;
      return { ...prev, [questionId]: map };
    });
  };

  if (!profile) return null;

  // =========================================================================
  // VIEW A: ACTIVE TEST OR GRADED RESULT
  // =========================================================================
  if (activeAttempt) {
    const isSubmitted =
      activeAttempt.status === "submitted" && activeAttempt.gradingResult != null;
    const gr = activeAttempt.gradingResult;
    const answeredCount = activeAttempt.questions.filter((q) =>
      isQuestionAnswered(q, answers[q.id])
    ).length;
    const unansweredCount = activeAttempt.questions.length - answeredCount;
    const subjectBundle = overview?.subjects.find((s) => s.subject === activeAttempt.subject);

    return (
      <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Link
                href="/sv/kiem-tra-tong"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveAttempt(null);
                  router.push("/sv/kiem-tra-tong");
                }}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-[#55585C] hover:text-[#161514]"
              >
                <ArrowLeft className="h-4 w-4" />
                Chọn môn kiểm tra tổng
              </Link>
              <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#161514]">
                {activeAttempt.title}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <MethusBadge tone="dark">{activeAttempt.subjectTitle}</MethusBadge>
                <MethusBadge tone="pink">
                  {activeAttempt.selectionSummary.weakGapCount} câu lỗ hổng ưu tiên
                </MethusBadge>
                <MethusBadge tone="cyan">
                  {activeAttempt.selectionSummary.coverageCount} câu phủ chuyên đề khác
                </MethusBadge>
                {activeAttempt.startedEarly && (
                  <MethusBadge tone="cream">Chủ động làm sớm</MethusBadge>
                )}
              </div>
            </div>

            {!isSubmitted && (
              <div className="flex items-center gap-2.5">
                <span className="rounded-full border border-[#E9EAE5] bg-white px-4 py-2 text-xs font-extrabold text-[#161514]">
                  Đã chọn {answeredCount}/{activeAttempt.questions.length} câu
                </span>
                <MethusButton
                  disabled={submitting}
                  onClick={() => {
                    if (unansweredCount > 0) setConfirmSubmitOpen(true);
                    else void handleSubmitTest();
                  }}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Nộp &amp; chấm bài
                </MethusButton>
              </div>
            )}
          </div>

          {/* GRADED RESULT VIEW */}
          {isSubmitted && gr ? (
            <div className="space-y-6">
              {/* Hero Result Card */}
              <section className="methus-dark-hero relative flex flex-col justify-between gap-6 overflow-hidden rounded-[24px] p-6 text-white sm:flex-row sm:items-center sm:p-8">
                <div className="relative z-10 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <MethusBadge tone="lime">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Chấm hoàn tất trên máy chủ
                    </MethusBadge>
                    <MethusBadge tone="cream">{gr.masteryLabel}</MethusBadge>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-6">
                    <div>
                      <p className="text-xs font-semibold text-white/75">Mức hiểu bài này</p>
                      <p className="text-4xl font-extrabold text-[#CBF71F] sm:text-5xl">
                        {formatMasteryPercentVi(
                          gr.understandingPercent,
                          gr.understandingStatus
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white/75">Điểm quy đổi</p>
                      <p className="font-mono text-3xl font-extrabold text-white sm:text-4xl">
                        {gr.scoreEarned}/{gr.scoreMax}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs font-semibold text-white/90">
                    <span>Đúng: {gr.correctCount}</span>
                    <span>· Sai: {gr.wrongCount}</span>
                    <span>· Bỏ trống: {gr.unansweredCount}</span>
                    <span>· Nộp lúc: {formatDateTimeVi(activeAttempt.submittedAt)}</span>
                  </div>
                </div>
                <div className="relative z-10 flex shrink-0 items-center gap-2" aria-hidden="true">
                  <MascotDomeLime size={84} />
                  <PuzzleLockLime size={76} />
                </div>
              </section>

              {/* Topic Breakdown & Before/After Impact */}
              <div className="grid gap-6 lg:grid-cols-12">
                <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-6 lg:col-span-7">
                  <h2 className="text-lg font-extrabold text-[#161514]">
                    Kết quả theo chuyên đề trong bài này
                  </h2>
                  <div className="mt-4 space-y-3">
                    {gr.topicBreakdown.map((t) => (
                      <div
                        key={t.topicId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[#F8F9F4] px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#161514]">{t.topicLabel}</p>
                          <p className="text-xs text-[#55585C]">
                            Đánh giá {t.evaluated}/{t.planned} câu
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-extrabold text-[#161514]">
                            {formatMasteryPercentVi(t.percent, t.status)}
                          </span>
                          <MethusBadge
                            tone={
                              t.status === "insufficient_data"
                                ? "outline"
                                : (t.percent ?? 0) < 50
                                  ? "pink"
                                  : (t.percent ?? 0) < 70
                                    ? "yellow"
                                    : "lime"
                            }
                          >
                            {t.label}
                          </MethusBadge>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="flex flex-col justify-between gap-4 rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-6 lg:col-span-5">
                  <div className="space-y-3">
                    <h2 className="text-lg font-extrabold text-[#161514]">
                      Cập nhật đối chiếu Trước / Sau
                    </h2>
                    {subjectBundle?.beforeAfter.hasComparison ? (
                      <>
                        <p className="text-sm text-[#55585C]">
                          {subjectBundle.beforeAfter.message}
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-[16px] bg-[#F8F9F4] p-3.5">
                            <p className="text-xs font-bold text-[#55585C]">Trước</p>
                            <p className="mt-1 font-mono text-xl font-extrabold text-[#161514]">
                              {formatMasteryPercentVi(
                                subjectBundle.beforeAfter.overallBeforePercent,
                                "measured"
                              )}
                            </p>
                          </div>
                          <div className="rounded-[16px] bg-[#F2FFC4] p-3.5">
                            <p className="text-xs font-bold text-[#4D6300]">Sau (mới nhất)</p>
                            <p className="mt-1 font-mono text-xl font-extrabold text-[#161514]">
                              {formatMasteryPercentVi(
                                subjectBundle.beforeAfter.overallAfterPercent,
                                "measured"
                              )}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs font-semibold text-[#161514]">
                          {subjectBundle.beforeAfter.improvedTopicsCount} chuyên đề tiến bộ ·{" "}
                          {subjectBundle.beforeAfter.remainingWeaknesses.length} điểm yếu còn lại
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-[#55585C]">
                        {subjectBundle?.beforeAfter.message ??
                          "Kết quả này đã được lưu làm mốc đo. Hoàn thành thêm mốc thứ 2 để mở bảng đối chiếu Trước / Sau."}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Link
                      href="/sv/on-tap"
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition hover:bg-[#3A3834]"
                    >
                      Xem Bản đồ &amp; Lịch FSRS
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <MethusButton
                      variant="outline"
                      size="sm"
                      disabled={startingSubject != null}
                      onClick={() => void handleStartTest(activeAttempt.subject, true)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Làm bài mới
                    </MethusButton>
                  </div>
                </section>
              </div>

              {/* Per-Question Safe Review (NO secret keys or rubrics!) */}
              <section className="space-y-3">
                <h2 className="text-lg font-extrabold text-[#161514]">
                  Chi tiết từng câu ({gr.itemResults.length})
                </h2>
                <div className="space-y-3">
                  {activeAttempt.questions.map((q) => {
                    const res = gr.itemResults.find((r) => r.questionId === q.id);
                    const isRight = res?.isCorrect === true;
                    const isWrong = res?.status === "scored" && res.isCorrect === false;
                    return (
                      <article
                        key={q.id}
                        className={`rounded-[20px] border bg-white p-5 ${
                          isWrong
                            ? "border-[#F9A8D4]"
                            : isRight
                              ? "border-[#BCE39D]"
                              : "border-[#E9EAE5]"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-[#161514] px-3 py-1 text-xs font-bold text-white">
                              Câu {q.position}
                            </span>
                            <MethusBadge
                              tone={q.selectionBucket === "weak_gap" ? "pink" : "cyan"}
                            >
                              {q.selectionBucket === "weak_gap" ? "Lỗ hổng ưu tiên" : "Phủ chuyên đề"}
                            </MethusBadge>
                            <span className="text-xs font-bold text-[#55585C]">
                              {q.topicLabel}
                            </span>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                              isRight
                                ? "bg-[#CBF71F] text-[#161514]"
                                : isWrong
                                  ? "bg-[#FFD6F5] text-[#9D174D]"
                                  : "bg-[#F8F9F4] text-[#55585C]"
                            }`}
                          >
                            {isRight ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : isWrong ? (
                              <XCircle className="h-3.5 w-3.5" />
                            ) : (
                              <HelpCircle className="h-3.5 w-3.5" />
                            )}
                            {res?.status === "not_attempted"
                              ? "Chưa chọn"
                              : res?.status === "unverifiable"
                                ? "Chưa xác minh"
                                : isRight
                                  ? `Đúng (+${res?.earnedPoints}đ)`
                                  : `Chưa đúng (${res?.earnedPoints ?? 0}/${res?.maxPoints ?? q.maxPoints}đ)`}
                          </span>
                        </div>

                        <div className="mt-3 text-sm leading-relaxed text-[#161514]">
                          <LatexText text={q.problemText} />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#F8F9F4] px-3.5 py-2.5 text-xs">
                          <span>
                            <strong>Bạn đã chọn:</strong>{" "}
                            <span className="font-bold text-[#161514]">
                              {formatSubmittedAnswerVi(res?.submittedAnswer)}
                            </span>
                          </span>
                          <span className="text-[#55585C]">{res?.feedback}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
            /* ACTIVE TAKING VIEW */
            <div className="space-y-5">
              {/* Palette */}
              <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
                <p className="text-xs font-bold text-[#55585C]">
                  Điều hướng nhanh câu hỏi · Câu tô hồng thuộc chuyên đề lỗ hổng ưu tiên
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {activeAttempt.questions.map((q) => {
                    const done = isQuestionAnswered(q, answers[q.id]);
                    return (
                      <a
                        key={q.id}
                        href={`#comp-q-${q.position}`}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-full border text-xs font-extrabold transition ${
                          done
                            ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                            : q.selectionBucket === "weak_gap"
                              ? "border-[#F9A8D4] bg-[#FFF1FA] text-[#9D174D]"
                              : "border-[#E9EAE5] bg-[#F8F9F4] text-[#55585C]"
                        }`}
                      >
                        {q.position}
                      </a>
                    );
                  })}
                </div>
              </div>

              {/* Questions */}
              <div className="space-y-4">
                {activeAttempt.questions.map((q) => {
                  const currentVal = answers[q.id];
                  const grouped = isGroupedTrueFalse(q);
                  const choiceList = Array.isArray(q.options)
                    ? q.options
                    : q.submissionType === "true_false"
                      ? [
                          { label: "true", text: "Đúng" },
                          { label: "false", text: "Sai" },
                        ]
                      : [];

                  return (
                    <article
                      id={`comp-q-${q.position}`}
                      key={q.id}
                      className="scroll-mt-24 rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#161514] px-3 py-1 text-xs font-bold text-[#CBF71F]">
                            Câu {q.position}
                          </span>
                          <MethusBadge
                            tone={q.selectionBucket === "weak_gap" ? "pink" : "cyan"}
                          >
                            {q.selectionBucket === "weak_gap"
                              ? "Trúng lỗ hổng"
                              : "Phủ chuyên đề"}
                          </MethusBadge>
                          <span className="text-xs font-bold text-[#55585C]">
                            {q.topicLabel}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-bold text-[#55585C]">
                          {q.maxPoints} điểm
                        </span>
                      </div>

                      <div className="mt-3.5 text-[15px] font-semibold leading-relaxed text-[#161514]">
                        <LatexText text={q.problemText} />
                      </div>

                      {grouped ? (
                        <div className="mt-4 space-y-2.5">
                          {q.options.statements.map((st) => {
                            const subPick =
                              currentVal && typeof currentVal === "object"
                                ? currentVal[st.label]
                                : null;
                            return (
                              <div
                                key={st.label}
                                className="rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5"
                              >
                                <div className="text-sm text-[#161514]">
                                  <LatexText
                                    text={st.text}
                                    prefix={<strong className="mr-1">Ý {st.label}.</strong>}
                                  />
                                </div>
                                <div className="mt-2.5 flex flex-wrap gap-2">
                                  {(
                                    [
                                      { val: "true", label: "Đúng" },
                                      { val: "false", label: "Sai" },
                                    ] as const
                                  ).map((opt) => {
                                    const picked = subPick === opt.val;
                                    return (
                                      <button
                                        key={opt.val}
                                        type="button"
                                        onClick={() =>
                                          setGroupSubAnswer(q.id, st.label, opt.val)
                                        }
                                        className={`h-9 rounded-full border px-4 text-xs font-bold transition ${
                                          picked
                                            ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                                            : "border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514]"
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                          {choiceList.map((opt) => {
                            const picked = currentVal === opt.label;
                            const isTf = opt.label === "true" || opt.label === "false";
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => setScalarAnswer(q.id, opt.label)}
                                className={`flex min-h-[52px] items-center gap-3 rounded-[16px] border px-4 py-3 text-left text-sm transition ${
                                  picked
                                    ? "border-[#161514] bg-[#F2FFC4] font-bold text-[#161514]"
                                    : "border-[#E9EAE5] bg-[#F8F9F4] text-[#161514] hover:border-[#161514] hover:bg-white"
                                }`}
                              >
                                <span
                                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold ${
                                    picked
                                      ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                                      : "border-[#D5D7CF] bg-white text-[#161514]"
                                  }`}
                                >
                                  {isTf ? (opt.label === "true" ? "Đ" : "S") : opt.label}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <LatexText text={opt.text} />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Sticky Submit Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-[#E9EAE5] bg-white p-5">
                <p className="text-sm text-[#55585C]">
                  Đã trả lời{" "}
                  <strong className="text-[#161514]">
                    {answeredCount}/{activeAttempt.questions.length}
                  </strong>{" "}
                  câu · Đáp án và chấm điểm thực hiện hoàn toàn trên máy chủ.
                </p>
                <MethusButton
                  disabled={submitting}
                  onClick={() => {
                    if (unansweredCount > 0) setConfirmSubmitOpen(true);
                    else void handleSubmitTest();
                  }}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Nộp bài kiểm tra tổng
                  <ArrowRight className="h-4 w-4" />
                </MethusButton>
              </div>
            </div>
          )}
        </div>

        {/* Confirm Submit Modal */}
        <Modal
          open={confirmSubmitOpen}
          onClose={() => setConfirmSubmitOpen(false)}
          title="Xác nhận nộp Bài kiểm tra tổng"
          footer={
            <>
              <MethusButton
                variant="ghost"
                size="sm"
                onClick={() => setConfirmSubmitOpen(false)}
              >
                Quay lại làm tiếp
              </MethusButton>
              <MethusButton
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitTest()}
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Vẫn nộp bài
              </MethusButton>
            </>
          }
        >
          <p className="text-sm text-[#55585C]">
            Bạn còn <strong className="text-[#161514]">{unansweredCount} câu chưa chọn</strong>. Các
            câu bỏ trống sẽ được ghi nhận là <em>Chưa làm</em> (không tính vào mẫu số mức hiểu),
            còn các câu đã chọn sẽ được chấm ngay trên máy chủ.
          </p>
        </Modal>
      </StudentShell>
    );
  }

  // =========================================================================
  // VIEW B: SUBJECT SELECTION HUB (Giải tích 1 & Đại số tuyến tính)
  // =========================================================================
  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
              Bài kiểm tra tổng theo môn
            </h1>
            <p className="mt-1.5 text-sm text-[#55585C]">
              Đề kiểm tra tổng riêng cho <strong className="text-[#161514]">Giải tích 1</strong> và{" "}
              <strong className="text-[#161514]">Đại số tuyến tính</strong> — ưu tiên chuyên đề
              từng hổng kết hợp câu phủ các chuyên đề khác để đo tiến bộ Trước / Sau.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/sv/on-tap"
              className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
            >
              <Target className="h-4 w-4" />
              Bản đồ lỗ hổng &amp; FSRS
            </Link>
            <Link
              href="/sv/lich-su"
              className="inline-flex h-11 items-center gap-2 rounded-full border border-[#E9EAE5] bg-white px-5 text-sm font-bold text-[#161514] transition hover:border-[#161514]"
            >
              <History className="h-4 w-4" />
              Lịch sử đề
            </Link>
          </div>
        </div>

        {/* Info Banner */}
        <section className="flex flex-col items-start justify-between gap-4 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#161514]">
              <Sparkles className="h-3.5 w-3.5" />
              Cơ chế sinh đề thông minh &amp; bảo mật máy chủ
            </p>
            <h2 className="text-lg font-extrabold text-[#161514] sm:text-xl">
              Gợi ý làm sau khi đã có mốc đầu vào &amp; ôn chuyên đề ưu tiên — vẫn cho phép làm sớm!
            </h2>
            <p className="max-w-2xl text-xs text-[#161514]/85 sm:text-sm">
              Khi môn đã có lỗ hổng, bài kiểm tra tổng tự động tập trung ~65% câu vào các chuyên đề
              yếu và ~35% câu phủ chuyên đề còn lại. Mọi đáp án và tiêu chí chấm giữ kín trên máy
              chủ.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <PuzzleLockBlue size={72} />
            <MascotClawBlack size={72} />
          </div>
        </section>

        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : !overview ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-8 text-center">
            <MethusButton onClick={() => void loadData()}>Tải lại</MethusButton>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {overview.subjects.map((subj) => {
              const ready = subj.comprehensiveReadiness;
              const isPreferred = preferredSubject === subj.subject;
              const inProgress = subj.recentComprehensiveAttempts.find(
                (a) => a.status === "in_progress"
              );
              const isStarting = startingSubject === subj.subject;

              return (
                <article
                  key={subj.subject}
                  className={`flex flex-col justify-between gap-5 rounded-[24px] border bg-white p-6 ${
                    isPreferred
                      ? "border-[#161514] ring-2 ring-[#CBF71F]"
                      : "border-[#E9EAE5]"
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <MethusBadge tone="dark">{subj.shortLabel}</MethusBadge>
                          <MethusBadge
                            tone={
                              ready.recommended
                                ? "lime"
                                : ready.stage === "review_priority_first"
                                  ? "yellow"
                                  : "cyan"
                            }
                          >
                            {ready.badge}
                          </MethusBadge>
                        </div>
                        <h2 className="mt-2.5 text-2xl font-extrabold text-[#161514]">
                          {subj.title}
                        </h2>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] font-bold uppercase text-[#55585C]">
                          Mức hiểu hiện tại
                        </p>
                        <p className="mt-0.5 font-mono text-2xl font-extrabold text-[#161514]">
                          {formatMasteryPercentVi(
                            subj.mastery.percent,
                            subj.mastery.status
                          )}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`rounded-[16px] p-4 text-xs leading-relaxed ${
                        ready.recommended
                          ? "bg-[#EEFBE8] text-[#161514]"
                          : "bg-[#FFF6E0] text-[#161514]"
                      }`}
                    >
                      <p className="flex items-start gap-2 font-semibold">
                        {ready.recommended ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                        )}
                        <span>{ready.reason}</span>
                      </p>
                    </div>

                    {/* Targeted Weak Gaps Preview */}
                    <div>
                      <p className="text-xs font-extrabold text-[#161514]">
                        Chuyên đề lỗ hổng sẽ ưu tiên kiểm tra ({subj.priorityGaps.length}):
                      </p>
                      {subj.priorityGaps.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {subj.priorityGaps.map((g) => (
                            <MethusBadge key={g.topicId} tone="pink">
                              {g.topicLabel} ({formatMasteryPercentVi(g.percent, "measured")})
                            </MethusBadge>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-[#55585C]">
                          Chưa ghi nhận lỗ hổng cụ thể — đề sẽ phân bổ đều toàn bộ các chuyên đề của{" "}
                          {subj.title} để kiểm tra độ bao phủ.
                        </p>
                      )}
                    </div>

                    {/* Recent attempts of this subject */}
                    {subj.recentComprehensiveAttempts.length > 0 && (
                      <div className="space-y-2 border-t border-[#E9EAE5] pt-3">
                        <p className="text-xs font-bold text-[#55585C]">
                          Các lượt kiểm tra tổng gần đây:
                        </p>
                        <ul className="space-y-1.5">
                          {subj.recentComprehensiveAttempts.slice(0, 3).map((att) => (
                            <li
                              key={att.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#F8F9F4] px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-bold text-[#161514]">{att.title}</p>
                                <p className="text-[11px] text-[#55585C]">
                                  {formatDateTimeVi(att.submittedAt ?? att.createdAt)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                {att.status === "submitted" ? (
                                  <span className="font-mono font-extrabold text-[#161514]">
                                    {formatMasteryPercentVi(att.understandingPercent)}
                                  </span>
                                ) : (
                                  <MethusBadge tone="cyan">Đang làm</MethusBadge>
                                )}
                                <Link
                                  href={`/sv/kiem-tra-tong?attempt=${att.id}`}
                                  className="font-bold text-[#4D6300] hover:underline"
                                >
                                  Mở →
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5 border-t border-[#E9EAE5] pt-4">
                    {inProgress ? (
                      <>
                        <MethusButton
                          disabled={isStarting}
                          onClick={() => void handleStartTest(subj.subject, false)}
                        >
                          {isStarting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Play className="h-4 w-4" />
                          )}
                          Tiếp tục bài đang làm
                        </MethusButton>
                        <MethusButton
                          variant="outline"
                          disabled={isStarting}
                          onClick={() => void handleStartTest(subj.subject, true)}
                        >
                          Tạo đề mới
                        </MethusButton>
                      </>
                    ) : (
                      <MethusButton
                        disabled={isStarting}
                        onClick={() => void handleStartTest(subj.subject, false)}
                      >
                        {isStarting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ClipboardCheck className="h-4 w-4 text-[#CBF71F]" />
                        )}
                        {ready.recommended
                          ? `Bắt đầu Bài kiểm tra tổng ${subj.shortLabel}`
                          : `Chủ động làm sớm (${subj.shortLabel})`}
                      </MethusButton>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}

export default function StudentComprehensiveTestPage() {
  return (
    <Suspense
      fallback={
        <StudentShell>
          <div className="flex justify-center py-20">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        </StudentShell>
      }
    >
      <ComprehensiveTestContent />
    </Suspense>
  );
}
