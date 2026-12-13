import crypto from "node:crypto";
import type { GradingContext, WrittenSympyResult } from "./exam-assessment";
import {
  type BankScope,
  type HistoricalErrorStat,
  type PlannedSectionVivaItem,
  type SectionType,
  type SectionVivaCandidate,
  type SectionVivaPlan,
  type SectionVivaStrategy,
  SKIPPED_CORRECT_FEEDBACK,
  enforceSectionVivaInvariants,
  inferAppliedSkillCount,
  planSectionVivaDeterministic,
  selectVivaQuestions,
} from "./viva-selection.mjs";

type Tier = 1 | 2 | 3;
type Verdict = "pass" | "partial" | "fail" | "unverifiable";
type Question = { id: string; code?: string; position?: number; problem_text: string; problem_latex: string | null };
type Variant = {
  questionId: string;
  prompt: string;
  verifyType: string;
  expectedAnswer?: string;
  sealedExpectedAnswer?: string;
  hint?: string;
};

export type VivaTurn = {
  itemId: string;
  section?: SectionType;
  tier: Tier;
  questionId: string;
  prompt: string;
  answer: string;
  score: number | null;
  verdict: Verdict;
  feedback: string;
  grader: string;
  reason?: string;
  strategy?: SectionVivaStrategy;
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
export type VivaOrchestratorSummary = {
  sectionType: SectionType;
  mandatoryCount: number;
  extraCount: number;
  statsEligible: boolean;
  statsUsed: boolean;
  orchestratorMode: "gemini_hybrid" | "deterministic_fallback";
};
export type VivaFlag = {
  itemId: string;
  section: SectionType;
  code: "possible_guess" | "broken_step" | "tf_sub_item_gap" | "essay_step_gap";
  severity: "warning" | "high";
  messageVi: string;
  wrongSubItems?: string[];
  stepGaps?: string[];
};
export type VivaView = {
  revision: number;
  completedItems: number;
  totalItems: number;
  section?: SectionType;
  current: {
    itemId: string;
    tier: Tier;
    prompt: string;
    hint?: string;
    strategy?: SectionVivaStrategy;
    reason?: string;
    rationaleVi?: string;
    wrongSubItems?: string[];
    sympyVerdict?: "verified_correct" | "verified_incorrect" | "unverifiable";
    stepGaps?: string[];
  } | null;
  selectionSummary?: VivaSelectionSummary;
  orchestratorSummary?: VivaOrchestratorSummary;
};
export type VivaInput = { revision: number; itemId: string; tier: Tier; answer: string };

const weights = { 1: 1, 2: 1.5, 3: 1.5 };
const fallbackPrompt = "Trình bày các bước lập luận của em.";
const verdicts = new Set(["pass", "partial", "fail", "unverifiable"]);

function readAnswerText(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const parts = [obj.text, obj.ocr_text, obj.latex]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
    if (parts.length > 0) return [...new Set(parts)].join("\n");
  }
  return "";
}

