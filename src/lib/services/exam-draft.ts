import { authenticatedFetch } from "@/lib/services/ai-fetch";
import type {
  AssignmentExamConfig,
  ClassroomVivaFlag,
  ClassroomVivaSection,
  EssayGradeItem,
  EssaySubmissionItem,
  EssaySympyGradeSummary,
  ExamQuestion,
  SectionUnderstandingMap,
  StudentQuizSubmissionData,
  SubmissionGradingDetails,
  VivaContextInfo,
  VivaExamItem,
} from "../models/exam";
import {
  SUBMIT_REASON_MANUAL,
  applyEqualPointsToEssays,
  encodeQuizAnswersPayload,
  encodeQuizSubmissionContent,
  evaluateQuizSubmissionDetailed,
  getEffectiveTotalMaxScore,
  getEssayItemImages,
  getExamScoreAllocation,
  isSectionedExamConfig,
  resolveEssaysForSubmission,
} from "../models/exam";
import type { InterviewQuestionRecord } from "../models/interview";
import { submissionsService } from "./submissions";
import { interviewAnswersService } from "./interview-answers";
import { essaySubmissionsService } from "./essay-submissions";

export type ExamDraftStep =
  | "objective"
  | "viva"
  | "essay"
  | "mcq"
  | "viva_mcq"
  | "true_false"
  | "viva_tf"
  | "viva_essay"
  | "done";

export interface SectionLocksState {
  mcqLocked?: boolean;
  tfLocked?: boolean;
  essayLocked?: boolean;
  mcqVivaDone?: boolean;
  tfVivaDone?: boolean;
  essayVivaDone?: boolean;
}

export interface SectionScoreSnapshot {
  answeredCount: number;
  correctCount: number;
  totalQuestions: number;
  score: number;
  maxScore: number;
  submittedAtIso?: string;
}

export interface ExamAttemptDraft {
  assignmentId: string;
  studentId: string;
  step: ExamDraftStep;
  startedAtIso: string;
  deadlineIso: string;
  selectedQuestionNumbers: number[];
  selectedEssayNumbers?: number[];
  answers: Record<string, string>;
  trueFalseAnswers: Record<string, Record<string, boolean>>;
  focusViolations: number;
  objectiveSavedAtIso?: string | null;
  sectionLocks?: SectionLocksState;
  mcqResult?: SectionScoreSnapshot | null;
  tfResult?: SectionScoreSnapshot | null;
  essaySympyResults?: Record<string, EssaySympyGradeSummary>;
  sectionUnderstanding?: SectionUnderstandingMap;
  vivaFlags?: ClassroomVivaFlag[];
  orchestratorBySection?: Partial<Record<ClassroomVivaSection, Record<string, unknown>>>;
  vivaItemsBySection?: Partial<Record<ClassroomVivaSection, VivaExamItem[]>>;
  vivaRecordsBySection?: Partial<Record<ClassroomVivaSection, InterviewQuestionRecord[]>>;
  vivaTextAnswersBySection?: Partial<Record<ClassroomVivaSection, Record<string, string>>>;
  vivaMcAnswersBySection?: Partial<Record<ClassroomVivaSection, Record<string, string>>>;
  vivaTfAnswersBySection?: Partial<Record<ClassroomVivaSection, Record<string, Record<string, boolean>>>>;
  vivaEssaySubmissionsBySection?: Partial<Record<ClassroomVivaSection, Record<string, EssaySubmissionItem>>>;
  vivaContext?: VivaContextInfo | null;
  vivaExamItems?: VivaExamItem[];
  vivaMcAnswers?: Record<string, string>;
  vivaTfAnswers?: Record<string, Record<string, boolean>>;
  vivaEssayAnswers?: Record<string, string>;
  /** Bài làm tự luận viết tay (nhiều ảnh + OCR) cho các câu làm sai trong Vấn đáp AI */
  vivaEssaySubmissions?: Record<string, EssaySubmissionItem>;
  vivaRecords: InterviewQuestionRecord[];
  vivaCompleted: boolean;
  vivaCompletedAtIso?: string | null;
  vivaUnderstandingPct?: number | null;
  vivaAiSummary?: string | null;
  essayAnswers: EssaySubmissionItem[];
  updatedAtIso: string;
}

