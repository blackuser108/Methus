import type { SubjectId } from "./subjects-catalog.mjs";

export type EvidenceStatus = "scored" | "not_attempted" | "unverifiable" | "error";
export type EvidenceSourceType =
  | "exam_session"
  | "classroom_assignment"
  | "comprehensive_test";

export type MasteryLevel =
  | "insufficient_data"
  | "weak"
  | "needs_work"
  | "developing"
  | "mastered";

export interface PlannedEvidence {
  id: string;
  subject: string;
  topic: string;
  maxPoints: number;
}

export interface EvidenceOutcome {
  id: string;
  status: EvidenceStatus;
  fraction: number | null;
}

export interface MetricSummary {
  percent: number | null;
  earned: number;
  possible: number;
  evaluated: number;
  planned: number;
  status: "insufficient_data" | "measured";
}

export interface MasteryClassification {
  level: MasteryLevel;
  label: string;
  shortLabel: string;
  tone: "outline" | "pink" | "yellow" | "cyan" | "lime";
  isWeak: boolean;
  eligibleForReview: boolean;
}

export interface StudentEvidenceRecord {
  id: string;
  subject: SubjectId;
  topicId: string;
  topicLabel: string;
  maxPoints: number;
  status: EvidenceStatus;
  fraction: number | null;
  sourceType: EvidenceSourceType;
  sourceId: string;
  sourceTitle: string;
  timestamp: string | null;
  practiceHref?: string | null;
  practiceLabel?: string | null;
}

export interface TopicPracticeLink {
  href: string;
  label: string;
  kind: EvidenceSourceType;
}

export interface TopicMasterySummary extends MetricSummary, MasteryClassification {
  topicId: string;
  topicLabel: string;
  subject: SubjectId;
  unverifiedCount: number;
  notAttemptedCount: number;
  wrongCount: number;
  sources: EvidenceSourceType[];
  lastMeasuredAt: string | null;
  practiceLinks: TopicPracticeLink[];
}

export interface SubjectMasteryOverview {
  subject: SubjectId;
  title: string;
  shortLabel: string;
  description: string;
  mastery: MetricSummary &
    MasteryClassification & {
      unverifiedCount: number;
      notAttemptedCount: number;
      wrongCount: number;
    };
  topics: TopicMasterySummary[];
  eligibleTopicsCount: number;
  priorityGaps: TopicMasterySummary[];
}

export declare const PENDING_EVIDENCE_STATUSES: Set<string>;
export declare function aggregateMastery(
  plan: PlannedEvidence[],
  outcomes: EvidenceOutcome[]
): {
  overall: MetricSummary;
  subjects: Array<
    MetricSummary & {
      subject: string;
      topics: Array<MetricSummary & { topic: string }>;
    }
  >;
};

export declare function classifyMasteryLevel(
  percent: number | null,
  status?: string | null
): MasteryClassification;

export declare function isEvidenceEligible(record: Partial<StudentEvidenceRecord> | null | undefined): boolean;

export declare function aggregateStudentEvidence(
  records: StudentEvidenceRecord[],
  options?: { includeCanonicalEmptyTopics?: boolean }
): {
  overall: MetricSummary &
    MasteryClassification & {
      unverifiedCount: number;
      notAttemptedCount: number;
      deltaPrecisionNote: number;
    };
  subjects: SubjectMasteryOverview[];
};

export declare function computeWrittenItemMax(
  position: number,
  writtenTotal: number,
  writtenScoringMode?: string | null
): number;

export declare function formatMasteryPercentVi(
  percent: number | null,
  status?: string | null
): string;
