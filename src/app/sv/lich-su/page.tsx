"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  GraduationCap,
  HelpCircle,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { StudentShell } from "@/components/student/StudentShell";
import { MethusBadge, MethusButton } from "@/components/ui/MethusKit";
import { Modal } from "@/components/ui/Modal";
import { formatMasteryPercentVi } from "@/lib/learning/mastery-engine.mjs";
import {
  filterHistoryEntries,
  type HistoryKind,
  type HistoryStatus,
  type UnifiedHistoryEntry,
} from "@/lib/learning/history-builder.mjs";
import type { SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type { StudentLearningOverviewPayload } from "@/lib/learning/types";
import { learningApi } from "@/lib/services/learning-api";
import { extractErrorMessage, formatDateTimeVi } from "@/lib/utils/format";

const KIND_ICON: Record<HistoryKind, React.ReactNode> = {
  exam_session: <BookOpenCheck className="h-4 w-4" />,
  comprehensive_test: <ClipboardCheck className="h-4 w-4" />,
  classroom_assignment: <GraduationCap className="h-4 w-4" />,
};

const STATUS_BADGE_TONE: Record<HistoryStatus, "lime" | "yellow" | "cyan"> = {
  graded: "lime",
  unverified: "yellow",
  in_progress: "cyan",
};

export default function StudentHistoryPage() {
  const { profile } = useAuth();
  const toast = useToast();

  const [overview, setOverview] = useState<StudentLearningOverviewPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [subjectFilter, setSubjectFilter] = useState<"all" | SubjectId>("all");
  const [kindFilter, setKindFilter] = useState<"all" | HistoryKind>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | HistoryStatus>("all");
  const [query, setQuery] = useState("");
  const [inspectEntry, setInspectEntry] = useState<UnifiedHistoryEntry | null>(null);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setIsLoading(true);
    try {
      const data = await learningApi.getOverview();
      setOverview(data);
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [profile, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    if (!overview) return [];
    return filterHistoryEntries(overview.history, {
      subject: subjectFilter,
      kind: kindFilter,
      status: statusFilter,
      query,
    });
  }, [kindFilter, overview, query, statusFilter, subjectFilter]);

  if (!profile) return null;

  const counts = overview?.historyCounts;
  const hasActiveFilter =
    subjectFilter !== "all" ||
    kindFilter !== "all" ||
    statusFilter !== "all" ||
    query.trim().length > 0;

  return (
    <StudentShell onRefresh={() => void loadData()} isRefreshing={isLoading}>
      <div className="space-y-6">
        {/* Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-3xl">
              Lịch sử đề đã làm
            </h1>
            <p className="mt-1.5 text-sm text-[#55585C]">
              Tổng hợp thống nhất tất cả Kíp thi, Bài kiểm tra tổng và Bài tập lớp thuộc tài khoản
              của bạn.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/sv/on-tap"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#161514] bg-white px-4 text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Bản đồ lỗ hổng &amp; FSRS
            </Link>
            <Link
              href="/sv/kiem-tra-tong"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition hover:bg-[#3A3834]"
            >
              Làm Bài kiểm tra tổng
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Summary Metrics */}
        {!isLoading && counts && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
              <p className="text-xs font-semibold text-[#55585C]">Tổng bài đã làm</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                {counts.total}
              </p>
            </div>
            <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
              <p className="text-xs font-semibold text-[#55585C]">Kíp thi / Chẩn đoán</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                {counts.examSessions}
              </p>
            </div>
            <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
              <p className="text-xs font-semibold text-[#55585C]">Bài kiểm tra tổng</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                {counts.comprehensiveTests}
              </p>
            </div>
            <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
              <p className="text-xs font-semibold text-[#55585C]">Bài tập lớp</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-[#161514]">
                {counts.classroomAssignments}
              </p>
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <section className="space-y-3 rounded-[24px] border border-[#E9EAE5] bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all", label: "Tất cả môn" },
                  { id: "calculus_1", label: "Giải tích 1" },
                  { id: "linear_algebra", label: "Đại số tuyến tính" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSubjectFilter(opt.id)}
                  className={`h-9 rounded-full px-4 text-xs font-bold transition ${
                    subjectFilter === opt.id
                      ? "bg-[#161514] text-white"
                      : "border border-[#E9EAE5] bg-[#F8F9F4] text-[#55585C] hover:border-[#161514] hover:text-[#161514]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#55585C]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên đề, mã đề, lớp học..."
                className="h-10 w-full rounded-full border border-[#E9EAE5] bg-[#F8F9F4] pl-10 pr-4 text-xs font-semibold text-[#161514] outline-none focus:border-[#161514] focus:bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E9EAE5] pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Tất cả loại bài" },
                  { id: "exam_session", label: "Kíp thi" },
                  { id: "comprehensive_test", label: "Bài kiểm tra tổng" },
                  { id: "classroom_assignment", label: "Bài tập lớp" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKindFilter(opt.id)}
                  className={`h-8 rounded-full px-3.5 text-xs font-bold transition ${
                    kindFilter === opt.id
                      ? "bg-[#CBF71F] text-[#161514]"
                      : "bg-[#F8F9F4] text-[#55585C] hover:text-[#161514]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-[#55585C]">
                Trạng thái:
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "all" | HistoryStatus)}
                  className="ml-2 h-8 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-3 text-xs font-bold text-[#161514]"
                >
                  <option value="all">Tất cả</option>
                  <option value="graded">Đã chấm</option>
                  <option value="unverified">Chưa xác minh</option>
                  <option value="in_progress">Đang làm</option>
                </select>
              </label>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSubjectFilter("all");
                    setKindFilter("all");
                    setStatusFilter("all");
                    setQuery("");
                  }}
                  className="text-xs font-bold text-[#4D6300] hover:underline"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>
        </section>

        {/* History List */}
        {isLoading ? (
          <div className="flex justify-center rounded-[24px] border border-[#E9EAE5] bg-white py-16">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
          </div>
        ) : !overview || overview.history.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-[#D5D7CF] bg-white p-10 text-center">
            <p className="text-base font-extrabold text-[#161514]">
              Bạn chưa có bài làm nào trong lịch sử
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#55585C]">
              Khi bạn làm Kíp thi, Bài kiểm tra tổng hoặc Bài tập lớp, toàn bộ kết quả và câu sai sẽ
              được tổng hợp tự động tại đây.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link
                href="/sv/kip-thi"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834]"
              >
                <BookOpenCheck className="h-4 w-4 text-[#CBF71F]" />
                Mở Ngân hàng đề
              </Link>
              <Link
                href="/sv/kiem-tra-tong"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-sm font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
              >
                Làm Bài kiểm tra tổng
              </Link>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-8 text-center">
            <p className="text-sm font-bold text-[#161514]">
              Không có bài làm nào khớp bộ lọc hiện tại.
            </p>
            <MethusButton
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setSubjectFilter("all");
                setKindFilter("all");
                setStatusFilter("all");
                setQuery("");
              }}
            >
              Xem toàn bộ lịch sử ({overview.history.length})
            </MethusButton>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filtered.map((entry) => (
              <article
                key={entry.id}
                className="flex flex-col justify-between gap-4 rounded-[24px] border border-[#E9EAE5] bg-white p-5 transition hover:border-[#161514] sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <MethusBadge tone="dark">
                      {KIND_ICON[entry.kind]}
                      {entry.kindLabel}
                    </MethusBadge>
                    <MethusBadge tone="outline">{entry.subjectLabel}</MethusBadge>
                    <MethusBadge tone={STATUS_BADGE_TONE[entry.status]}>
                      {entry.status === "graded" ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : entry.status === "unverified" ? (
                        <HelpCircle className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      {entry.statusLabel}
                    </MethusBadge>
                  </div>

                  <div>
                    <h2 className="break-words text-base font-extrabold text-[#161514]">
                      {entry.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#55585C]">
                      {entry.subtitle ? `${entry.subtitle} · ` : ""}
                      {formatDateTimeVi(entry.timestamp)}
                      {entry.plannedCount > 0
                        ? ` · Đã đánh giá ${entry.evaluatedCount}/${entry.plannedCount} mục`
                        : ""}
                    </p>
                  </div>

                  {entry.wrongCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1FA] px-2.5 py-0.5 text-xs font-bold text-[#9D174D]">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {entry.wrongCount} mục cần xem lại
                    </span>
                  )}
                </div>

                {/* Right Metrics + Actions */}
                <div className="flex flex-col items-start gap-3 sm:items-end">
                  <div className="flex flex-wrap items-baseline gap-4 sm:justify-end">
                    {entry.scoreEarned != null && entry.scoreMax != null && (
                      <div className="text-left sm:text-right">
                        <p className="text-[11px] font-semibold text-[#55585C]">Điểm</p>
                        <p className="font-mono text-lg font-extrabold text-[#161514]">
                          {entry.scoreEarned}/{entry.scoreMax}
                        </p>
                      </div>
                    )}
                    <div className="text-left sm:text-right">
                      <p className="text-[11px] font-semibold text-[#55585C]">Mức hiểu</p>
                      <p
                        className={`font-mono text-lg font-extrabold ${
                          entry.understandingPercent === null
                            ? "text-xs font-bold text-[#55585C]"
                            : entry.understandingPercent < 50
                              ? "text-[#9D174D]"
                              : "text-[#161514]"
                        }`}
                      >
                        {formatMasteryPercentVi(entry.understandingPercent)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {entry.topicStats.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setInspectEntry(entry)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E9EAE5] bg-[#F8F9F4] px-3.5 text-xs font-bold text-[#161514] transition hover:border-[#161514]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Tóm tắt chuyên đề
                      </button>
                    )}
                    {entry.wrongReviewHref &&
                      entry.wrongReviewHref !== entry.detailHref && (
                        <Link
                          href={entry.wrongReviewHref}
                          className="inline-flex h-9 items-center gap-1 rounded-full bg-[#FFD6F5] px-3.5 text-xs font-bold text-[#9D174D] transition hover:bg-[#FF6BDD] hover:text-[#161514]"
                        >
                          Xem câu sai
                        </Link>
                      )}
                    <Link
                      href={entry.detailHref}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#161514] px-4 text-xs font-bold text-white transition hover:bg-[#3A3834]"
                    >
                      {entry.status === "in_progress" ? "Tiếp tục" : "Xem chi tiết"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Quick Per-Topic Breakdown Modal */}
      <Modal
        open={inspectEntry != null}
        onClose={() => setInspectEntry(null)}
        title={inspectEntry?.title ?? "Tóm tắt chuyên đề"}
        footer={
          inspectEntry ? (
            <Link
              href={inspectEntry.detailHref}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#161514] px-5 text-xs font-bold text-white transition hover:bg-[#3A3834]"
            >
              Mở trang chi tiết bài làm
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null
        }
      >
        {inspectEntry && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#55585C]">
              <MethusBadge tone="dark">{inspectEntry.kindLabel}</MethusBadge>
              <MethusBadge tone="outline">{inspectEntry.subjectLabel}</MethusBadge>
              <span>{formatDateTimeVi(inspectEntry.timestamp)}</span>
            </div>
            {inspectEntry.summaryNote && (
              <p className="rounded-[14px] bg-[#F8F9F4] p-3 text-xs text-[#161514]">
                {inspectEntry.summaryNote}
              </p>
            )}
            <div className="space-y-2">
              {inspectEntry.topicStats.map((ts) => (
                <div
                  key={ts.topicId}
                  className="flex items-center justify-between gap-3 rounded-[14px] border border-[#E9EAE5] px-3.5 py-2.5 text-sm"
                >
                  <span className="font-bold text-[#161514]">{ts.topicLabel}</span>
                  <span className="font-mono font-extrabold text-[#161514]">
                    {formatMasteryPercentVi(ts.percent, ts.status)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </StudentShell>
  );
}