function getSealKey(): Buffer {
  const secret =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.AI_SERVICE_KEY?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Missing SUPABASE_SERVICE_ROLE_KEY or AI_SERVICE_KEY for sealing viva state in production."
      );
    }
    return crypto.createHash("sha256").update("methus-sectioned-viva-dev-key").digest();
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function sealExpectedAnswer(value?: string): string | undefined {
  if (!value) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getSealKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function unsealExpectedAnswer(sealed?: string): string | undefined {
  if (!sealed) return undefined;
  const parts = sealed.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getSealKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}

export function sealPending(pending: Pending | null): Pending | null {
  if (!pending) return null;
  const { expectedAnswer, ...rest } = pending.variant;
  return {
    ...pending,
    variant: {
      ...rest,
      ...(expectedAnswer ? { sealedExpectedAnswer: sealExpectedAnswer(expectedAnswer) } : {}),
    },
  };
}

export function unsealPending(pending: Pending | null | undefined): Pending | null {
  if (!pending || !pending.variant) return null;
  const { sealedExpectedAnswer, expectedAnswer, ...rest } = pending.variant;
  const decoded = expectedAnswer ?? unsealExpectedAnswer(sealedExpectedAnswer);
  return {
    ...pending,
    variant: {
      ...rest,
      ...(decoded ? { expectedAnswer: decoded } : {}),
    },
  };
}

const MASKED_PRIORITIZED_RATIONALE_VI =
  "Câu hỏi được chọn ưu tiên kiểm tra sâu mức độ hiểu bài.";

function maskFocusItemForStudent(item: unknown): unknown {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  const rec = item as Record<string, unknown>;
  if (rec.reason === "lecturer_mandatory") {
    return {
      ...rec,
      reason: "prioritized",
      ...(typeof rec.rationaleVi === "string" ? { rationaleVi: MASKED_PRIORITIZED_RATIONALE_VI } : {}),
      ...(typeof rec.rationale_vi === "string" ? { rationale_vi: MASKED_PRIORITIZED_RATIONALE_VI } : {}),
    };
  }
  return rec;
}

export function maskLecturerFocusInPlan(plan: SectionVivaPlan): SectionVivaPlan {
  return {
    ...plan,
    selectedItems: plan.selectedItems.map((it) =>
      it.reason === "lecturer_mandatory"
        ? { ...it, reason: "prioritized", rationaleVi: MASKED_PRIORITIZED_RATIONALE_VI }
        : it
    ),
  };
}

export function stripPrivateOrchestratorDecisions(
  decisions: Record<string, unknown> | null | undefined,
  options?: { maskLecturerFocus?: boolean }
): Record<string, unknown> {
  if (!decisions || typeof decisions !== "object" || Array.isArray(decisions)) return {};
  const maskFocus = Boolean(options?.maskLecturerFocus);
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(decisions)) {
    if (key.startsWith("_")) continue;
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const cleaned: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (k.startsWith("_")) continue;
        if (maskFocus && (k === "selectedItems" || k === "selected_items") && Array.isArray(v)) {
          cleaned[k] = v.map(maskFocusItemForStudent);
        } else {
          cleaned[k] = v;
        }
      }
      out[key] = cleaned;
    } else {
      out[key] = val;
    }
  }
  return out;
}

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
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision >= 300 ||
      typeof itemId !== "string" || (tier !== 1 && tier !== 2 && tier !== 3) ||
      typeof answer !== "string" || answer.length > 4000) return null;
  const trimmed = answer.trim();
  if (skip === true ? Boolean(trimmed) : !trimmed) return null;
  return { revision, itemId, tier, answer: trimmed };
}

/**
 * Select the subset of objective exam items for multi-tier viva (legacy single-shot objective flow).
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

/**
 * Call FastAPI POST /v1/viva/orchestrate for section-scoped viva orchestration,
 * always re-enforcing hard invariants (100% focus lock, 100% wrong/step-gap, <=3 extra correct,
 * >=10 serious samples gate) and falling back cleanly to planSectionVivaDeterministic.
 */
