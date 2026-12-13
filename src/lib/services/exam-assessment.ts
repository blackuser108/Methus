type Criterion = { criterion_id: string; description: string; max_score: number };

export type WrittenImageAttachment = {
  imageUrl?: string;
  storagePath?: string | null;
  fileName?: string;
  ocrText?: string | null;
};

export type WrittenAnswerPayload =
  | string
  | {
      text?: string | null;
      ocr_text?: string | null;
      latex?: string | null;
      images?: WrittenImageAttachment[];
      [key: string]: unknown;
    };

export type GradingContext = Record<string, {
  submission_type?: string;
  selected?: unknown;
  correct?: boolean;
  wrong_sub_items?: string[];
  source_problem?: string;
  answer_text?: WrittenAnswerPayload;
  max_score?: number;
  expected_answer_sympy?: string | null;
  rubric_steps?: Array<Record<string, unknown>> | Record<string, unknown> | null;
  core_viva_prompts?: unknown;
  viva?: { question_id?: string; prompt_text?: string; rubric?: Criterion[]; part?: string };
  reference?: {
    rubric?: Criterion[];
    skill_ids?: string[];
    topic?: string;
    solution?: string;
    expected_answer_sympy?: string | null;
    rubric_steps?: Array<Record<string, unknown>> | null;
  };
}>;

export type SympyStepCheck = {
  step_id: string;
  status: "verified_correct" | "verified_incorrect" | "unverifiable";
  note: string;
};

export type WrittenSympyResult = {
  suggested_score: number | null;
  max_points: number;
  understanding_pct: number | null;
  sympy_verdict: "verified_correct" | "verified_incorrect" | "unverifiable";
  is_correct: boolean | null;
  step_checks: SympyStepCheck[];
  step_gaps: string[];
  feedback_vi: string;
  recommended_viva_prompt: string;
  extracted_final_sympy: string | null;
  grader_mode: "sympy+gemini" | "sympy_deterministic" | "rubric_fallback" | "unverified_fallback";
};

export function extractWrittenAnswerText(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const parts = [obj.text, obj.ocr_text, obj.latex]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
    if (parts.length > 0) {
      return [...new Set(parts)].join("\n");
    }
    if (Array.isArray(obj.images)) {
      const imgTexts = obj.images
        .filter((img): img is Record<string, unknown> => Boolean(img && typeof img === "object"))
        .map((img) => (typeof img.ocrText === "string" ? img.ocrText.trim() : ""))
        .filter(Boolean);
      if (imgTexts.length > 0) return [...new Set(imgTexts)].join("\n");
    }
  }
  return "";
}

export async function evaluateEvidence(params: {
  attemptId: string;
  questionId: string;
  subject: string;
  prompt: string;
  answer: string;
  rubric: Criterion[];
  skills?: string[];
}) {
  const url = process.env.AI_SERVICE_URL;
  const key = process.env.AI_SERVICE_KEY;
  const missing = { score: null, feedback: "Chưa xác minh. Cần giảng viên đối chiếu." };
  if (!url || !key || !params.answer.trim() || params.answer.length > 4000 || !params.rubric.length) return missing;
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/v1/viva/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AI-Service-Key": key },
      signal: AbortSignal.timeout(9000),
      body: JSON.stringify({
        session_id: params.attemptId,
        question_id: params.questionId,
        tier: 1,
        subject: params.subject,
        skill_ids: params.skills ?? [],
        prompt_text: params.prompt.slice(0, 4000),
        student_answer_text: params.answer,
        verify_type: "other",
        rubric: params.rubric,
      }),
      cache: "no-store",
    });
    if (!response.ok) return missing;
    const outcome = await response.json();
    const data = outcome.ok && outcome.data;
    if (!data || data.question_id !== params.questionId || data.session_id !== params.attemptId ||
        typeof data.rubric_score !== "number" || data.rubric_score < 0 || data.rubric_score > 1 ||
        data.grader === "none" || data.verdict === "unverifiable") return missing;
    return { score: data.rubric_score as number, feedback: String(data.feedback_for_student || "Đã đánh giá.").slice(0, 2000) };
  } catch {
    return missing;
  }
}

