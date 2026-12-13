import { NextResponse } from "next/server";
import {
  assessWrittenWithSympy,
  evaluateEvidence,
  extractWrittenAnswerText,
  mapAssessment,
  type GradingContext,
  type WrittenSympyResult,
} from "@/lib/services/exam-assessment";
import { MAX_EXAM_IMPORT_BYTES, readExamImport } from "@/lib/services/exam-import";
import {
  assessSectionVivaTurn,
  assessVivaTurn,
  computeSectionVivaOutcome,
  formatVivaPrompt,
  maskLecturerFocusInPlan,
  orchestrateSectionViva,
  planExamVivaItems,
  readVivaInput,
  sectionVivaView,
  stripPrivateOrchestratorDecisions,
  vivaView,
  VivaUnavailable,
  type VivaState,
  type VivaTurn,
} from "@/lib/services/exam-viva";
import {
  computeHistoricalErrorRates,
  inferAppliedSkillCount,
  type HistoricalErrorStat,
  type SectionType,
  type SectionVivaPlan,
} from "@/lib/services/viva-selection.mjs";
import { getServiceClient, requireSession } from "@/lib/supabase/server";

export const maxDuration = 60;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (error: string, status: number) => NextResponse.json({ error }, { status });
const examFields = "id,code,title,subject,status,scoring,lecturer_id";
const examScopeFields = "id,code,title,subject,status,scoring,lecturer_id,visibility,class_id";
const examFullFields =
  "id,code,title,subject,status,scoring,lecturer_id,visibility,class_id,exam_template,scoring_scale,section_config";
const attemptLegacyFields =
  "id,student_id,status,objective_result,viva_result,written_answers,written_assessment,final_score,final_feedback";
const attemptSectionedFields =
  `${attemptLegacyFields},current_section,section_locks,raw_total_score,understanding_pct,section_understanding,section_sympy_results,orchestrator_decisions,viva_flags`;

type ExamSessionRow = {
  id: string;
  code: string;
  title: string;
  subject: string;
  status: string;
  scoring: Record<string, number>;
  lecturer_id: string;
  focus_item_ids?: string[];
  visibility?: "assigned" | "shared" | "class";
  class_id?: string | null;
  exam_template?: "topic" | "midterm" | "final";
  scoring_scale?: number;
  section_config?: Record<string, unknown>;
};

type StoredSectionDecision = SectionVivaPlan & {
  _progress?: VivaState;
  _writtenAiScore?: number | null;
};

type RawAttemptRow = {
  id: string;
  student_id: string;
  status: string;
  objective_result: Record<string, unknown> | null;
  viva_result: Record<string, unknown> | null;
  written_answers: Record<string, unknown> | null;
  written_assessment: Record<string, unknown> | null;
  final_score: number | null;
  final_feedback: string | null;
  current_section?: string;
  section_locks?: Record<string, string>;
  raw_total_score?: number | null;
  understanding_pct?: number | null;
  section_understanding?: Record<string, number>;
  section_sympy_results?: Record<string, unknown>;
  orchestrator_decisions?: Record<string, unknown>;
  viva_flags?: unknown[];
};

function isMissingSchemaFeature(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return (
    code === "42703" ||
    code === "42883" ||
    code === "PGRST202" ||
    code === "PGRST204" ||
    /focus_item_ids|p_selected_items|methus_exam_set_focus|visibility|class_id|exam_template|scoring_scale|section_config|current_section|section_locks|raw_total_score|understanding_pct|section_understanding|section_sympy_results|orchestrator_decisions|viva_flags|methus_exam_submit_section|methus_exam_complete_section_viva|methus_exam_serious_error_stats|methus_exam_section_viva_advance|p_exclude_attempt_id|points/i.test(
      msg
    )
  );
}

function sectionToSubmissionType(section: SectionType): string {
  if (section === "mcq") return "multiple_choice";
  if (section === "true_false") return "true_false";
  return "written";
}

function statusToActiveSection(status: string): SectionType | null {
  if (status === "mcq_submitted") return "mcq";
  if (status === "tf_submitted") return "true_false";
  if (status === "written_submitted") return "written";
  return null;
}

function isBlankAnswerValue(selected: unknown): boolean {
  if (selected == null) return true;
  if (typeof selected === "string") return selected.trim().length === 0;
  if (typeof selected === "object" && !Array.isArray(selected)) {
    return Object.values(selected as Record<string, unknown>).every(
      (v) => v == null || String(v).trim().length === 0
    );
  }
  return false;
}

function sanitizeAttemptForClient(
  attempt: RawAttemptRow,
  options?: { maskLecturerFocus?: boolean }
): RawAttemptRow {
  if (!attempt.orchestrator_decisions) return attempt;
  return {
    ...attempt,
    orchestrator_decisions: stripPrivateOrchestratorDecisions(
      attempt.orchestrator_decisions,
      options
    ),
  };
}

function sanitizeMaybeAttempt(
  data: unknown,
  options?: { maskLecturerFocus?: boolean }
): unknown {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const record = data as Record<string, unknown>;
  if ("orchestrator_decisions" in record) {
    return sanitizeAttemptForClient(record as unknown as RawAttemptRow, options);
  }
  return data;
}

function sanitizeExamForActor(exam: ExamSessionRow, canManage: boolean): ExamSessionRow {
  if (canManage) return exam;
  const cleaned = { ...exam };
  delete cleaned.focus_item_ids;
  return cleaned;
}

async function loadExamSession(
  client: NonNullable<Awaited<ReturnType<typeof requireSession>>["client"]>,
  examId: string
): Promise<{ data: ExamSessionRow | null; error: unknown; supportsSelectiveDb: boolean; supportsSectionedDb: boolean }> {
  const full = await client
    .from("methus_exam_sessions")
    .select(
      "id,code,title,subject,status,scoring,lecturer_id,focus_item_ids,visibility,class_id,exam_template,scoring_scale,section_config"
    )
    .eq("id", examId)
    .maybeSingle();
  if (!full.error) {
    return {
      data: full.data as ExamSessionRow | null,
      error: null,
      supportsSelectiveDb: true,
      supportsSectionedDb: true,
    };
  }
  if (!isMissingSchemaFeature(full.error)) {
    return { data: null, error: full.error, supportsSelectiveDb: false, supportsSectionedDb: false };
  }

  const scoped = await client
    .from("methus_exam_sessions")
    .select("id,code,title,subject,status,scoring,lecturer_id,focus_item_ids,visibility,class_id")
    .eq("id", examId)
    .maybeSingle();
  if (!scoped.error) {
    return {
      data: scoped.data as ExamSessionRow | null,
      error: null,
      supportsSelectiveDb: true,
      supportsSectionedDb: false,
    };
  }
  if (!isMissingSchemaFeature(scoped.error)) {
    return { data: null, error: scoped.error, supportsSelectiveDb: false, supportsSectionedDb: false };
  }
  const withFocus = await client
    .from("methus_exam_sessions")
    .select("id,code,title,subject,status,scoring,lecturer_id,focus_item_ids")
    .eq("id", examId)
    .maybeSingle();
  if (!withFocus.error) {
    return {
      data: withFocus.data as ExamSessionRow | null,
      error: null,
      supportsSelectiveDb: true,
      supportsSectionedDb: false,
    };
  }
  if (!isMissingSchemaFeature(withFocus.error)) {
    return { data: null, error: withFocus.error, supportsSelectiveDb: false, supportsSectionedDb: false };
  }
  const legacy = await client
    .from("methus_exam_sessions")
    .select(examFields)
    .eq("id", examId)
    .maybeSingle();
  return {
    data: legacy.data ? { ...(legacy.data as ExamSessionRow), focus_item_ids: [] } : null,
    error: legacy.error,
    supportsSelectiveDb: false,
    supportsSectionedDb: false,
  };
}

