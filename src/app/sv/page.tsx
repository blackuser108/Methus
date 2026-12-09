"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Copy,
  Edit3,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { Modal } from "@/components/ui/Modal";
import {
  type AssignmentModel,
  type ClassStudentModel,
  type SubmissionModel,
  getClassCodeLabel,
  getStudentCodeText,
} from "@/lib/models/domain";
import { resolveQuizDataFromSubmission } from "@/lib/models/exam";
import { classStudentsService } from "@/lib/services/class-students";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { profilesService } from "@/lib/services/profiles";
import { extractErrorMessage } from "@/lib/utils/format";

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
  const recommendedAssignment = assignments
    .filter((assignment) => !isAssignmentCompleted(assignment))
    .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity))[0];
  const firstName = profile.fullName.trim().split(/\s+/).slice(-1)[0] || "bạn";

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-7">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Chào {firstName}</h1>
          <p className="mt-2 text-sm text-[var(--methus-muted)]">Xem bài cần làm và tiến độ trong từng lớp.</p>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <section aria-labelledby="study-next" className="methus-panel bg-[var(--methus-lime-pale)] p-5 sm:p-6 lg:col-span-8">
            <h2 id="study-next" className="text-sm font-semibold text-[var(--methus-olive)]">Hôm nay học gì?</h2>
            {isLoading ? (
              <p role="status" className="mt-3 text-sm text-[var(--methus-muted)]">Đang tìm bài tiếp theo…</p>
            ) : recommendedAssignment ? (
              <>
                <p className="mt-2 break-words text-2xl font-bold tracking-tight">{recommendedAssignment.title}</p>
                <p className="mt-2 text-sm text-[var(--methus-muted)]">Bài tập từ lớp của bạn chưa hoàn thành.</p>
                <Link href={`/sv/lop/${recommendedAssignment.classId}`} className="methus-button methus-button-primary mt-4">
                  Mở bài tập của lớp <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </>
            ) : (
              <>
                <p className="mt-2 text-2xl font-bold tracking-tight">{totalAssignments ? "Chọn chuyên đề để luyện tiếp" : "Bắt đầu với bài chẩn đoán"}</p>
                <p className="mt-2 text-sm text-[var(--methus-muted)]">
                  {totalAssignments ? "Bạn đã hoàn thành các bài tập đã giao." : "Chọn môn trong kho đề để bắt đầu luyện tập."}
                </p>
                <Link href="/sv/kip-thi" className="methus-button methus-button-primary mt-4">
                  Mở kho đề <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </>
            )}
          </section>

          <section aria-labelledby="assignment-progress" className="methus-panel p-5 sm:p-6 lg:col-span-4">
            <h2 id="assignment-progress" className="text-sm font-semibold">Tiến độ bài tập</h2>
            {isLoading ? (
              <p role="status" className="mt-3 text-sm text-[var(--methus-muted)]">Đang tải tiến độ…</p>
            ) : totalAssignments === 0 ? (
              <p className="mt-3 font-semibold">Chưa có bài được giao</p>
            ) : (
              <>
                <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{overallPercent}%</p>
                <div role="progressbar" aria-labelledby="assignment-progress" aria-valuenow={overallPercent} className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--methus-track)]">
                  <div className="h-full rounded-full bg-[var(--methus-olive)]" style={{ width: `${overallPercent}%` }} />
                </div>
                <p className="mt-2 text-sm text-[var(--methus-muted)]">{completedAssignments}/{totalAssignments} bài hoàn thành</p>
              </>
            )}
          </section>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-12">
          <section aria-labelledby="class-progress" className="methus-panel p-5 sm:p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="class-progress" className="text-xl font-bold tracking-tight">Tiến độ theo lớp</h2>
              <Link href="/sv/lop" className="methus-button">Lớp của tôi <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            {isLoading ? (
              <p role="status" className="mt-3 text-sm text-[var(--methus-muted)]">Đang tải danh sách lớp…</p>
            ) : validEnrollments.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--methus-muted)]">Gửi mã số sinh viên cho giảng viên để được thêm vào lớp.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--methus-border)]">
                {validEnrollments.map(({ classInfo: cls }) => {
                  if (!cls) return null;
                  const classAssignments = assignments.filter((assignment) => assignment.classId === cls.id);
                  const completed = classAssignments.filter(isAssignmentCompleted).length;
                  return (
                    <li key={cls.id}>
                      <Link href={`/sv/lop/${cls.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 hover:underline">
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-bold">{cls.course?.name.trim() || cls.name}</span>
                          <span className="block break-words text-xs text-[var(--methus-muted)]">{getClassCodeLabel(cls)} · {cls.name}</span>
                        </span>
                        <span className="text-sm tabular-nums text-[var(--methus-muted)]">
                          {classAssignments.length ? `${completed}/${classAssignments.length} bài` : "Chưa có bài"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <Link href="/sv/cau-sai" className="methus-button methus-button-outline mt-3">Xem câu đã sai</Link>
          </section>

          <section aria-labelledby="student-code" className="methus-panel p-5 sm:p-6 lg:col-span-4">
            <h2 id="student-code" className="text-sm font-semibold">Mã số sinh viên</h2>
            <p className="mt-2 break-words text-xl font-semibold tabular-nums">{getStudentCodeText(profile)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={profile.studentCode == null} onClick={() => void handleCopyStudentCode()} className="methus-button methus-button-outline">
                <Copy size={16} aria-hidden="true" /> Sao chép
              </button>
              <button type="button" onClick={() => { setNameDraft(profile.fullName); setEditNameOpen(true); }} className="methus-button">
                <Edit3 size={16} aria-hidden="true" /> Sửa tên
              </button>
            </div>
          </section>
        </div>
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
          <label htmlFor="student-full-name" className="mb-2 block text-sm font-bold text-[#161514]">
            Họ và tên
          </label>
          <input
            id="student-full-name"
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
