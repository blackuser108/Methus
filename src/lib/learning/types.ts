import type { SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type { FsrsCardState, FsrsQueueItem, FsrsRatingValue } from "@/lib/learning/fsrs-engine.mjs";
import type {
  aggregateStudentEvidence,
  SubjectMasteryOverview,
} from "@/lib/learning/mastery-engine.mjs";
import type { SubjectBeforeAfterComparison } from "@/lib/learning/before-after-engine.mjs";
import type {
  ComprehensiveGradingResult,
  ComprehensiveReadiness,
  ComprehensiveSelectionSummary,
  PublicComprehensiveQuestion,
} from "@/lib/learning/comprehensive-builder.mjs";
import type {
  summarizeHistoryCounts,
  UnifiedHistoryEntry,
} from "@/lib/learning/history-builder.mjs";

export type LearningStorageMode = "sql" | "storage" | "memory_fallback";

export interface FsrsReviewLog {
  id: string;
  subject: SubjectId;
  topicId: string;
  topicLabel: string;
  rating: FsrsRatingValue;
  scheduledDays: number;
  reviewedAt: string;
}

export interface StoredComprehensiveAttempt {
  id: string;
  subject: SubjectId;
  subjectTitle: string;
  title: string;
  status: "in_progress" | "submitted";
  createdAt: string;
  submittedAt: string | null;
  startedEarly: boolean;
  selectionSummary: ComprehensiveSelectionSummary;
  questions: PublicComprehensiveQuestion[];
  answers: Record<string, string | Record<string, string | null> | null>;
  gradingResult: ComprehensiveGradingResult | null;
}

export interface StudentLearningState {
  version: 1;
  targetExamDates: Partial<Record<SubjectId, string | null>>;
  fsrsCards: Record<string, FsrsCardState>;
  reviewLogs: FsrsReviewLog[];
  comprehensiveAttempts: StoredComprehensiveAttempt[];
  updatedAt: string;
}

export interface SubjectOverviewBundle extends SubjectMasteryOverview {
  targetExamDate: string | null;
  beforeAfter: SubjectBeforeAfterComparison;
  comprehensiveReadiness: ComprehensiveReadiness;
  recentComprehensiveAttempts: Array<{
    id: string;
    title: string;
    status: "in_progress" | "submitted";
    createdAt: string;
    submittedAt: string | null;
    scoreEarned: number | null;
    scoreMax: number | null;
    understandingPercent: number | null;
  }>;
}

export interface StudentLearningOverviewPayload {
  overall: ReturnType<typeof aggregateStudentEvidence>["overall"];
  subjects: SubjectOverviewBundle[];
  fsrs: {
    queue: FsrsQueueItem[];
    eligibleCount: number;
    dueNowCount: number;
    upcomingCount: number;
    reviewedCount: number;
  };
  history: UnifiedHistoryEntry[];
  historyCounts: ReturnType<typeof summarizeHistoryCounts>;
  targetExamDates: Partial<Record<SubjectId, string | null>>;
  storageMode: LearningStorageMode;
  generatedAt: string;
}
