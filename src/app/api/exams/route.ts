import { NextResponse } from "next/server";
import { evaluateEvidence, mapAssessment, type GradingContext } from "@/lib/services/exam-assessment";
import { MAX_EXAM_IMPORT_BYTES, readExamImport } from "@/lib/services/exam-import";
import {
  assessVivaTurn,
  formatVivaPrompt,
  planExamVivaItems,
  readVivaInput,
  vivaView,
  VivaUnavailable,
  type VivaState,
} from "@/lib/services/exam-viva";
import { computeHistoricalErrorRates, type HistoricalErrorStat } from "@/lib/services/viva-selection.mjs";
import { getServiceClient, requireSession } from "@/lib/supabase/server";

export const maxDuration = 60;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (error: string, status: number) => NextResponse.json({ error }, { status });
const examFields = "id,code,title,subject,status,scoring,lecturer_id";
const examScopeFields = "id,code,title,subject,status,scoring,lecturer_id,visibility,class_id";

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
};

function isMissingSchemaFeature(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return code === "42703" || code === "42883" || code === "PGRST202" || code === "PGRST204" ||
    /focus_item_ids|p_selected_items|methus_exam_set_focus|visibility|class_id/i.test(msg);
}

async function loadExamSession(
  client: NonNullable<Awaited<ReturnType<typeof requireSession>>["client"]>,
  examId: string
): Promise<{ data: ExamSessionRow | null; error: unknown; supportsSelectiveDb: boolean }> {
  const scoped = await client
    .from("methus_exam_sessions")
    .select("id,code,title,subject,status,scoring,lecturer_id,focus_item_ids,visibility,class_id")
    .eq("id", examId)
    .maybeSingle();
  if (!scoped.error) {
    return { data: scoped.data as ExamSessionRow | null, error: null, supportsSelectiveDb: true };
  }
  if (!isMissingSchemaFeature(scoped.error)) {
    return { data: null, error: scoped.error, supportsSelectiveDb: false };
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
    };
  }
  if (!isMissingSchemaFeature(withFocus.error)) {
    return { data: null, error: withFocus.error, supportsSelectiveDb: false };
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

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  const { client, user } = session;
  const params = new URL(request.url).searchParams;
  const examId = params.get("exam");
  const bankId = params.get("bank");
  const history = params.get("history");
  if (examId && !uuid.test(examId) || bankId && !uuid.test(bankId) || history && !uuid.test(history)) return reply("Mã không hợp lệ.", 400);
  const service = getServiceClient();
  if (history) {
    if (!service) return reply("Máy chủ chưa cấu hình kết nối vấn đáp.", 503);
    const saved = await service.rpc("methus_exam_viva_read", { p_actor_id: user.id, p_attempt_id: history });
    if (saved.error) return saved.error.code === "42501" ? reply("Không có quyền xem lượt vấn đáp.", 403) : reply("Không thể tải các lượt vấn đáp.", 503);
    const state = saved.data as VivaState | null;
    const turns = (state?.turns ?? []).map((turn) => ({ ...turn, prompt: formatVivaPrompt(turn.prompt) }));
    return NextResponse.json({ turns }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (bankId) {
    const { data, error } = await client.from("methus_q03_bank_items").select("id,code,position,topic,title,problem_text,submission_type,source_group,source_part").eq("bank_id", bankId).eq("review_status", "verified").order("position");
    return error ? reply("Không thể đọc ngân hàng đề.", 503) : NextResponse.json({ bankItems: data });
  }
  if (!examId) {
    const [scoped, banks] = await Promise.all([
      client.from("methus_exam_sessions").select(examScopeFields).order("title"),
      client.from("methus_q03_bank_sources").select("id,code,title,subject"),
    ]);
    if (banks.error) return reply("Không thể tải ngân hàng đề.", 503);
    if (scoped.error && !isMissingSchemaFeature(scoped.error)) return reply("Không thể tải danh sách kíp thi.", 503);
    const supportsExamScope = !scoped.error;
    const [exams, classes] = await Promise.all([
      supportsExamScope ? scoped : client.from("methus_exam_sessions").select(examFields).order("title"),
      supportsExamScope
        ? client.from("classes").select("id,name").eq("lecturer_id", user.id).eq("status", "active").order("name")
        : { data: [], error: null },
    ]);
    if (exams.error || classes.error) return reply("Không thể tải danh sách kíp thi hoặc lớp học.", 503);
    return NextResponse.json({ exams: exams.data, banks: banks.data, classes: classes.data, supportsExamScope, canWrite: Boolean(service) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  const [examRes, items, attempts] = await Promise.all([
    loadExamSession(client, examId),
    client.from("methus_exam_items").select("id,code,position,submission_type,title,problem_text,problem_latex,options").eq("exam_id", examId).order("position"),
    client.from("methus_exam_attempts").select("id,student_id,status,objective_result,viva_result,written_answers,written_assessment,final_score,final_feedback").eq("exam_id", examId),
  ]);
  if (examRes.error || items.error || attempts.error) return reply("Không thể đọc kíp thi.", 503);
  if (!examRes.data) return reply("Kíp thi không có trong phạm vi truy cập.", 404);
  const canManage = examRes.data.lecturer_id === user.id;
  const visibleAttempts = canManage ? attempts.data : attempts.data.filter((attempt) => attempt.student_id === user.id);
  let progress = null;
  const current = visibleAttempts.find((attempt) => attempt.student_id === user.id);
  if (service && current?.status === "objective_submitted") {
    const identity = { p_actor_id: user.id, p_attempt_id: current.id };
    const [context, saved, historicalErrors] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", identity),
      service.rpc("methus_exam_viva_read", identity),
      loadHistoricalExamErrors(service, examId, current.id),
    ]);
    if (context.error || saved.error) return reply("Không thể tải câu hỏi vấn đáp. Hãy tải lại kíp thi.", 503);
    const objectiveItems = items.data.filter((item) => item.submission_type !== "written");
    const state = saved.data as VivaState | null;
    const selectedIds = examRes.supportsSelectiveDb
      ? planExamVivaItems(objectiveItems, context.data as GradingContext, {
          focusItemIds: examRes.data.focus_item_ids ?? [],
          historicalErrors,
          savedState: state,
        }).selectedIds
      : null;
    progress = vivaView(objectiveItems, context.data as GradingContext, state, selectedIds);
  }
  return NextResponse.json({
    exam: examRes.data,
    items: items.data,
    attempts: visibleAttempts,
    vivaProgress: progress,
    canWrite: Boolean(service),
    canManage,
    supportsFocusConfig: examRes.supportsSelectiveDb,
  }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  const service = getServiceClient();
  if (!service) return reply("Máy chủ chưa cấu hình kết nối ghi kíp thi.", 503);
  if (Number(request.headers.get("content-length")) > MAX_EXAM_IMPORT_BYTES + 4096) {
    return reply("Dung lượng dữ liệu kíp thi vượt giới hạn.", 413);
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply("Dữ liệu không hợp lệ.", 400);
  const { action, examId, attemptId, studentId, sourceId, classId, subject, items, answers, score, scoring, code, title, focusItemIds } = body;
  const actor = { p_actor_id: session.user.id };
  const exam = { ...actor, p_exam_id: examId };
  const attempt = { ...actor, p_attempt_id: attemptId };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const result = await service.rpc(name, args);
    if (result.error) {
      if (result.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
      if (name === "methus_exam_import_scoped" && result.error.code === "22023") {
        return reply("Kiểm tra thứ tự câu, lựa chọn, đáp án, lời giải và tiêu chí chấm theo mẫu JSON.", 400);
      }
      if (result.error.code === "22023" || result.error.code === "23505" || result.error.code === "22P02") return reply("Dữ liệu chưa hợp lệ hoặc lượt thi đã chuyển bước. Hãy tải lại và kiểm tra.", 409);
      return reply("Không thể cập nhật kíp thi.", 503);
    }
    return NextResponse.json({ data: result.data });
  };
  if (typeof examId !== "string" || !uuid.test(examId)) return reply("Mã kíp thi không hợp lệ.", 400);
  if (action === "create") {
    if (typeof sourceId !== "string" || !uuid.test(sourceId)) return reply("Mã đề nguồn không hợp lệ.", 400);
    const params = { ...exam, p_source_exam_id: sourceId, p_code: code, p_title: title, p_scoring: scoring };
    if (classId === undefined) return rpc("methus_exam_create", params);
    if (typeof classId !== "string" || !uuid.test(classId)) return reply("Chọn lớp được xem đề.", 400);
    return rpc("methus_exam_create_scoped", { ...params, p_class_id: classId });
  }
  if (action === "import") {
    if (typeof classId !== "string" || !uuid.test(classId)) return reply("Chọn lớp được xem đề.", 400);
    if (subject !== "calculus_1" && subject !== "linear_algebra") return reply("Chọn môn học hợp lệ.", 400);
    const imported = readExamImport(items);
    if (!imported) return reply("Tệp JSON phải chứa đúng 13 câu theo mẫu, tối đa 150 KiB.", 400);
    return rpc("methus_exam_import_scoped", {
      ...exam, p_class_id: classId, p_code: code, p_title: title, p_subject: subject,
      p_scoring: scoring, p_items: imported,
    });
  }
  if (action === "publish") return rpc("methus_exam_configure", { ...exam, p_scoring: scoring, p_publish: true });
  if (action === "set_focus") {
    if (!Array.isArray(focusItemIds) || !focusItemIds.every((id) => typeof id === "string" && uuid.test(id))) {
      return reply("Danh sách câu trọng tâm không hợp lệ.", 400);
    }
    const res = await service.rpc("methus_exam_set_focus", { ...exam, p_focus_item_ids: focusItemIds });
    if (res.error) {
      if (res.error.code === "42501") return reply("Tài khoản không có quyền cập nhật câu trọng tâm.", 403);
      if (isMissingSchemaFeature(res.error)) {
        return reply("Cơ sở dữ liệu chưa cập nhật migration chọn câu trọng tâm (A05).", 503);
      }
      if (res.error.code === "22023") return reply("Câu trọng tâm phải thuộc danh sách câu khách quan của kíp thi.", 409);
      return reply("Không thể lưu câu trọng tâm.", 503);
    }
    return NextResponse.json({ data: res.data });
  }
  if (action === "enroll" && typeof studentId === "string" && uuid.test(studentId)) return rpc("methus_exam_enroll", { ...exam, p_student_id: studentId });
  if (typeof attemptId !== "string" || !uuid.test(attemptId)) return reply("Mã lượt thi không hợp lệ.", 400);
  if (action === "start") return rpc("methus_exam_start", { ...exam, p_attempt_id: attemptId });

  const existing = await session.client.from("methus_exam_attempts").select("id,student_id,status,written_assessment").eq("exam_id", examId).eq("id", attemptId).maybeSingle();
  if (existing.error || !existing.data) return reply("Không có quyền truy cập lượt thi.", 403);
  if (action === "objective") return rpc("methus_exam_submit_objective", { ...attempt, p_answers: answers });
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
      session.client.from("methus_exam_items").select("id,position,problem_text,problem_latex").eq("exam_id", examId).neq("submission_type", "written").order("position"),
      loadHistoricalExamErrors(service, examId, attemptId),
    ]);
    if (grading.error || saved.error || examRes.error || !examRes.data || questions.error) {
      return reply("Không thể đọc ngữ cảnh vấn đáp. Hãy tải lại kíp thi.", 503);
    }
    const state = saved.data as VivaState | null;
    const context = grading.data as GradingContext;
    const items = questions.data;
    const selectedIds = examRes.supportsSelectiveDb
      ? planExamVivaItems(items, context, {
          focusItemIds: examRes.data.focus_item_ids ?? [],
          historicalErrors,
          savedState: state,
        }).selectedIds
      : null;
    const view = vivaView(items, context, state, selectedIds);
    if (input.revision !== view.revision || !view.current || input.itemId !== view.current.itemId || input.tier !== view.current.tier) {
      return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
    }
    try {
      const { turn, pending, results } = await assessVivaTurn({
        attemptId,
        subject: examRes.data.subject,
        items,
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
        ...attempt, p_revision: input.revision, p_turn: turn, p_pending: pending, p_results: results,
      });
    } catch (cause) {
      if (cause instanceof VivaUnavailable) return reply(cause.message, 503);
      throw cause;
    }
  }
  if (action === "written" && existing.data.written_assessment) return NextResponse.json({ data: existing.data });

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
      answer: item.answer_text ?? "",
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