async function loadHistoricalExamErrors(
  service: NonNullable<ReturnType<typeof getServiceClient>>,
  examId: string,
  excludeAttemptId: string
): Promise<Record<string, HistoricalErrorStat>> {
  try {
    const { data, error } = await service
      .from("methus_exam_attempts")
      .select("id,objective_result")
      .eq("exam_id", examId)
      .neq("id", excludeAttemptId)
      .not("objective_result", "is", null);
    if (error || !Array.isArray(data)) return {};
    const outcomes: Array<Record<string, boolean>> = [];
    for (const row of data) {
      const items = (row.objective_result as { items?: Record<string, { correct?: boolean }> } | null)?.items;
      if (!items || typeof items !== "object") continue;
      const map: Record<string, boolean> = {};
      for (const [itemId, entry] of Object.entries(items)) {
        map[itemId] = entry?.correct === true;
      }
      if (Object.keys(map).length > 0) outcomes.push(map);
    }
    return computeHistoricalErrorRates(outcomes);
  } catch {
    return {};
  }
}

async function loadSeriousSectionStats(
  service: NonNullable<ReturnType<typeof getServiceClient>>,
  examId: string,
  section: SectionType,
  excludeAttemptId?: string
): Promise<{
  seriousSampleCount: number;
  statsEligible: boolean;
  rateByItem: Record<string, number>;
}> {
  try {
    let res = await service.rpc("methus_exam_serious_error_stats", {
      p_exam_id: examId,
      p_section: section,
      ...(excludeAttemptId ? { p_exclude_attempt_id: excludeAttemptId } : {}),
    });
    if (res.error && excludeAttemptId && isMissingSchemaFeature(res.error)) {
      res = await service.rpc("methus_exam_serious_error_stats", {
        p_exam_id: examId,
        p_section: section,
      });
    }
    if (res.error || !res.data || typeof res.data !== "object") {
      return { seriousSampleCount: 0, statsEligible: false, rateByItem: {} };
    }
    const payload = res.data as {
      serious_sample_count?: number;
      stats_eligible?: boolean;
      items?: Array<{ item_id?: string; wrong_rate?: number }>;
    };
    const seriousSampleCount = Number(payload.serious_sample_count ?? 0) || 0;
    const statsEligible = seriousSampleCount >= 10 && payload.stats_eligible !== false;
    const rateByItem: Record<string, number> = {};
    for (const row of payload.items ?? []) {
      if (row.item_id && typeof row.wrong_rate === "number" && Number.isFinite(row.wrong_rate)) {
        rateByItem[row.item_id] = row.wrong_rate;
      }
    }
    return { seriousSampleCount, statsEligible, rateByItem };
  } catch {
    return { seriousSampleCount: 0, statsEligible: false, rateByItem: {} };
  }
}

type SectionQuestionRow = {
  id: string;
  code?: string;
  position: number;
  submission_type: string;
  problem_text: string;
  problem_latex: string | null;
};

async function initializeSectionVivaState(params: {
  service: NonNullable<ReturnType<typeof getServiceClient>>;
  actorId: string;
  examRow: ExamSessionRow;
  attemptRow: RawAttemptRow;
  section: SectionType;
  sectionItems: SectionQuestionRow[];
  context: GradingContext;
  submittedAnswers?: Record<string, unknown>;
}): Promise<
  | {
      errorResponse: NextResponse;
      attempt?: undefined;
      sympyByItem?: undefined;
      viva?: undefined;
      plan?: undefined;
    }
  | {
      errorResponse?: undefined;
      attempt: RawAttemptRow;
      sympyByItem: Record<string, WrittenSympyResult> | undefined;
      viva: ReturnType<typeof sectionVivaView> | null;
      plan: SectionVivaPlan;
    }