function draftKey(assignmentId: string, studentId: string): string {
  return `methus_exam_draft_v2:${assignmentId}:${studentId}`;
}

function compactEssayItemForStorage(
  item: EssaySubmissionItem,
  stripInlineBase64 = false
): EssaySubmissionItem {
  const images = getEssayItemImages(item).map((img) => ({
    ...img,
    imageUrl:
      img.storageProvider === "inline_fallback" ||
      img.imageUrl.startsWith("data:")
        ? stripInlineBase64
          ? ""
          : img.imageUrl.length > 60_000
            ? img.imageUrl.slice(0, 60_000)
            : img.imageUrl
        : img.imageUrl,
  }));
  const first = images.find((i) => i.imageUrl);
  return {
    ...item,
    images,
    imageUrl: first?.imageUrl ?? null,
  };
}

function compactVivaRecordsForStorage(
  records: InterviewQuestionRecord[],
  stripInlineBase64 = false
): InterviewQuestionRecord[] {
  return records.map((r) => {
    if (!r.images || r.images.length === 0) return r;
    return {
      ...r,
      images: r.images.map((img) => ({
        ...img,
        imageUrl:
          img.storageProvider === "inline_fallback" ||
          img.imageUrl.startsWith("data:")
            ? stripInlineBase64
              ? ""
              : img.imageUrl.length > 60_000
                ? img.imageUrl.slice(0, 60_000)
                : img.imageUrl
            : img.imageUrl,
      })),
    };
  });
}

export function loadExamDraft(
  assignmentId: string,
  studentId: string
): ExamAttemptDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(draftKey(assignmentId, studentId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ExamAttemptDraft;
    if (!parsed || parsed.assignmentId !== assignmentId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function compactSectionedVivaSubs(
  bySection:
    | Partial<Record<ClassroomVivaSection, Record<string, EssaySubmissionItem>>>
    | undefined,
  stripInlineBase64: boolean
): Partial<Record<ClassroomVivaSection, Record<string, EssaySubmissionItem>>> | undefined {
  if (!bySection) return undefined;
  const out: Partial<
    Record<ClassroomVivaSection, Record<string, EssaySubmissionItem>>
  > = {};
  for (const [sec, map] of Object.entries(bySection) as Array<
    [ClassroomVivaSection, Record<string, EssaySubmissionItem> | undefined]
  >) {
    if (!map) continue;
    out[sec] = Object.fromEntries(
      Object.entries(map).map(([k, v]) => [
        k,
        compactEssayItemForStorage(v, stripInlineBase64),
      ])
    );
  }
  return out;
}

export function saveExamDraft(draft: ExamAttemptDraft): void {
  if (typeof window === "undefined") return;
  const key = draftKey(draft.assignmentId, draft.studentId);
  const nowIso = new Date().toISOString();

  // Tầng 1: Lưu đầy đủ
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...draft, updatedAtIso: nowIso })
    );
    return;
  } catch {
    // Fallback xuống tầng 2
  }

  // Tầng 2: Rút gọn ảnh inline base64 quá lớn
  try {
    const compactVivaSubs = draft.vivaEssaySubmissions
      ? Object.fromEntries(
          Object.entries(draft.vivaEssaySubmissions).map(([k, v]) => [
            k,
            compactEssayItemForStorage(v, false),
          ])
        )
      : undefined;
    const compact: ExamAttemptDraft = {
      ...draft,
      vivaEssaySubmissions: compactVivaSubs,
      vivaEssaySubmissionsBySection: compactSectionedVivaSubs(
        draft.vivaEssaySubmissionsBySection,
        false
      ),
      vivaRecords: compactVivaRecordsForStorage(draft.vivaRecords ?? [], false),
      essayAnswers: (draft.essayAnswers ?? []).map((it) =>
        compactEssayItemForStorage(it, false)
      ),
      updatedAtIso: nowIso,
    };
    window.localStorage.setItem(key, JSON.stringify(compact));
    return;
  } catch {
    // Fallback xuống tầng 3
  }

  // Tầng 3: Bỏ hẳn chuỗi base64 inline nặng để ĐẢM BẢO luôn lưu được trạng thái bước thi (step, vivaCompleted, OCR)
  try {
    const strippedVivaSubs = draft.vivaEssaySubmissions
      ? Object.fromEntries(
          Object.entries(draft.vivaEssaySubmissions).map(([k, v]) => [
            k,
            compactEssayItemForStorage(v, true),
          ])
        )
      : undefined;
    const stripped: ExamAttemptDraft = {
      ...draft,
      vivaEssaySubmissions: strippedVivaSubs,
      vivaEssaySubmissionsBySection: compactSectionedVivaSubs(
        draft.vivaEssaySubmissionsBySection,
        true
      ),
      vivaRecords: compactVivaRecordsForStorage(draft.vivaRecords ?? [], true),
      essayAnswers: (draft.essayAnswers ?? []).map((it) =>
        compactEssayItemForStorage(it, true)
      ),
      updatedAtIso: nowIso,
    };
    window.localStorage.setItem(key, JSON.stringify(stripped));
  } catch {
    // Ignore
  }
}

