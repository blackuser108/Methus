import type { SubjectId } from "./subjects-catalog.mjs";
import type {
  EvidenceSourceType,
  MasteryLevel,
  StudentEvidenceRecord,
  TopicMasterySummary,
  TopicPracticeLink,
} from "./mastery-engine.mjs";

export interface MilestoneSummary {
  id: string;
  sourceType: EvidenceSourceType;
  title: string;
  timestamp: string;
  overallPercent: number | null;
  evaluated: number;
}

export type TopicComparisonTrend =
  | "improved"
  | "declined"
  | "unchanged"
  | "newly_measured"
  | "not_retested"
  | "insufficient_data";

export interface TopicComparisonRow {
  topicId: string;
  topicLabel: string;
  beforePercent: number | null;
  afterPercent: number | null;
  currentPercent: number | null;
  delta: number | null;
  trend: TopicComparisonTrend;
  latestLevel: MasteryLevel;
  latestLabel: string;
  isRemainingWeakness: boolean;
  practiceLinks: TopicPracticeLink[];
}

export interface RemainingWeaknessItem {
  topicId: string;
  topicLabel: string;
  beforePercent: number | null;
  afterPercent: number | null;
  currentPercent: number | null;
  delta: number | null;
  trend: TopicComparisonTrend;
  level: MasteryLevel;
  label: string;
  recommendation: string;
  practiceLinks: TopicPracticeLink[];
}

export interface SubjectBeforeAfterComparison {
  subject: SubjectId;
  hasComparison: boolean;
  status: "no_baseline" | "missing_post" | "ready";
  milestoneCount: number;
  message: string;
  baseline: MilestoneSummary | null;
  latest: MilestoneSummary | null;
  overallBeforePercent: number | null;
  overallAfterPercent: number | null;
  overallDelta: number | null;
  improvedTopicsCount: number;
  declinedTopicsCount: number;
  unchangedTopicsCount: number;
  comparedTopicsCount: number;
  topicComparisons: TopicComparisonRow[];
  remainingWeaknesses: RemainingWeaknessItem[];
}

export declare function buildSubjectMilestones(
  subject: SubjectId,
  records: StudentEvidenceRecord[]
): Array<
  MilestoneSummary & {
    planned: number;
    topics: Record<
      string,
      {
        topicId: string;
        topicLabel: string;
        percent: number | null;
        earned: number;
        possible: number;
        evaluated: number;
        planned: number;
        status: "insufficient_data" | "measured";
      }
    >;
  }
>;

export declare function computeBeforeAfterComparison(params: {
  subject: SubjectId;
  records: StudentEvidenceRecord[];
  currentTopics?: TopicMasterySummary[];
}): SubjectBeforeAfterComparison;
