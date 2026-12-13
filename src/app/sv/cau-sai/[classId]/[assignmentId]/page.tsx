"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpenCheck,
  Brain,
  CheckCircle2,
  HelpCircle,
  Loader2,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { ExamQuestionReviewCard } from "@/components/exam/ExamQuestionReviewCard";
import { InterviewQuestionReviewCard } from "@/components/exam/InterviewReviewWidgets";
import type {
  AssignmentModel,
  ClassModel,
  SubmissionModel,
} from "@/lib/models/domain";
import {
  evaluateQuizSubmission,
  getWrongInterviewRecords,
  getWrongQuestionsFrom,
  isTrueFalseQuestion,
  parseAssignmentExamConfig,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
  resolveSubmissionScore,
} from "@/lib/models/exam";
import { classesService } from "@/lib/services/classes";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { extractErrorMessage, formatDateTimeVi } from "@/lib/utils/format";

type ReviewTab = "all" | "quiz" | "viva";

export default function StudentAssignmentWrongDetailPage() {
  const params = useParams<{ classId: string; assignmentId: string }>();
  const { classId, assignmentId } = params;
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [classModel, setClassModel] = useState<ClassModel | null>(null);
  const [assignment, setAssignment] = useState<AssignmentModel | null>(null);
  const [submission, setSubmission] = useState<SubmissionModel | null>(null);
  const [activeTab, setActiveTab] = useState<ReviewTab>("all");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!profile || !classId || !assignmentId) return;
      try {
        const [cls, a, sub] = await Promise.all([
          classesService.getById(classId),
          assignmentsService.getById(assignmentId),
          submissionsService.getByAssignmentAndStudent({
            assignmentId,
            studentId: profile.id,
          }),
        ]);
        if (!active) return;
        if (!a || !sub) {
          toast.showError("Không tìm thấy dữ liệu bài làm.");
          router.replace(`/sv/cau-sai/${classId}`);
          return;
        }
        setClassModel(cls);
        setAssignment(a);
        setSubmission(sub);
        setIsLoading(false);
      } catch (error) {
        if (!active) return;
        toast.showError(extractErrorMessage(error));
        router.replace(`/sv/cau-sai/${classId}`);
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
        <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
          <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
        </div>
      </StudentShell>
    );
  }

  const examConfig = parseAssignmentExamConfig(assignment);
  const quizData = resolveQuizDataFromSubmission(submission);
  if (!quizData) return null;

  const questions = resolveQuestionsForSubmission(examConfig, quizData);
  const displayNumberByBankId = new Map<number, number>();
  questions.forEach((q, idx) => displayNumberByBankId.set(q.number, idx + 1));

  const wrongQuestions = getWrongQuestionsFrom(quizData, questions);
  const interviewRecords = quizData.interviewRecords;
  const wrongInterviewRecords = getWrongInterviewRecords(quizData);
  const evalResult = evaluateQuizSubmission(
    quizData,
    questions,
    assignment.maxScore
  );
  const effectiveScore = resolveSubmissionScore(
    submission,
    examConfig,
    assignment.maxScore
  );

  const unansweredCount = wrongQuestions.filter((q) => {
    if (isTrueFalseQuestion(q)) {
      const tf = quizData.trueFalseAnswers[String(q.number)];
      return !tf || Object.keys(tf).length === 0;
    }
    return !quizData.answers[String(q.number)]?.trim();
  }).length;
  const pickedWrongCount = wrongQuestions.length - unansweredCount;
  const totalWrongCombined =
    wrongQuestions.length + wrongInterviewRecords.length;
  const accuracyPct =
    questions.length > 0
      ? Math.round((evalResult.correctCount / questions.length) * 100)
      : 100;

  const courseName = classModel?.course?.name.trim() ?? "";
  const classLabel = courseName
    ? `${courseName} · ${classModel?.name ?? ""}`
    : classModel?.name ?? "";

  return (
    <StudentShell>
      <div className="space-y-6">
        <div>
          <Link
            href={`/sv/cau-sai/${classId}`}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#55585C] transition hover:text-[#161514]"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại danh sách bài tập
          </Link>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
            {assignment.title}
          </h1>
          <p className="mt-1 text-sm text-[#55585C]">{classLabel} · Phân tích câu sai</p>
        </div>

        {/* Summary Card (Methus Design System) */}
        <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold text-[#161514] ${
                  totalWrongCombined === 0 ? "bg-[#CBF71F]" : "bg-[#FFD6F5]"
                }`}
              >
                {totalWrongCombined === 0
                  ? "Hoàn hảo · Không có câu sai"
                  : `Tổng ${totalWrongCombined} câu cần ôn lại`}
              </span>
              {submission.submittedAt && (
                <p className="mt-2 text-xs text-[#55585C]">
                  Nộp bài lúc: {formatDateTimeVi(submission.submittedAt)}
                </p>
              )}
            </div>

            {effectiveScore != null && (
              <div className="rounded-[18px] bg-[#161514] px-5 py-3 text-right text-white">
                <p className="text-[11px] font-semibold text-white/70">Điểm bài thi</p>
                <p className="font-mono text-2xl font-extrabold text-[#CBF71F]">
                  {effectiveScore}/{assignment.maxScore}
                </p>
              </div>
            )}
          </div>

          {/* Accuracy bar */}
          {questions.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-bold text-[#55585C]">
                <span>Tỷ lệ đúng trắc nghiệm</span>
                <span className="text-[#161514]">{accuracyPct}%</span>
              </div>
              <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-[#ECEEE8]">
                <div
                  className="h-full rounded-full bg-[#161514]"
                  style={{ width: `${accuracyPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            {questions.length > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F2FFC4] px-3.5 py-1 text-xs font-bold text-[#161514]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                Đúng {evalResult.correctCount}/{questions.length}
              </span>
            )}
            {pickedWrongCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD6F5] px-3.5 py-1 text-xs font-bold text-[#161514]">
                <XCircle className="h-3.5 w-3.5 text-[#DC2626]" />
                Chọn sai {pickedWrongCount}
              </span>
            )}
            {unansweredCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F9F4] px-3.5 py-1 text-xs font-bold text-[#55585C]">
                <HelpCircle className="h-3.5 w-3.5" />
                Chưa chọn {unansweredCount}
              </span>
            )}
            {wrongInterviewRecords.length > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF9FE] px-3.5 py-1 text-xs font-bold text-[#161514]">
                <Brain className="h-3.5 w-3.5 text-[#2457D6]" />
                Vấn đáp AI sai {wrongInterviewRecords.length}/{interviewRecords.length}
              </span>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[#E9EAE5] pt-5">
            <Link
              href={`/sv/lop/${classId}/bai-tap/${assignmentId}/xem-van-dap`}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#161514] px-5 text-xs font-bold text-white transition hover:bg-[#3A3834]"
            >
              <Brain className="h-4 w-4" />
              Xem lại vấn đáp &amp; Đánh giá AI
            </Link>
            <Link
              href="/sv/kip-thi"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
            >
              <BookOpenCheck className="h-4 w-4" />
              Luyện thêm tại Kho đề
            </Link>
          </div>
        </section>

        {/* Interactive Tab Filter */}
        <div className="flex flex-wrap gap-2">
          {([
            ["all", `Tất cả (${totalWrongCombined})`],
            ["quiz", `Trắc nghiệm sai (${wrongQuestions.length})`],
            ["viva", `Vấn đáp AI sai (${wrongInterviewRecords.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`h-10 rounded-full px-4 text-xs font-bold transition ${
                activeTab === key
                  ? "bg-[#161514] text-white"
                  : "border border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514] hover:text-[#161514]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Wrong Quiz Questions */}
        {(activeTab === "all" || activeTab === "quiz") && (
          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-[#161514]">
              Câu trắc nghiệm sai ({wrongQuestions.length})
            </h2>
            {wrongQuestions.length === 0 ? (
              <div className="flex items-center gap-3 rounded-[24px] border border-[#E9EAE5] bg-[#F2FFC4] p-5">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-[#161514]" />
                <p className="text-sm font-bold text-[#161514]">
                  Tuyệt vời! Bạn không làm sai câu trắc nghiệm nào trong bài này.
                </p>
              </div>
            ) : (
              wrongQuestions.map((q) => (
                <ExamQuestionReviewCard
                  key={q.number}
                  question={q}
                  displayNumber={displayNumberByBankId.get(q.number) ?? q.number}
                  selectedLabel={quizData.answers[String(q.number)]}
                  trueFalseSelections={quizData.trueFalseAnswers[String(q.number)]}
                />
              ))
            )}
          </section>
        )}

        {/* Wrong Interview Questions */}
        {(activeTab === "all" || activeTab === "viva") && (
          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-[#161514]">
              Câu vấn đáp AI sai ({wrongInterviewRecords.length})
            </h2>
            {interviewRecords.length === 0 ? (
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5">
                <div className="flex items-center gap-2">
                  <Brain className="h-5 w-5 text-[#161514]" />
                  <h3 className="text-sm font-bold text-[#161514]">
                    Chưa có câu hỏi vấn đáp nào được ghi nhận cho bài này.
                  </h3>
                </div>
              </div>
            ) : wrongInterviewRecords.length === 0 ? (
              <div className="flex items-center gap-3 rounded-[24px] border border-[#E9EAE5] bg-[#F2FFC4] p-5">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-[#161514]" />
                <p className="text-sm font-bold text-[#161514]">
                  Tuyệt vời! Bạn đã vượt qua toàn bộ câu hỏi vấn đáp AI.
                </p>
              </div>
            ) : (
              wrongInterviewRecords.map((record, idx) => (
                <InterviewQuestionReviewCard
                  key={`${record.number ?? idx}-${idx}`}
                  record={record}
                />
              ))
            )}
          </section>
        )}
      </div>
    </StudentShell>
  );
}
