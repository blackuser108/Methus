export type SelectionReason =
  | "wrong_or_blank"
  | "lecturer_focus"
  | "high_error_rate"
  | "multi_skill"
  | "priority_check";

export interface HistoricalErrorStat {
  wrongRate: number;
  sampleCount: number;
}

export interface VivaCandidate {
  id: string;
  position: number;
  isCorrect: boolean;
  isFocus?: boolean;
  historicalWrongRate?: number | null;
  historicalSampleCount?: number;
  skillCount: number;
}

export interface VivaSelectionItem {
  id: string;
  position: number;
  isCorrect: boolean;
  priorityScore: number;
  reasons: SelectionReason[];
}

export interface VivaSelectionResult {
  selectedIds: string[];
  selectedItems: VivaSelectionItem[];
  skippedCorrectIds: string[];
  wrongCount: number;
  correctCount: number;
  selectedCorrectCount: number;
  totalObjectiveCount: number;
}

export declare const SKIPPED_CORRECT_FEEDBACK: string;

export declare function inferAppliedSkillCount(params: {
  skillIds?: string[] | null;
  topic?: string | null;
  questionText?: string | null;
  statementCount?: number;
}): number;

export declare function computeHistoricalErrorRates(
  attempts: Array<Record<string, boolean>>
): Record<string, HistoricalErrorStat>;

export declare function selectVivaQuestions(
  candidates: VivaCandidate[],
  options?: { maxCorrectOverride?: number }
): VivaSelectionResult;
