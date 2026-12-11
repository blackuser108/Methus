import type { ExamQuestion, VivaExamItem } from "../models/exam";
import {
  type HistoricalErrorStat,
  inferAppliedSkillCount,
  selectVivaQuestions,
} from "./viva-selection.mjs";

export interface ClassroomVivaInitInput {
  questions: ExamQuestion[];
  answers: Record<string, string>;
  trueFalseAnswers: Record<string, Record<string, boolean>>;
  historicalErrors?: Record<string, HistoricalErrorStat>;
}

export interface ClassroomVivaSelectionMeta {
  totalObjective: number;
  selectedCount: number;
  wrongCount: number;
  selectedCorrectCount: number;
  skippedCorrectNumbers: number[];
}

export function summarizeClassroomChoice(
  q: ExamQuestion,
  answers: Record<string, string>,
  tfAnswers: Record<string, Record<string, boolean>>
): string {
  if (q.type === "trueFalse") {
    const tf = tfAnswers[String(q.number)] ?? {};
    const parts = Object.entries(tf)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}: ${v ? "Đúng" : "Sai"}`);
    return parts.length > 0 ? parts.join(", ") : "Chưa chọn";
  }
  const picked = answers[String(q.number)];
  if (!picked) return "Chưa chọn";
  const opt = q.options.find(
    (o) => o.label.toUpperCase() === picked.toUpperCase()
  );
  return opt ? `${opt.label}. ${opt.text}` : picked;
}

export function isClassroomStudentCorrect(
  q: ExamQuestion,
  answers: Record<string, string>,
  tfAnswers: Record<string, Record<string, boolean>>
): boolean {
  if (q.type === "trueFalse") {
    const tf = tfAnswers[String(q.number)];
    if (!tf || q.options.length === 0) return false;
    return q.options.every(
      (opt) => tf[opt.label.trim().toUpperCase()] === opt.isCorrect
    );
  }
  const picked = answers[String(q.number)]?.trim().toUpperCase();
  if (!picked) return false;
  const right = q.options
    .find((o) => o.isCorrect)
    ?.label.trim()
    .toUpperCase();
  return Boolean(right && picked === right);
}

function formatCorrectAnswerText(q: ExamQuestion): string {
  if (q.type === "trueFalse") {
    return q.options
      .map((opt) => `${opt.label}: ${opt.isCorrect ? "Đúng" : "Sai"}`)
      .join(" | ");
  }
  const right = q.options.find((o) => o.isCorrect);
  return right ? `${right.label}. ${right.text}` : "";
}

/**
 * Build selective 2-part classroom viva items:
 * - 100% of wrong/blank objective questions -> convert_essay
 * - Only a small top-priority subset of correct objective questions -> repeat_objective
 *   ranked by: (1) lecturer isFocus, (2) historical error rate, (3) applied skills/concepts.
 */
export function buildSelectiveClassroomViva(input: ClassroomVivaInitInput): {
  items: VivaExamItem[];
  selection: ClassroomVivaSelectionMeta;
} {
  const qs = input.questions ?? [];
  const answers = input.answers ?? {};
  const tfAnswers = input.trueFalseAnswers ?? {};
  const hist = input.historicalErrors ?? {};

  const candidates = qs.map((q, idx) => {
    const id = String(q.number);
    const stat = hist[id];
    return {
      id,
      position: idx + 1,
      isCorrect: isClassroomStudentCorrect(q, answers, tfAnswers),
      isFocus: q.isFocus === true,
      historicalWrongRate: stat?.wrongRate ?? null,
      historicalSampleCount: stat?.sampleCount ?? 0,
      skillCount: inferAppliedSkillCount({
        skillIds: q.skills,
        topic: q.topic,
        questionText: q.question,
        statementCount: q.type === "trueFalse" ? q.options.length : 0,
      }),
    };
  });

  const picked = selectVivaQuestions(candidates);
  const pickedMap = new Map(picked.selectedItems.map((it) => [it.id, it]));

  const correctItems: VivaExamItem[] = [];
  const wrongItems: VivaExamItem[] = [];

  qs.forEach((q, idx) => {
    const entry = pickedMap.get(String(q.number));
    if (!entry) return;
    const displayNum = idx + 1;
    const step1Summary = summarizeClassroomChoice(q, answers, tfAnswers);
    const expectedAnswer = formatCorrectAnswerText(q);

    if (entry.isCorrect) {
      correctItems.push({
        number: 0,
        sourceQuestionNumber: displayNum,
        sourceQuestionType: q.type,
        mode: "repeat_objective",
        questionType: q.type,
        topic: q.topic ?? "",
        question: q.question,
        options: q.options,
        expectedAnswer,
        studentStep1Summary: step1Summary,
        selectionReasons: entry.reasons,
      });
    } else {
      const isTf = q.type === "trueFalse";
      wrongItems.push({
        number: 0,
        sourceQuestionNumber: displayNum,
        sourceQuestionType: q.type,
        mode: "convert_essay",
        questionType: "essay",
        topic: isTf
          ? `Tự luận ${q.options.length} ý (Đúng/Sai)`
          : "Tự luận viết tay",
        question: q.question,
        options: isTf ? q.options : [],
        expectedAnswer,
        studentStep1Summary: step1Summary,
        selectionReasons: entry.reasons,
      });
    }
  });

  const items = [...correctItems, ...wrongItems].map((item, idx) => ({
    ...item,
    number: idx + 1,
  }));

  return {
    items,
    selection: {
      totalObjective: picked.totalObjectiveCount,
      selectedCount: picked.selectedIds.length,
      wrongCount: picked.wrongCount,
      selectedCorrectCount: picked.selectedCorrectCount,
      skippedCorrectNumbers: picked.skippedCorrectIds
        .map((id) => Number(id))
        .filter((n) => Number.isFinite(n)),
    },
  };
}
