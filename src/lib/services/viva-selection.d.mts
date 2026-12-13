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

export type SectionType = "mcq" | "true_false" | "written";
export type BankScope = "shared" | "assigned" | "class";
export type SectionVivaStrategy =
  | "diagnose_mistake"
  | "probe_key_step"
  | "similar_variant"
  | "target_wrong_sub_items"
  | "counterexample_or_boundary"
  | "probe_ocr_step_gap";

export type ExamTemplateId = "topic" | "midterm" | "final";

export interface ExamTemplatePreset {
  readonly id: ExamTemplateId;
  readonly label: string;
  readonly mcqCount: number;
  readonly tfCount: number;
  readonly writtenCount: number;
  readonly flexibleWrittenCount: boolean;
  readonly scoring: Readonly<{
    multiple_choice: number;
    true_false: number;
    written: number;
  }>;
  readonly scoringScale: number;
}

export interface SectionVivaCandidate {
  itemId?: string;
  item_id?: string;
  id?: string;
  code?: string | null;
  topic?: string | null;
  isFocus?: boolean;
  is_focus?: boolean;
  studentCorrect?: boolean | null;
  student_correct?: boolean | null;
  studentSkipped?: boolean;
  student_skipped?: boolean;
  sympyStatus?: string | null;
  sympy_status?: string | null;
  stepGaps?: string[];
  step_gaps?: string[];
  historicalWrongRate?: number | null;
  historical_wrong_rate?: number | null;
  skillCount?: number;
  skill_count?: number;
  wrongSubItems?: string[];
  wrong_sub_items?: string[];
}

export interface PlannedSectionVivaItem {
  itemId: string;
  mandatory: boolean;
  reason: string;
  strategy: SectionVivaStrategy;
  rationaleVi: string;
  wrongSubItems: string[];
}

export interface SectionVivaPlan {
  sectionType: SectionType;
  statsEligible: boolean;
  statsUsed: boolean;
  mandatoryCount: number;
  extraCount: number;
  selectedItems: PlannedSectionVivaItem[];
  selectedIds: string[];
  skippedCorrectIds: string[];
  orchestratorMode: "gemini_hybrid" | "deterministic_fallback";
}

export declare const SKIPPED_CORRECT_FEEDBACK: string;
export declare const MIN_SERIOUS_SAMPLES_FOR_STATS: number;
export declare const MAX_EXTRA_VIVA_PER_SECTION: number;
export declare const EXAM_TEMPLATE_PRESETS: Readonly<Record<ExamTemplateId, ExamTemplatePreset>>;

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

export declare function planSectionVivaDeterministic(params: {
  sectionType: SectionType;
  bankScope?: BankScope;
  items: SectionVivaCandidate[];
  seriousSampleCount?: number;
  maxExtraQuestions?: number;
}): SectionVivaPlan;

export declare function enforceSectionVivaInvariants(params: {
  sectionType: SectionType;
  bankScope?: BankScope;
  items: SectionVivaCandidate[];
  seriousSampleCount?: number;
  maxExtraQuestions?: number;
  upstreamSelectedItems?: Array<Record<string, unknown>>;
  orchestratorMode?: "gemini_hybrid" | "deterministic_fallback";
}): SectionVivaPlan;
