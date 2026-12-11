"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Edit3, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { LecturerShell } from "@/components/lecturer/LecturerShell";
import {
  ClassFormModal,
  type ClassFormValues,
} from "@/components/lecturer/ClassFormModal";
import { Modal } from "@/components/ui/Modal";
import {
  MascotWaveBlack,
  PixelHeart,
  PuzzleCream,
} from "@/components/ui/MethusMascots";
import {
  type ClassModel,
  type CourseModel,
  getClassCodeLabel,
  getClassStatusLabel,
} from "@/lib/models/domain";
import { classesService } from "@/lib/services/classes";
import { coursesService } from "@/lib/services/courses";
import { classStudentsService } from "@/lib/services/class-students";
import { extractErrorMessage } from "@/lib/utils/format";

export default function LecturerClassesPage() {
  const { profile } = useAuth();
  const toast = useToast();

  const [classes, setClasses] = useState<ClassModel[]>([]);
  const [courses, setCourses] = useState<CourseModel[]>([]);
  const [studentCountByClass, setStudentCountByClass] = useState<
    Record<string, number>
  >({});
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassModel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassModel | null>(null);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const [clsList, courseList] = await Promise.all([
        classesService.getByLecturer(profile.id),
        coursesService.getAll(),
      ]);
      const counts: Record<string, number> = {};
      if (clsList.length > 0) {
        const enrollments = await classStudentsService.getStudentsByClasses(
          clsList.map((c) => c.id)
        );
        for (const e of enrollments) {
          counts[e.classId] = (counts[e.classId] ?? 0) + 1;
        }
      }
      setClasses(clsList);
      setCourses(courseList);
      setStudentCountByClass(counts);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveClass = async (values: ClassFormValues) => {
    if (!profile) return;
    try {
      if (!editingClass) {
        await classesService.create({
          courseId: values.courseId,
          lecturerId: profile.id,
          name: values.name,
          semester: values.semester,
          room: values.room,
        });
        toast.showSuccess("Đã tạo lớp học mới.");
      } else {
        await classesService.update(editingClass.id, {
          courseId: values.courseId,
          clearCourse: values.courseId == null,
          name: values.name,
          semester: values.semester,
          room: values.room,
          status: values.status,
        });
        toast.showSuccess("Đã cập nhật lớp học.");
      }
      await loadData();
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await classesService.delete(deleteTarget.id);
      toast.showSuccess("Đã xoá lớp học.");
      setDeleteTarget(null);
      await loadData();
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    }
  };

  const filtered = classes.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      getClassCodeLabel(c).toLowerCase().includes(q) ||
      c.semester.toLowerCase().includes(q) ||
      (c.course?.name.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <LecturerShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
              Lớp học của tôi ({classes.length})
            </h1>
            <p className="mt-1.5 text-sm text-[#55585C] sm:text-base">
              Quản lý sinh viên theo MSSV, bài tập, kíp thi và năng lực từng
              lớp.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (courses.length === 0) {
                toast.showError(
                  "Chưa có học phần nào. Vui lòng tạo học phần ở Dashboard trước khi tạo lớp."
                );
                return;
              }
              setEditingClass(null);
              setModalOpen(true);
            }}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
          >
            <Plus className="h-4 w-4" />
            Tạo lớp
          </button>
        </div>

        {classes.length > 0 && (
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#55585C]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên lớp, mã lớp, học phần, học kỳ..."
              className="h-12 w-full rounded-full border border-[#E9EAE5] bg-white pl-11 pr-4 text-sm text-[#161514] outline-none transition focus:border-[#161514]"
            />
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-14">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            {classes.length === 0
              ? 'Chưa có lớp học nào. Nhấn "Tạo lớp" để bắt đầu và thêm sinh viên bằng MSSV.'
              : "Không tìm thấy lớp học phù hợp."}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((cls) => {
              const studentCount = studentCountByClass[cls.id] ?? 0;
              const courseName = cls.course?.name.trim() ?? "";
              return (
                <div
                  key={cls.id}
                  className="flex flex-col justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/gv/lop/${cls.id}`}
                        className="text-base font-extrabold text-[#161514] hover:underline"
                      >
                        Mã lớp: {getClassCodeLabel(cls)}
                        {courseName ? ` - Môn: ${courseName}` : ""}
                      </Link>
                      <span className="shrink-0 rounded-full bg-[#CBF71F] px-3 py-0.5 text-[11px] font-bold text-[#161514]">
                        {getClassStatusLabel(cls.status)}
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-1 text-xs text-[#55585C]">
                      <p>
                        <strong className="text-[#161514]">Lớp:</strong> {cls.name}
                      </p>
                      <p>
                        <strong className="text-[#161514]">Học kì:</strong> {cls.semester}
                        {cls.room ? ` • Phòng: ${cls.room}` : ""}
                      </p>
                      <p>
                        <strong className="text-[#161514]">Số sinh viên:</strong> {studentCount}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#E9EAE5] pt-4">
                    <Link
                      href={`/gv/lop/${cls.id}`}
                      className="inline-flex h-9 items-center rounded-full bg-[#CBF71F] px-4 text-xs font-bold text-[#161514] transition hover:bg-[#B7E010]"
                    >
                      Mở lớp &amp; Thêm sinh viên
                    </Link>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClass(cls);
                          setModalOpen(true);
                        }}
                        className="rounded-full p-2 text-[#55585C] transition hover:bg-[#F8F9F4] hover:text-[#161514]"
                        title="Sửa lớp học"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cls)}
                        className="rounded-full p-2 text-[#DC2626] transition hover:bg-[#FEF2F2]"
                        title="Xoá lớp học"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom Cyan Mascot Banner (Figma 106:271) */}
        <section className="relative flex flex-col items-start justify-between gap-5 overflow-hidden rounded-[24px] bg-[#35C8F4] px-7 py-7 sm:flex-row sm:items-center sm:px-10">
          <div className="relative z-10">
            <h2 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
              Quản lý lớp gọn gàng!
            </h2>
            <p className="mt-1.5 text-sm text-[#161514]/80">
              Chọn bất kỳ lớp nào để quản lý sinh viên theo MSSV, giao bài tập và theo dõi năng lực.
            </p>
          </div>
          <div className="relative z-10 flex shrink-0 items-center gap-2" aria-hidden="true">
            <PixelHeart size={24} className="self-start mt-2" />
            <MascotWaveBlack size={92} />
            <PuzzleCream size={92} />
          </div>
        </section>
      </div>

      <ClassFormModal
        open={modalOpen}
        existing={editingClass}
        courses={courses}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveClass}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xoá lớp học?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-[#50635D] hover:bg-[#F3F6F4]"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="rounded-xl bg-[#DC2626] px-4 py-2 text-sm font-bold text-white hover:bg-[#B91C1C]"
            >
              Xoá
            </button>
          </>
        }
      >
        {deleteTarget && (
          <p className="text-sm text-[#374151]">
            Bạn có chắc muốn xoá lớp{" "}
            <strong>&quot;{deleteTarget.name}&quot;</strong> (
            {getClassCodeLabel(deleteTarget)})?
          </p>
        )}
      </Modal>
    </LecturerShell>
  );
}
