import type { GradingContext } from "./exam-assessment";
import {
  type HistoricalErrorStat,
  SKIPPED_CORRECT_FEEDBACK,
  inferAppliedSkillCount,
  selectVivaQuestions,
} from "./viva-selection.mjs";

type Tier = 1 | 2 | 3;
type Verdict = "pass" | "partial" | "fail" | "unverifiable";
type Question = { id: string; position?: number; problem_text: string; problem_latex: string | null };
type Variant = {
  questionId: string;
  prompt: string;
  verifyType: string;
  expectedAnswer?: string;
  hint?: string;
};

export type VivaTurn = {
  itemId: string;
  tier: Tier;
  questionId: string;
  prompt: string;
  answer: string;
  score: number | null;
  verdict: Verdict;
  feedback: string;
  grader: string;
  reason?: string;
  savedAt: string;
};
type Pending = { itemId: string; tier: 2 | 3; variant: Variant };
export type VivaState = {
  turns: VivaTurn[];
  pending: Pending | null;
  selectedItems?: string[] | null;
};
export type VivaSelectionSummary = {
  totalObjective: number;
  selectedCount: number;
  wrongCount: number;
  skippedCorrectCount: number;
};
export type VivaView = {
  revision: number;
  completedItems: number;
  totalItems: number;
  current: { itemId: string; tier: Tier; prompt: string; hint?: string } | null;
  selectionSummary?: VivaSelectionSummary;
};
export type VivaInput = { revision: number; itemId: string; tier: Tier; answer: string };

const weights = { 1: 1, 2: 1.5, 3: 1.5 };
const fallbackPrompt = "Trình bày các bước lập luận của em.";
const verdicts = new Set(["pass", "partial", "fail", "unverifiable"]);

function focusedSkill(topic: string, skills: string[], source: string): string | undefined {
  if (skills.some((skill) => skill.startsWith("calc1.continuity."))) return "q03.continuity";
  const name = topic.toLowerCase();
  const known = [
    [/tập xác định/, "q03.domain"],
    [/khảo sát hàm/, skills.includes("calc1.graph.oblique_asymptote") ? "q03.asymptote" : "q03.curve"],
    [/tích phân suy rộng/, "q03.improper_integral"],
    [/hàm nhiều biến/, "q03.multivariable"],
    [/logic mệnh đề/, "q03.logic"],
    [/số phức/, "q03.complex"],
    [/nghịch ảnh/, "q03.mapping"],
    [/định thức/, /tham số|giá trị.+khả nghịch|không khả nghịch|tìm.{0,18}để.{0,60}khả nghịch/i.test(source) ? "la.condition" : "la.determinant"],
    [/hệ phương trình/, "la.linear_system"],
    [/không gian vectơ|ánh xạ tuyến tính/, "la.subspace_basis"],
    [/hạng ma trận/, "la.rank"],
  ] as const;
  return known.find(([pattern]) => pattern.test(name))?.[1];
}

