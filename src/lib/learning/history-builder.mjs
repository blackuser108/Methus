/**
 * Unified Exam & Assignment History ("Lịch sử đề đã làm") builder & filter (AC6).
 * Combines:
 *  - exam_session (Kíp thi / Chẩn đoán)
 *  - comprehensive_test (Bài kiểm tra tổng theo môn)
 *  - classroom_assignment (Bài tập lớp)
 */

import { getSubjectMeta, isTrackedSubject } from "./subjects-catalog.mjs";

export const HISTORY_KIND_LABELS = Object.freeze({
  exam_session: "Kíp thi / Chẩn đoán",
  comprehensive_test: "Bài kiểm tra tổng",
  classroom_assignment: "Bài tập lớp",
});

export const HISTORY_STATUS_LABELS = Object.freeze({
  graded: "Đã chấm",
  unverified: "Chưa xác minh",
  in_progress: "Đang làm",
});

export function normalizeHistoryEntry(raw) {
  const kind =
    raw.kind === "exam_session" ||
    raw.kind === "comprehensive_test" ||
    raw.kind === "classroom_assignment"
      ? raw.kind
      : "exam_session";

  const status =
    raw.status === "graded" || raw.status === "unverified" || raw.status === "in_progress"
      ? raw.status
      : "in_progress";

  const subject = isTrackedSubject(raw.subject) ? raw.subject : "other";
  const subjectLabel =
    subject === "other"
      ? String(raw.subjectLabel || "Môn khác")
      : getSubjectMeta(subject)?.title ?? subject;

  const understandingPercent =
    typeof raw.understandingPercent === "number" && Number.isFinite(raw.understandingPercent)
      ? Math.round(raw.understandingPercent * 10) / 10
      : null;

  const scoreEarned =
    typeof raw.scoreEarned === "number" && Number.isFinite(raw.scoreEarned)
      ? Math.round(raw.scoreEarned * 100) / 100
      : null;

  const scoreMax =
    typeof raw.scoreMax === "number" && Number.isFinite(raw.scoreMax) && raw.scoreMax > 0
      ? Math.round(raw.scoreMax * 100) / 100
      : null;

  return {
    id: String(raw.id),
    kind,
    kindLabel: HISTORY_KIND_LABELS[kind],
    subject,
    subjectLabel,
    title: String(raw.title || "Bài làm"),
    subtitle: String(raw.subtitle || ""),
    timestamp: raw.timestamp ? String(raw.timestamp) : null,
    status,
    statusLabel: raw.statusDetailLabel || HISTORY_STATUS_LABELS[status],
    scoreEarned,
    scoreMax,
    understandingPercent,
    evaluatedCount: Math.max(0, Math.trunc(Number(raw.evaluatedCount) || 0)),
    plannedCount: Math.max(0, Math.trunc(Number(raw.plannedCount) || 0)),
    wrongCount: Math.max(0, Math.trunc(Number(raw.wrongCount) || 0)),
    detailHref: String(raw.detailHref || "/sv"),
    wrongReviewHref: raw.wrongReviewHref ? String(raw.wrongReviewHref) : null,
    summaryNote: raw.summaryNote ? String(raw.summaryNote) : null,
    topicStats: Array.isArray(raw.topicStats) ? raw.topicStats : [],
  };
}

/**
 * Sort history entries newest-first (null timestamps last).
 */
export function buildUnifiedHistory(entries) {
  return (entries ?? [])
    .filter(Boolean)
    .map(normalizeHistoryEntry)
    .sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return a.id.localeCompare(b.id);
    });
}

/**
 * Filter unified history by subject, kind, status, and text query.
 */
export function filterHistoryEntries(entries, filters = {}) {
  const subject = filters.subject || "all";
  const kind = filters.kind || "all";
  const status = filters.status || "all";
  const query = String(filters.query || "").trim().toLowerCase();

  return (entries ?? []).filter((entry) => {
    if (subject !== "all" && entry.subject !== subject) return false;
    if (kind !== "all" && entry.kind !== kind) return false;
    if (status !== "all" && entry.status !== status) return false;
    if (query) {
      const hay = `${entry.title} ${entry.subtitle} ${entry.subjectLabel} ${entry.kindLabel} ${entry.statusLabel}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function summarizeHistoryCounts(entries) {
  const list = entries ?? [];
  return {
    total: list.length,
    examSessions: list.filter((e) => e.kind === "exam_session").length,
    comprehensiveTests: list.filter((e) => e.kind === "comprehensive_test").length,
    classroomAssignments: list.filter((e) => e.kind === "classroom_assignment").length,
    graded: list.filter((e) => e.status === "graded").length,
    unverified: list.filter((e) => e.status === "unverified").length,
    inProgress: list.filter((e) => e.status === "in_progress").length,
  };
}
