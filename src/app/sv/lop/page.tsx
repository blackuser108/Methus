"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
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
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
            Lớp học của tôi ({validEnrollments.length})
          </h1>
          <p className="mt-1.5 text-sm text-[#55585C]">
            Chọn một lớp học để xem danh sách kíp thi / bài tập và vào làm bài.
          </p>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-14">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : validEnrollments.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-10 text-center text-sm text-[#55585C]">
            Bạn chưa được thêm vào lớp học nào.
            <br />
            Hãy cung cấp MSSV ở mục Tổng quan cho giảng viên.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {validEnrollments.map((enrollment, idx) => {
              const cls = enrollment.classInfo!;
              const courseName = cls.course?.name.trim() ?? "";
              const titleText = courseName || cls.name;
              const badgeBg = CIRCLE_PASTELS[idx % CIRCLE_PASTELS.length];
              return (
                <Link
                  key={cls.id}
                  href={`/sv/lop/${cls.id}`}
                  className="group flex items-start gap-4 rounded-[24px] border border-[#E9EAE5] bg-white p-6 transition hover:border-[#161514]"
                >
                  <span
                    className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-[#161514] ${badgeBg}`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-extrabold text-[#161514]">
                      {titleText}
                    </h2>
                    <div className="mt-2 space-y-1 text-xs text-[#55585C]">
                      <p>
                        <strong className="text-[#161514]">Mã lớp:</strong>{" "}
                        {getClassCodeLabel(cls)}
                      </p>
                      <p>
                        <strong className="text-[#161514]">Tên lớp:</strong>{" "}
                        {cls.name}
                      </p>
                      <p>
                        <strong className="text-[#161514]">Học kì:</strong>{" "}
                        {cls.semester}
                      </p>
                      {cls.room && cls.room.trim() && (
                        <p>
                          <strong className="text-[#161514]">Phòng:</strong>{" "}
                          {cls.room.trim()}
                        </p>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[#8A8C86] transition group-hover:translate-x-0.5 group-hover:text-[#161514]" />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}
