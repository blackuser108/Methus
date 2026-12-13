export type SubjectId = "calculus_1" | "linear_algebra";

export interface CanonicalTopic {
  id: string;
  label: string;
}

export interface SubjectMeta {
  id: SubjectId;
  title: string;
  shortLabel: string;
  description: string;
  topics: Array<CanonicalTopic & { patterns: RegExp[] }>;
}

export declare const SUBJECT_IDS: readonly SubjectId[];
export declare const SUBJECT_CATALOG: Record<SubjectId, SubjectMeta>;

export declare function isTrackedSubject(value: unknown): value is SubjectId;
export declare function getSubjectMeta(subjectId: string | null | undefined): SubjectMeta | null;
export declare function getCanonicalTopics(subjectId: string | null | undefined): CanonicalTopic[];
export declare function normalizeSubjectId(rawSubject: unknown, hintText?: string): SubjectId | null;
export declare function normalizeTopic(
  subjectId: SubjectId | string | null | undefined,
  rawTopic: unknown,
  questionText?: string
): { topicId: string; topicLabel: string };
