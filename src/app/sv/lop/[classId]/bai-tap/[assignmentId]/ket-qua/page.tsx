"use client";

import { authenticatedFetch } from "@/lib/services/ai-fetch";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Brain,
  CheckCircle2,
  Clock,
  Cloud,
  Loader2,
  MessageSquareQuote,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { ExamQuestionReviewCard } from "@/components/exam/ExamQuestionReviewCard";
import { InterviewQuestionReviewCard } from "@/components/exam/InterviewReviewWidgets";
import { LatexText } from "@/components/ui/LatexText";
import type { AssignmentModel, SubmissionModel } from "@/lib/models/domain";
import {
  type EssayGradeItem,
  type EssaySubmissionItem,
  SUBMIT_REASON_LEFT_SCREEN,
  applyEqualPointsToEssays,
  evaluateQuizSubmissionDetailed,
  getEssayItemImages,
  getExamScoreAllocation,
  isSectionedExamConfig,
  parseAssignmentExamConfig,
  resolveEssaysForSubmission,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
  resolveSubmissionScoreBreakdown,
} from "@/lib/models/exam";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { essaySubmissionsService, mergeEssayAnswers } from "@/lib/services/essay-submissions";
import { extractErrorMessage, formatDateTimeVi } from "@/lib/utils/format";

function fmtPts(val: number): string {
  return Number(val.toFixed(2)).toString();
}

interface ProvisionalAiGrade {
  aiSuggestedVivaScore: number;
  vivaAiRationale: string | null;
  items: EssayGradeItem[];
  aiEssayTotal: number;
  overallFeedback: string | null;
}

