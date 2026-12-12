"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  ClipboardCheck,
  Clock,
  Copy,
  Edit3,
  GraduationCap,
  History,
  Loader2,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { Modal } from "@/components/ui/Modal";
import { MethusBadge } from "@/components/ui/MethusKit";
import {
  MascotClawBlack,
  PuzzleLockLime,
  PuzzleCluster2x2,
} from "@/components/ui/MethusMascots";
import {
  type AssignmentModel,
  type ClassStudentModel,
  type SubmissionModel,
  getClassCodeLabel,
  getStudentCodeText,
} from "@/lib/models/domain";
import {
  getWrongQuestionsFrom,
  parseAssignmentExamConfig,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
} from "@/lib/models/exam";
import { classStudentsService } from "@/lib/services/class-students";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { profilesService } from "@/lib/services/profiles";
import { learningApi } from "@/lib/services/learning-api";
import type { StudentLearningOverviewPayload } from "@/lib/learning/types";
import { formatMasteryPercentVi } from "@/lib/learning/mastery-engine.mjs";
import { formatIntervalLabelVi } from "@/lib/learning/fsrs-engine.mjs";
import { extractErrorMessage } from "@/lib/utils/format";

const BADGE_BG_CYCLE = ["bg-[#FFD6F5]", "bg-[#EEFBE8]", "bg-[#FFF04A]"];

