"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  Brain,
  CheckCircle2,
  Clock,
  Loader2,
  Target,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import {
  MascotDropPink,
  PixelStar,
  PuzzleLockBlue,
} from "@/components/ui/MethusMascots";
import {
  type ClassStudentModel,
  getClassCodeLabel,
} from "@/lib/models/domain";
import {
  getWrongInterviewRecords,
  getWrongQuestionsFrom,
  parseAssignmentExamConfig,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
} from "@/lib/models/exam";
import { classStudentsService } from "@/lib/services/class-students";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { extractErrorMessage } from "@/lib/utils/format";

interface ClassWrongSummary {
  totalAssignments: number;
  completedQuizCount: number;
  assignmentsWithWrongCount: number;
  totalWrongQuestions: number;
  totalWrongInterviewQuestions: number;
  pendingInterviewCount: number;
}

type FilterMode = "all" | "has_wrong" | "clean";

export default function StudentWrongQuestionsPage() {
  const { profile } = useAuth();
  const toast = useToast();

  const [enrollments, setEnrollments] = useState<ClassStudentModel[]>([]);
  const [summaryByClass, setSummaryByClass] = useState<
    Record<string, ClassWrongSummary>
  >({});
  const [filter, setFilter] = useState<FilterMode>("all");
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const list = await classStudentsService.getClassesForStudent(profile.id);
      setEnrollments(list);

      const classIds = Array.from(
        new Set(list.filter((e) => e.classInfo).map((e) => e.classInfo!.id))
      );
      if (classIds.length === 0) {
        setSummaryByClass({});
        return;
      }

      const [assignments, submissions] = await Promise.all([
        assignmentsService.getByClasses(classIds),
        submissionsService.getByStudent(profile.id),
      ]);

      const subByAssignment = Object.fromEntries(
        submissions.map((s) => [s.assignmentId, s])
      );

      const stats: Record<string, ClassWrongSummary> = {};
      for (const cid of classIds) {
        stats[cid] = {
          totalAssignments: 0,
          completedQuizCount: 0,
          assignmentsWithWrongCount: 0,
          totalWrongQuestions: 0,
          totalWrongInterviewQuestions: 0,
          pendingInterviewCount: 0,
        };
      }

      for (const assignment of assignments) {
        const cur = stats[assignment.classId];
        if (!cur) continue;
        cur.totalAssignments += 1;
        const sub = subByAssignment[assignment.id];
        if (!sub) continue;

        const quiz = resolveQuizDataFromSubmission(sub);
        const config = parseAssignmentExamConfig(assignment);
        if (!quiz || !quiz.interviewCompleted) {
          cur.pendingInterviewCount += 1;
          continue;
        }
        if (config.questions.length === 0) continue;

        const examQuestions = resolveQuestionsForSubmission(config, quiz);
        const wrongCount = getWrongQuestionsFrom(quiz, examQuestions).length;
        const wrongInterviewCount = getWrongInterviewRecords(quiz).length;
        const hasAnyWrong = wrongCount > 0 || wrongInterviewCount > 0;

        cur.completedQuizCount += 1;
        if (hasAnyWrong) cur.assignmentsWithWrongCount += 1;
        cur.totalWrongQuestions += wrongCount;
        cur.totalWrongInterviewQuestions += wrongInterviewCount;
      }

      setSummaryByClass(stats);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const validEnrollments = enrollments.filter((e) => e.classInfo != null);
  const totals = Object.values(summaryByClass).reduce(
    (acc, cur) => ({
      wrongQuiz: acc.wrongQuiz + cur.totalWrongQuestions,
      wrongViva: acc.wrongViva + cur.totalWrongInterviewQuestions,
      completed: acc.completed + cur.completedQuizCount,
      pending: acc.pending + cur.pendingInterviewCount,
    }),
    { wrongQuiz: 0, wrongViva: 0, completed: 0, pending: 0 }
  );
  const totalCombinedAll = totals.wrongQuiz + totals.wrongViva;

  const filteredEnrollments = validEnrollments.filter((e) => {
    const s = summaryByClass[e.classInfo!.id];
    const wrongTotal = (s?.totalWrongQuestions ?? 0) + (s?.totalWrongInterviewQuestions ?? 0);
    if (filter === "has_wrong") return wrongTotal > 0;
    if (filter === "clean") return wrongTotal === 0 && (s?.completedQuizCount ?? 0) > 0;
    return true;
  });

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
            Câu sai &amp; Lỗ hổng kiến thức
          </h1>
          <p className="mt-2 text-sm text-[#55585C] sm:text-base">
            Tổng hợp câu trắc nghiệm và câu vấn đáp AI cần ôn lại từ các bài đã hoàn thành.
          </p>
        </div>

        {/* Dark Ink Diagnostic Hero Banner (Methus Design System) */}
        <section className="methus-dark-hero relative flex flex-col justify-between gap-6 overflow-hidden rounded-[24px] p-7 text-white sm:flex-row sm:items-center sm:p-9">
          <div className="relative z-10 space-y-4">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold text-[#161514] ${
                totalCombinedAll > 0 ? "bg-[#FF6BDD]" : "bg-[#CBF71F]"
              }`}
            >
              {totalCombinedAll > 0 ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Cần tập trung vá lỗ hổng
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Chưa phát hiện câu sai tồn đọng
                </>
              )}
            </span>

            <div className="flex flex-wrap items-baseline gap-3">
              <p className="text-5xl font-extrabold leading-none tracking-tight text-[#CBF71F] sm:text-6xl">
                {isLoading ? "…" : totalCombinedAll}
              </p>
              <span className="text-base font-bold text-white/90">
                câu cần xem lại trên {validEnrollments.length} lớp học
              </span>
            </div>

            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span className="rounded-full bg-white/10 px-3 py-1.5 text-white">
                Trắc nghiệm sai: {totals.wrongQuiz}
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1.5 text-[#35C8F4]">
                Vấn đáp AI sai: {totals.wrongViva}
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1.5 text-[#CBF71F]">
                Đã hoàn thành: {totals.completed} bài
              </span>
              {totals.pending > 0 && (
                <span className="rounded-full bg-[#FFD43B]/20 px-3 py-1.5 text-[#FFD43B]">
                  Chờ xong vấn đáp: {totals.pending} bài
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <Link
                href="/sv/on-tap"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#CBF71F] px-5 text-sm font-extrabold text-[#161514] transition hover:bg-[#B7E010]"
              >
                <Target className="h-4 w-4" />
                Ôn theo lịch FSRS
              </Link>
              <Link
                href="/sv/kip-thi"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-bold text-white transition hover:bg-white/20"
              >
                <BookOpenCheck className="h-4 w-4" />
                Mở Kho đề
              </Link>
            </div>
          </div>

          <div className="relative z-10 flex shrink-0 items-center justify-center gap-2" aria-hidden="true">
            <PixelStar size={22} className="self-start mt-2" />
            <MascotDropPink size={92} />
            <PuzzleLockBlue size={96} />
          </div>
        </section>

        {/* Filter Pills */}
        {validEnrollments.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {([
                ["all", `Tất cả lớp (${validEnrollments.length})`],
                ["has_wrong", "Có câu sai"],
                ["clean", "Sạch lỗi"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`h-10 rounded-full px-4 text-xs font-bold transition ${
                    filter === key
                      ? "bg-[#161514] text-white"
                      : "border border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514] hover:text-[#161514]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Class Wrong Summary Cards */}
        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : validEnrollments.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            <p className="font-bold text-[#161514]">
              Bạn chưa tham gia lớp học nào nên chưa có dữ liệu câu sai.
            </p>
            <p className="mt-1">
              Hãy luyện tập trong Kho đề hoặc cung cấp MSSV cho giảng viên để vào lớp.
            </p>
            <Link
              href="/sv/kip-thi"
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-6 text-sm font-bold text-white transition hover:bg-[#3A3834]"
            >
              Mở Kho đề ngay
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : filteredEnrollments.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            Không có lớp nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {filteredEnrollments.map((enrollment) => {
              const cls = enrollment.classInfo!;
              const courseName = cls.course?.name.trim() ?? "";
              const titleText = courseName || cls.name;
              const summary = summaryByClass[cls.id];
              const wrongQuiz = summary?.totalWrongQuestions ?? 0;
              const wrongViva = summary?.totalWrongInterviewQuestions ?? 0;
              const totalCombined = wrongQuiz + wrongViva;
              const completed = summary?.completedQuizCount ?? 0;
              const pending = summary?.pendingInterviewCount ?? 0;

              let statusBadgeBg = "bg-[#F8F9F4] text-[#55585C]";
              let statusText = "Chưa có bài hoàn thành";
              if (totalCombined > 0) {
                statusBadgeBg = "bg-[#FFD6F5] text-[#161514]";
                statusText = `${totalCombined} câu sai · ${summary?.assignmentsWithWrongCount ?? 0} bài`;
              } else if (completed > 0) {
                statusBadgeBg = "bg-[#CBF71F] text-[#161514]";
                statusText = `Sạch lỗi (${completed} bài)`;
              } else if (pending > 0) {
                statusBadgeBg = "bg-[#FFD43B] text-[#161514]";
                statusText = `${pending} bài chờ xong vấn đáp`;
              }

              return (
                <Link
                  key={cls.id}
                  href={`/sv/cau-sai/${cls.id}`}
                  className="group flex flex-col justify-between gap-5 rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#F2FFC4] px-3 py-1 font-mono text-xs font-bold text-[#161514]">
                        {getClassCodeLabel(cls)}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-extrabold ${statusBadgeBg}`}
                      >
                        {statusText}
                      </span>
                    </div>

                    <h2 className="mt-3 text-xl font-extrabold text-[#161514]">
                      {titleText}
                    </h2>
                    <p className="mt-1 text-xs text-[#55585C]">
                      Lớp {cls.name} · HK {cls.semester}
                      {cls.room && cls.room.trim() ? ` · Phòng ${cls.room.trim()}` : ""}
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-2.5">
                      <div className="rounded-[16px] bg-[#F8F9F4] p-3">
                        <p className="text-[11px] font-semibold text-[#55585C]">
                          Trắc nghiệm sai
                        </p>
                        <p className="mt-0.5 text-xl font-extrabold text-[#161514]">
                          {wrongQuiz}
                        </p>
                      </div>
                      <div className="rounded-[16px] bg-[#F8F9F4] p-3">
                        <p className="flex items-center gap-1 text-[11px] font-semibold text-[#55585C]">
                          <Brain className="h-3 w-3" />
                          Vấn đáp AI sai
                        </p>
                        <p className="mt-0.5 text-xl font-extrabold text-[#161514]">
                          {wrongViva}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#E9EAE5] pt-4">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#55585C]">
                      <Clock className="h-3.5 w-3.5" />
                      {completed}/{summary?.totalAssignments ?? 0} bài đã hoàn thành
                    </span>
                    <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition group-hover:bg-[#3A3834]">
                      Xem chi tiết
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}