export default function StudentExamResultPage() {
  const params = useParams<{ classId: string; assignmentId: string }>();
  const { classId, assignmentId } = params;
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [assignment, setAssignment] = useState<AssignmentModel | null>(null);
  const [submission, setSubmission] = useState<SubmissionModel | null>(null);
  const [storedEssays, setStoredEssays] = useState<EssaySubmissionItem[]>([]);
  const [provisionalAi, setProvisionalAi] = useState<ProvisionalAiGrade | null>(
    null
  );
  const [isComputingAi, setIsComputingAi] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!profile || !assignmentId) return;
      try {
        const [a, sub] = await Promise.all([
          assignmentsService.getById(assignmentId),
          submissionsService.getByAssignmentAndStudent({
            assignmentId,
            studentId: profile.id,
          }),
        ]);
        if (!active) return;
        if (!a || !sub) {
          toast.showError("Không tìm thấy kết quả bài làm.");
          router.replace(`/sv/lop/${classId}`);
          return;
        }
        const quiz = resolveQuizDataFromSubmission(sub);
        if (quiz && !quiz.interviewCompleted) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`);
          return;
        }
        const storedEssays = await essaySubmissionsService.getBySubmission(sub.id).catch(() => []);
        if (!active) return;
        setAssignment(a);
        setSubmission(sub);
        setStoredEssays(storedEssays);
        setIsLoading(false);

        // Nếu bài nộp cũ chưa có điểm AI tạm thời trong gradingDetails -> tự gọi /api/ai/grade để hiển thị điểm AI chấm
        const cfg = parseAssignmentExamConfig(a);
        const attemptQs = resolveQuestionsForSubmission(cfg, quiz);
        const rawEssays = resolveEssaysForSubmission(cfg, quiz);
        const alloc = getExamScoreAllocation(cfg, a.maxScore, rawEssays);
        const needsAiProvisional =
          sub.score == null &&
          !quiz?.gradingDetails?.finalizedAt &&
          (alloc.vivaMaxScore > 0 || alloc.essayMaxScore > 0) &&
          (quiz?.gradingDetails?.aiSuggestedVivaScore == null ||
            (alloc.essayMaxScore > 0 &&
              (quiz?.gradingDetails?.essayItems?.length ?? 0) === 0));

        if (needsAiProvisional && quiz) {
          setIsComputingAi(true);
          try {
            const evalRes = evaluateQuizSubmissionDetailed(
              quiz,
              attemptQs,
              alloc.objectiveMaxScore,
              {
                examTemplate: cfg.examTemplate,
                mcqMaxScore: alloc.mcqMaxScore,
                trueFalseMaxScore: alloc.trueFalseMaxScore,
                allOrNothingTrueFalse: isSectionedExamConfig(cfg),
              }
            );
            const scaledEssays =
              alloc.essayMaxScore > 0
                ? applyEqualPointsToEssays(rawEssays, alloc.essayMaxScore)
                : rawEssays;

            const res = await authenticatedFetch("/api/ai/grade", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                assignmentTitle: a.title,
                objectiveScore: evalRes.autoScore,
                objectiveMaxScore: alloc.objectiveMaxScore,
                vivaMaxScore: alloc.vivaMaxScore,
                essayMaxScore: alloc.essayMaxScore,
                objectiveQuestionCount: attemptQs.length,
                essayQuestions: scaledEssays,
                essayAnswers: mergeEssayAnswers(storedEssays, quiz.essayAnswers ?? []),
                vivaRecords: quiz.interviewRecords ?? [],
                vivaUnderstandingPct: quiz.vivaUnderstandingPct ?? null,
              }),
            });
            if (res.ok && active) {
              const data = (await res.json()) as {
                aiSuggestedVivaScore?: number;
                vivaAiRationale?: string;
                items?: EssayGradeItem[];
                overallFeedback?: string;
              };
              const items = Array.isArray(data.items) ? data.items : [];
              const aiViva = Number(
                Math.max(
                  0,
                  Math.min(alloc.vivaMaxScore, data.aiSuggestedVivaScore ?? 0)
                ).toFixed(2)
              );
              const aiEssay = Number(
                Math.min(
                  alloc.essayMaxScore,
                  items.reduce(
                    (acc, it) =>
                      acc +
                      (Number.isFinite(it.aiSuggestedScore)
                        ? it.aiSuggestedScore
                        : 0),
                    0
                  )
                ).toFixed(2)
              );
              setProvisionalAi({
                aiSuggestedVivaScore: aiViva,
                vivaAiRationale: data.vivaAiRationale?.trim() || null,
                items,
                aiEssayTotal: aiEssay,
                overallFeedback: data.overallFeedback?.trim() || null,
              });
            }
          } catch {
            // Bỏ qua nếu gọi AI tạm thời thất bại
          } finally {
            if (active) setIsComputingAi(false);
          }
        }
      } catch (error) {
        if (!active) return;
        toast.showError(extractErrorMessage(error));
        router.replace(`/sv/lop/${classId}`);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [assignmentId, classId, profile, router, toast]);

  if (isLoading || !assignment || !submission) {
    return (
      <StudentShell>
        <div className="flex justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-[#1B3B2E]" />
        </div>
      </StudentShell>
    );
  }

  const examConfig = parseAssignmentExamConfig(assignment);
  const quizData = resolveQuizDataFromSubmission(submission);
  const questions = resolveQuestionsForSubmission(examConfig, quizData);
  const rawEssayQuestions = resolveEssaysForSubmission(examConfig, quizData);
  const scoreAlloc = getExamScoreAllocation(
    examConfig,
    assignment.maxScore,
    rawEssayQuestions
  );
  const essayQuestions =
    scoreAlloc.essayMaxScore > 0
      ? applyEqualPointsToEssays(rawEssayQuestions, scoreAlloc.essayMaxScore)
      : rawEssayQuestions;

  const evalResult = quizData
    ? evaluateQuizSubmissionDetailed(
        quizData,
        questions,
        scoreAlloc.objectiveMaxScore,
        {
          examTemplate: examConfig.examTemplate,
          mcqMaxScore: scoreAlloc.mcqMaxScore,
          trueFalseMaxScore: scoreAlloc.trueFalseMaxScore,
          allOrNothingTrueFalse: isSectionedExamConfig(examConfig),
        }
      )
    : null;

  const baseBreakdown = resolveSubmissionScoreBreakdown(
    submission,
    examConfig,
    assignment.maxScore
  );

  // Ghép thêm kết quả AI chấm tạm thời nếu bài nộp cũ chưa lưu sẵn gradingDetails
  const isFinalized = baseBreakdown.isFinalized;
  const totalMax = baseBreakdown.totalMaxScore;
  const objectiveScore = baseBreakdown.objectiveScore;
  const objectiveMax = baseBreakdown.objectiveMaxScore;
  const vivaMax = baseBreakdown.vivaMaxScore;
  const essayMax = baseBreakdown.essayMaxScore;

  const vivaScore =
    baseBreakdown.vivaScore != null
      ? baseBreakdown.vivaScore
      : provisionalAi
        ? provisionalAi.aiSuggestedVivaScore
        : null;
  const essayScore =
    baseBreakdown.essayScore != null
      ? baseBreakdown.essayScore
      : provisionalAi
        ? provisionalAi.aiEssayTotal
        : null;
  const totalScore =
    baseBreakdown.totalScore != null
      ? baseBreakdown.totalScore
      : vivaScore != null || essayScore != null
        ? Number(
            Math.min(
              totalMax,
              objectiveScore + (vivaScore ?? 0) + (essayScore ?? 0)
            ).toFixed(2)
          )
        : null;

  const aiFeedbackText =
    baseBreakdown.aiFeedback || provisionalAi?.overallFeedback || null;
  const vivaAiRationaleText =
    baseBreakdown.vivaAiRationale || provisionalAi?.vivaAiRationale || null;
  const lecturerFeedbackText = baseBreakdown.lecturerFeedback;

  const wasLeftScreen = quizData?.submitReason === SUBMIT_REASON_LEFT_SCREEN;
  const wasAutoSubmitted = quizData?.autoSubmitted ?? false;
  const essayAnswers = mergeEssayAnswers(storedEssays, quizData?.essayAnswers ?? []);
  const interviewRecords = quizData?.interviewRecords ?? [];
  const gradingDetails = quizData?.gradingDetails ?? null;
  const activeEssayGradeItems =
    gradingDetails?.essayItems && gradingDetails.essayItems.length > 0
      ? gradingDetails.essayItems
      : (provisionalAi?.items ?? []);
  const sectionUnderstanding = quizData?.sectionUnderstanding ?? null;
  const vivaFlags = quizData?.vivaFlags ?? [];
  const overallUnderstandingPct =
    quizData?.vivaUnderstandingPct ?? sectionUnderstanding?.overall ?? null;
  const hasSeparateObjectiveSplit =
    scoreAlloc.mcqMaxScore != null || scoreAlloc.trueFalseMaxScore != null;
  const mcqScoreVal = evalResult?.mcqScore ?? quizData?.mcqScore ?? 0;
  const mcqMaxVal = scoreAlloc.mcqMaxScore ?? evalResult?.mcqMaxScore ?? 0;
  const tfScoreVal = evalResult?.trueFalseScore ?? quizData?.trueFalseScore ?? 0;
  const tfMaxVal = scoreAlloc.trueFalseMaxScore ?? evalResult?.trueFalseMaxScore ?? 0;

  return (
    <StudentShell>
      <div className="space-y-5">
        <div>
          <Link
            href={`/sv/lop/${classId}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#50635D] hover:text-[#1B3B2E]"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại lớp học
          </Link>
          <h1 className="mt-2 text-2xl font-extrabold text-[#111827]">
            Kết quả kíp thi
          </h1>
          <p className="text-sm text-[#6B7280]">{assignment.title}</p>
        </div>

        {/* Score Summary Card — Chia làm 3 phần + Tổng điểm rõ ràng */}
        <section className="rounded-2xl border border-[#E2E8E4] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAE7] pb-4">
            <div>
              <p className="text-xs font-extrabold tracking-wider text-[#50635D] uppercase">
                Bảng điểm chi tiết 3 phần
              </p>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Nộp bài lúc {formatDateTimeVi(submission.submittedAt)}
                {wasLeftScreen
                  ? " • Tự nộp do vi phạm Thi Tập trung"
                  : wasAutoSubmitted
                    ? " • Tự động thu bài"
                    : ""}
              </p>
            </div>
            <StatusBadge
              status={baseBreakdown.totalStatus}
              isLoading={isComputingAi && !isFinalized}
            />
          </div>

          {/* 3 phần điểm: Trắc nghiệm | Vấn đáp | Tự luận */}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {/* 1. Điểm trắc nghiệm */}
            <div className="rounded-xl border border-[#C8DEC1] bg-[#EDF6ED]/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#374151]">
                  Điểm trắc nghiệm
                </p>
                <StatusBadge status="Đã chấm" compact />
              </div>
              <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#15803D]">
                {fmtPts(objectiveScore)}{" "}
                <span className="text-sm font-bold text-[#50635D]">
                  / {fmtPts(objectiveMax)}đ
                </span>
              </p>
              {evalResult && evalResult.totalQuestions > 0 && (
                <p className="mt-1 text-[11.5px] text-[#50635D]">
                  {hasSeparateObjectiveSplit
                    ? `P1 TN: ${fmtPts(mcqScoreVal)}/${fmtPts(mcqMaxVal)}đ • P2 Đ/S: ${fmtPts(tfScoreVal)}/${fmtPts(tfMaxVal)}đ`
                    : `Đúng trọn vẹn ${evalResult.correctCount}/${evalResult.totalQuestions} câu (Đã làm ${evalResult.answeredCount}/${evalResult.totalQuestions})`}
                </p>
              )}
            </div>

            {/* 2. % Độ hiểu bài (Vấn đáp AI — tách biệt điểm làm bài gốc) */}
            <div
              className={`rounded-xl border p-4 ${
                baseBreakdown.vivaStatus === "Đã chấm"
                  ? "border-[#C8DEC1] bg-[#EDF6ED]/60"
                  : "border-[#BFDBFE] bg-[#EFF6FF]/60"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-bold text-[#374151]">
                  {vivaMax > 0 ? "Điểm vấn đáp" : "% Độ hiểu bài (Vấn đáp AI)"}
                </p>
                <StatusBadge
                  status={baseBreakdown.vivaStatus}
                  compact
                  isLoading={isComputingAi && vivaScore == null}
                />
              </div>
              {vivaMax > 0 ? (
                <p
                  className={`mt-2 text-2xl font-extrabold tracking-tight ${
                    baseBreakdown.vivaStatus === "Đã chấm"
                      ? "text-[#15803D]"
                      : "text-[#1D4ED8]"
                  }`}
                >
                  {vivaScore != null ? fmtPts(vivaScore) : "--"}{" "}
                  <span className="text-sm font-bold text-[#50635D]">
                    / {fmtPts(vivaMax)}đ
                  </span>
                </p>
              ) : (
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#1D4ED8]">
                  {overallUnderstandingPct != null ? `${overallUnderstandingPct}%` : "--"}
                </p>
              )}
              <p className="mt-1 text-[11.5px] text-[#50635D]">
                {vivaMax > 0
                  ? overallUnderstandingPct != null
                    ? `Mức hiểu bản chất: ${overallUnderstandingPct}%`
                    : "Vấn đáp AI"
                  : "Tách biệt hoàn toàn, không trừ điểm làm bài gốc"}
              </p>
            </div>

            {/* 3. Điểm tự luận */}
            <div
              className={`rounded-xl border p-4 ${
                baseBreakdown.essayStatus === "Đã chấm"
                  ? "border-[#C8DEC1] bg-[#EDF6ED]/60"
                  : "border-[#FDE68A] bg-[#FFFBEB]/70"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-bold text-[#374151]">
                  Điểm tự luận
                </p>
                <StatusBadge
                  status={baseBreakdown.essayStatus}
                  compact
                  isLoading={isComputingAi && essayScore == null}
                />
              </div>
              <p
                className={`mt-2 text-2xl font-extrabold tracking-tight ${
                  baseBreakdown.essayStatus === "Đã chấm"
                    ? "text-[#15803D]"
                    : "text-[#B45309]"
                }`}
              >
                {essayScore != null ? fmtPts(essayScore) : "--"}{" "}
                <span className="text-sm font-bold text-[#50635D]">
                  / {fmtPts(essayMax)}đ
                </span>
              </p>
              <p className="mt-1 text-[11.5px] text-[#50635D]">
                {essayQuestions.length > 0
                  ? `${essayQuestions.length} câu tự luận viết tay (OCR)`
                  : "Không có câu tự luận"}
              </p>
            </div>
          </div>

          {/* Tổng điểm làm bài gốc + Phân rã % Độ hiểu bài & Cờ cảnh báo */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#B7D8BA] bg-[#EDF6ED] px-5 py-4">
            <div>
              <p className="text-sm font-extrabold text-[#111827]">
                Điểm làm bài gốc (thang {fmtPts(totalMax)}đ)
              </p>
              <p className="mt-0.5 text-xs text-[#50635D]">
                {hasSeparateObjectiveSplit
                  ? `= P1 Trắc nghiệm (${fmtPts(mcqScoreVal)}/${fmtPts(mcqMaxVal)}đ) + P2 Đúng/Sai (${fmtPts(tfScoreVal)}/${fmtPts(tfMaxVal)}đ)${essayMax > 0 ? ` + P3 Tự luận (${essayScore != null ? `${fmtPts(essayScore)}đ` : "--"})` : ""}${vivaMax > 0 ? ` + Vấn đáp (${vivaScore != null ? `${fmtPts(vivaScore)}đ` : "--"})` : ""}`
                  : `= Điểm trắc nghiệm (${fmtPts(objectiveScore)}đ) + Điểm vấn đáp (${vivaScore != null ? `${fmtPts(vivaScore)}đ` : "--"}) + Điểm tự luận (${essayScore != null ? `${fmtPts(essayScore)}đ` : "--"})`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge
                status={baseBreakdown.totalStatus}
                isLoading={isComputingAi && totalScore == null}
              />
              <p className="text-3xl font-extrabold tracking-tight text-[#1B3B2E]">
                {totalScore != null ? fmtPts(totalScore) : fmtPts(objectiveScore)}{" "}
                <span className="text-base font-bold text-[#50635D]">
                  / {fmtPts(totalMax)}đ
                </span>
              </p>
            </div>
          </div>

          {(sectionUnderstanding || vivaFlags.length > 0) && (
            <div className="mt-4 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF]/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold tracking-wider text-[#1E3A8A] uppercase">
                  Chỉ số % Độ hiểu bài theo từng phần (tách biệt điểm gốc)
                </p>
                {overallUnderstandingPct != null && (
                  <span className="rounded-full bg-[#1D4ED8] px-3 py-0.5 text-xs font-extrabold text-white">
                    Tổng thể: {overallUnderstandingPct}%
                  </span>
                )}
              </div>
              {sectionUnderstanding && (
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {sectionUnderstanding.mcq != null && (
                    <div className="rounded-lg border border-[#DBEAFE] bg-white px-3 py-2 text-xs">
                      <span className="font-semibold text-[#50635D]">Phần I · Trắc nghiệm:</span>{" "}
                      <strong className="text-[#1D4ED8]">{sectionUnderstanding.mcq}%</strong>
                    </div>
                  )}
                  {sectionUnderstanding.true_false != null && (
                    <div className="rounded-lg border border-[#DBEAFE] bg-white px-3 py-2 text-xs">
                      <span className="font-semibold text-[#50635D]">Phần II · Đúng/Sai:</span>{" "}
                      <strong className="text-[#1D4ED8]">{sectionUnderstanding.true_false}%</strong>
                    </div>
                  )}
                  {sectionUnderstanding.essay != null && (
                    <div className="rounded-lg border border-[#DBEAFE] bg-white px-3 py-2 text-xs">
                      <span className="font-semibold text-[#50635D]">Phần III · Tự luận:</span>{" "}
                      <strong className="text-[#1D4ED8]">{sectionUnderstanding.essay}%</strong>
                    </div>
                  )}
                </div>
              )}
              {vivaFlags.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <p className="text-[11px] font-bold text-[#92400E]">
                    Cờ chẩn đoán gửi Giảng viên ({vivaFlags.length}):
                  </p>
                  {vivaFlags.map((flag, idx) => (
                    <div
                      key={`${flag.itemId}-${flag.code}-${idx}`}
                      className={`rounded-lg border px-3 py-1.5 text-xs ${
                        flag.severity === "high"
                          ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                          : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                      }`}
                    >
                      {flag.messageVi}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {quizData?.interviewCompleted && (
            <div className="mt-4 flex justify-end">
              <Link
                href={`/sv/lop/${classId}/bai-tap/${assignmentId}/xem-van-dap`}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8E4] bg-white px-4 py-2 text-sm font-bold text-[#1B3B2E] transition hover:bg-[#EDF6ED]"
              >
                <Brain className="h-4 w-4" />
                Xem chi tiết bài làm Vấn đáp AI
              </Link>
            </div>
          )}
        </section>

        {/* Xem nhận xét của AI & của Giảng viên */}
        <section className="grid gap-4 md:grid-cols-2">
          {/* Nhận xét của AI */}
          <div className="rounded-2xl border border-[#BFDBFE] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
                  <Sparkles className="h-4 w-4" />
                </span>
                <h2 className="text-[15px] font-extrabold text-[#111827]">
                  Nhận xét của AI
                </h2>
              </div>
              {isComputingAi && (
                <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
              )}
            </div>

            <div className="mt-3 space-y-2 text-sm leading-relaxed text-[#374151]">
              {aiFeedbackText ? (
                <p>{aiFeedbackText}</p>
              ) : (
                <p className="text-xs italic text-[#6B7280]">
                  AI chưa có nhận xét chi tiết cho bài nộp này.
                </p>
              )}
              {vivaAiRationaleText && (
                <p className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF]/60 p-3 text-xs text-[#1E3A8A]">
                  <strong>Chi tiết Vấn đáp AI:</strong> {vivaAiRationaleText}
                </p>
              )}
            </div>
          </div>

          {/* Nhận xét của Giảng viên */}
          <div className="rounded-2xl border border-[#C8DEC1] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDF6ED] text-[#1B3B2E]">
                  {isFinalized ? (
                    <UserCheck className="h-4 w-4" />
                  ) : (
                    <MessageSquareQuote className="h-4 w-4" />
                  )}
                </span>
                <h2 className="text-[15px] font-extrabold text-[#111827]">
                  Nhận xét của Giảng viên
                </h2>
              </div>
              <StatusBadge status={baseBreakdown.totalStatus} compact />
            </div>

            <div className="mt-3 text-sm leading-relaxed text-[#374151]">
              {lecturerFeedbackText ? (
                <p className="whitespace-pre-wrap">{lecturerFeedbackText}</p>
              ) : isFinalized ? (
                <p className="text-xs italic text-[#6B7280]">
                  Giảng viên đã xác nhận chốt điểm bài thi (không có nhận xét bổ
                  sung).
                </p>
              ) : (
                <p className="text-xs italic text-[#6B7280]">
                  Chưa có nhận xét — Bài làm đang ở trạng thái AI chấm tạm thời,
                  chờ Giảng viên kiểm tra và chốt điểm chính thức.
                </p>
              )}
            </div>
          </div>
        </section>

        <div className="space-y-3">
          <h2 className="text-base font-extrabold text-[#111827]">
            Phần I. Trắc nghiệm &amp; Đúng/Sai
          </h2>
          {quizData && questions.length > 0 ? (
            questions.map((q, idx) => (
              <ExamQuestionReviewCard
                key={`${q.number}-${idx}`}
                question={q}
                displayNumber={idx + 1}
                selectedLabel={quizData.answers[String(q.number)]}
                trueFalseSelections={quizData.trueFalseAnswers[String(q.number)]}
              />
            ))
          ) : (
            <div className="rounded-2xl border border-[#E2E8E4] bg-white p-5 text-sm text-[#111827]">
              {submission.content && <p>{submission.content}</p>}
              {submission.fileUrl && (
                <p className="mt-2">Tệp đính kèm: {submission.fileUrl}</p>
              )}
            </div>
          )}
        </div>

        <section className="space-y-3">
          <h2 className="text-base font-extrabold text-[#111827]">
            Phần II. Vấn đáp
          </h2>
          {interviewRecords.length > 0 ? (
            interviewRecords.map((record) => (
              <InterviewQuestionReviewCard key={record.number} record={record} />
            ))
          ) : (
            <p className="rounded-2xl border border-[#E2E8E4] bg-white p-5 text-sm text-[#6B7280]">
              Chưa có dữ liệu vấn đáp cho bài nộp này.
            </p>
          )}
        </section>

        {/* Phần III · Tự luận đã nộp */}
        {essayQuestions.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-base font-extrabold text-[#111827]">
              Phần III · Bài làm Tự luận viết tay ({essayQuestions.length} câu)
            </h2>
            {essayQuestions.map((eq, idx) => {
              const displayNum = questions.length + idx + 1;
              const ans = essayAnswers.find(
                (a) => a.questionNumber === eq.number
              );
              const gradedItem = activeEssayGradeItems.find(
                (g) => g.questionNumber === eq.number
              );
              return (
                <div
                  key={eq.number}
                  className="rounded-2xl border border-[#E2E8E4] bg-white p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold tracking-wider text-[#1B3B2E] uppercase">
                      CÂU {displayNum} ({eq.maxPoints} ĐIỂM)
                    </p>
                    {gradedItem ? (
                      isFinalized ? (
                        <span className="rounded-lg border border-[#C8DEC1] bg-[#EDF6ED] px-2.5 py-0.5 text-xs font-extrabold text-[#15803D]">
                          Điểm chốt: {fmtPts(gradedItem.lecturerScore)}/
                          {fmtPts(eq.maxPoints)}đ (Đã chấm)
                        </span>
                      ) : (
                        <span className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-bold text-[#B45309]">
                          AI chấm: {fmtPts(gradedItem.aiSuggestedScore)}/
                          {fmtPts(eq.maxPoints)}đ · Chờ GV chốt
                        </span>
                      )
                    ) : (
                      <span className="rounded-lg bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#B45309]">
                        AI chấm, chờ Giảng viên chốt
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-sm font-normal text-[#111827]">
                    <LatexText text={eq.question} />
                  </div>

                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    {(() => {
                      const ansImages = getEssayItemImages(ans);
                      return (
                        <div className="rounded-xl border border-[#E2E8E4] bg-[#FAFBF9] p-3">
                          <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-[#6B7280]">
                            <span>
                              Ảnh bài viết tay đã nộp ({ansImages.length} ảnh)
                            </span>
                            {ansImages.some(
                              (i) => i.storageProvider === "supabase"
                            ) && (
                              <span className="inline-flex items-center gap-1 text-[#1B3B2E]">
                                <Cloud className="h-3 w-3" /> Cloud
                              </span>
                            )}
                          </div>
                          {ansImages.length > 0 ? (
                            <div
                              className={`grid gap-2 ${
                                ansImages.length > 1
                                  ? "grid-cols-2"
                                  : "grid-cols-1"
                              }`}
                            >
                              {ansImages.map((img, imgIdx) => (
                                <a
                                  key={img.id || imgIdx}
                                  href={img.imageUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="relative block overflow-hidden rounded-lg border border-[#DCE4DF] bg-white"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={img.imageUrl}
                                    alt={`Bài tự luận Câu ${displayNum} - Ảnh ${imgIdx + 1}`}
                                    className="max-h-48 w-full object-contain"
                                  />
                                  {ansImages.length > 1 && (
                                    <span className="absolute top-1.5 left-1.5 rounded bg-[#1B3B2E]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                      Ảnh {imgIdx + 1}
                                    </span>
                                  )}
                                </a>
                              ))}
                            </div>
                          ) : (
                            <p className="py-6 text-center text-xs text-[#9CA3AF]">
                              Chưa tải ảnh
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    <div className="rounded-xl border border-[#C8DEC1] bg-[#EDF6ED]/40 p-3">
                      <p className="mb-2 text-[11px] font-bold text-[#15803D]">
                        Bản đọc công thức OCR đã xác nhận
                      </p>
                      <div className="rounded-lg border border-[#E5EAE7] bg-white p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[#111827]">
                        {ans?.ocrText?.trim() || "(Không có nội dung OCR)"}
                      </div>
                      {gradedItem?.aiRationale && (
                        <p className="mt-2 text-xs text-[#50635D]">
                          {gradedItem.aiRationale}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}

function StatusBadge({
  status,
  compact = false,
  isLoading = false,
}: {
  status: "Đã chấm" | "AI chấm, chờ Giảng viên chốt";
  compact?: boolean;
  isLoading?: boolean;
}) {
  const isDone = status === "Đã chấm";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-bold ${
        compact ? "px-2 py-0.5 text-[10.5px]" : "px-2.5 py-1 text-xs"
      } ${
        isDone
          ? "border-[#B7D8BA] bg-[#EDF6ED] text-[#15803D]"
          : "border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]"
      }`}
    >
      {isLoading ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : isDone ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <Clock className="h-3 w-3" />
      )}
      <span>{status}</span>
    </span>
  );
}
