"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  Copy,
  Edit3,
  GraduationCap,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { Modal } from "@/components/ui/Modal";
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
  const [isLoading, setIsLoading] = useState(true);

  const [editNameOpen, setEditNameOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const list = await classStudentsService.getClassesForStudent(profile.id);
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
  const overallProgress =
    totalAssignments === 0 ? 0 : completedAssignments / totalAssignments;
  const overallPercent = Math.round(overallProgress * 100);
  const firstName = profile.fullName.trim().split(/\s+/).slice(-1)[0] || "bạn";
  const understandingSamples: number[] = [];
  const reviewsByTopic = new Map<string, { topic: string; wrong: number; assignment: AssignmentModel }>();
  for (const assignment of assignments) {
    const submission = subsByAssignment[assignment.id];
    if (!submission) continue;
    const quiz = resolveQuizDataFromSubmission(submission);
    if (!quiz?.interviewCompleted) continue;
    const understanding = quiz.vivaUnderstandingPct;
    if (typeof understanding === "number" && Number.isFinite(understanding) && understanding >= 0 && understanding <= 100) {
      understandingSamples.push(understanding);
    }
    const config = parseAssignmentExamConfig(assignment);
    const questions = resolveQuestionsForSubmission(config, quiz);
    for (const question of getWrongQuestionsFrom(quiz, questions)) {
      const topic = question.topic?.trim();
      if (!topic) continue;
      const key = assignment.classId + ":" + topic;
      const review = reviewsByTopic.get(key);
      reviewsByTopic.set(key, { topic, wrong: (review?.wrong ?? 0) + 1, assignment });
    }
  }
  const reviews = [...reviewsByTopic.values()].sort((a, b) => b.wrong - a.wrong).slice(0, 3);
  const averageUnderstanding = understandingSamples.length
    ? Math.round(understandingSamples.reduce((sum, value) => sum + value, 0) / understandingSamples.length)
    : null;

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-8">
        {/* Greeting Header (Figma 50:8) */}
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
            Chào {firstName}, tiến thêm một bước nhé!
          </h1>
          <p className="mt-2 text-sm text-[#55585C] sm:text-base">
            Theo dõi năng lực hiểu bài, lỗ hổng kiến thức và tiến độ ôn tập.
          </p>
        </div>

        {/* Top 12-Col Grid: 8-Col Dark Hero Card + 4-Col Student Profile & MSSV Card */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Dark Hero Card */}
          <section className="methus-dark-hero relative flex min-h-[290px] flex-col justify-between gap-6 overflow-hidden rounded-[24px] p-7 text-white sm:flex-row sm:items-center sm:p-9 lg:col-span-8">
            <div className="relative z-10 flex flex-col gap-3">
              {!isLoading && totalAssignments > 0 && (
                <span className="w-fit rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
                  {averageUnderstanding === null ? "Đã cập nhật từ bài tập" : "Từ các bài vấn đáp đã đánh giá"}
                </span>
              )}
              <p className="text-base font-semibold text-white/95 sm:text-lg">
                {averageUnderstanding === null ? "Tiến độ bài tập" : "Mức độ hiểu qua vấn đáp"}
              </p>
              <p className="text-5xl font-extrabold leading-none tracking-tight text-[#CBF71F] sm:text-[72px]">
                {isLoading ? "Đang tải…" : averageUnderstanding !== null ? averageUnderstanding + "%" : totalAssignments ? overallPercent + "%" : "Chưa có bài"}
              </p>
              {averageUnderstanding !== null && (
                <p className="text-sm text-white/85">Trung bình từ {understandingSamples.length} bài đã đánh giá vấn đáp</p>
              )}
              <p className="text-sm text-white/90 sm:text-base">
                {completedAssignments}/{totalAssignments} bài tập hoàn thành ·{" "}
                {validEnrollments.length} lớp học đang tham gia
              </p>
              <p className="max-w-md text-sm text-[#FF6BDD]">
                {totalAssignments === 0
                  ? "Hãy mở ngân hàng đề hoặc tham gia lớp học để bắt đầu chẩn đoán."
                  : overallPercent >= 70
                    ? "Tiến độ rất tốt! Tiếp tục duy trì nhịp luyện đề và xem lại các câu sai."
                    : "Nắm chắc kiến thức nền tảng và hoàn thành các kíp thi còn lại nhé."}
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

        {/* Middle 12-Col Grid: Left Subject/Class Progress + Right Priority Classes / Review */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 5 Cols: Tiến độ từng môn / lớp */}
          <div className="space-y-4 lg:col-span-5">
            <h2 className="text-xl font-bold tracking-tight text-[#161514]">
              Tiến độ từng môn
            </h2>

            {isLoading ? (
              <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#161514]" />
              </div>
            ) : validEnrollments.length === 0 ? (
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6 text-sm text-[#55585C]">
                Bạn chưa tham gia lớp học nào. Cung cấp MSSV phía trên cho giảng
                viên để vào lớp.
              </div>
            ) : (
              validEnrollments.map((enrollment) => {
                const cls = enrollment.classInfo!;
                const clsAssignments = assignments.filter(
                  (a) => a.classId === cls.id
                );
                const clsTotal = clsAssignments.length;
                const clsDone = clsAssignments.filter(
                  isAssignmentCompleted
                ).length;
                const clsPct =
                  clsTotal === 0 ? 0 : Math.round((clsDone / clsTotal) * 100);
                const isGood = clsPct >= 60;
                const courseName = cls.course?.name.trim() || cls.name;

                return (
                  <Link
                    key={cls.id}
                    href={`/sv/lop/${cls.id}`}
                    className="block rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-lg font-bold text-[#161514]">
                        {courseName}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold text-[#161514] ${
                          clsTotal === 0 ? "bg-[#F8F9F4]" : isGood ? "bg-[#CBF71F]" : "bg-[#FFD6F5]"
                        }`}
                      >
                        {clsTotal === 0 ? "Chưa có bài" : isGood ? "Đã hoàn thành phần lớn" : "Còn bài cần làm"}
                      </span>
                    </div>
                    <p className="mt-3 text-4xl font-extrabold tracking-tight text-[#161514]">
                      {clsTotal ? clsPct + "%" : "—"}
                    </p>
                    <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[#ECEEE8]">
                      <div
                        className="h-full rounded-full bg-[#161514] transition-all"
                        style={{ width: `${clsPct}%` }}
                      />
                    </div>
                    <p className="mt-3 text-sm text-[#55585C]">
                      Đã hoàn thành {clsDone}/{clsTotal} bài · Lớp {cls.name}
                    </p>
                  </Link>
                );
              })
            )}
          </div>

          {/* Right 7 Cols: Lớp học & Chuyên đề trọng tâm */}
          <section className="rounded-[24px] border border-[#E9EAE5] bg-white p-6 sm:p-7 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight text-[#161514]">
                Chuyên đề cần ôn
              </h2>
              <span className="rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
                {reviews.length > 0 ? `${reviews.length} chuyên đề ưu tiên` : `${validEnrollments.length} lớp đang học`}
              </span>
            </div>

            {isLoading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-6 w-6 animate-spin text-[#161514]" />
              </div>
            ) : reviews.length > 0 ? (
              <ul className="mt-5 space-y-3">
                {reviews.map(({ topic, wrong, assignment }) => (
                  <li key={assignment.classId + ":" + topic} className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[#F8F9F4] p-4">
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-extrabold">{topic}</h3>
                      <p className="mt-1 text-xs text-[#55585C]">{wrong} câu cần xem lại</p>
                    </div>
                    <Link href={`/sv/cau-sai/${assignment.classId}`} className="methus-button methus-button-primary">Ôn câu sai</Link>
                  </li>
                ))}
              </ul>
            ) : validEnrollments.length === 0 ? (
              <div className="mt-5 rounded-[16px] bg-[#F8F9F4] p-7 text-center text-sm text-[#55585C]">
                <p>Bạn chưa được thêm vào lớp học nào.</p>
                <Link
                  href="/sv/kip-thi"
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
                >
                  Mở Ngân hàng đề / Chẩn đoán
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ) : (
              <div className="mt-5 space-y-3.5">
                {validEnrollments.map((enrollment, idx) => {
                  const cls = enrollment.classInfo!;
                  const clsAssignments = assignments.filter(
                    (a) => a.classId === cls.id
                  );
                  const clsDone = clsAssignments.filter(
                    isAssignmentCompleted
                  ).length;
                  const clsTotal = clsAssignments.length;
                  const clsPct =
                    clsTotal === 0 ? 0 : Math.round((clsDone / clsTotal) * 100);
                  const titleText = cls.course?.name.trim() || cls.name;
                  const badgeBg = BADGE_BG_CYCLE[idx % BADGE_BG_CYCLE.length];

                  return (
                    <div
                      key={cls.id}
                      className="flex flex-col justify-between gap-4 rounded-[16px] bg-[#F8F9F4] p-5 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-3.5">
                        <span
                          className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-[#161514] ${badgeBg}`}
                        >
                          <GraduationCap className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-base font-bold text-[#161514]">
                            {titleText}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#55585C] sm:text-sm">
                            Mã lớp {getClassCodeLabel(cls)} · {cls.name} · HK{" "}
                            {cls.semester}
                            {cls.room?.trim() ? ` · Phòng ${cls.room.trim()}` : ""}
                          </p>
                          <span
                            className={`mt-2 inline-block rounded-full px-3 py-0.5 text-xs font-bold text-[#161514] ${
                              clsPct >= 60 ? "bg-[#CBF71F]" : "bg-[#FFD6F5]"
                            }`}
                          >
                            Tiến độ: {clsPct}% ({clsDone}/{clsTotal} bài)
                          </span>
                        </div>
                      </div>
                      <Link
                        href={`/sv/lop/${cls.id}`}
                        className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
                      >
                        Vào ôn luyện
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E9EAE5] pt-4 text-sm">
              <Link
                href="/sv/cau-sai"
                className="inline-flex items-center gap-1.5 font-bold text-[#161514] hover:underline"
              >
                <Sparkles className="h-4 w-4" />
                Xem tổng hợp Câu sai
              </Link>
              <Link
                href="/sv/lop"
                className="inline-flex items-center gap-1 font-bold text-[#4D6300] hover:underline"
              >
                Tất cả lớp học
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        </div>

        {/* Bottom Bright Yellow CTA Banner (Figma 50:8) */}
        <section className="flex flex-col items-start justify-between gap-5 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center sm:px-9 sm:py-7">
          <div>
            <h2 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
              Sẵn sàng kiểm tra nhanh lỗ hổng kiến thức?
            </h2>
            <p className="mt-1 text-sm text-[#161514]/80">
              Chọn ngay một đề trong Ngân hàng đề / Chẩn đoán để bắt đầu làm bài
              tập trung.
            </p>
            <Link
              href="/sv/kip-thi"
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-6 text-sm font-bold text-white transition hover:bg-[#3A3834]"
            >
              <BookOpenCheck className="h-4 w-4" />
              Mở kho đề ngay
            </Link>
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
