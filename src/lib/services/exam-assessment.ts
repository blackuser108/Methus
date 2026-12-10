type Criterion = { criterion_id: string; description: string; max_score: number };

export type GradingContext = Record<string, {
  correct?: boolean;
  source_problem?: string;
  answer_text?: string;
  max_score?: number;
  viva?: { question_id?: string; prompt_text?: string; rubric?: Criterion[]; part?: string };
  reference?: { rubric?: Criterion[]; skill_ids?: string[]; topic?: string };
}>;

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

export async function mapAssessment<T>(keys: string[], evaluate: (id: string) => Promise<T>) {
  const pairs: Array<readonly [string, T]> = [];
  for (let start = 0; start < keys.length; start += 3) {
    pairs.push(...await Promise.all(keys.slice(start, start + 3).map(async (id) => [id, await evaluate(id)] as const)));
  }
  return Object.fromEntries(pairs);
}
