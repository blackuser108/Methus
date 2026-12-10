import { NextResponse } from "next/server";
import { evaluateEvidence, mapAssessment, type GradingContext } from "@/lib/services/exam-assessment";
import { assessVivaTurn, formatVivaPrompt, readVivaInput, vivaView, VivaUnavailable, type VivaState } from "@/lib/services/exam-viva";
import { getServiceClient, requireSession } from "@/lib/supabase/server";

export const maxDuration = 60;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (error: string, status: number) => NextResponse.json({ error }, { status });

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
    const [exams, banks] = await Promise.all([
      client.from("methus_exam_sessions").select("id,code,title,subject,status,scoring,lecturer_id"),
      client.from("methus_q03_bank_sources").select("id,code,title,subject"),
    ]);
    if (exams.error || banks.error) return reply("Không thể tải danh sách kíp thi và ngân hàng đề.", 503);
    return NextResponse.json({ exams: exams.data, banks: banks.data });
  }
  const [exam, items, attempts] = await Promise.all([
    client.from("methus_exam_sessions").select("id,code,title,subject,status,scoring,lecturer_id").eq("id", examId).maybeSingle(),
    client.from("methus_exam_items").select("id,code,position,submission_type,title,problem_text,problem_latex,options").eq("exam_id", examId).order("position"),
    client.from("methus_exam_attempts").select("id,student_id,status,objective_result,viva_result,written_answers,written_assessment,final_score,final_feedback").eq("exam_id", examId),
  ]);
  if (exam.error || items.error || attempts.error) return reply("Không thể đọc kíp thi.", 503);
  if (!exam.data) return reply("Kíp thi không có trong phạm vi truy cập.", 404);
  let progress = null;
  const current = attempts.data.find((attempt) => attempt.student_id === user.id);
  if (service && current?.status === "objective_submitted") {
    const identity = { p_actor_id: user.id, p_attempt_id: current.id };
    const [context, saved] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", identity),
      service.rpc("methus_exam_viva_read", identity),
    ]);
    if (context.error || saved.error) return reply("Không thể tải câu hỏi vấn đáp. Hãy tải lại kíp thi.", 503);
    progress = vivaView(items.data.filter((item) => item.submission_type !== "written"), context.data as GradingContext, saved.data as VivaState | null);
  }
  return NextResponse.json({ exam: exam.data, items: items.data, attempts: attempts.data, vivaProgress: progress, canWrite: Boolean(service) }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  const service = getServiceClient();
  if (!service) return reply("Máy chủ chưa cấu hình kết nối ghi kíp thi.", 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply("Dữ liệu không hợp lệ.", 400);
  const { action, examId, attemptId, studentId, sourceId, answers, score, scoring, code, title } = body;
  const actor = { p_actor_id: session.user.id };
  const exam = { ...actor, p_exam_id: examId };
  const attempt = { ...actor, p_attempt_id: attemptId };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const result = await service.rpc(name, args);
    if (result.error) {
      if (result.error.code === "42501") return reply("Tài khoản không có quyền thực hiện thao tác này.", 403);
      if (result.error.code === "22023" || result.error.code === "23505" || result.error.code === "22P02") return reply("Dữ liệu chưa hợp lệ hoặc lượt thi đã chuyển bước. Hãy tải lại và kiểm tra.", 409);
      return reply("Không thể cập nhật kíp thi.", 503);
    }
    return NextResponse.json({ data: result.data });
  };
  if (typeof examId !== "string" || !uuid.test(examId)) return reply("Mã kíp thi không hợp lệ.", 400);
  if (action === "create" && typeof sourceId === "string" && uuid.test(sourceId)) {
    return rpc("methus_exam_create", { ...exam, p_source_exam_id: sourceId, p_code: code, p_title: title, p_scoring: scoring });
  }
  if (action === "publish") return rpc("methus_exam_configure", { ...exam, p_scoring: scoring, p_publish: true });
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
    const [grading, saved, info, questions] = await Promise.all([
      service.rpc("methus_exam_get_grading_context", attempt),
      service.rpc("methus_exam_viva_read", attempt),
      session.client.from("methus_exam_sessions").select("subject").eq("id", examId).single(),
      session.client.from("methus_exam_items").select("id,problem_text,problem_latex").eq("exam_id", examId).neq("submission_type", "written").order("position"),
    ]);
    if (grading.error || saved.error || info.error || questions.error) return reply("Không thể đọc ngữ cảnh vấn đáp. Hãy tải lại kíp thi.", 503);
    const state = saved.data as VivaState | null;
    const context = grading.data as GradingContext;
    const items = questions.data;
    const view = vivaView(items, context, state);
    if (input.revision !== view.revision || !view.current || input.itemId !== view.current.itemId || input.tier !== view.current.tier) {
      return reply("Lượt vấn đáp đã thay đổi. Hãy tải lại kíp thi.", 409);
    }
    try {
      const { turn, pending, results } = await assessVivaTurn({
        attemptId, subject: info.data.subject, items, context, state, current: view.current, answer: input.answer,
      });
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
