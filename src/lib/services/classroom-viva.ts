import type {
  ClassroomVivaFlag,
  ClassroomVivaSection,
  EssayQuestion,
  EssaySubmissionItem,
  EssaySympyGradeSummary,
  ExamQuestion,
  VivaExamItem,
} from "../models/exam";
import type { InterviewQuestionRecord } from "../models/interview";
import {
  type HistoricalErrorStat,
  MIN_SERIOUS_SAMPLES_FOR_STATS,
  type SectionType,
  type SectionVivaCandidate,
  type SectionVivaPlan,
  computeHistoricalErrorRates,
  enforceSectionVivaInvariants,
  inferAppliedSkillCount,
  planSectionVivaDeterministic,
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

// ==================== SECTIONED CLASSROOM VIVA (PHASE 2.1) ====================

export interface SectionedClassroomVivaInput {
  section: ClassroomVivaSection;
  questions?: ExamQuestion[];
  essayQuestions?: EssayQuestion[];
  answers?: Record<string, string>;
  trueFalseAnswers?: Record<string, Record<string, boolean>>;
  essayAnswers?: EssaySubmissionItem[];
  essaySympyResults?: Record<string, EssaySympyGradeSummary>;
  historicalErrors?: Record<string, HistoricalErrorStat>;
  seriousSampleCount?: number;
  maxExtraQuestions?: number;
  orchestratorSelection?: {
    selectedItems?: Array<Record<string, unknown>>;
    orchestratorMode?: "gemini_hybrid" | "deterministic_fallback";
  } | null;
}

export interface SectionedClassroomVivaResult {
  section: ClassroomVivaSection;
  sectionType: SectionType;
  items: VivaExamItem[];
  plan: SectionVivaPlan;
  candidates: SectionVivaCandidate[];
}

export function getTrueFalseWrongSubItems(
  q: ExamQuestion,
  tfAnswers: Record<string, Record<string, boolean>>
): string[] {
  const tf = tfAnswers[String(q.number)] ?? {};
  const wrong: string[] = [];
  for (const opt of q.options) {
    const label = opt.label.trim().toUpperCase();
    if (!label) continue;
    const picked = tf[label];
    if (typeof picked !== "boolean" || picked !== opt.isCorrect) {
      wrong.push(label);
    }
  }
  return wrong;
}

/**
 * Compute prior classroom historical wrong rates ONLY from serious attempts
 * (where answered ratio on the section's questions is >= 70%).
 * The caller / orchestrator then activates stats strictly when seriousSampleCount >= 10.
 */
export function computeClassroomSectionHistoricalStats(
  priorSubmissions: Array<{
    answers?: Record<string, string>;
    trueFalseAnswers?: Record<string, Record<string, boolean>>;
  }>,
  sectionQuestions: ExamQuestion[]
): {
  historicalErrors: Record<string, HistoricalErrorStat>;
  seriousSampleCount: number;
} {
  if (!sectionQuestions.length || !priorSubmissions.length) {
    return { historicalErrors: {}, seriousSampleCount: 0 };
  }
  const outcomes: Array<Record<string, boolean>> = [];

  for (const sub of priorSubmissions) {
    const ans = sub.answers ?? {};
    const tfAns = sub.trueFalseAnswers ?? {};
    let answered = 0;

    for (const q of sectionQuestions) {
      const key = String(q.number);
      if (q.type === "trueFalse") {
        const tf = tfAns[key];
        if (tf && Object.keys(tf).length > 0) answered += 1;
      } else if (ans[key] && ans[key].trim().length > 0) {
        answered += 1;
      }
    }

    const ratio = answered / sectionQuestions.length;
    if (ratio < 0.7) continue;

    const outcome: Record<string, boolean> = {};
    for (const q of sectionQuestions) {
      outcome[String(q.number)] = isClassroomStudentCorrect(q, ans, tfAns);
    }
    outcomes.push(outcome);
  }

  const seriousSampleCount = outcomes.length;
  if (seriousSampleCount < MIN_SERIOUS_SAMPLES_FOR_STATS) {
    return { historicalErrors: {}, seriousSampleCount };
  }

  return {
    historicalErrors: computeHistoricalErrorRates(outcomes),
    seriousSampleCount,
  };
}

function buildSectionVivaPrompt(params: {
  section: ClassroomVivaSection;
  strategy: string;
  isWrongOrBlank: boolean;
  wrongSubItems: string[];
  sympy?: EssaySympyGradeSummary;
}): string {
  const { section, strategy, isWrongOrBlank, wrongSubItems, sympy } = params;

  if (section === "true_false") {
    if (wrongSubItems.length > 0) {
      const joined = wrongSubItems.join(", ");
      return `Em đã chọn chưa chính xác ở các ý ${joined}. Hãy giải thích ngắn gọn vì sao từng ý (${joined}) là Đúng hay Sai và nêu điều kiện / định lý tương ứng.`;
    }
    return "Em đã chọn đúng toàn bộ các ý ở câu Đúng/Sai này. Hãy giải thích ngắn gọn điều kiện biên hoặc nêu một phản ví dụ để khẳng định lập luận cốt lõi của em.";
  }

  if (section === "essay") {
    if (sympy?.recommendedVivaPrompt?.trim()) {
      return sympy.recommendedVivaPrompt.trim();
    }
    if (sympy?.stepGaps && sympy.stepGaps.length > 0) {
      return `Hệ thống phát hiện bước giải tự luận cần làm rõ (${sympy.stepGaps.slice(0, 2).join("; ")}). Hãy giải thích chi tiết bước biến đổi này và điều kiện áp dụng.`;
    }
    return "Hãy giải thích bước biến đổi then chốt trong bài tự luận của em và nêu rõ điều kiện áp dụng công thức/định lý đã dùng.";
  }

  // MCQ
  if (isWrongOrBlank || strategy === "diagnose_mistake") {
    return "Phương án em chọn chưa khớp đáp án chuẩn. Hãy trình bày ngắn gọn các bước suy luận/biến đổi của em để xác định chính xác bước bị sai.";
  }
  if (strategy === "similar_variant") {
    return "Em đã chọn đúng đáp án. Hãy giải thích bước biến đổi cốt lõi và cho biết kết quả sẽ thay đổi thế nào nếu điều chỉnh hệ số/điều kiện biên của bài toán.";
  }
  return "Em đã chọn đúng đáp án. Hãy nêu ngắn gọn công thức hoặc bước lập luận quyết định giúp em đi tới đáp án này.";
}

/**
 * Section-scoped classroom viva builder adhering to exact Phase 2.1 invariants:
 * - bankScope = "class" -> 100% lecturer isFocus mandatory (MCQ, T/F, Essay)
 * - 100% wrong/blank mandatory (and Essay items with sympyVerdict === "verified_incorrect" or non-empty stepGaps)
 * - Max +3 extra per section ONLY on remaining correct items
 * - Historical error stats ONLY activated when seriousSampleCount >= 10
 * - Part 2 T/F tracks wrongSubItems and targets ONLY missed sub-items when wrong, or boundary/core statement when 5/5 right
 */
export function buildSectionedClassroomViva(
  input: SectionedClassroomVivaInput
): SectionedClassroomVivaResult {
  const section = input.section;
  const sectionType: SectionType = section === "essay" ? "written" : section;
  const answers = input.answers ?? {};
  const tfAnswers = input.trueFalseAnswers ?? {};
  const hist = input.historicalErrors ?? {};
  const seriousSampleCount = Math.max(0, Math.trunc(input.seriousSampleCount ?? 0));
  const maxExtraQuestions =
    typeof input.maxExtraQuestions === "number" ? input.maxExtraQuestions : 3;

  const candidates: SectionVivaCandidate[] = [];

  if (section === "essay") {
    const essays = input.essayQuestions ?? [];
    const essayAnsByNum = new Map<number, EssaySubmissionItem>();
    for (const a of input.essayAnswers ?? []) {
      essayAnsByNum.set(a.questionNumber, a);
    }
    const sympyMap = input.essaySympyResults ?? {};

    for (const eq of essays) {
      const key = String(eq.number);
      const ans = essayAnsByNum.get(eq.number);
      const sympy = sympyMap[key];
      const ocrText = (ans?.ocrText ?? "").trim();
      const hasImages =
        (Array.isArray(ans?.images) && ans.images.length > 0) ||
        Boolean(ans?.imageUrl?.trim());
      const skipped = !ocrText && !hasImages;
      const stepGaps = sympy?.stepGaps
        ? [...sympy.stepGaps]
        : skipped
          ? ["Chưa nộp lời giải tự luận"]
          : [];
      const sympyStatus =
        sympy?.sympyVerdict ?? (skipped ? "verified_incorrect" : "unverifiable");
      const studentCorrect = skipped
        ? false
        : sympy
          ? sympy.sympyVerdict === "verified_correct" && stepGaps.length === 0
          : null;

      candidates.push({
        itemId: key,
        code: `TL${eq.number}`,
        topic: eq.topic,
        isFocus: eq.isFocus === true,
        studentCorrect,
        studentSkipped: skipped,
        sympyStatus,
        stepGaps,
        historicalWrongRate: hist[key]?.wrongRate ?? null,
        skillCount: inferAppliedSkillCount({
          topic: eq.topic,
          questionText: eq.question,
        }),
        wrongSubItems: [],
      });
    }
  } else {
    const sectionQs = (input.questions ?? []).filter((q) =>
      section === "true_false" ? q.type === "trueFalse" : q.type !== "trueFalse"
    );

    for (const q of sectionQs) {
      const key = String(q.number);
      const stat = hist[key];
      if (section === "true_false") {
        const tfMap = tfAnswers[key] ?? {};
        const answeredSub = Object.keys(tfMap).length;
        const wrongSubItems = getTrueFalseWrongSubItems(q, tfAnswers);
        const isCorrect = q.options.length > 0 && wrongSubItems.length === 0;
        candidates.push({
          itemId: key,
          code: `Q${q.number}`,
          topic: q.topic ?? null,
          isFocus: q.isFocus === true,
          studentCorrect: isCorrect,
          studentSkipped: answeredSub === 0,
          historicalWrongRate: stat?.wrongRate ?? null,
          skillCount: inferAppliedSkillCount({
            skillIds: q.skills,
            topic: q.topic,
            questionText: q.question,
            statementCount: q.options.length,
          }),
          wrongSubItems,
        });
      } else {
        const picked = answers[key]?.trim();
        const isCorrect = isClassroomStudentCorrect(q, answers, tfAnswers);
        candidates.push({
          itemId: key,
          code: `Q${q.number}`,
          topic: q.topic ?? null,
          isFocus: q.isFocus === true,
          studentCorrect: isCorrect,
          studentSkipped: !picked,
          historicalWrongRate: stat?.wrongRate ?? null,
          skillCount: inferAppliedSkillCount({
            skillIds: q.skills,
            topic: q.topic,
            questionText: q.question,
          }),
          wrongSubItems: [],
        });
      }
    }
  }

  const plan =
    input.orchestratorSelection &&
    Array.isArray(input.orchestratorSelection.selectedItems)
      ? enforceSectionVivaInvariants({
          sectionType,
          bankScope: "class",
          items: candidates,
          seriousSampleCount,
          maxExtraQuestions,
          upstreamSelectedItems: input.orchestratorSelection.selectedItems,
          orchestratorMode:
            input.orchestratorSelection.orchestratorMode ?? "gemini_hybrid",
        })
      : planSectionVivaDeterministic({
          sectionType,
          bankScope: "class",
          items: candidates,
          seriousSampleCount,
          maxExtraQuestions,
        });

  const items: VivaExamItem[] = [];

  if (section === "essay") {
    const essayByNum = new Map(
      (input.essayQuestions ?? []).map((eq) => [String(eq.number), eq])
    );
    const essayAnsByNum = new Map(
      (input.essayAnswers ?? []).map((a) => [String(a.questionNumber), a])
    );
    const sympyMap = input.essaySympyResults ?? {};

    plan.selectedItems.forEach((planned, idx) => {
      const eq = essayByNum.get(planned.itemId);
      if (!eq) return;
      const ans = essayAnsByNum.get(String(eq.number));
      const sympy = sympyMap[planned.itemId];
      const ocrText = (ans?.ocrText ?? "").trim();
      const vivaPrompt = buildSectionVivaPrompt({
        section: "essay",
        strategy: planned.strategy,
        isWrongOrBlank: planned.mandatory,
        wrongSubItems: [],
        sympy,
      });

      items.push({
        number: idx + 1,
        sourceQuestionNumber: eq.number,
        mode: "convert_essay",
        questionType: "essay",
        topic: eq.topic,
        question: eq.question,
        options: [],
        expectedAnswer: eq.rubricHint ?? eq.expectedAnswerSympy ?? "",
        studentStep1Summary: ocrText
          ? ocrText.slice(0, 280)
          : "Chưa có nội dung lời giải OCR",
        selectionReasons: [planned.reason],
        section: "essay",
        mandatory: planned.mandatory,
        strategy: planned.strategy,
        rationaleVi: planned.rationaleVi,
        stepGaps: sympy?.stepGaps ?? [],
        sympyVerdict: sympy?.sympyVerdict,
        vivaPrompt,
        verifyType: eq.verifyType ?? undefined,
      });
    });
  } else {
    const qByNum = new Map(
      (input.questions ?? []).map((q) => [String(q.number), q])
    );

    plan.selectedItems.forEach((planned, idx) => {
      const q = qByNum.get(planned.itemId);
      if (!q) return;
      const isTf = q.type === "trueFalse";
      const wrongSubs = isTf
        ? planned.wrongSubItems.length > 0
          ? planned.wrongSubItems
          : getTrueFalseWrongSubItems(q, tfAnswers)
        : [];
      const isCorrect = isClassroomStudentCorrect(q, answers, tfAnswers);
      const step1Summary = summarizeClassroomChoice(q, answers, tfAnswers);
      const expectedAnswer = formatCorrectAnswerText(q);
      const vivaPrompt = buildSectionVivaPrompt({
        section,
        strategy: planned.strategy,
        isWrongOrBlank: !isCorrect,
        wrongSubItems: wrongSubs,
      });

      if (isTf) {
        const missedSet = new Set(wrongSubs);
        const targetedOptions =
          wrongSubs.length > 0
            ? q.options.filter((o) => missedSet.has(o.label.trim().toUpperCase()))
            : q.options;

        items.push({
          number: idx + 1,
          sourceQuestionNumber: q.number,
          sourceQuestionType: "trueFalse",
          mode: isCorrect ? "repeat_objective" : "convert_essay",
          questionType: isCorrect ? "trueFalse" : "essay",
          topic:
            wrongSubs.length > 0
              ? `Vấn đáp Đúng/Sai · Ý sai: ${wrongSubs.join(", ")}`
              : q.topic ?? "Vấn đáp Đúng/Sai · Xác minh lập luận",
          question: q.question,
          options: targetedOptions.length > 0 ? targetedOptions : q.options,
          expectedAnswer,
          studentStep1Summary: step1Summary,
          selectionReasons: [planned.reason],
          section: "true_false",
          mandatory: planned.mandatory,
          strategy: planned.strategy,
          rationaleVi: planned.rationaleVi,
          wrongSubItems: wrongSubs,
          vivaPrompt,
        });
      } else {
        items.push({
          number: idx + 1,
          sourceQuestionNumber: q.number,
          sourceQuestionType: "singleChoice",
          mode: isCorrect ? "repeat_objective" : "convert_essay",
          questionType: isCorrect ? "singleChoice" : "essay",
          topic: q.topic ?? (isCorrect ? "Xác minh hiểu bản chất" : "Định vị lỗi sai"),
          question: q.question,
          options: isCorrect ? q.options : [],
          expectedAnswer,
          studentStep1Summary: step1Summary,
          selectionReasons: [planned.reason],
          section: "mcq",
          mandatory: planned.mandatory,
          strategy: planned.strategy,
          rationaleVi: planned.rationaleVi,
          vivaPrompt,
        });
      }
    });
  }

  return {
    section,
    sectionType,
    items,
    plan,
    candidates,
  };
}

/**
 * Compute per-section `% Độ hiểu bài` and structured diagnostic flags
 * completely decoupled from raw P1/P2 objective score.
 */
export function computeClassroomSectionOutcome(params: {
  section: ClassroomVivaSection;
  items: VivaExamItem[];
  records: InterviewQuestionRecord[];
}): {
  sectionUnderstandingPct: number | null;
  vivaFlags: ClassroomVivaFlag[];
} {
  const { section, items, records } = params;
  const flagSection: ClassroomVivaFlag["section"] =
    section === "essay" ? "written" : section;
  const itemByNum = new Map(items.map((it) => [it.number, it]));

  const scores: number[] = [];
  const vivaFlags: ClassroomVivaFlag[] = [];

  for (const rec of records) {
    const item = itemByNum.get(rec.number);
    const weight =
      rec.rating === "dat" || rec.isCorrect === true
        ? 1
        : rec.rating === "kha"
          ? 0.7
          : rec.rating === "can_cai_thien" || rec.isCorrect === false
            ? 0.25
            : null;
    if (weight !== null) scores.push(weight);

    const itemId = String(item?.sourceQuestionNumber ?? rec.number);
    const failed =
      rec.rating === "can_cai_thien" || rec.isCorrect === false;

    if (failed) {
      if (item?.mode === "repeat_objective") {
        vivaFlags.push({
          itemId,
          questionNumber: item.sourceQuestionNumber,
          section: flagSection,
          code: "possible_guess",
          severity: "high",
          messageVi: `Câu ${itemId}: chọn đúng ở bài làm nhưng chưa bảo vệ được lập luận khi vấn đáp (nghi ngờ đoán mò).`,
        });
      } else {
        vivaFlags.push({
          itemId,
          questionNumber: item?.sourceQuestionNumber,
          section: flagSection,
          code: "broken_step",
          severity: "high",
          messageVi: `Câu ${itemId}: chưa khắc phục được bước bị gãy khi vấn đáp.`,
        });
      }
    }

    const wrongSubs = item?.wrongSubItems ?? rec.wrongSubItems ?? [];
    if (section === "true_false" && wrongSubs.length > 0 && failed) {
      vivaFlags.push({
        itemId,
        questionNumber: item?.sourceQuestionNumber,
        section: "true_false",
        code: "tf_sub_item_gap",
        severity: "warning",
        messageVi: `Câu ${itemId}: còn hổng lập luận ở các ý Đúng/Sai (${wrongSubs.join(", ")}).`,
        wrongSubItems: wrongSubs,
      });
    }

    const gaps = item?.stepGaps ?? rec.stepGaps ?? [];
    if (section === "essay" && gaps.length > 0 && (failed || rec.rating === "kha")) {
      vivaFlags.push({
        itemId,
        questionNumber: item?.sourceQuestionNumber,
        section: "written",
        code: "essay_step_gap",
        severity: failed ? "high" : "warning",
        messageVi: `Câu tự luận ${itemId}: còn lỗ hổng bước giải (${gaps.slice(0, 2).join("; ")}).`,
        stepGaps: gaps,
      });
    }
  }

  const sectionUnderstandingPct =
    scores.length > 0
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100)
      : null;

  return { sectionUnderstandingPct, vivaFlags };
}