export async function orchestrateSectionViva(params: {
  sectionType: SectionType;
  bankScope: BankScope;
  seriousSampleCount: number;
  maxExtraQuestions?: number;
  items: SectionVivaCandidate[];
}): Promise<SectionVivaPlan> {
  const maxExtra = Math.min(3, Math.max(0, Math.trunc(params.maxExtraQuestions ?? 3)));
  const url = process.env.AI_SERVICE_URL?.trim();
  const key = process.env.AI_SERVICE_KEY?.trim();

  if (url && key && params.items.length > 0) {
    const fastapiScope = params.bankScope === "shared" ? "shared" : "assigned";
    const statsEligible = params.seriousSampleCount >= 10;
    try {
      const response = await fetch(`${url.replace(/\/+$/, "")}/v1/viva/orchestrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AI-Service-Key": key },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          section_type: params.sectionType,
          bank_scope: fastapiScope,
          serious_sample_count: Math.max(0, Math.trunc(params.seriousSampleCount || 0)),
          max_extra_questions: maxExtra,
          items: params.items.map((it) => ({
            item_id: String(it.itemId ?? it.item_id ?? it.id ?? ""),
            code: it.code ?? null,
            topic: it.topic ?? null,
            is_focus: Boolean(it.isFocus ?? it.is_focus),
            student_correct:
              typeof it.studentCorrect === "boolean"
                ? it.studentCorrect
                : typeof it.student_correct === "boolean"
                  ? it.student_correct
                  : null,
            student_skipped: Boolean(it.studentSkipped ?? it.student_skipped),
            sympy_status: it.sympyStatus ?? it.sympy_status ?? null,
            step_gaps: it.stepGaps ?? it.step_gaps ?? [],
            historical_wrong_rate: statsEligible
              ? (it.historicalWrongRate ?? it.historical_wrong_rate ?? null)
              : null,
            skill_count: it.skillCount ?? it.skill_count ?? 1,
            wrong_sub_items: it.wrongSubItems ?? it.wrong_sub_items ?? [],
          })),
        }),
        cache: "no-store",
      });

      if (response.ok) {
        const envelope = await response.json();
        const data = envelope?.ok && envelope?.data ? envelope.data : null;
        if (data && Array.isArray(data.selected_items)) {
          return enforceSectionVivaInvariants({
            sectionType: params.sectionType,
            bankScope: params.bankScope,
            items: params.items,
            seriousSampleCount: params.seriousSampleCount,
            maxExtraQuestions: maxExtra,
            upstreamSelectedItems: data.selected_items,
            orchestratorMode:
              data.orchestrator_mode === "gemini_hybrid"
                ? "gemini_hybrid"
                : "deterministic_fallback",
          });
        }
      }
    } catch {
      // Fall back cleanly to deterministic orchestrator
    }
  }

  return planSectionVivaDeterministic({
    sectionType: params.sectionType,
    bankScope: params.bankScope,
    items: params.items,
    seriousSampleCount: params.seriousSampleCount,
    maxExtraQuestions: maxExtra,
  });
}

function buildSectionTier1Prompt(params: {
  section: SectionType;
  item: Question;
  grading: GradingContext[string] | undefined;
  planned: PlannedSectionVivaItem | undefined;
  sympy?: WrittenSympyResult;
}): string {
  const { section, grading, planned, sympy } = params;
  const wrongSubs = planned?.wrongSubItems?.length
    ? planned.wrongSubItems
    : Array.isArray(grading?.wrong_sub_items)
      ? grading.wrong_sub_items
      : [];

  if (section === "true_false" && wrongSubs.length > 0) {
    const subsLabel = wrongSubs.join(", ");
    if (grading?.viva?.prompt_text) {
      return `Ý sai (${subsLabel}) · ${grading.viva.prompt_text}`;
    }
    return `Ở câu Đúng/Sai này, em chọn chưa chính xác ở các ý ${subsLabel}. Hãy giải thích ngắn gọn vì sao từng ý (${subsLabel}) là Đúng hay Sai và chỉ ra điều kiện/định lý liên quan.`;
  }

  if (section === "written") {
    if (sympy?.recommended_viva_prompt) {
      return sympy.recommended_viva_prompt;
    }
    if (sympy?.step_gaps && sympy.step_gaps.length > 0) {
      return `Trong bài tự luận của em có điểm cần làm rõ: ${sympy.step_gaps.slice(0, 2).join("; ")}. Hãy giải thích chi tiết bước biến đổi này và điều kiện áp dụng.`;
    }
    if (Array.isArray(grading?.core_viva_prompts) && typeof grading.core_viva_prompts[0] === "string") {
      return grading.core_viva_prompts[0];
    }
    return "Hãy giải thích bước biến đổi then chốt trong bài tự luận của em và nêu rõ điều kiện áp dụng công thức/định lý đã dùng.";
  }

  if (grading?.viva?.prompt_text) {
    return `${grading.viva.part ? `Ý ${grading.viva.part} · ` : ""}${grading.viva.prompt_text}`;
  }
  if (section === "true_false") {
    return "Em đã chọn đúng cả 5 ý. Hãy giải thích ngắn gọn điều kiện biên hoặc một phản ví dụ để khẳng định lập luận cho câu Đúng/Sai này.";
  }
  if (planned?.strategy === "diagnose_mistake") {
    return "Em đã chọn phương án chưa khớp đáp án chuẩn. Hãy trình bày các bước tính của em để AI giúp chỉ ra bước bị sai.";
  }
  return fallbackPrompt;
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

export function sectionVivaView(params: {
  section: SectionType;
  items: Question[];
  context: GradingContext;
  state: VivaState | null;
  plan: SectionVivaPlan;
  sympyByItem?: Record<string, WrittenSympyResult>;
  maskLecturerFocus?: boolean;
}): VivaView {
  const { section, items, context, state, sympyByItem } = params;
  const plan = params.maskLecturerFocus ? maskLecturerFocusInPlan(params.plan) : params.plan;
  const planMap = new Map(plan.selectedItems.map((p) => [p.itemId, p]));
  const itemMap = new Map(items.map((it) => [it.id, it]));
  // Preserve plan ordering (mandatory first, then extras) so mandatory questions are always probed cleanly
  const activeItems = plan.selectedIds
    .map((id) => itemMap.get(id))
    .filter((it): it is Question => Boolean(it));

  const turns = state?.turns ?? [];
  const pending = state?.pending ?? null;
  const lastItem = turns.at(-1)?.itemId;
  const itemIndex = lastItem ? activeItems.findIndex((item) => item.id === lastItem) : -1;
  const nextItem = activeItems[itemIndex + 1];

  let current: VivaView["current"] = null;
  if (pending) {
    const planned = planMap.get(pending.itemId);
    const sympy = sympyByItem?.[pending.itemId];
    current = {
      itemId: pending.itemId,
      tier: pending.tier,
      prompt: formatVivaPrompt(pending.variant.prompt),
      hint: pending.variant.hint,
      strategy: planned?.strategy,
      reason: planned?.reason,
      rationaleVi: planned?.rationaleVi,
      wrongSubItems: planned?.wrongSubItems,
      sympyVerdict: sympy?.sympy_verdict,
      stepGaps: sympy?.step_gaps,
    };
  } else if (nextItem) {
    const planned = planMap.get(nextItem.id);
    const sympy = sympyByItem?.[nextItem.id];
    current = {
      itemId: nextItem.id,
      tier: 1,
      prompt: buildSectionTier1Prompt({
        section,
        item: nextItem,
        grading: context[nextItem.id],
        planned,
        sympy,
      }),
      strategy: planned?.strategy,
      reason: planned?.reason,
      rationaleVi: planned?.rationaleVi,
      wrongSubItems: planned?.wrongSubItems,
      sympyVerdict: sympy?.sympy_verdict,
      stepGaps: sympy?.step_gaps,
    };
  }

  return {
    revision: turns.length,
    completedItems: pending ? Math.max(0, itemIndex) : itemIndex + 1,
    totalItems: activeItems.length,
    section,
    current,
    selectionSummary: {
      totalObjective: items.length,
      selectedCount: activeItems.length,
      wrongCount: plan.mandatoryCount,
      skippedCorrectCount: plan.skippedCorrectIds.length,
    },
    orchestratorSummary: {
      sectionType: plan.sectionType,
      mandatoryCount: plan.mandatoryCount,
      extraCount: plan.extraCount,
      statsEligible: plan.statsEligible,
      statsUsed: plan.statsUsed,
      orchestratorMode: plan.orchestratorMode,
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

/**
 * Evaluate one turn of section-scoped viva (`mcq` | `true_false` | `written`),
 * forwarding section_type, viva_strategy, wrong_sub_items, ocr_solution_text,
 * and sympy_diagnostics to FastAPI /v1/viva/evaluate & /v1/viva/generate.
 */
export async function assessSectionVivaTurn(params: {
  attemptId: string;
  section: SectionType;
  subject: string;
  items: Question[];
  context: GradingContext;
  state: VivaState | null;
  plan: SectionVivaPlan;
  current: NonNullable<VivaView["current"]>;
  answer: string;
  sympyByItem?: Record<string, WrittenSympyResult>;
}) {
  const { attemptId, section, subject, items, context, state, plan, current, answer, sympyByItem } = params;
  const itemMap = new Map(items.map((it) => [it.id, it]));
  const activeItems = plan.selectedIds
    .map((id) => itemMap.get(id))
    .filter((it): it is Question => Boolean(it));
  const { itemId, tier, prompt } = current;
  const item = activeItems.find(({ id }) => id === itemId);
  const grading = context[itemId];
  const unsealedPending = unsealPending(state?.pending);
  const variant = unsealedPending?.variant;
  const turns = state?.turns ?? [];
  if (!item || !grading || (tier !== 1 && !variant)) {
    throw new VivaUnavailable("Thiếu dữ liệu cho lượt vấn đáp này.");
  }

  const planned = plan.selectedItems.find((p) => p.itemId === itemId);
  const sympy = sympyByItem?.[itemId];
  const wrongSubItems = planned?.wrongSubItems?.length
    ? planned.wrongSubItems
    : Array.isArray(grading.wrong_sub_items)
      ? grading.wrong_sub_items
      : [];
  const ocrSolutionText = section === "written" ? readAnswerText(grading.answer_text) : undefined;
  const sympyDiagnostics =
    section === "written" && sympy
      ? {
          sympy_verdict: sympy.sympy_verdict,
          step_gaps: sympy.step_gaps,
          step_checks: sympy.step_checks,
          extracted_final_sympy: sympy.extracted_final_sympy,
        }
      : undefined;

  const questionId = variant?.questionId ?? grading.viva?.question_id ?? itemId;
  const source = grading.source_problem || [item.problem_latex, item.problem_text].filter(Boolean).join("\n");
  const baseSkills = grading.reference?.skill_ids ?? [];
  const focus = focusedSkill(grading.reference?.topic ?? "", baseSkills, source);
  const skills = [...new Set(focus ? [focus, ...baseSkills] : baseSkills)].slice(0, 20);
  const prior = turns.find((turn) => turn.itemId === itemId && turn.tier === 1);
  const start = turns[0]?.savedAt;
  const elapsed = start ? Math.max(0, Math.floor((Date.now() - Date.parse(start)) / 1000)) : 0;

  const sectionExtras = {
    section_type: section,
    viva_strategy: planned?.strategy ?? current.strategy,
    wrong_sub_items: wrongSubItems,
    ...(ocrSolutionText ? { ocr_solution_text: ocrSolutionText.slice(0, 8000) } : {}),
    ...(sympyDiagnostics ? { sympy_diagnostics: sympyDiagnostics } : {}),
  };

  const verifyStatus: "verified_correct" | "verified_incorrect" | "unverifiable" =
    section === "written"
      ? sympy?.sympy_verdict ?? "unverifiable"
      : grading.correct === true
        ? "verified_correct"
        : "verified_incorrect";

  const common = { session_id: attemptId, subject, skill_ids: skills, ...sectionExtras };

  const [grade, generation] = await Promise.all([
    callViva("evaluate", {
      ...common,
      tier,
      question_id: questionId,
      prompt_text: (variant?.prompt ?? `${prompt}\nĐề gốc: ${source}`).slice(0, 4000),
      student_answer_text: answer,
      expected_answer_sympy: variant?.expectedAnswer,
      verify_type: variant?.verifyType ?? "other",
      rubric: tier === 1 ? grading.viva?.rubric ?? grading.reference?.rubric ?? [] : [],
      prior_tier1_verdict: prior?.verdict,
      session_elapsed_sec: elapsed,
    }),
    tier === 1
      ? callViva("generate", {
          ...common,
          submission_id: itemId,
          question_id: itemId,
          problem_latex: source.slice(0, 4000),
          confirmed_steps: [],
          verify_status: verifyStatus,
        })
      : null,
  ]);

  if (
    grade.session_id !== attemptId ||
    grade.question_id !== questionId ||
    grade.tier !== tier ||
    !verdicts.has(grade.verdict) ||
    typeof grade.feedback_for_student !== "string" ||
    (grade.verdict === "unverifiable"
      ? grade.normalized_score !== null
      : !Number.isFinite(grade.normalized_score) || grade.normalized_score < 0 || grade.normalized_score > 1)
  ) {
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

  const turn: VivaTurn = {
    itemId,
    section,
    tier,
    questionId,
    prompt,
    answer,
    score: grade.normalized_score,
    verdict: grade.verdict,
    feedback: grade.feedback_for_student.slice(0, 1500),
    grader: String(grade.grader ?? "none"),
    reason: typeof grade.tier3_reason_code === "string" ? grade.tier3_reason_code.slice(0, 80) : undefined,
    strategy: planned?.strategy,
    savedAt: new Date().toISOString(),
  };

  const isSectionFinished = !pending && activeItems.at(-1)?.id === itemId;
  return {
    turn,
    pending: sealPending(pending),
    isSectionFinished,
  };
}

/**
 * Compute per-section understanding_pct (0..100), viva_flags, and per-item viva_result patch
 * when a section's viva finishes (NEVER mutates or deducts raw_total_score).
 */
export function computeSectionVivaOutcome(params: {
  section: SectionType;
  items: Question[];
  context: GradingContext;
  turns: VivaTurn[];
  plan: SectionVivaPlan;
  sympyByItem?: Record<string, WrittenSympyResult>;
}): {
  sectionUnderstandingPct: number | null;
  vivaFlags: VivaFlag[];
  vivaResultPatch: Record<string, {
    verdict: string;
    rubric_score: number | null;
    feedback: string;
    student_response: string;
    section: SectionType;
    strategy?: SectionVivaStrategy;
  }>;
} {
  const { section, items, context, turns, plan, sympyByItem } = params;
  const activeSet = new Set(plan.selectedIds);
  const planMap = new Map(plan.selectedItems.map((p) => [p.itemId, p]));
  const baseSummary = summarize(items, turns, activeSet);

  const vivaFlags: VivaFlag[] = [];
  const understandingScores: number[] = [];
  const vivaResultPatch: Record<string, {
    verdict: string;
    rubric_score: number | null;
    feedback: string;
    student_response: string;
    section: SectionType;
    strategy?: SectionVivaStrategy;
  }> = {};

  for (const item of items) {
    const id = item.id;
    const label = item.code || (item.position ? `Câu ${item.position}` : id);
    const summary = baseSummary[id];
    const grading = context[id];
    const planned = planMap.get(id);
    const sympy = sympyByItem?.[id];

    vivaResultPatch[id] = {
      ...summary,
      section,
      ...(planned?.strategy ? { strategy: planned.strategy } : {}),
    };

    if (summary.rubric_score !== null) {
      understandingScores.push(summary.rubric_score * 100);
    } else if (section === "written" && sympy?.understanding_pct != null) {
      understandingScores.push(sympy.understanding_pct);
    } else if (!activeSet.has(id) && grading?.correct === true) {
      understandingScores.push(100);
    }

    // Generate diagnostic flags
    const wrongSubs = planned?.wrongSubItems?.length
      ? planned.wrongSubItems
      : Array.isArray(grading?.wrong_sub_items)
        ? grading.wrong_sub_items
        : [];

    if (section === "true_false" && wrongSubs.length > 0) {
      vivaFlags.push({
        itemId: id,
        section,
        code: "tf_sub_item_gap",
        severity: "warning",
        messageVi: `${label} (Đúng/Sai): sai ở ý ${wrongSubs.join(", ")} (chấm cả câu).`,
        wrongSubItems: wrongSubs,
      });
    }

    if (section === "written" && sympy && (sympy.sympy_verdict === "verified_incorrect" || sympy.step_gaps.length > 0)) {
      vivaFlags.push({
        itemId: id,
        section,
        code: "essay_step_gap",
        severity: sympy.sympy_verdict === "verified_incorrect" ? "high" : "warning",
        messageVi:
          sympy.step_gaps.length > 0
            ? `${label} (Tự luận): phát hiện lỗ hổng bước giải (${sympy.step_gaps.slice(0, 2).join("; ")}).`
            : `${label} (Tự luận): đáp số SymPy chưa khớp, cần rà soát bước biến đổi.`,
        stepGaps: sympy.step_gaps,
      });
    }

    if (section !== "written" && summary.rubric_score !== null) {
      if (grading?.correct === true && (summary.verdict === "fail" || summary.rubric_score < 0.4)) {
        vivaFlags.push({
          itemId: id,
          section,
          code: "possible_guess",
          severity: "high",
          messageVi: `${label}: chọn đúng đáp án nhưng vấn đáp chưa đạt (${Math.round(summary.rubric_score * 100)}%) — nghi ngờ đoán mò.`,
        });
      } else if (grading?.correct === false && summary.rubric_score < 0.7) {
        vivaFlags.push({
          itemId: id,
          section,
          code: "broken_step",
          severity: "warning",
          messageVi: `${label}: làm sai và vấn đáp xác nhận hổng kiến thức (${Math.round(summary.rubric_score * 100)}%).`,
        });
      }
    }
  }

  const sectionUnderstandingPct =
    understandingScores.length > 0
      ? Number(
          (
            understandingScores.reduce((sum, val) => sum + val, 0) /
            understandingScores.length
          ).toFixed(2)
        )
      : plan.selectedIds.length === 0
        ? 100
        : null;

  return { sectionUnderstandingPct, vivaFlags, vivaResultPatch };
}