export default function StudentDashboardPage() {
  const { profile, refreshProfile } = useAuth();
  const toast = useToast();

  const [enrollments, setEnrollments] = useState<ClassStudentModel[]>([]);
  const [assignments, setAssignments] = useState<AssignmentModel[]>([]);
  const [subsByAssignment, setSubsByAssignment] = useState<
    Record<string, SubmissionModel>
  >({});
  const [learningOverview, setLearningOverview] =
    useState<StudentLearningOverviewPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [editNameOpen, setEditNameOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const [list, overviewRes] = await Promise.all([
        classStudentsService.getClassesForStudent(profile.id),
        learningApi.getOverview().catch(() => null),
      ]);

      const classIds = Array.from(
        new Set(list.filter((e) => e.classInfo).map((e) => e.classInfo!.id))
      );

      let loadedAssignments: AssignmentModel[] = [];
      let subsMap: Record<string, SubmissionModel> = {};
      if (classIds.length > 0) {
        try {
          const [assignList, subList] = await Promise.all([
            assignmentsService.getByClasses(classIds),
            submissionsService.getByStudent(profile.id),
          ]);
          loadedAssignments = assignList;
          subsMap = Object.fromEntries(
            subList.map((s) => [s.assignmentId, s])
          );
        } catch {
          // Ignore partial load error
        }
      }

      setEnrollments(list);
      setAssignments(loadedAssignments);
      setSubsByAssignment(subsMap);
      setLearningOverview(overviewRes);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isAssignmentCompleted = (assignment: AssignmentModel): boolean => {
    const sub = subsByAssignment[assignment.id];
    if (!sub) return false;
    const quizData = resolveQuizDataFromSubmission(sub);
    if (quizData) return quizData.interviewCompleted;
    return true;
  };

  const handleCopyStudentCode = async () => {
    if (profile?.studentCode == null) return;
    try {
      await navigator.clipboard.writeText(String(profile.studentCode));
      toast.showSuccess(`Đã sao chép MSSV: ${profile.studentCode}`);
    } catch {
      toast.showInfo(`MSSV của bạn: ${profile.studentCode}`);
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      toast.showError("Vui lòng nhập họ và tên");
      return;
    }
    setSavingName(true);
    try {
      await profilesService.update(profile.id, { fullName: trimmed });
      await refreshProfile();
      toast.showSuccess("Đã cập nhật họ và tên.");
      setEditNameOpen(false);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setSavingName(false);
    }
  };

  if (!profile) return null;

  const validEnrollments = enrollments.filter((e) => e.classInfo != null);
  const totalAssignments = assignments.length;
  const completedAssignments = assignments.filter(isAssignmentCompleted).length;
  const firstName = profile.fullName.trim().split(/\s+/).slice(-1)[0] || "bạn";

  const reviewsByTopic = new Map<
    string,
    { topic: string; wrong: number; assignment: AssignmentModel }
  >();
  for (const assignment of assignments) {
    const submission = subsByAssignment[assignment.id];
    if (!submission) continue;
    const quiz = resolveQuizDataFromSubmission(submission);
    if (!quiz?.interviewCompleted) continue;
    const config = parseAssignmentExamConfig(assignment);
    const questions = resolveQuestionsForSubmission(config, quiz);
    for (const question of getWrongQuestionsFrom(quiz, questions)) {
      const topic = question.topic?.trim();
      if (!topic) continue;
      const key = assignment.classId + ":" + topic;
      const review = reviewsByTopic.get(key);
      reviewsByTopic.set(key, {
        topic,
        wrong: (review?.wrong ?? 0) + 1,
        assignment,
      });
    }
  }
  const classroomReviews = [...reviewsByTopic.values()]
    .sort((a, b) => b.wrong - a.wrong)
    .slice(0, 3);

  const overallMastery = learningOverview?.overall ?? null;
  const overallMeasured = overallMastery?.status === "measured";
  const topFsrsQueue = (learningOverview?.fsrs.queue ?? []).slice(0, 3);
  const trackedSubjects = learningOverview?.subjects ?? [];
  const totalHistoryCount = learningOverview?.historyCounts.total ?? 0;

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-8">
        {/* Greeting Header (Figma 50:8) */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
              Chào {firstName}, tiến thêm một bước nhé!
            </h1>
            <p className="mt-2 text-sm text-[#55585C] sm:text-base">
              Theo dõi mức hiểu thật, lỗ hổng kiến thức, lịch ôn FSRS và tiến độ Trước / Sau.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/sv/on-tap"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition hover:bg-[#3A3834]"
            >
              <Target className="h-3.5 w-3.5 text-[#CBF71F]" />
              Lỗ hổng &amp; FSRS
            </Link>
            <Link
              href="/sv/kiem-tra-tong"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#161514] bg-white px-4 text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Kiểm tra tổng
            </Link>
            <Link
              href="/sv/lich-su"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E9EAE5] bg-white px-4 text-xs font-bold text-[#161514] transition hover:border-[#161514]"
            >
              <History className="h-3.5 w-3.5" />
              Lịch sử ({totalHistoryCount})
            </Link>
          </div>
        </div>

        {/* Top 12-Col Grid: 8-Col Dark Hero Card + 4-Col Student Profile & MSSV Card */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Dark Hero Card */}
          <section className="methus-dark-hero relative flex min-h-[290px] flex-col justify-between gap-6 overflow-hidden rounded-[24px] p-7 text-white sm:flex-row sm:items-center sm:p-9 lg:col-span-8">
            <div className="relative z-10 flex flex-col gap-3">
              {!isLoading && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-fit rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
                    {overallMeasured
                      ? `Từ ${overallMastery.evaluated} mục đã đánh giá hợp lệ`
                      : "Chưa đủ dữ liệu đánh giá"}
                  </span>
                  {learningOverview && learningOverview.fsrs.dueNowCount > 0 && (
                    <span className="w-fit rounded-full bg-[#FFD6F5] px-3 py-1 text-xs font-bold text-[#9D174D]">
                      {learningOverview.fsrs.dueNowCount} chuyên đề đến hạn FSRS
                    </span>
                  )}
                </div>
              )}
              <p className="text-base font-semibold text-white/95 sm:text-lg">
                Mức hiểu tổng hợp (Giải tích 1 &amp; Đại số tuyến tính)
              </p>
              <p className="text-4xl font-extrabold leading-none tracking-tight text-[#CBF71F] sm:text-[64px]">
                {isLoading
                  ? "Đang tải…"
                  : formatMasteryPercentVi(
                      overallMastery?.percent ?? null,
                      overallMastery?.status
                    )}
              </p>
              <p className="text-sm text-white/90 sm:text-base">
                {totalHistoryCount} đề/bài trong lịch sử · {completedAssignments}/{totalAssignments}{" "}
                bài tập lớp hoàn thành · {validEnrollments.length} lớp học
              </p>
              <p className="max-w-md text-sm text-[#FF6BDD]">
                {!overallMeasured
                  ? "Hãy làm một đề trong Ngân hàng đề hoặc Bài kiểm tra tổng để hệ thống lập bản đồ lỗ hổng và lịch ôn FSRS."
                  : (overallMastery?.percent ?? 0) >= 70
                    ? "Mức hiểu khá tốt! Duy trì nhịp ôn FSRS và kiểm tra tổng để kiểm chứng độ bao phủ."
                    : "Đã phát hiện lỗ hổng cần ưu tiên. Mở Lỗ hổng & Lịch FSRS để ôn đúng chuyên đề yếu nhé."}
              </p>
            </div>
            <div className="relative z-10 flex shrink-0 justify-center sm:justify-end">
              <PuzzleCluster2x2 size={244} />
            </div>
          </section>

          {/* Student Profile & MSSV Card */}
          <section className="flex flex-col items-center justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-7 text-center lg:col-span-4">
            <div className="flex flex-col items-center">
              <UserAvatar
                name={profile.fullName}
                avatarUrl={profile.avatarUrl}
                size="lg"
              />
              <h2 className="mt-3.5 text-xl font-bold text-[#161514]">
                {profile.fullName}
              </h2>
              <p className="mt-0.5 break-all text-sm text-[#55585C]">
                {profile.email}
              </p>
            </div>

            <div className="mt-5 w-full rounded-[16px] bg-[#F2FFC4] p-4 text-left">
              <p className="text-xs font-medium text-[#55585C]">
                Mã số sinh viên:
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="font-mono text-2xl font-bold tracking-wider text-[#161514]">
                  {getStudentCodeText(profile)}
                </span>
                <button
                  type="button"
                  disabled={profile.studentCode == null}
                  onClick={() => void handleCopyStudentCode()}
                  className="inline-flex items-center gap-1 rounded-full bg-white/80 px-3 py-1.5 text-xs font-bold text-[#4D6300] transition hover:bg-white disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Sao chép
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setNameDraft(profile.fullName);
                setEditNameOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold text-[#4D6300] transition hover:bg-[#F2FFC4]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Sửa tên
            </button>
          </section>
        </div>

        {/* Middle 12-Col Grid: Left Subject Mastery (GT1 & ĐSTT) + Right Priority FSRS & Review */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 5 Cols: Tiến độ 2 môn Giải tích 1 & Đại số tuyến tính */}
          <div className="space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight text-[#161514]">
                Mức hiểu theo môn
              </h2>
              <Link
                href="/sv/on-tap"
                className="text-xs font-bold text-[#4D6300] hover:underline"
              >
                Chi tiết lỗ hổng →
              </Link>
            </div>

            {isLoading ? (
              <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#161514]" />
              </div>
            ) : (
              <>
                {trackedSubjects.map((subj) => {
                  const measured = subj.mastery.status === "measured";
                  const pct = subj.mastery.percent ?? 0;
                  const ba = subj.beforeAfter;

                  return (
                    <Link
                      key={subj.subject}
                      href="/sv/on-tap"
                      className="block rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-lg font-bold text-[#161514]">
                          {subj.title}
                        </h3>
                        <MethusBadge
                          tone={
                            !measured
                              ? "outline"
                              : pct < 50
                                ? "pink"
                                : pct < 70
                                  ? "yellow"
                                  : "lime"
                          }
                        >
                          {subj.mastery.label}
                        </MethusBadge>
                      </div>

                      <div className="mt-3 flex items-baseline justify-between gap-2">
                        <p
                          className={`font-mono text-3xl font-extrabold tracking-tight ${
                            !measured
                              ? "text-xl text-[#55585C]"
                              : pct === 0
                                ? "text-[#B91C1C]"
                                : "text-[#161514]"
                          }`}
                        >
                          {formatMasteryPercentVi(
                            subj.mastery.percent,
                            subj.mastery.status
                          )}
                        </p>
                        {ba.hasComparison && ba.overallDelta !== null ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EEFBE8] px-2.5 py-1 text-xs font-bold text-[#2F6A19]">
                            <TrendingUp className="h-3.5 w-3.5" />
                            {ba.overallDelta > 0 ? "+" : ""}
                            {String(ba.overallDelta).replace(".", ",")}%
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#55585C]">
                            {ba.milestoneCount}/2 mốc Trước–Sau
                          </span>
                        )}
                      </div>

                      {measured ? (
                        <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[#ECEEE8]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              pct < 50
                                ? "bg-[#FF6BDD]"
                                : pct < 70
                                  ? "bg-[#FFD43B]"
                                  : "bg-[#161514]"
                            }`}
                            style={{ width: `${Math.max(pct === 0 ? 4 : 0, Math.min(100, pct))}%` }}
                          />
                        </div>
                      ) : (
                        <div className="mt-3 h-3 w-full rounded-full border border-dashed border-[#D5D7CF] bg-[#F8F9F4]" />
                      )}

                      <p className="mt-3 text-xs text-[#55585C]">
                        {measured
                          ? `Đã chấm ${subj.mastery.evaluated} mục · ${subj.priorityGaps.length} chuyên đề yếu ưu tiên`
                          : "Chưa có mục đã chấm hợp lệ (không tính làm 0%)"}
                      </p>
                    </Link>
                  );
                })}

                {validEnrollments.length > 0 && (
                  <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-[#161514]">
                        Lớp học đang tham gia ({validEnrollments.length})
                      </h3>
                      <Link
                        href="/sv/lop"
                        className="text-xs font-bold text-[#4D6300] hover:underline"
                      >
                        Xem tất cả
                      </Link>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {validEnrollments.slice(0, 2).map((enrollment, idx) => {
                        const cls = enrollment.classInfo!;
                        const clsAssignments = assignments.filter(
                          (a) => a.classId === cls.id
                        );
                        const clsDone = clsAssignments.filter(
                          isAssignmentCompleted
                        ).length;
                        const badgeBg =
                          BADGE_BG_CYCLE[idx % BADGE_BG_CYCLE.length];
                        return (
                          <Link
                            key={cls.id}
                            href={`/sv/lop/${cls.id}`}
                            className="flex items-center justify-between gap-3 rounded-[16px] bg-[#F8F9F4] p-3.5 transition hover:bg-[#F2FFC4]"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#161514] ${badgeBg}`}
                              >
                                <GraduationCap className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-[#161514]">
                                  {cls.course?.name.trim() || cls.name}
                                </p>
                                <p className="truncate text-xs text-[#55585C]">
                                  Mã lớp {getClassCodeLabel(cls)} · {clsDone}/
                                  {clsAssignments.length} bài
                                </p>
                              </div>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#55585C]" />
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right 7 Cols: Lịch ôn FSRS & Chuyên đề ưu tiên */}
          <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6 sm:p-7 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight text-[#161514]">
                Lịch ôn FSRS &amp; Chuyên đề ưu tiên
              </h2>
              <span className="rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
                {topFsrsQueue.length > 0
                  ? `${learningOverview?.fsrs.dueNowCount ?? 0} đến hạn · ${learningOverview?.fsrs.eligibleCount ?? 0} đủ dữ liệu`
                  : classroomReviews.length > 0
                    ? `${classroomReviews.length} chuyên đề có câu sai`
                    : "Chưa đủ dữ liệu FSRS"}
              </span>
            </div>

            {isLoading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#161514]" />
              </div>
            ) : topFsrsQueue.length > 0 ? (
              <ul className="mt-5 space-y-3">
                {topFsrsQueue.map((card) => (
                  <li
                    key={card.key}
                    className="flex flex-col justify-between gap-3 rounded-[16px] bg-[#F8F9F4] p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MethusBadge tone="dark">{card.subjectShortLabel}</MethusBadge>
                        <MethusBadge
                          tone={
                            card.masteryPercent < 50
                              ? "pink"
                              : card.masteryPercent < 70
                                ? "yellow"
                                : "lime"
                          }
                        >
                          {formatMasteryPercentVi(card.masteryPercent, "measured")}
                        </MethusBadge>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#55585C]">
                          <Clock className="h-3.5 w-3.5" />
                          {card.isDue
                            ? "Đến hạn ôn ngay"
                            : `Sau ${formatIntervalLabelVi(card.daysUntilDue)}`}
                        </span>
                      </div>
                      <h3 className="mt-1.5 break-words text-sm font-extrabold text-[#161514]">
                        {card.topicLabel}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#55585C]">
                        Độ bền S = {card.stability} ngày · {card.reps} lượt ôn ·{" "}
                        {card.evaluated} mục đã chấm
                      </p>
                    </div>
                    <Link
                      href="/sv/on-tap"
                      className="methus-button methus-button-primary shrink-0"
                    >
                      Ôn &amp; đánh giá FSRS
                    </Link>
                  </li>
                ))}
              </ul>
            ) : classroomReviews.length > 0 ? (
              <ul className="mt-5 space-y-3">
                {classroomReviews.map(({ topic, wrong, assignment }) => (
                  <li
                    key={assignment.classId + ":" + topic}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[#F8F9F4] p-4"
                  >
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-extrabold">
                        {topic}
                      </h3>
                      <p className="mt-1 text-xs text-[#55585C]">
                        {wrong} câu cần xem lại
                      </p>
                    </div>
                    <Link
                      href={`/sv/cau-sai/${assignment.classId}`}
                      className="methus-button methus-button-primary"
                    >
                      Ôn câu sai
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-5 rounded-[16px] bg-[#F8F9F4] p-7 text-center text-sm text-[#55585C]">
                <p className="font-semibold text-[#161514]">
                  Chưa có chuyên đề đủ dữ liệu để lập lịch ôn FSRS.
                </p>
                <p className="mt-1 text-xs">
                  Hệ thống chỉ tạo lịch ôn giãn cách từ kết quả thật đã chấm (không sinh lịch giả).
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                  <Link
                    href="/sv/kip-thi"
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
                  >
                    Mở Ngân hàng đề / Chẩn đoán
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/sv/kiem-tra-tong"
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
                  >
                    Làm Bài kiểm tra tổng sớm
                  </Link>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E9EAE5] pt-4 text-sm">
              <div className="flex flex-wrap items-center gap-4">
                <Link
                  href="/sv/on-tap"
                  className="inline-flex items-center gap-1.5 font-bold text-[#161514] hover:underline"
                >
                  <Target className="h-4 w-4" />
                  Bản đồ lỗ hổng &amp; Trước/Sau
                </Link>
                <Link
                  href="/sv/cau-sai"
                  className="inline-flex items-center gap-1.5 font-bold text-[#55585C] hover:text-[#161514] hover:underline"
                >
                  <Sparkles className="h-4 w-4" />
                  Câu sai lớp học
                </Link>
              </div>
              <Link
                href="/sv/lich-su"
                className="inline-flex items-center gap-1 font-bold text-[#4D6300] hover:underline"
              >
                Lịch sử đề đã làm
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        </div>

        {/* Bottom Bright Yellow CTA Banner (Figma 50:8) */}
        <section className="flex flex-col items-start justify-between gap-5 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center sm:px-9 sm:py-7">
          <div>
            <h2 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
              Sẵn sàng kiểm tra lỗ hổng &amp; đo tiến bộ Trước / Sau?
            </h2>
            <p className="mt-1 text-sm text-[#161514]/80">
              Chọn đề chẩn đoán trong Ngân hàng đề hoặc làm ngay Bài kiểm tra tổng theo từng môn.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link
                href="/sv/kip-thi"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-6 text-sm font-bold text-white transition hover:bg-[#3A3834]"
              >
                <BookOpenCheck className="h-4 w-4" />
                Mở kho đề ngay
              </Link>
              <Link
                href="/sv/kiem-tra-tong"
                className="inline-flex h-11 items-center gap-2 rounded-full border-[1.5px] border-[#161514] bg-white px-6 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
              >
                <ClipboardCheck className="h-4 w-4" />
                Bài kiểm tra tổng
              </Link>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2" aria-hidden="true">
            <PuzzleLockLime size={88} />
            <MascotClawBlack size={88} />
          </div>
        </section>
      </div>

      {/* Edit Name Modal */}
      <Modal
        open={editNameOpen}
        onClose={() => setEditNameOpen(false)}
        title="Cập nhật họ và tên"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditNameOpen(false)}
              className="h-10 rounded-full px-5 text-sm font-bold text-[#55585C] transition hover:bg-[#E9EAE5]"
            >
              Huỷ
            </button>
            <button
              type="submit"
              form="edit-name-form"
              disabled={savingName}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
            >
              {savingName && <Loader2 className="h-4 w-4 animate-spin" />}
              Lưu thay đổi
            </button>
          </>
        }
      >
        <form id="edit-name-form" onSubmit={(e) => void handleSaveName(e)}>
          <label className="mb-2 block text-sm font-bold text-[#161514]">
            Họ và tên
          </label>
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            required
            className="h-12 w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] outline-none transition focus:border-[#161514] focus:bg-white"
          />
        </form>
      </Modal>
    </StudentShell>
  );
}