export function clearExamDraft(assignmentId: string, studentId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(draftKey(assignmentId, studentId));
  } catch {
    // Ignore
  }
}

/**
 * Nộp toàn bộ bài thi (Phần I & II + Vấn đáp AI 2 phần + Phần III Tự luận viết tay nhiều ảnh)
 * lên Supabase trong một lần hoàn tất duy nhất để tương thích tuyệt đối với
 * trigger `guard_submission_fields()` hiện có trên database.
 */
export async function finalizeAndSubmitExam(params: {
  assignmentId: string;
  assignmentTitle?: string;
  studentId: string;
  studentName?: string;
  maxScore: number;
  examConfig: AssignmentExamConfig;
  attemptQuestions: ExamQuestion[];
  draft: ExamAttemptDraft;
  autoSubmitted?: boolean;
  submitReason?: string;
}): Promise<{ submissionId: string }> {
  const {
    assignmentId,
    assignmentTitle = "Bài kiểm tra",
    studentId,
    studentName = "Sinh viên",
    maxScore,
    examConfig,
    attemptQuestions,
    draft,
    autoSubmitted = false,
    submitReason = SUBMIT_REASON_MANUAL,
  } = params;

  const now = new Date();
  const selectedEssayNums =
    draft.selectedEssayNumbers && draft.selectedEssayNumbers.length > 0
      ? draft.selectedEssayNumbers
      : draft.essayAnswers.map((e) => e.questionNumber);

  // Gộp toàn bộ bản ghi vấn đáp từ các phần cuốn chiếu (nếu có) hoặc mảng vivaRecords cũ
  const sectionedRecords: InterviewQuestionRecord[] = [];
  if (draft.vivaRecordsBySection) {
    for (const sec of ["mcq", "true_false", "essay"] as const) {
      const list = draft.vivaRecordsBySection[sec];
      if (Array.isArray(list)) {
        for (const r of list) {
          sectionedRecords.push({ ...r, section: r.section ?? sec });
        }
      }
    }
  }
  const mergedVivaRecords: InterviewQuestionRecord[] = (
    sectionedRecords.length > 0 ? sectionedRecords : draft.vivaRecords ?? []
  ).map((rec, idx) => ({ ...rec, number: idx + 1 }));

  const sectionUnderstanding = draft.sectionUnderstanding ?? null;
  const computedOverallUnderstanding = (() => {
    if (typeof draft.vivaUnderstandingPct === "number") {
      return draft.vivaUnderstandingPct;
    }
    if (sectionUnderstanding) {
      const vals = [
        sectionUnderstanding.mcq,
        sectionUnderstanding.true_false,
        sectionUnderstanding.essay,
      ].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (vals.length > 0) {
        return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      }
    }
    return null;
  })();

  const subData: StudentQuizSubmissionData = {
    answers: draft.answers,
    trueFalseAnswers: draft.trueFalseAnswers,
    selectedQuestionNumbers: draft.selectedQuestionNumbers,
    selectedEssayNumbers: selectedEssayNums,
    note: "",
    autoSubmitted,
    submitReason,
    startedAt: new Date(draft.startedAtIso),
    submittedAt: now,
    focusViolations: draft.focusViolations,
    interviewCompleted: draft.vivaCompleted || !examConfig.vivaEnabled,
    interviewCompletedAt: draft.vivaCompletedAtIso
      ? new Date(draft.vivaCompletedAtIso)
      : draft.vivaCompleted
        ? now
        : null,
    interviewAiSummary: draft.vivaAiSummary ?? null,
    vivaUnderstandingPct: computedOverallUnderstanding,
    sectionUnderstanding: sectionUnderstanding
      ? { ...sectionUnderstanding, overall: computedOverallUnderstanding }
      : null,
    vivaFlags: draft.vivaFlags ?? [],
    essaySympyResults: draft.essaySympyResults ?? null,
    vivaContext: draft.vivaContext ?? null,
    interviewRecords: mergedVivaRecords,
    essayAnswers: draft.essayAnswers,
  };

  const resolvedEssays = resolveEssaysForSubmission(examConfig, subData);
  const alloc = getExamScoreAllocation(examConfig, maxScore, resolvedEssays);
  const effectiveMaxScore = getEffectiveTotalMaxScore(
    examConfig,
    maxScore,
    resolvedEssays
  );
  const scaledEssays =
    alloc.essayMaxScore > 0
      ? applyEqualPointsToEssays(resolvedEssays, alloc.essayMaxScore)
      : resolvedEssays;

  const detailedEval = evaluateQuizSubmissionDetailed(
    subData,
    attemptQuestions,
    alloc.objectiveMaxScore,
    {
      examTemplate: examConfig.examTemplate,
      mcqMaxScore: alloc.mcqMaxScore,
      trueFalseMaxScore: alloc.trueFalseMaxScore,
      allOrNothingTrueFalse: isSectionedExamConfig(examConfig),
    }
  );
  subData.autoScore = detailedEval.autoScore;
  subData.mcqScore = detailedEval.mcqScore ?? null;
  subData.trueFalseScore = detailedEval.trueFalseScore ?? null;

  // Chạy AI chấm tạm thời ngay khi sinh viên nộp bài (để học sinh xem được điểm AI chấm, chờ Giảng viên chốt)
  // Lưu ý: Không gửi studentName PII lên AI API!
  void studentName;
  if (alloc.vivaMaxScore > 0 || (alloc.essayMaxScore > 0 && scaledEssays.length > 0)) {
    try {
      const gradeRes = await authenticatedFetch("/api/ai/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentTitle,
          objectiveScore: detailedEval.autoScore,
          objectiveMaxScore: alloc.objectiveMaxScore,
          vivaMaxScore: alloc.vivaMaxScore,
          essayMaxScore: alloc.essayMaxScore,
          objectiveQuestionCount: attemptQuestions.length,
          essayQuestions: scaledEssays,
          essayAnswers: draft.essayAnswers.map((it) =>
            compactEssayItemForStorage(it, true)
          ),
          vivaRecords: compactVivaRecordsForStorage(mergedVivaRecords, true),
          vivaUnderstandingPct: computedOverallUnderstanding,
        }),
      });
      if (gradeRes.ok) {
        const gradeData = (await gradeRes.json()) as {
          aiSuggestedVivaScore?: number;
          vivaAiRationale?: string;
          items?: EssayGradeItem[];
          essaySympyResults?: Record<string, EssaySympyGradeSummary>;
          overallFeedback?: string;
        };
        if (gradeData.essaySympyResults) {
          subData.essaySympyResults = {
            ...(subData.essaySympyResults ?? {}),
            ...gradeData.essaySympyResults,
          };
        }
        const aiViva = Number(
          Math.max(
            0,
            Math.min(alloc.vivaMaxScore, gradeData.aiSuggestedVivaScore ?? 0)
          ).toFixed(2)
        );
        const essayItems = Array.isArray(gradeData.items) ? gradeData.items : [];
        const aiEssayTotal = Number(
          Math.min(
            alloc.essayMaxScore,
            essayItems.reduce(
              (acc, it) =>
                acc +
                (Number.isFinite(it.aiSuggestedScore)
                  ? it.aiSuggestedScore
                  : 0),
              0
            )
          ).toFixed(2)
        );
        const aiTotalScore = Number(
          Math.min(
            effectiveMaxScore,
            detailedEval.autoScore + aiViva + aiEssayTotal
          ).toFixed(2)
        );
        const provisionalDetails: SubmissionGradingDetails = {
          objectiveScore: detailedEval.autoScore,
          objectiveMaxScore: alloc.objectiveMaxScore,
          vivaMaxScore: alloc.vivaMaxScore,
          aiSuggestedVivaScore: aiViva,
          vivaLecturerScore: aiViva,
          vivaAiRationale: gradeData.vivaAiRationale?.trim() || null,
          essayItems,
          aiEssayTotal,
          essayTotal: aiEssayTotal,
          essayMaxScore: alloc.essayMaxScore,
          essayAndVivaTotal: Number((aiViva + aiEssayTotal).toFixed(2)),
          essayAndVivaMaxScore: Number(
            (alloc.vivaMaxScore + alloc.essayMaxScore).toFixed(2)
          ),
          aiTotalScore,
          finalTotalScore: aiTotalScore,
          aiOverallFeedback: gradeData.overallFeedback?.trim() || null,
          finalizedAt: null,
          finalizedBy: null,
        };
        subData.gradingDetails = provisionalDetails;
        if (gradeData.overallFeedback?.trim()) {
          subData.interviewAiSummary = gradeData.overallFeedback.trim();
        }
      }
    } catch {
      // Nếu AI tạm gián đoạn, trang kết quả sẽ tự gọi chấm dự phòng
    }
  }

  // Thu thập toàn bộ URL ảnh Cloud Storage từ cả Vấn đáp AI (câu sai tự luận) lẫn Phần III Tự luận
  const cloudUrlSet = new Set<string>();
  for (const r of mergedVivaRecords) {
    for (const img of r.images ?? []) {
      if (img.imageUrl && /^https?:\/\//i.test(img.imageUrl)) {
        cloudUrlSet.add(img.imageUrl);
      }
    }
  }
  for (const e of draft.essayAnswers) {
    for (const img of getEssayItemImages(e)) {
      if (img.imageUrl && /^https?:\/\//i.test(img.imageUrl)) {
        cloudUrlSet.add(img.imageUrl);
      }
    }
  }
  const cloudUrls = Array.from(cloudUrlSet);
  const primaryFileUrl = cloudUrls.length > 0 ? cloudUrls.join("\n") : null;

  const existing = await submissionsService.getByAssignmentAndStudent({
    assignmentId,
    studentId,
  });

  let submissionId: string;

  if (!existing) {
    const created = await submissionsService.create({
      assignmentId,
      studentId,
      fileUrl: primaryFileUrl,
      content: encodeQuizSubmissionContent(subData),
      quizAnswers: encodeQuizAnswersPayload(subData),
      autoScore: detailedEval.autoScore,
      submitReason,
      interviewCompleted: subData.interviewCompleted,
      interviewCompletedAt: subData.interviewCompletedAt,
      focusViolations: draft.focusViolations,
      vivaUnderstandingPct: computedOverallUnderstanding,
    });
    submissionId = created.id;
  } else {
    submissionId = existing.id;
    await submissionsService.update(existing.id, {
      fileUrl: primaryFileUrl ?? existing.fileUrl,
      content: encodeQuizSubmissionContent(subData),
      interviewCompleted: subData.interviewCompleted,
      interviewCompletedAt: subData.interviewCompletedAt ?? now,
    });
  }

  // Ghi chi tiết Vấn đáp AI vào bảng `public.interview_answers`
  if (mergedVivaRecords.length > 0) {
    try {
      await interviewAnswersService.upsertAnswers({
        submissionId,
        records: mergedVivaRecords.map((r) => ({
          ...r,
          submissionId,
        })),
      });
    } catch {
      // Metadata vấn đáp đã được lưu dự phòng trong submissions.content JSONB
    }
  }

  // Ghi chi tiết Phần III Tự luận viết tay (nhiều ảnh + OCR) vào bảng `public.essay_submissions`
  if (draft.essayAnswers.length > 0) {
    try {
      await essaySubmissionsService.upsertStudentEssays({
        submissionId,
        essayQuestions: resolvedEssays,
        essayAnswers: draft.essayAnswers,
      });
    } catch {
      // Bài làm tự luận đã được lưu dự phòng trong submissions.content JSONB
    }
  }

  clearExamDraft(assignmentId, studentId);
  return { submissionId };
}
