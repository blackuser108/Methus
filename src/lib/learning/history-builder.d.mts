import type { SubjectId } from "./subjects-catalog.mjs";

export type HistoryKind =
  | "exam_session"
  | "comprehensive_test"
  | "classroom_assignment";

export type HistoryStatus = "graded" | "unverified" | "in_progress";

export interface HistoryTopicStat {
  topicId: string;
  topicLabel: string;
  percent: number | null;
  status: "insufficient_data" | "measured";
}

export interface UnifiedHistoryEntry {
  id: string;
  kind: HistoryKind;
  kindLabel: string;
  subject: SubjectId | "other";
  subjectLabel: string;
  title: string;
  subtitle: string;
  timestamp: string | null;
  status: HistoryStatus;
  statusLabel: string;
  scoreEarned: number | null;
  scoreMax: number | null;
  understandingPercent: number | null;
  evaluatedCount: number;
  plannedCount: number;
  wrongCount: number;
  detailHref: string;
  wrongReviewHref: string | null;
  summaryNote: string | null;
  topicStats: HistoryTopicStat[];
}

export declare const HISTORY_KIND_LABELS: Record<HistoryKind, string>;
export declare const HISTORY_STATUS_LABELS: Record<HistoryStatus, string>;

export declare function normalizeHistoryEntry(raw: Partial<UnifiedHistoryEntry> & { id: string }): UnifiedHistoryEntry;
export declare function buildUnifiedHistory(
  entries: Array<Partial<UnifiedHistoryEntry> & { id: string }>
): UnifiedHistoryEntry[];
export declare function filterHistoryEntries(
  entries: UnifiedHistoryEntry[],
  filters?: {
    subject?: "all" | SubjectId | "other";
    kind?: "all" | HistoryKind;
    status?: "all" | HistoryStatus;
    query?: string;
  }
): UnifiedHistoryEntry[];
export declare function summarizeHistoryCounts(entries: UnifiedHistoryEntry[]): {
  total: number;
  examSessions: number;
  comprehensiveTests: number;
  classroomAssignments: number;
  graded: number;
  unverified: number;
  inProgress: number;
};