> {
  const { service, actorId, examRow, attemptRow, section, sectionItems, context, submittedAnswers } = params;
  const attemptId = attemptRow.id;
  const attemptIdentity = { p_actor_id: actorId, p_attempt_id: attemptId };

  const stats = await loadSeriousSectionStats(service, examRow.id, section, attemptId);

  let sympyByItem: Record<string, WrittenSympyResult> | undefined;
  let writtenAiScore: number | null = null;

  if (section === "written") {
    const existingSympy = attemptRow.section_sympy_results?.written as
      | Record<string, WrittenSympyResult>
      | undefined;
    if (existingSympy && Object.keys(existingSympy).length >= sectionItems.length) {
      sympyByItem = existingSympy;
    } else {
      sympyByItem = await mapAssessment(
        sectionItems.map((it) => it.id),
        async (id) => {
          const itemRow = sectionItems.find((row) => row.id === id);
          const ctx = context[id];
          const studentText = extractWrittenAnswerText(
            ctx?.answer_text ??
              submittedAnswers?.[id] ??
              attemptRow.written_answers?.[id]
          );
          return assessWrittenWithSympy({
            attemptId,
            questionId: id,
            subject: examRow.subject,
            questionText: itemRow?.problem_text ?? "Giải bài toán tự luận.",
            studentSolutionText: studentText,
            maxPoints: ctx?.max_score ?? 1,
            expectedAnswerSympy: ctx?.expected_answer_sympy ?? ctx?.reference?.expected_answer_sympy ?? null,
            rubricSteps: ctx?.rubric_steps ?? ctx?.reference?.rubric_steps ?? null,
            fallbackRubric: ctx?.reference?.rubric ?? [],
            skills: ctx?.reference?.skill_ids,
          });
        }
      );
    }

    const assessmentsPayload = Object.fromEntries(
      Object.entries(sympyByItem).map(([id, res]) => {
        const maxScore = context[id]?.max_score ?? res.max_points;
        const clamped =
          res.suggested_score == null
            ? null
            : Number(Math.max(0, Math.min(maxScore, res.suggested_score)).toFixed(2));
        return [
          id,
          {
            status: clamped == null ? "unverified" : "assessed",
            score: clamped,
            feedback: res.feedback_vi,
          },
        ];
      })
    );

    if (!attemptRow.written_assessment) {
      const recordRes = await service.rpc("methus_exam_record_written", {
        ...attemptIdentity,
        p_assessments: assessmentsPayload,
      });
      if (recordRes.error) {
        return { errorResponse: reply("Không thể lưu kết quả chấm SymPy bài tự luận.", 503) };
      }
    }

    const scoredValues = Object.values(assessmentsPayload)
      .map((entry) => entry.score)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (scoredValues.length > 0) {
      const writtenMax = Number(examRow.scoring?.written ?? examRow.scoring_scale ?? 10);
      writtenAiScore = Number(
        Math.min(writtenMax, scoredValues.reduce((sum, val) => sum + val, 0)).toFixed(2)
      );
    }
  }

  const focusSet = new Set(examRow.focus_item_ids ?? []);
  const bankScope =
    examRow.visibility === "shared"
      ? "shared"
      : examRow.visibility === "class"
        ? "class"
        : "assigned";

  const orchestrateCandidates = sectionItems.map((item) => {
    const ctx = context[item.id];
    const sympy = sympyByItem?.[item.id];
    const wrongSubs = Array.isArray(ctx?.wrong_sub_items) ? ctx.wrong_sub_items : [];
    const studentSkipped =
      section === "written"
        ? !extractWrittenAnswerText(ctx?.answer_text ?? attemptRow.written_answers?.[item.id])
        : isBlankAnswerValue(ctx?.selected);
    const studentCorrect =
      section === "written"
        ? sympy?.sympy_verdict === "verified_correct"
          ? true
          : sympy?.sympy_verdict === "verified_incorrect"
            ? false
            : null
        : ctx?.correct === true;
    return {
      itemId: item.id,
      code: item.code,
      topic: ctx?.reference?.topic ?? null,
      isFocus: focusSet.has(item.id),
      studentCorrect,
      studentSkipped,
      sympyStatus: sympy?.sympy_verdict ?? null,
      stepGaps: sympy?.step_gaps ?? [],
      historicalWrongRate: stats.statsEligible ? (stats.rateByItem[item.id] ?? null) : null,
      skillCount: inferAppliedSkillCount({
        skillIds: ctx?.reference?.skill_ids,
        topic: ctx?.reference?.topic,
        questionText: ctx?.source_problem || item.problem_text,
      }),
      wrongSubItems: wrongSubs,
    };
  });

  const plan = await orchestrateSectionViva({
    sectionType: section,
    bankScope,
    seriousSampleCount: stats.seriousSampleCount,
    maxExtraQuestions: 3,
    items: orchestrateCandidates,
  });

  const initialState: VivaState = { turns: [], pending: null, selectedItems: plan.selectedIds };

  if (plan.selectedItems.length === 0) {
    const outcome = computeSectionVivaOutcome({
      section,
      items: sectionItems,
      context,
      turns: [],
      plan,
      sympyByItem,
    });
    const mergedViva = { ...(attemptRow.viva_result ?? {}), ...outcome.vivaResultPatch };
    const vivaUpd = await service
      .from("methus_exam_attempts")
      .update({ viva_result: mergedViva })
      .eq("id", attemptId);
    if (vivaUpd.error) {
      return { errorResponse: reply("Không thể lưu kết quả vấn đáp phần thi.", 503) };
    }
    const completeRes = await service.rpc("methus_exam_complete_section_viva", {
      p_attempt_id: attemptId,
      p_section: section,
      p_section_understanding: outcome.sectionUnderstandingPct,
      p_viva_flags: outcome.vivaFlags,
      p_orchestrator: { ...plan, _progress: initialState },
      p_sympy_results: sympyByItem ?? null,
      p_written_ai_score: writtenAiScore,
    });
    if (completeRes.error) {
      return { errorResponse: reply("Không thể hoàn tất bước vấn đáp phần này.", 503) };
    }
    return {
      attempt: completeRes.data as RawAttemptRow,
      sympyByItem,
      viva: null,
      plan,
    };
  }

  const nextOrchestratorDecisions = {
    ...(attemptRow.orchestrator_decisions ?? {}),
    [section]: {
      ...plan,
      _progress: initialState,
      ...(writtenAiScore != null ? { _writtenAiScore: writtenAiScore } : {}),
    },
  };
  const nextSympyResults =
    section === "written" && sympyByItem
      ? { ...(attemptRow.section_sympy_results ?? {}), written: sympyByItem }
      : attemptRow.section_sympy_results ?? {};

  const savedAttempt = await service
    .from("methus_exam_attempts")
    .update({
      orchestrator_decisions: nextOrchestratorDecisions,
      section_sympy_results: nextSympyResults,
    })
    .eq("id", attemptId)
    .select(attemptSectionedFields)
    .single();

  if (savedAttempt.error) {
    return { errorResponse: reply("Không thể lưu kế hoạch vấn đáp cho phần thi.", 503) };
  }

  const viva = sectionVivaView({
    section,
    items: sectionItems,
    context,
    state: initialState,
    plan,
    sympyByItem,
    maskLecturerFocus: true,
  });

  return {
    attempt: savedAttempt.data as RawAttemptRow,
    sympyByItem,
    viva,
    plan,
  };
}

