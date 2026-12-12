import type { SubjectId } from "./subjects-catalog.mjs";
import type { MasteryLevel, TopicMasterySummary } from "./mastery-engine.mjs";

export interface PublicQuestionChoice {
  label: string;
  text: string;
}

export interface PublicComprehensiveQuestion {
  id: string;
  code: string;
  position: number;
  subject: SubjectId;
  topicId: string;
  topicLabel: string;
  submissionType: "multiple_choice" | "true_false" | "written";
  title: string;
  problemText: string;
  problemLatex: string | null;
  options: PublicQuestionChoice[] | { statements: PublicQuestionChoice[] } | null;
  maxPoints: number;
  selectionBucket: "weak_gap" | "coverage";
}

export interface PoolQuestionCandidate {
  id: string;
  code?: string;
  subject: SubjectId;
  topicId: string;
  topicLabel: string;
  submissionType: "multiple_choice" | "true_false" | "written";
  title?: string;
  problemText: string;
  problemLatex?: string | null;
  options: PublicQuestionChoice[] | { statements: PublicQuestionChoice[] } | null;
  answer?: string | null;
  groupAnswers?: Record<string, string> | null;
}

export interface PrivateComprehensiveKey {
  submissionType: "multiple_choice" | "true_false" | "written";
  answer: string | null;
  groupAnswers: Record<string, string> | null;
  maxPoints: number;
  topicId: string;
  topicLabel: string;
  hintTopic: string;
}

export interface ComprehensiveReadiness {
  subject: SubjectId;
  recommended: boolean;
  canStart: true;
  stage: "early_no_baseline" | "review_priority_first" | "recommended_now";
  badge: string;
  reason: string;
  recentAttemptsCount: number;
}

export interface ComprehensiveSelectionSummary {
  totalQuestions: number;
  weakGapCount: number;
  coverageCount: number;
  weakTopicsCovered: string[];
  otherTopicsCovered: string[];
}

export interface ComprehensiveItemResult {
  questionId: string;
  position: number;
  topicId: string;
  topicLabel: string;
  selectionBucket: "weak_gap" | "coverage";
  submittedAnswer: string | Record<string, string | null> | null;
  status: "scored" | "not_attempted" | "unverifiable";
  isCorrect: boolean | null;
  fraction: number | null;
  earnedPoints: number;
  maxPoints: number;
  feedback: string;
}

export interface ComprehensiveGradingResult {
  scoreEarned: number;
  scoreMax: number;
  understandingPercent: number | null;
  understandingStatus: "insufficient_data" | "measured";
  masteryLevel: MasteryLevel;
  masteryLabel: string;
  evaluatedCount: number;
  plannedCount: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  topicBreakdown: Array<{
    topicId: string;
    topicLabel: string;
    percent: number | null;
    evaluated: number;
    planned: number;
    status: "insufficient_data" | "measured";
    level: MasteryLevel;
    label: string;
  }>;
  itemResults: ComprehensiveItemResult[];
  gradedAt: string;
  scorePercentOfMax: number | null;
}

export declare function sanitizePublicQuestion(
  item: PoolQuestionCandidate & { maxPoints?: number; selectionBucket?: "weak_gap" | "coverage" },
  position: number
): PublicComprehensiveQuestion;

export declare function containsPrivateKeyFields(value: unknown): boolean;

export declare function computeComprehensiveReadiness(params: {
  subject: SubjectId;
  hasBaseline?: boolean;
  weakTopicsCount?: number;
  reviewedTopicsCount?: number;
  recentAttemptsCount?: number;
}): ComprehensiveReadiness;

export declare function selectComprehensiveQuestions(params: {
  subject: SubjectId;
  pool: PoolQuestionCandidate[];
  topicMastery?: TopicMasterySummary[];
  targetCount?: number;
  excludeIds?: string[];
  seed?: number;
}): {
  publicQuestions: PublicComprehensiveQuestion[];
  privateKeysById: Record<string, PrivateComprehensiveKey>;
  summary: ComprehensiveSelectionSummary;
};

export declare function gradeComprehensiveSubmission(params: {
  attemptId: string;
  subject: SubjectId;
  publicQuestions: PublicComprehensiveQuestion[];
  privateKeysById: Record<string, PrivateComprehensiveKey>;
  answers?: Record<string, string | Record<string, string | null> | null>;
  submittedAt?: string;
}): ComprehensiveGradingResult;
