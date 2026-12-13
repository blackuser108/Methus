import type { SubjectId } from "./subjects-catalog.mjs";
import type {
  MasteryLevel,
  SubjectMasteryOverview,
  TopicMasterySummary,
  TopicPracticeLink,
} from "./mastery-engine.mjs";

export type FsrsRatingValue = 1 | 2 | 3 | 4;

export interface FsrsRatingMeta {
  rating: FsrsRatingValue;
  key: "again" | "hard" | "good" | "easy";
  label: string;
  hint: string;
  tone: "pink" | "yellow" | "cyan" | "lime";
}

export interface FsrsCardState {
  key: string;
  subject: SubjectId;
  topicId: string;
  topicLabel: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  state: "new" | "learning" | "review" | "relearning";
  lastReviewAt: string | null;
  dueAt: string;
  scheduledDays: number;
  lastRating: FsrsRatingValue | null;
  cappedByExam?: boolean;
}

export interface FsrsIntervalPreview extends FsrsRatingMeta {
  scheduledDays: number;
  intervalLabel: string;
  dueAt: string;
  cappedByExam: boolean;
}

export interface FsrsQueueItem extends FsrsCardState {
  subjectTitle: string;
  subjectShortLabel: string;
  masteryPercent: number;
  masteryLevel: MasteryLevel;
  masteryLabel: string;
  evaluated: number;
  wrongCount: number;
  isDue: boolean;
  overdueDays: number;
  daysUntilDue: number;
  retrievabilityPercent: number | null;
  targetExamDate: string | null;
  daysUntilExam: number | null;
  practiceLinks: TopicPracticeLink[];
  previewIntervals: FsrsIntervalPreview[];
}

export declare const FSRS_WEIGHTS: readonly number[];
export declare const FSRS_RATINGS: readonly FsrsRatingMeta[];

export declare function makeFsrsCardKey(subject: SubjectId, topicId: string): string;
export declare function isValidTargetExamDate(dateStr: unknown): dateStr is string;
export declare function computeDaysUntilExam(
  targetExamDate: string | null | undefined,
  now?: Date | string
): number | null;
export declare function computeRetrievability(elapsedDays: number, stability: number): number;
export declare function stabilityToIntervalDays(stability: number, desiredRetention?: number): number;
export declare function createInitialFsrsCard(
  topicSummary: TopicMasterySummary,
  options?: { now?: Date | string; targetExamDate?: string | null }
): FsrsCardState | null;
export declare function reviewFsrsCard(
  card: FsrsCardState,
  rating: FsrsRatingValue,
  options?: { now?: Date | string; targetExamDate?: string | null }
): FsrsCardState;
export declare function formatIntervalLabelVi(days: number): string;
export declare function previewFsrsIntervals(
  card: FsrsCardState,
  options?: { now?: Date | string; targetExamDate?: string | null }
): FsrsIntervalPreview[];
export declare function buildFsrsSchedule(params: {
  subjects: SubjectMasteryOverview[];
  savedCards?: Record<string, FsrsCardState>;
  targetExamDates?: Partial<Record<SubjectId, string | null>>;
  now?: Date | string;
}): {
  queue: FsrsQueueItem[];
  cardsByKey: Record<string, FsrsQueueItem>;
  eligibleCount: number;
  dueNowCount: number;
  upcomingCount: number;
  reviewedCount: number;
};