function readStoredSectionDecision(
  orchestratorDecisions: Record<string, unknown> | null | undefined,
  section: SectionType
): StoredSectionDecision | null {
  const raw = orchestratorDecisions?.[section];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Partial<StoredSectionDecision>;
  if (!Array.isArray(entry.selectedItems) || !Array.isArray(entry.selectedIds)) return null;
  return entry as StoredSectionDecision;
}

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  const { client, user } = session;
  const params = new URL(request.url).searchParams;
  const examId = params.get("exam");
  const bankId = params.get("bank");
  const history = params.get("history");
  if ((examId && !uuid.test(examId)) || (bankId && !uuid.test(bankId)) || (history && !uuid.test(history))) {
    return reply("Mã không hợp lệ.", 400);
  }
  const service = getServiceClient();

  if (history) {
    if (!service) return reply("Máy chủ chưa cấu hình kết nối vấn đáp.", 503);
    const saved = await service.rpc("methus_exam_viva_read", { p_actor_id: user.id, p_attempt_id: history });
    if (saved.error) {
      return saved.error.code === "42501"
        ? reply("Không có quyền xem lượt vấn đáp.", 403)
        : reply("Không thể tải các lượt vấn đáp.", 503);
    }
    const state = saved.data as VivaState | null;
    const legacyTurns = (state?.turns ?? []).map((turn) => ({ ...turn, prompt: formatVivaPrompt(turn.prompt) }));

    // Also include sectioned viva turns if stored in orchestrator_decisions
    const sectionedTurns: VivaTurn[] = [];
    const attemptMeta = await service
      .from("methus_exam_attempts")
      .select("orchestrator_decisions")
      .eq("id", history)
      .maybeSingle();
    if (!attemptMeta.error && attemptMeta.data?.orchestrator_decisions) {
      const decs = attemptMeta.data.orchestrator_decisions as Record<string, unknown>;
      for (const sec of ["mcq", "true_false", "written"] as const) {
        const stored = readStoredSectionDecision(decs, sec);
        for (const t of stored?._progress?.turns ?? []) {
          sectionedTurns.push({
            ...t,
            section: t.section ?? sec,
            prompt: formatVivaPrompt(t.prompt),
          });
        }
      }
    }
    const turns = sectionedTurns.length > 0 ? sectionedTurns : legacyTurns;
    return NextResponse.json({ turns }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (bankId) {
    const { data, error } = await client
      .from("methus_q03_bank_items")
      .select("id,code,position,topic,title,problem_text,submission_type,source_group,source_part")
      .eq("bank_id", bankId)
      .eq("review_status", "verified")
      .order("position");
    return error ? reply("Không thể đọc ngân hàng đề.", 503) : NextResponse.json({ bankItems: data });
  }

  if (!examId) {
    const [full, banks] = await Promise.all([
      client.from("methus_exam_sessions").select(examFullFields).order("title"),
      client.from("methus_q03_bank_sources").select("id,code,title,subject"),
    ]);
    if (banks.error) return reply("Không thể tải ngân hàng đề.", 503);
    let examsData: unknown[] | null = full.data;
    let examsError: unknown = full.error;
    let supportsExamScope = !full.error;
    if (full.error && isMissingSchemaFeature(full.error)) {
      const scoped = await client.from("methus_exam_sessions").select(examScopeFields).order("title");
      if (!scoped.error) {
        examsData = scoped.data;
        examsError = null;
        supportsExamScope = true;
      } else if (isMissingSchemaFeature(scoped.error)) {
        const legacy = await client.from("methus_exam_sessions").select(examFields).order("title");
        examsData = legacy.data;
        examsError = legacy.error;
        supportsExamScope = false;
      } else {
        return reply("Không thể tải danh sách kíp thi.", 503);
      }
    } else if (full.error) {
      return reply("Không thể tải danh sách kíp thi.", 503);
    }

    const classes = supportsExamScope
      ? await client.from("classes").select("id,name").eq("lecturer_id", user.id).eq("status", "active").order("name")
      : { data: [], error: null };
    if (examsError || classes.error) return reply("Không thể tải danh sách kíp thi hoặc lớp học.", 503);
    return NextResponse.json(
      { exams: examsData, banks: banks.data, classes: classes.data, supportsExamScope, canWrite: Boolean(service) },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const [examRes, itemsRes, attemptsRes] = await Promise.all([
    loadExamSession(client, examId),
    (async () => {
      const withPts = await client
        .from("methus_exam_items")
        .select("id,code,position,submission_type,title,problem_text,problem_latex,options,points")
        .eq("exam_id", examId)
        .order("position");
      if (!withPts.error || !isMissingSchemaFeature(withPts.error)) return withPts;
      return client
        .from("methus_exam_items")
        .select("id,code,position,submission_type,title,problem_text,problem_latex,options")
        .eq("exam_id", examId)
        .order("position");
    })(),
    (async () => {
      const fullAttempts = await client
        .from("methus_exam_attempts")
        .select(attemptSectionedFields)
        .eq("exam_id", examId);
      if (!fullAttempts.error || !isMissingSchemaFeature(fullAttempts.error)) return fullAttempts;
      return client.from("methus_exam_attempts").select(attemptLegacyFields).eq("exam_id", examId);
    })(),
  ]);

  if (examRes.error || itemsRes.error || attemptsRes.error) return reply("Không thể đọc kíp thi.", 503);
  if (!examRes.data) return reply("Kíp thi không có trong phạm vi truy cập.", 404);

  const canManage = examRes.data.lecturer_id === user.id;
  const rawAttempts = (attemptsRes.data ?? []) as RawAttemptRow[];
  const visibleRaw = canManage ? rawAttempts : rawAttempts.filter((attempt) => attempt.student_id === user.id);

  let progress = null;
  const currentIdx = visibleRaw.findIndex((attempt) => attempt.student_id === user.id);
  const current = currentIdx >= 0 ? visibleRaw[currentIdx] : undefined;

  if (service && current?.status === "objective_submitted") {
    const identity = { p_actor_id: user.id, p_attempt_id: current.id };
    const [context, saved, historicalErrors] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", identity),
      service.rpc("methus_exam_viva_read", identity),
      loadHistoricalExamErrors(service, examId, current.id),
    ]);
    if (context.error || saved.error) return reply("Không thể tải câu hỏi vấn đáp. Hãy tải lại kíp thi.", 503);
    const objectiveItems = (itemsRes.data ?? []).filter((item) => item.submission_type !== "written");
    const state = saved.data as VivaState | null;
    const selectedIds = examRes.supportsSelectiveDb
      ? planExamVivaItems(objectiveItems, context.data as GradingContext, {
          focusItemIds: examRes.data.focus_item_ids ?? [],
          historicalErrors,
          savedState: state,
        }).selectedIds
      : null;
    progress = vivaView(objectiveItems, context.data as GradingContext, state, selectedIds);
  } else if (service && current) {
    const activeSection = statusToActiveSection(current.status);
    const isSectionedAttempt =
      activeSection === "mcq" ||
      activeSection === "true_false" ||
      (activeSection === "written" &&
        (examRes.supportsSectionedDb ||
          Object.keys(current.section_locks ?? {}).length > 0 ||
          Boolean(current.orchestrator_decisions?.written)));

    if (activeSection && isSectionedAttempt) {
      const contextRes = await service.rpc("methus_exam_get_grading_context", {
        p_actor_id: user.id,
        p_attempt_id: current.id,
      });
      if (contextRes.error || !contextRes.data) {
        return reply("Không thể tải ngữ cảnh vấn đáp. Hãy tải lại kíp thi.", 503);
      }
      const targetType = sectionToSubmissionType(activeSection);
      const sectionItems = (itemsRes.data ?? []).filter((item) => item.submission_type === targetType);
      const stored = readStoredSectionDecision(current.orchestrator_decisions, activeSection);

      if (stored) {
        const sympyByItem =
          activeSection === "written"
            ? ((current.section_sympy_results?.written as Record<string, WrittenSympyResult> | undefined) ?? undefined)
            : undefined;
        progress = sectionVivaView({
          section: activeSection,
          items: sectionItems,
          context: contextRes.data as GradingContext,
          state: stored._progress ?? { turns: [], pending: null, selectedItems: stored.selectedIds },
          plan: stored,
          sympyByItem,
          maskLecturerFocus: !canManage,
        });
      } else {
        // Lazy-initialize missing section orchestrator state (recovers if submit_section failed mid-way)
        const initRes = await initializeSectionVivaState({
          service,
          actorId: user.id,
          examRow: examRes.data,
          attemptRow: current,
          section: activeSection,
          sectionItems,
          context: contextRes.data as GradingContext,
        });
        if (initRes.errorResponse) return initRes.errorResponse;
        visibleRaw[currentIdx] = initRes.attempt;
        progress = initRes.viva;
      }
    }
  }

  return NextResponse.json(
    {
      exam: sanitizeExamForActor(examRes.data, canManage),
      items: itemsRes.data,
      attempts: visibleRaw.map((att) =>
        sanitizeAttemptForClient(att, { maskLecturerFocus: !canManage })
      ),
      vivaProgress: progress,
      canWrite: Boolean(service),
      canManage,
      supportsFocusConfig: examRes.supportsSelectiveDb,
      supportsSectionedFlow: examRes.supportsSectionedDb,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  const service = getServiceClient();
  if (!service) return reply("Máy chủ chưa cấu hình kết nối ghi kíp thi.", 503);
  if (Number(request.headers.get("content-length")) > MAX_EXAM_IMPORT_BYTES + 8192) {
    return reply("Dung lượng dữ liệu kíp thi vượt giới hạn.", 413);
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply("Dữ liệu không hợp lệ.", 400);

  const {
    action,
    examId,
    attemptId,
    studentId,
    sourceId,
    classId,
    subject,
    items,
    answers,
    score,
    scoring,
    code,
    title,
    focusItemIds,
    examTemplate,
    scoringScale,
    sectionConfig,
    section,
  } = body;

  const actor = { p_actor_id: session.user.id };
  const exam = { ...actor, p_exam_id: examId };
  const attempt = { ...actor, p_attempt_id: attemptId };

  const rpc = async (name: string, args: Record<string, unknown>) => {
    const result = await service.rpc(name, args);
    if (result.error) {
      if (result.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
      if (name === "methus_exam_import_scoped" && result.error.code === "22023") {
        return reply(
          "Kiểm tra cấu trúc câu hỏi, loại câu (multiple_choice / true_false / written), thang điểm, đáp án và lời giải theo mẫu JSON.",
          400
        );
      }
      if (result.error.code === "22023" || result.error.code === "23505" || result.error.code === "22P02") {
        return reply(
          result.error.message && /locked|Section/i.test(result.error.message)
            ? "Phần thi đang bị khóa hoặc đã nộp. Hãy hoàn thành phần hiện tại để mở khóa."
            : "Dữ liệu chưa hợp lệ hoặc lượt thi đã chuyển bước. Hãy tải lại và kiểm tra.",
          409
        );
      }
      return reply("Không thể cập nhật kíp thi.", 503);
    }
    return NextResponse.json({ data: sanitizeMaybeAttempt(result.data) });
  };

  if (typeof examId !== "string" || !uuid.test(examId)) return reply("Mã kíp thi không hợp lệ.", 400);

  if (action === "create") {
    if (typeof sourceId !== "string" || !uuid.test(sourceId)) return reply("Mã đề nguồn không hợp lệ.", 400);
    const params = { ...exam, p_source_exam_id: sourceId, p_code: code, p_title: title, p_scoring: scoring };
    if (classId === undefined) return rpc("methus_exam_create", params);
    if (typeof classId !== "string" || !uuid.test(classId)) return reply("Chọn lớp được xem đề.", 400);
    if (examTemplate !== undefined || scoringScale !== undefined || sectionConfig !== undefined) {
      const extended = await service.rpc("methus_exam_create_scoped", {
        ...params,
        p_class_id: classId,
        p_exam_template: examTemplate ?? null,
        p_scoring_scale: typeof scoringScale === "number" ? scoringScale : null,
        p_section_config: sectionConfig ?? null,
      });
      if (!extended.error) return NextResponse.json({ data: extended.data });
      if (!isMissingSchemaFeature(extended.error)) {
        if (extended.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
        if (extended.error.code === "22023" || extended.error.code === "23505") {
          return reply("Dữ liệu tạo kíp chưa hợp lệ hoặc mã đề đã tồn tại.", 409);
        }
        return reply("Không thể tạo kíp thi.", 503);
      }
    }
    return rpc("methus_exam_create_scoped", { ...params, p_class_id: classId });
  }

  if (action === "import") {
    if (classId !== null && classId !== undefined && (typeof classId !== "string" || !uuid.test(classId))) {
      return reply("Chọn lớp được xem đề.", 400);
    }
    if (subject !== "calculus_1" && subject !== "linear_algebra") return reply("Chọn môn học hợp lệ.", 400);
    const imported = readExamImport(items);
    if (!imported) {
      return reply("Tệp JSON phải chứa từ 1 đến 100 câu hợp lệ theo mẫu (tối đa 512 KiB).", 400);
    }
    const extended = await service.rpc("methus_exam_import_scoped", {
      ...exam,
      p_class_id: classId ?? null,
      p_code: code,
      p_title: title,
      p_subject: subject,
      p_scoring: scoring,
      p_items: imported,
      p_exam_template: typeof examTemplate === "string" ? examTemplate : null,
      p_scoring_scale: typeof scoringScale === "number" ? scoringScale : null,
      p_section_config: sectionConfig && typeof sectionConfig === "object" ? sectionConfig : null,
    });
    if (!extended.error) return NextResponse.json({ data: extended.data });
    if (isMissingSchemaFeature(extended.error)) {
      if (typeof classId !== "string" || !uuid.test(classId)) return reply("Chọn lớp được xem đề.", 400);
      return rpc("methus_exam_import_scoped", {
        ...exam,
        p_class_id: classId,
        p_code: code,
        p_title: title,
        p_subject: subject,
        p_scoring: scoring,
        p_items: imported,
      });
    }
    if (extended.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
    if (extended.error.code === "22023") {
      return reply(
        "Kiểm tra số câu, loại câu hỏi, thang điểm từng phần, đáp án và lời giải trong tệp JSON.",
        400
      );
    }
    return reply("Không thể tải đề lên.", 503);
  }

  if (action === "publish" || action === "configure") {
    return rpc("methus_exam_configure", {
      ...exam,
      p_scoring: scoring,
      p_publish: action === "publish" ? true : Boolean(body.publish),
    });
  }

  if (action === "set_focus") {
    if (!Array.isArray(focusItemIds) || !focusItemIds.every((id) => typeof id === "string" && uuid.test(id))) {
      return reply("Danh sách câu trọng tâm không hợp lệ.", 400);
    }
    const deduped = [...new Set(focusItemIds as string[])];
    const res = await service.rpc("methus_exam_set_focus", { ...exam, p_focus_item_ids: deduped });
    if (!res.error) return NextResponse.json({ data: res.data });
    if (res.error.code === "42501") return reply("Tài khoản không có quyền cập nhật câu trọng tâm.", 403);
    if (isMissingSchemaFeature(res.error)) {
      return reply("Cơ sở dữ liệu chưa cập nhật migration chọn câu trọng tâm (A05).", 503);
    }
    // Older methus_exam_set_focus rejects written items; allow all sections (including written) after strict ownership + membership check.
    if (res.error.code === "22023") {
      const [ownerRes, allItemsRes] = await Promise.all([
        service
          .from("methus_exam_sessions")
          .select("id,lecturer_id")
          .eq("id", examId)
          .eq("lecturer_id", session.user.id)
          .maybeSingle(),
        service.from("methus_exam_items").select("id").eq("exam_id", examId),
      ]);
      if (ownerRes.error || !ownerRes.data) {
        return reply("Tài khoản không có quyền cập nhật câu trọng tâm.", 403);
      }
      const validSet = new Set((allItemsRes.data ?? []).map((row) => String(row.id)));
      if (!deduped.every((id) => validSet.has(id))) {
        return reply("Câu trọng tâm phải thuộc danh sách câu hỏi của kíp thi.", 409);
      }
      const updated = await service
        .from("methus_exam_sessions")
        .update({ focus_item_ids: deduped })
        .eq("id", examId)
        .select("id,focus_item_ids")
        .single();
      if (updated.error) return reply("Không thể lưu câu trọng tâm.", 503);
      return NextResponse.json({ data: updated.data });
    }
    return reply("Không thể lưu câu trọng tâm.", 503);
  }

  if (action === "enroll" && typeof studentId === "string" && uuid.test(studentId)) {
    return rpc("methus_exam_enroll", { ...exam, p_student_id: studentId });
  }
  if (typeof attemptId !== "string" || !uuid.test(attemptId)) return reply("Mã lượt thi không hợp lệ.", 400);
  if (action === "start") return rpc("methus_exam_start", { ...exam, p_attempt_id: attemptId });

  type ExistingAttemptRow = {
    id: string;
    student_id: string;
    status: string;
    written_assessment: unknown;
    section_locks?: Record<string, string> | null;
    orchestrator_decisions?: Record<string, unknown> | null;
  };
  let existingRow: ExistingAttemptRow | null = null;
  const existingFull = await session.client
    .from("methus_exam_attempts")
    .select("id,student_id,status,written_assessment,section_locks,orchestrator_decisions")
    .eq("exam_id", examId)
    .eq("id", attemptId)
    .maybeSingle();
  if (!existingFull.error) {
    existingRow = existingFull.data as ExistingAttemptRow | null;
  } else if (isMissingSchemaFeature(existingFull.error)) {
    const existingLegacy = await session.client
      .from("methus_exam_attempts")
      .select("id,student_id,status,written_assessment")
      .eq("exam_id", examId)
      .eq("id", attemptId)
      .maybeSingle();
    if (!existingLegacy.error) {
      existingRow = existingLegacy.data as ExistingAttemptRow | null;
    }
  }
  if (!existingRow) return reply("Không có quyền truy cập lượt thi.", 403);
  const existing: { data: ExistingAttemptRow } = { data: existingRow };

  // =========================================================================
  // NEW PHA 1 ACTION: submit_section (mcq | true_false | written)
  // =========================================================================
  if (action === "submit_section") {
    if (existing.data.student_id !== session.user.id) {
      return reply("Chỉ sinh viên làm bài mới có thể nộp phần thi.", 403);
    }
    if (section !== "mcq" && section !== "true_false" && section !== "written") {
      return reply("Phần thi không hợp lệ (chỉ hỗ trợ mcq, true_false, written).", 400);
    }
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      return reply("Dữ liệu bài làm phần thi không hợp lệ.", 400);
    }

    const submitRes = await service.rpc("methus_exam_submit_section", {
      p_actor_id: session.user.id,
      p_attempt_id: attemptId,
      p_section: section,
      p_answers: answers,
    });
    if (submitRes.error) {
      if (submitRes.error.code === "42501") return reply("Tài khoản không có quyền nộp phần thi này.", 403);
      if (submitRes.error.code === "22023") {
        return reply(
          /locked|Section/i.test(submitRes.error.message ?? "")
            ? "Phần thi đang bị khóa hoặc đã nộp. Hoàn thành phần hiện tại để mở khóa."
            : "Câu trả lời của phần thi chưa hợp lệ. Hãy kiểm tra lại.",
          409
        );
      }
      return reply("Không thể nộp phần thi.", 503);
    }

    const sectionResult = submitRes.data as Record<string, unknown>;
    const targetType = sectionToSubmissionType(section);
    const [gradingRes, examRes, itemsRes, rawAttemptRes] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", attempt),
      loadExamSession(session.client, examId),
      session.client
        .from("methus_exam_items")
        .select("id,code,position,submission_type,problem_text,problem_latex,options")
        .eq("exam_id", examId)
        .eq("submission_type", targetType)
        .order("position"),
      service
        .from("methus_exam_attempts")
        .select(attemptSectionedFields)
        .eq("id", attemptId)
        .single(),
    ]);

    if (gradingRes.error || examRes.error || !examRes.data || itemsRes.error || rawAttemptRes.error) {
      return reply("Đã nộp phần thi nhưng chưa khởi tạo được phiên vấn đáp. Hãy tải lại trang.", 503);
    }

    const initRes = await initializeSectionVivaState({
      service,
      actorId: session.user.id,
      examRow: examRes.data,
      attemptRow: rawAttemptRes.data as RawAttemptRow,
      section,
      sectionItems: itemsRes.data ?? [],
      context: (gradingRes.data ?? {}) as GradingContext,
      submittedAnswers: answers as Record<string, unknown>,
    });
    if (initRes.errorResponse) return initRes.errorResponse;

    return NextResponse.json({
      data: {
        attempt: sanitizeAttemptForClient(initRes.attempt, { maskLecturerFocus: true }),
        sectionResult,
        sympyResults: initRes.sympyByItem ?? null,
        viva: initRes.viva,
        orchestrator: maskLecturerFocusInPlan(initRes.plan),
      },
    });
  }

  // =========================================================================
  // NEW PHA 1 ACTION: viva_answer / section_viva_answer (section-scoped viva)
  // =========================================================================
  const activeSectionForTurn = statusToActiveSection(existing.data.status);
  if (
    action === "viva_answer" ||
    action === "section_viva_answer" ||
    (action === "viva_turn" && activeSectionForTurn !== null)
  ) {
    if (existing.data.student_id !== session.user.id) {
      return reply("Chỉ sinh viên làm bài mới có thể nộp lượt vấn đáp.", 403);
    }
    if (!activeSectionForTurn) {
      return reply("Lượt thi hiện không ở giai đoạn vấn đáp theo phần.", 409);
    }
    const input = readVivaInput(body);
    if (!input || !uuid.test(input.itemId)) return reply("Câu trả lời hoặc mã lượt không hợp lệ.", 400);

    const targetType = sectionToSubmissionType(activeSectionForTurn);
    const [gradingRes, examRes, itemsRes, rawAttemptRes] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", attempt),
      loadExamSession(session.client, examId),
      session.client
        .from("methus_exam_items")
        .select("id,code,position,problem_text,problem_latex")
        .eq("exam_id", examId)
        .eq("submission_type", targetType)
        .order("position"),
      service
        .from("methus_exam_attempts")
        .select(attemptSectionedFields)
        .eq("id", attemptId)
        .single(),
    ]);

    if (gradingRes.error || examRes.error || !examRes.data || itemsRes.error || rawAttemptRes.error) {
      return reply("Không thể đọc ngữ cảnh vấn đáp. Hãy tải lại kíp thi.", 503);
    }

    const attemptRow = rawAttemptRes.data as RawAttemptRow;
    const stored = readStoredSectionDecision(attemptRow.orchestrator_decisions, activeSectionForTurn);
    if (!stored) {
      return reply("Phiên vấn đáp của phần này chưa được khởi tạo. Hãy tải lại trang.", 409);
    }

    const context = (gradingRes.data ?? {}) as GradingContext;
    const sectionItems = itemsRes.data ?? [];
    const currentState: VivaState = stored._progress ?? {
      turns: [],
      pending: null,
      selectedItems: stored.selectedIds,
    };
    const sympyByItem =
      activeSectionForTurn === "written"
        ? ((attemptRow.section_sympy_results?.written as Record<string, WrittenSympyResult> | undefined) ?? undefined)
        : undefined;

    const view = sectionVivaView({
      section: activeSectionForTurn,
      items: sectionItems,
      context,
      state: currentState,
      plan: stored,
      sympyByItem,
    });

    if (
      input.revision !== view.revision ||
      !view.current ||
      input.itemId !== view.current.itemId ||
      input.tier !== view.current.tier
    ) {
      return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
    }

    try {
      const { turn, pending, isSectionFinished } = await assessSectionVivaTurn({
        attemptId,
        section: activeSectionForTurn,
        subject: examRes.data.subject,
        items: sectionItems,
        context,
        state: currentState,
        plan: stored,
        current: view.current,
        answer: input.answer,
        sympyByItem,
      });

      const nextTurns = [...currentState.turns, turn];
      const nextState: VivaState = {
        turns: nextTurns,
        pending,
        selectedItems: stored.selectedIds,
      };
      const nextProgress = {
        ...nextState,
        revision: nextTurns.length,
      };
      const updatedSectionDecision: StoredSectionDecision = {
        ...stored,
        _progress: nextProgress,
      };

      if (!isSectionFinished) {
        const advRes = await service.rpc("methus_exam_section_viva_advance", {
          p_attempt_id: attemptId,
          p_section: activeSectionForTurn,
          p_expected_revision: input.revision,
          p_next_progress: nextProgress,
          p_viva_result_patch: null,
        });
        if (advRes.error) {
          if (advRes.error.code === "40001" || advRes.error.code === "22023") {
            return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
          }
          if (isMissingSchemaFeature(advRes.error)) {
            const updateRes = await service
              .from("methus_exam_attempts")
              .update({
                orchestrator_decisions: {
                  ...(attemptRow.orchestrator_decisions ?? {}),
                  [activeSectionForTurn]: updatedSectionDecision,
                },
              })
              .eq("id", attemptId);
            if (updateRes.error) return reply("Không thể lưu lượt vấn đáp.", 503);
          } else {
            return reply("Không thể lưu lượt vấn đáp.", 503);
          }
        }

        const nextView = sectionVivaView({
          section: activeSectionForTurn,
          items: sectionItems,
          context,
          state: nextState,
          plan: stored,
          sympyByItem,
          maskLecturerFocus: true,
        });
        return NextResponse.json({
          data: {
            revision: nextTurns.length,
            turn,
            sectionCompleted: false,
            viva: nextView,
          },
        });
      }

      // Section viva completed -> atomically advance progress + merge viva_result, then unlock next section!
      const outcome = computeSectionVivaOutcome({
        section: activeSectionForTurn,
        items: sectionItems,
        context,
        turns: nextTurns,
        plan: stored,
        sympyByItem,
      });

      const advFinalRes = await service.rpc("methus_exam_section_viva_advance", {
        p_attempt_id: attemptId,
        p_section: activeSectionForTurn,
        p_expected_revision: input.revision,
        p_next_progress: nextProgress,
        p_viva_result_patch: outcome.vivaResultPatch,
      });
      if (advFinalRes.error) {
        if (advFinalRes.error.code === "40001" || advFinalRes.error.code === "22023") {
          return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
        }
        if (isMissingSchemaFeature(advFinalRes.error)) {
          const mergedVivaResult = {
            ...(attemptRow.viva_result ?? {}),
            ...outcome.vivaResultPatch,
          };
          const vivaUpd = await service
            .from("methus_exam_attempts")
            .update({ viva_result: mergedVivaResult })
            .eq("id", attemptId);
          if (vivaUpd.error) {
            return reply("Không thể lưu kết quả vấn đáp phần thi.", 503);
          }
        } else {
          return reply("Không thể lưu lượt vấn đáp cuối của phần thi.", 503);
        }
      }

      const completeRes = await service.rpc("methus_exam_complete_section_viva", {
        p_attempt_id: attemptId,
        p_section: activeSectionForTurn,
        p_section_understanding: outcome.sectionUnderstandingPct,
        p_viva_flags: outcome.vivaFlags,
        p_orchestrator: updatedSectionDecision,
        p_sympy_results: sympyByItem ?? null,
        p_written_ai_score: activeSectionForTurn === "written" ? (stored._writtenAiScore ?? null) : null,
      });

      if (completeRes.error) {
        return reply("Không thể hoàn tất vấn đáp phần này. Hãy tải lại trang.", 503);
      }

      return NextResponse.json({
        data: {
          attempt: sanitizeAttemptForClient(completeRes.data as RawAttemptRow, {
            maskLecturerFocus: true,
          }),
          turn,
          sectionCompleted: true,
          understandingPct: outcome.sectionUnderstandingPct,
          flags: outcome.vivaFlags,
        },
      });
    } catch (cause) {
      if (cause instanceof VivaUnavailable) return reply(cause.message, 503);
      throw cause;
    }
  }

  // =========================================================================
  // LEGACY ACTIONS (preserved for non-sectioned deployments; lock-enforced on sectioned DB)
  // =========================================================================
  if (action === "objective") {
    const examCheck = await loadExamSession(session.client, examId);
    const hasSectionLocks = Object.keys(existing.data.section_locks ?? {}).length > 0;
    if (examCheck.supportsSectionedDb || hasSectionLocks) {
      return reply(
        "Kíp thi này bắt buộc nộp theo từng phần (submit_section). Không thể bỏ qua khóa phần.",
        409
      );
    }
    return rpc("methus_exam_submit_objective", { ...attempt, p_answers: answers });
  }
  if (action === "finalize") return rpc("methus_exam_finalize", { ...attempt, p_score: score, p_feedback: body.feedback ?? null });
  if (action === "viva") return reply("Vấn đáp đã chuyển sang nộp từng lượt. Hãy tải lại trang để tiếp tục.", 409);

  if (action === "viva_turn") {
    if (existing.data.student_id !== session.user.id) return reply("Chỉ sinh viên làm bài mới có thể nộp lượt vấn đáp.", 403);
    if (existing.data.status !== "objective_submitted") return reply("Lượt thi đã qua bước vấn đáp. Hãy tải lại kíp thi.", 409);
    const input = readVivaInput(body);
    if (!input || !uuid.test(input.itemId)) return reply("Câu trả lời hoặc mã lượt không hợp lệ.", 400);
    const [grading, saved, examRes, questions, historicalErrors] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", attempt),
      service.rpc("methus_exam_viva_read", attempt),
      loadExamSession(session.client, examId),
      session.client
        .from("methus_exam_items")
        .select("id,position,problem_text,problem_latex")
        .eq("exam_id", examId)
        .neq("submission_type", "written")
        .order("position"),
      loadHistoricalExamErrors(service, examId, attemptId),
    ]);
    if (grading.error || saved.error || examRes.error || !examRes.data || questions.error) {
      return reply("Không thể đọc ngữ cảnh vấn đáp. Hãy tải lại kíp thi.", 503);
    }
    const state = saved.data as VivaState | null;
    const context = grading.data as GradingContext;
    const objectiveItems = questions.data;
    const selectedIds = examRes.supportsSelectiveDb
      ? planExamVivaItems(objectiveItems, context, {
          focusItemIds: examRes.data.focus_item_ids ?? [],
          historicalErrors,
          savedState: state,
        }).selectedIds
      : null;
    const view = vivaView(objectiveItems, context, state, selectedIds);
    if (input.revision !== view.revision || !view.current || input.itemId !== view.current.itemId || input.tier !== view.current.tier) {
      return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
    }
    try {
      const { turn, pending, results } = await assessVivaTurn({
        attemptId,
        subject: examRes.data.subject,
        items: objectiveItems,
        context,
        state,
        current: view.current,
        answer: input.answer,
        selectedItemIds: selectedIds,
      });
      if (examRes.supportsSelectiveDb && selectedIds) {
        const res = await service.rpc("methus_exam_viva_advance", {
          ...attempt,
          p_revision: input.revision,
          p_turn: turn,
          p_pending: pending,
          p_results: results,
          p_selected_items: input.revision === 0 ? selectedIds : null,
        });
        if (!res.error) return NextResponse.json({ data: res.data });
        if (!isMissingSchemaFeature(res.error)) {
          if (res.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
          if (res.error.code === "22023" || res.error.code === "23505" || res.error.code === "22P02") {
            return reply("Dữ liệu chưa hợp lệ hoặc lượt thi đã chuyển bước. Hãy tải lại và kiểm tra.", 409);
          }
          return reply("Không thể cập nhật kíp thi.", 503);
        }
      }
      return await rpc("methus_exam_viva_advance", {
        ...attempt,
        p_revision: input.revision,
        p_turn: turn,
        p_pending: pending,
        p_results: results,
      });
    } catch (cause) {
      if (cause instanceof VivaUnavailable) return reply(cause.message, 503);
      throw cause;
    }
  }

  if (action === "written" && existing.data.written_assessment) {
    return NextResponse.json({ data: sanitizeMaybeAttempt(existing.data) });
  }

  if (action === "written" && existing.data.status === "viva_completed") {
    const saved = await rpc("methus_exam_submit_written", { ...attempt, p_answers: answers });
    if (!saved.ok) return saved;
  } else if (!(action === "written" && existing.data.status === "written_submitted")) {
    return reply("Thao tác không phù hợp với bước hiện tại.", 409);
  }

  const [grading, info, questions] = await Promise.all([
    service.rpc("methus_exam_get_grading_context", attempt),
    session.client.from("methus_exam_sessions").select("subject").eq("id", examId).single(),
    session.client.from("methus_exam_items").select("id,problem_text").eq("exam_id", examId),
  ]);
  if (grading.error || info.error || questions.error) return reply("Không thể đọc ngữ cảnh đánh giá.", 409);
  const context = grading.data as GradingContext;
  const results = await mapAssessment(Object.keys(context), async (id) => {
    const item = context[id];
    const outcome = await evaluateEvidence({
      attemptId,
      questionId: id,
      subject: info.data.subject,
      prompt: questions.data.find((row) => row.id === id)?.problem_text ?? "Giải bài toán.",
      answer: extractWrittenAnswerText(item.answer_text),
      rubric: item.reference?.rubric ?? [],
      skills: item.reference?.skill_ids,
    });
    return {
      status: outcome.score == null ? "unverified" : "assessed",
      score: outcome.score == null ? null : Number((outcome.score * (item.max_score ?? 0)).toFixed(2)),
      feedback: outcome.feedback,
    };
  });
  return rpc("methus_exam_record_written", { ...attempt, p_assessments: results });
}
