"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2 } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import {
  MascotBeanYellow,
  MascotClawBlack,
  MascotDomeLime,
  MascotDropPink,
  PixelHeart,
  PixelStar,
  PuzzleCluster2x2,
  PuzzleMixYellow,
} from "@/components/ui/MethusMascots";
import {
  type ClassStudentModel,
  getClassCodeLabel,
} from "@/lib/models/domain";
import { classStudentsService } from "@/lib/services/class-students";
import { extractErrorMessage } from "@/lib/utils/format";

const CIRCLE_PASTELS = ["bg-[#CBF71F]", "bg-[#FFD6F5]", "bg-[#FFF04A]", "bg-[#EEFBE8]"];

export default function StudentClassesPage() {
  const { profile } = useAuth();
  const toast = useToast();
  const [enrollments, setEnrollments] = useState<ClassStudentModel[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadClasses = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const list = await classStudentsService.getClassesForStudent(profile.id);
      setEnrollments(list);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const validEnrollments = enrollments.filter((e) => e.classInfo != null);

  return (
    <StudentShell
      onRefresh={() => void loadClasses()}
      isRefreshing={isLoading}
    >
      <div className="space-y-8">
        {/* Header with Figma 92:4 decorative cluster */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
                Lớp của tôi
              </h1>
              <span className="rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold text-[#161514]">
                {validEnrollments.length} lớp
              </span>
            </div>
            <p className="mt-2 text-sm text-[#55585C] sm:text-base">
              Chọn một lớp học để xem danh sách kíp thi / bài tập và vào làm bài.
            </p>
          </div>
          <div className="hidden items-center gap-2 sm:flex" aria-hidden="true">
            <PixelStar size={20} />
            <PuzzleCluster2x2 size={104} />
            <PixelHeart size={22} />
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : validEnrollments.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            <p className="font-semibold text-[#161514]">
              Bạn chưa được thêm vào lớp học nào.
            </p>
            <p className="mt-1">
              Hãy cung cấp MSSV ở mục Tổng quan cho giảng viên hoặc luyện tập ngay tại Kho đề.
            </p>
            <Link
              href="/sv/kip-thi"
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-6 text-sm font-bold text-white transition hover:bg-[#3A3834]"
            >
              Mở Kho đề
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {validEnrollments.map((enrollment, idx) => {
              const cls = enrollment.classInfo!;
              const courseName = cls.course?.name.trim() ?? "";
              const titleText = courseName || cls.name;
              const badgeBg = CIRCLE_PASTELS[idx % CIRCLE_PASTELS.length];
              return (
                <Link
                  key={cls.id}
                  href={`/sv/lop/${cls.id}`}
                  className="group flex flex-col justify-between gap-5 rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                >
                  <div className="flex items-start gap-4">
                    <span
                      className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-extrabold text-[#161514] ${badgeBg}`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#F2FFC4] px-2.5 py-0.5 font-mono text-xs font-bold text-[#161514]">
                          {getClassCodeLabel(cls)}
                        </span>
                        <span className="rounded-full bg-[#F8F9F4] px-2.5 py-0.5 text-xs font-semibold text-[#55585C]">
                          HK {cls.semester}
                        </span>
                      </div>
                      <h2 className="mt-2 truncate text-xl font-extrabold text-[#161514]">
                        {titleText}
                      </h2>
                      <p className="mt-1 text-sm text-[#55585C]">
                        Lớp {cls.name}
                        {cls.room && cls.room.trim() ? ` · Phòng ${cls.room.trim()}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#E9EAE5] pt-4">
                    <span className="text-xs font-semibold text-[#55585C]">
                      Xem bài tập &amp; kíp thi của lớp
                    </span>
                    <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition group-hover:bg-[#3A3834]">
                      Vào lớp
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Bottom Peeking Mascot Strip (Figma 92:4) */}
        <section
          className="relative overflow-hidden rounded-[24px] border border-[#E9EAE5] bg-white px-6 pt-6 pb-0 sm:px-8"
          aria-hidden="true"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
            <div>
              <p className="text-base font-extrabold text-[#161514]">
                Học đều mỗi tuần, lấp đầy mọi mảnh ghép!
              </p>
              <p className="mt-0.5 text-xs text-[#55585C]">
                Hoàn thành bài tập trên lớp và vấn đáp AI để mở khoá toàn bộ báo cáo năng lực.
              </p>
            </div>
            <div className="flex items-end gap-1.5 translate-y-2">
              <PuzzleMixYellow size={60} />
              <MascotClawBlack size={58} />
              <MascotDomeLime size={56} />
              <MascotDropPink size={56} />
              <MascotBeanYellow size={56} />
            </div>
          </div>
        </section>
      </div>
    </StudentShell>
  );
}
