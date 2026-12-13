"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  Loader2,
  Lock,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import {
  type AssignmentModel,
  type ClassModel,
  type SubmissionModel,
  getClassCodeLabel,
} from "@/lib/models/domain";
import {
  evaluateQuizSubmission,
  getWrongInterviewRecords,
  getWrongQuestionsFrom,
  parseAssignmentExamConfig,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
  resolveSubmissionScore,
  sortAssignmentsByCreatedAt,
} from "@/lib/models/exam";
import { classesService } from "@/lib/services/classes";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { extractErrorMessage } from "@/lib/utils/format";

export default function StudentClassWrongAssignmentsPage() {
  const params = useParams<{ classId: string }>();
  const classId = params.classId;
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [classModel, setClassModel] = useState<ClassModel | null>(null);
  const [assignments, setAssignments] = useState<AssignmentModel[]>([]);
  const [subsByAssignment, setSubsByAssignment] = useState<
    Record<string, SubmissionModel>
  >({});
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!profile || !classId) return;
    setIsLoading(true);
    try {
      const [cls, assignList, subList] = await Promise.all([
        classesService.getById(classId),
        assignmentsService.getByClass(classId),
        submissionsService.getByStudent(profile.id),
      ]);
      setClassModel(cls);
      setAssignments(sortAssignmentsByCreatedAt(assignList));
      setSubsByAssignment(
        Object.fromEntries(subList.map((s) => [s.assignmentId, s]))
      );
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [classId, profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const courseName = classModel?.course?.name.trim() ?? "";
  const titleText =
    courseName ||
    (classModel ? `Mã lớp ${getClassCodeLabel(classModel)}` : "Câu sai");

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-6">
        <div>
          <Link
            href="/sv/cau-sai"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#55585C] transition hover:text-[#161514]"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại danh sách lớp
          </Link>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
            {titleText}
          </h1>
          {classModel && (
            <p className="mt-1 text-sm text-[#55585C]">
              Mã lớp {getClassCodeLabel(classModel)} · {classModel.name} · HK{" "}
              {classModel.semester}
            </p>
          )}
        </div>

        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : assignments.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            Lớp học chưa có bài tập / kíp thi nào.
          </div>
        ) : (
          <div className="space-y-4">
            {assignments.map((assignment, idx) => {
              const config = parseAssignmentExamConfig(assignment);
              const sub = subsByAssignment[assignment.id];
              const quizData = sub ? resolveQuizDataFromSubmission(sub) : null;
              const interviewCompleted = quizData?.interviewCompleted === true;
              const canViewWrong = Boolean(
                sub &&
                  interviewCompleted &&
                  quizData &&
                  config.questions.length > 0
              );

              const examQuestions = resolveQuestionsForSubmission(
                config,
                quizData
              );
              const wrongCount =
                canViewWrong && quizData
                  ? getWrongQuestionsFrom(quizData, examQuestions).length
                  : 0;
              const wrongInterviewCount = getWrongInterviewRecords(quizData).length;
              const totalQuestions = examQuestions.length;
              const evalResult =
                canViewWrong && quizData
                  ? evaluateQuizSubmission(
                      quizData,
                      examQuestions,
                      assignment.maxScore
                    )
                  : null;
              const effectiveScore = sub
                ? resolveSubmissionScore(sub, config, assignment.maxScore)
                : null;
              const accuracyPct =
                evalResult && totalQuestions > 0
                  ? Math.round((evalResult.correctCount / totalQuestions) * 100)
                  : null;

              let badgeBg = "bg-[#F8F9F4] text-[#55585C]";
              let statusText = "Chưa tham gia làm bài";
              if (sub && !interviewCompleted) {
                badgeBg = "bg-[#FFD43B] text-[#161514]";
                statusText = "Chưa xong vấn đáp";
              } else if (sub && config.questions.length === 0) {
                statusText = "Không có trắc nghiệm";
              } else if (canViewWrong && wrongCount === 0) {
                badgeBg = "bg-[#CBF71F] text-[#161514]";
                statusText = "Không có câu sai";
              } else if (canViewWrong) {
                badgeBg = "bg-[#FFD6F5] text-[#161514]";
                statusText = `Sai ${wrongCount}/${totalQuestions} câu`;
              }

              const handleOpen = () => {
                if (!sub) {
                  toast.showInfo("Bạn chưa tham gia làm bài này.");
                  return;
                }
                if (!quizData || !interviewCompleted) {
                  toast.showInfo(
                    "Bạn chỉ có thể xem câu sai khi làm xong vấn đáp ở mục Lớp học."
                  );
                  return;
                }
                if (config.questions.length === 0) {
                  toast.showInfo("Bài này chưa có danh sách câu hỏi trắc nghiệm.");
                  return;
                }
                router.push(`/sv/cau-sai/${classId}/${assignment.id}`);
              };

              return (
                <button
                  key={assignment.id}
                  type="button"
                  onClick={handleOpen}
                  className="group flex w-full flex-col gap-4 rounded-[24px] border border-[#E9EAE5] bg-white p-5 text-left transition hover:border-[#161514] sm:flex-row sm:items-center sm:p-6"
                >
                  <span
                    className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-extrabold text-[#161514] ${
                      canViewWrong && wrongCount > 0
                        ? "bg-[#FFD6F5]"
                        : canViewWrong
                          ? "bg-[#CBF71F]"
                          : "bg-[#F8F9F4]"
                    }`}
                  >
                    {idx + 1}
                  </span>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-extrabold text-[#161514]">
                        {assignment.title}
                      </p>
                      <span
                        className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${badgeBg}`}
                      >
                        {statusText}
                      </span>
                      {effectiveScore != null && (
                        <span className="rounded-full bg-[#F2FFC4] px-3 py-0.5 font-mono text-xs font-bold text-[#161514]">
                          {effectiveScore}/{assignment.maxScore}đ
                        </span>
                      )}
                    </div>

                    {sub && !interviewCompleted && (
                      <p className="text-xs font-semibold text-[#B45309]">
                        Hoàn thành phần vấn đáp AI trong Lớp học để mở khóa chi tiết câu sai.
                      </p>
                    )}

                    {canViewWrong && evalResult && quizData ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#55585C]">
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                            Đúng {evalResult.correctCount}/{totalQuestions} câu ({accuracyPct}%)
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Brain className="h-3.5 w-3.5 text-[#161514]" />
                            Vấn đáp AI sai:{" "}
                            <strong className="text-[#161514]">
                              {quizData.interviewRecords.length === 0
                                ? "Chưa có dữ liệu"
                                : `${wrongInterviewCount}/${quizData.interviewRecords.length}`}
                            </strong>
                          </span>
                        </div>
                        {accuracyPct !== null && (
                          <div className="h-2 max-w-sm overflow-hidden rounded-full bg-[#ECEEE8]">
                            <div
                              className="h-full rounded-full bg-[#161514] transition-all"
                              style={{ width: `${accuracyPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#55585C]">
                        Tổng số câu hỏi: <strong className="text-[#161514]">{totalQuestions}</strong>
                      </p>
                    )}
                  </div>

                  {canViewWrong ? (
                    <span className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition group-hover:bg-[#3A3834]">
                      Xem câu sai
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <span className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#F8F9F4] px-4 text-xs font-bold text-[#8A8C86]">
                      <Lock className="h-3.5 w-3.5" />
                      Chưa mở
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}