function normalizeRubricSteps(
  rubricSteps: Array<Record<string, unknown>> | Record<string, unknown> | null | undefined,
  fallbackRubric?: Criterion[]
): Array<Record<string, unknown>> {
  if (Array.isArray(rubricSteps) && rubricSteps.length > 0) {
    return rubricSteps.slice(0, 20);
  }
  if (Array.isArray(fallbackRubric) && fallbackRubric.length > 0) {
    return fallbackRubric.slice(0, 20).map((r) => ({
      step_id: r.criterion_id,
      description: r.description,
      max_score: r.max_score,
    }));
  }
  return [];
}

/**
 * Grade a written essay item via FastAPI POST /v1/essay/grade-sympy,
 * falling back cleanly to /v1/viva/evaluate rubric grading or safe unverified state.
 */
export async function assessWrittenWithSympy(params: {
  attemptId: string;
  questionId: string;
  subject: string;
  questionText: string;
  studentSolutionText: string;
  maxPoints: number;
  expectedAnswerSympy?: string | null;
  rubricSteps?: Array<Record<string, unknown>> | Record<string, unknown> | null;
  fallbackRubric?: Criterion[];
  skills?: string[];
  verifyType?: string;
  problemSpec?: Record<string, unknown> | null;
}): Promise<WrittenSympyResult> {
  const maxPoints = Number.isFinite(params.maxPoints) && params.maxPoints > 0 ? Number(params.maxPoints.toFixed(2)) : 1;
  const solutionText = params.studentSolutionText.trim();

  if (!solutionText) {
    return {
      suggested_score: 0,
      max_points: maxPoints,
      understanding_pct: 0,
      sympy_verdict: "verified_incorrect",
      is_correct: false,
      step_checks: [],
      step_gaps: ["Chưa có bài làm tự luận"],
      feedback_vi: "Sinh viên chưa nhập lời giải tự luận cho câu này.",
      recommended_viva_prompt: "Em chưa trình bày lời giải câu này. Hãy nêu hướng tiếp cận hoặc định lý cần dùng trước tiên.",
      extracted_final_sympy: null,
      grader_mode: "sympy_deterministic",
    };
  }

  const url = process.env.AI_SERVICE_URL?.trim();
  const key = process.env.AI_SERVICE_KEY?.trim();
  const normalizedSubject = params.subject === "linear_algebra" ? "linear_algebra" : "calculus_1";
  const rubricSteps = normalizeRubricSteps(params.rubricSteps, params.fallbackRubric);

  if (url && key) {
    try {
      const response = await fetch(`${url.replace(/\/+$/, "")}/v1/essay/grade-sympy`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AI-Service-Key": key },
        signal: AbortSignal.timeout(18_000),
        body: JSON.stringify({
          subject: normalizedSubject,
          question_text: params.questionText.slice(0, 4000),
          expected_answer_sympy: (params.expectedAnswerSympy ?? "").slice(0, 1000),
          rubric_steps: rubricSteps,
          student_solution_text: solutionText.slice(0, 12000),
          max_points: maxPoints,
          ...(params.verifyType ? { verify_type: params.verifyType } : {}),
          ...(params.problemSpec ? { problem_spec: params.problemSpec } : {}),
        }),
        cache: "no-store",
      });

      if (response.ok) {
        const envelope = await response.json();
        const data = envelope?.ok && envelope?.data ? envelope.data : null;
        if (data && typeof data.sympy_verdict === "string") {
          const rawSuggested = Number(data.suggested_score);
          const boundedScore = Number.isFinite(rawSuggested)
            ? Number(Math.max(0, Math.min(maxPoints, rawSuggested)).toFixed(2))
            : null;
          const verdict: WrittenSympyResult["sympy_verdict"] =
            data.sympy_verdict === "verified_correct" || data.sympy_verdict === "verified_incorrect"
              ? data.sympy_verdict
              : "unverifiable";
          const rawPct = Number(data.understanding_pct);
          const understandingPct = Number.isFinite(rawPct)
            ? Math.max(0, Math.min(100, Math.round(rawPct)))
            : null;
          const stepChecks: SympyStepCheck[] = Array.isArray(data.step_checks)
            ? data.step_checks
                .filter((c: unknown): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
                .map((c: Record<string, unknown>) => ({
                  step_id: String(c.step_id ?? ""),
                  status:
                    c.status === "verified_correct" || c.status === "verified_incorrect"
                      ? c.status
                      : "unverifiable",
                  note: String(c.note ?? ""),
                }))
            : [];
          const stepGaps = Array.isArray(data.step_gaps)
            ? data.step_gaps.map((g: unknown) => String(g ?? "").trim()).filter(Boolean)
            : [];
          return {
            suggested_score: boundedScore,
            max_points: maxPoints,
            understanding_pct: understandingPct,
            sympy_verdict: verdict,
            is_correct: verdict === "verified_correct" ? true : verdict === "verified_incorrect" ? false : null,
            step_checks: stepChecks,
            step_gaps: stepGaps,
            feedback_vi: String(data.feedback_vi || "Đã kiểm tra bài tự luận.").slice(0, 2000),
            recommended_viva_prompt: String(
              data.recommended_viva_prompt ||
                "Hãy giải thích bước biến đổi quan trọng nhất trong bài tự luận của em và điều kiện áp dụng."
            ).slice(0, 1500),
            extracted_final_sympy:
              typeof data.extracted_final_sympy === "string" ? data.extracted_final_sympy : null,
            grader_mode: data.grader_mode === "sympy+gemini" ? "sympy+gemini" : "sympy_deterministic",
          };
        }
      }
    } catch {
      // Fall through to rubric fallback below
    }
  }

  // Graceful fallback to existing /v1/viva/evaluate rubric grader
  const fallback = await evaluateEvidence({
    attemptId: params.attemptId,
    questionId: params.questionId,
    subject: normalizedSubject,
    prompt: params.questionText,
    answer: solutionText.slice(0, 4000),
    rubric: params.fallbackRubric ?? [],
    skills: params.skills,
  });

  if (fallback.score != null) {
    const suggested = Number(Math.max(0, Math.min(maxPoints, fallback.score * maxPoints)).toFixed(2));
    const pct = Math.round(fallback.score * 100);
    return {
      suggested_score: suggested,
      max_points: maxPoints,
      understanding_pct: pct,
      sympy_verdict: fallback.score >= 0.8 ? "verified_correct" : fallback.score < 0.4 ? "verified_incorrect" : "unverifiable",
      is_correct: fallback.score >= 0.8 ? true : fallback.score < 0.4 ? false : null,
      step_checks: [],
      step_gaps: fallback.score < 0.7 ? ["Cần làm rõ lập luận và bước trung gian"] : [],
      feedback_vi: fallback.feedback,
      recommended_viva_prompt:
        "Hãy giải thích bước biến đổi chính trong lời giải tự luận của em và nêu rõ điều kiện áp dụng.",
      extracted_final_sympy: null,
      grader_mode: "rubric_fallback",
    };
  }

  return {
    suggested_score: null,
    max_points: maxPoints,
    understanding_pct: null,
    sympy_verdict: "unverifiable",
    is_correct: null,
    step_checks: [],
    step_gaps: [],
    feedback_vi: "Chưa xác minh tự động bằng SymPy. Hệ thống sẽ hỏi vấn đáp trực tiếp các bước giải và chuyển giảng viên đối chiếu.",
    recommended_viva_prompt:
      "Hãy trình bày rõ bước biến đổi quan trọng nhất trong lời giải của em và lý do áp dụng công thức/định lý đó.",
    extracted_final_sympy: null,
    grader_mode: "unverified_fallback",
  };
}

export async function mapAssessment<T>(keys: string[], evaluate: (id: string) => Promise<T>) {
  const pairs: Array<readonly [string, T]> = [];
  for (let start = 0; start < keys.length; start += 3) {
    pairs.push(...await Promise.all(keys.slice(start, start + 3).map(async (id) => [id, await evaluate(id)] as const)));
  }
  return Object.fromEntries(pairs);
}