export function formatVivaPrompt(prompt: string): string {
  if (prompt.includes("$") || /\\[([]/.test(prompt)) return prompt;
  return /^\s*\\(?:text|lim|int|frac|dfrac|begin|sqrt)\b/.test(prompt) ? `\\[${prompt}\\]` : prompt;
}

export function readVivaInput(body: Record<string, unknown>): VivaInput | null {
  const { revision, itemId, tier, answer, skip } = body;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision >= 30 ||
      typeof itemId !== "string" || (tier !== 1 && tier !== 2 && tier !== 3) ||
      typeof answer !== "string" || answer.length > 4000) return null;
  const trimmed = answer.trim();
  if (skip === true ? Boolean(trimmed) : !trimmed) return null;
  return { revision, itemId, tier, answer: trimmed };
}

/**
 * Select the subset of objective exam items for multi-tier viva.
 * Preserves any already-locked subset in `savedSelectedItems` so mid-session attempts stay stable.
 */
export function planExamVivaItems(
  items: Question[],
  context: GradingContext,
  options?: {
    focusItemIds?: string[];
    historicalErrors?: Record<string, HistoricalErrorStat>;
    savedSelectedItems?: string[] | null;
    savedState?: Pick<VivaState, "turns" | "selectedItems"> | null;
  }
) {
  const validIds = new Set(items.map((item) => item.id));
  const storedSelection = options?.savedState?.selectedItems ?? options?.savedSelectedItems;
  const saved = storedSelection?.filter((id) => validIds.has(id)) ??
    (options?.savedState?.turns.length ? [...validIds] : []);
  const wrongCount = items.filter((item) => context[item.id]?.correct !== true).length;

  if (saved.length > 0) {
    const savedSet = new Set(saved);
    const orderedIds = items.filter((item) => savedSet.has(item.id)).map((item) => item.id);
    const skippedCorrectIds = items
      .filter((item) => !savedSet.has(item.id) && context[item.id]?.correct === true)
      .map((item) => item.id);
    return {
      selectedIds: orderedIds,
      skippedCorrectIds,
      selectionSummary: {
        totalObjective: items.length,
        selectedCount: orderedIds.length,
        wrongCount,
        skippedCorrectCount: skippedCorrectIds.length,
      } satisfies VivaSelectionSummary,
    };
  }

  const focusSet = new Set(options?.focusItemIds ?? []);
  const hist = options?.historicalErrors ?? {};
  const selection = selectVivaQuestions(
    items.map((item, idx) => {
      const grading = context[item.id];
      const stat = hist[item.id];
      return {
        id: item.id,
        position: item.position ?? idx + 1,
        isCorrect: grading?.correct === true,
        isFocus: focusSet.has(item.id),
        historicalWrongRate: stat?.wrongRate ?? null,
        historicalSampleCount: stat?.sampleCount ?? 0,
        skillCount: inferAppliedSkillCount({
          skillIds: grading?.reference?.skill_ids,
          topic: grading?.reference?.topic,
          questionText: grading?.source_problem || item.problem_text,
        }),
      };
    })
  );

  return {
    selectedIds: selection.selectedIds,
    skippedCorrectIds: selection.skippedCorrectIds,
    selectionSummary: {
      totalObjective: selection.totalObjectiveCount,
      selectedCount: selection.selectedIds.length,
      wrongCount: selection.wrongCount,
      skippedCorrectCount: selection.skippedCorrectIds.length,
    } satisfies VivaSelectionSummary,
  };
}

function resolveActiveItems(items: Question[], state: VivaState | null, selectedItemIds?: string[] | null): Question[] {
  const chosen = selectedItemIds && selectedItemIds.length > 0
    ? selectedItemIds
    : state?.selectedItems && state.selectedItems.length > 0
      ? state.selectedItems
      : null;
  if (!chosen) return items;
  const chosenSet = new Set(chosen);
  const filtered = items.filter((item) => chosenSet.has(item.id));
  return filtered.length > 0 ? filtered : items;
}

export function vivaView(
  items: Question[],
  context: GradingContext,
  state: VivaState | null,
  selectedItemIds?: string[] | null
): VivaView {
  const activeItems = resolveActiveItems(items, state, selectedItemIds);
  const turns = state?.turns ?? [];
  const pending = state?.pending;
  const lastItem = turns.at(-1)?.itemId;
  const itemIndex = lastItem ? activeItems.findIndex((item) => item.id === lastItem) : -1;
  const nextItem = activeItems[itemIndex + 1];
  const viva = nextItem ? context[nextItem.id]?.viva : undefined;
  const prompt = `${viva?.part ? `Ý ${viva.part} · ` : ""}${viva?.prompt_text ?? fallbackPrompt}`;
  const activeSet = new Set(activeItems.map((it) => it.id));
  const wrongCount = items.filter((it) => context[it.id]?.correct !== true).length;
  const skippedCorrectCount = items.filter((it) => !activeSet.has(it.id) && context[it.id]?.correct === true).length;

  return {
    revision: turns.length,
    completedItems: pending ? Math.max(0, itemIndex) : itemIndex + 1,
    totalItems: activeItems.length,
    current: pending
      ? { itemId: pending.itemId, tier: pending.tier, prompt: formatVivaPrompt(pending.variant.prompt), hint: pending.variant.hint }
      : nextItem
        ? { itemId: nextItem.id, tier: 1, prompt }
        : null,
    selectionSummary: {
      totalObjective: items.length,
      selectedCount: activeItems.length,
      wrongCount,
      skippedCorrectCount,
    },
  };
}

export class VivaUnavailable extends Error {}

async function callViva(action: "evaluate" | "generate", body: object) {
  const url = process.env.AI_SERVICE_URL;
  const key = process.env.AI_SERVICE_KEY;
  if (url && key) {
    try {
      const response = await fetch(`${url.replace(/\/+$/, "")}/v1/viva/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AI-Service-Key": key },
        signal: AbortSignal.timeout(23_000),
        body: JSON.stringify(body),
        cache: "no-store",
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload.ok && payload.data) return payload.data;
      }
    } catch {
      // Keep the current turn open if the grading service cannot complete it.
    }
  }
  throw new VivaUnavailable("Dịch vụ vấn đáp tạm thời chưa trả được kết quả. Hãy thử gửi lại lượt này.");
}

function readVariant(value: unknown): Variant {
  if (!value || typeof value !== "object") throw new VivaUnavailable("Chưa nhận được câu vấn đáp tiếp theo.");
  const variant = value as Record<string, unknown>;
  const { question_id, prompt_latex, verify_type, expected_answer_sympy, answer_format_hint } = variant;
  if (typeof question_id !== "string" || !question_id || question_id.length > 64 ||
      typeof prompt_latex !== "string" || !prompt_latex.trim() || prompt_latex.length > 4000 ||
      typeof verify_type !== "string" || !verify_type) {
    throw new VivaUnavailable("Câu vấn đáp tiếp theo chưa hợp lệ. Hãy thử lại.");
  }
  return {
    questionId: question_id,
    prompt: prompt_latex,
    verifyType: verify_type,
    expectedAnswer: typeof expected_answer_sympy === "string" ? expected_answer_sympy : undefined,
    hint: typeof answer_format_hint === "string" ? answer_format_hint : undefined,
  };
}

function summarize(
  items: Question[],
  turns: Omit<VivaTurn, "savedAt">[],
  activeSet?: Set<string>
) {
  return Object.fromEntries(items.map(({ id }) => {
    const evidence = turns.filter((turn) => turn.itemId === id);
    if (evidence.length === 0 && activeSet && !activeSet.has(id)) {
      return [id, {
        verdict: "unverified",
        rubric_score: null,
        feedback: SKIPPED_CORRECT_FEEDBACK,
        student_response: "",
      }];
    }
    const verified = evidence.flatMap((turn) => turn.score === null ? [] : [{ score: turn.score, weight: weights[turn.tier] }]);
    const score = verified.length ? Number((verified.reduce((sum, t) => sum + t.score * t.weight, 0) /
      verified.reduce((sum, t) => sum + t.weight, 0)).toFixed(4)) : null;
    return [id, {
      verdict: score === null ? "unverified" : score >= 0.75 ? "pass" : score >= 0.4 ? "partial" : "fail",
      rubric_score: score,
      feedback: evidence.map((turn) => `Tầng ${turn.tier}: ${turn.feedback}`).join("\n"),
      student_response: evidence[0]?.answer ?? "",
    }];
  }));
}

export async function assessVivaTurn({
  attemptId, subject, items, context, state, current, answer, selectedItemIds,
}: {
  attemptId: string;
  subject: string;
  items: Question[];
  context: GradingContext;
  state: VivaState | null;
  current: NonNullable<VivaView["current"]>;
  answer: string;
  selectedItemIds?: string[] | null;
}) {
  const activeItems = resolveActiveItems(items, state, selectedItemIds);
  const activeSet = new Set(activeItems.map((it) => it.id));
  const { itemId, tier, prompt } = current;
  const item = activeItems.find(({ id }) => id === itemId);
  const grading = context[itemId];
  const variant = state?.pending?.variant;
  const turns = state?.turns ?? [];
  if (!item || !grading || tier !== 1 && !variant) throw new VivaUnavailable("Thiếu dữ liệu cho lượt vấn đáp này.");
  const questionId = variant?.questionId ?? grading.viva?.question_id ?? itemId;
  const source = grading.source_problem || [item.problem_latex, item.problem_text].filter(Boolean).join("\n");
  const baseSkills = grading.reference?.skill_ids ?? [];
  const focus = focusedSkill(grading.reference?.topic ?? "", baseSkills, source);
  const skills = [...new Set(focus ? [focus, ...baseSkills] : baseSkills)].slice(0, 20);
  const prior = turns.find((turn) => turn.itemId === itemId && turn.tier === 1);
  const start = turns[0]?.savedAt;
  const elapsed = start ? Math.max(0, Math.floor((Date.now() - Date.parse(start)) / 1000)) : 0;
  const common = { session_id: attemptId, subject, skill_ids: skills };
  const [grade, generation] = await Promise.all([
    callViva("evaluate", {
      ...common, tier, question_id: questionId,
      prompt_text: (variant?.prompt ?? (grading.source_problem ? `${prompt}\nĐề gốc: ${source}` : prompt)).slice(0, 4000),
      student_answer_text: answer,
      expected_answer_sympy: variant?.expectedAnswer,
      verify_type: variant?.verifyType ?? "other",
      rubric: tier === 1 ? grading.viva?.rubric ?? [] : [],
      prior_tier1_verdict: prior?.verdict, session_elapsed_sec: elapsed,
    }),
    tier === 1 ? callViva("generate", {
      ...common, submission_id: itemId, question_id: itemId,
      problem_latex: source.slice(0, 4000),
      confirmed_steps: [],
      verify_status: grading.correct === true ? "verified_correct" : "verified_incorrect",
    }) : null,
  ]);
  if (grade.session_id !== attemptId || grade.question_id !== questionId || grade.tier !== tier ||
      !verdicts.has(grade.verdict) || typeof grade.feedback_for_student !== "string" ||
      (grade.verdict === "unverifiable" ? grade.normalized_score !== null
        : !Number.isFinite(grade.normalized_score) || grade.normalized_score < 0 || grade.normalized_score > 1)) {
    throw new VivaUnavailable("Dịch vụ chưa trả kết quả hợp lệ cho lượt này. Hãy thử lại.");
  }

  let pending: Pending | null = null;
  if (tier === 1) {
    if (generation?.session_id !== attemptId || generation.submission_id !== itemId) {
      throw new VivaUnavailable("Câu biến thể chưa khớp với lượt thi. Hãy thử lại.");
    }
    pending = { itemId, tier: 2, variant: readVariant(generation.tier2) };
  } else if (tier === 2 && grade.should_trigger_tier3 === true) {
    const followup = readVariant(grade.tier3_question);
    if (followup.questionId === questionId || followup.prompt.trim() === variant?.prompt.trim()) {
      throw new VivaUnavailable("Câu kiểm tra lại bị trùng. Hãy thử gửi lại lượt này.");
    }
    pending = { itemId, tier: 3, variant: followup };
  }

  const turn: Omit<VivaTurn, "savedAt"> = {
    itemId, tier, questionId, prompt, answer, score: grade.normalized_score, verdict: grade.verdict,
    feedback: grade.feedback_for_student.slice(0, 1500), grader: String(grade.grader ?? "none"),
    reason: typeof grade.tier3_reason_code === "string" ? grade.tier3_reason_code.slice(0, 80) : undefined,
  };
  const results = !pending && activeItems.at(-1)?.id === itemId
    ? summarize(items, [...turns, turn], activeSet)
    : null;
  return { turn, pending, results };
}
