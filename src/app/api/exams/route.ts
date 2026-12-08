import { NextResponse } from "next/server";
import { evaluateEvidence, mapAssessment, type GradingContext } from "@/lib/services/exam-assessment";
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
  if (examId && !uuid.test(examId) || bankId && !uuid.test(bankId)) return reply("Mã không hợp lệ.", 400);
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
  let prompts: Record<string, string> = {};
  const current = attempts.data.find((attempt) => attempt.student_id === user.id);
  const service = getServiceClient();
  if (service && current?.status === "objective_submitted") {
    const context = await service.rpc("methus_exam_get_grading_context", { p_actor_id: user.id, p_attempt_id: current.id });
    if (context.error) return reply("Không thể tải câu hỏi vấn đáp.", 503);
    prompts = Object.fromEntries(Object.entries(context.data as GradingContext).map(([key, value]) => [key, value.viva?.prompt_text ?? "Trình bày các bước lập luận của em."]));
  }
  return NextResponse.json({ exam: exam.data, items: items.data, attempts: attempts.data, prompts, canWrite: Boolean(service) });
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

  const existing = await session.client.from("methus_exam_attempts").select("id,status,written_assessment").eq("exam_id", examId).eq("id", attemptId).maybeSingle();
  if (existing.error || !existing.data) return reply("Không có quyền truy cập lượt thi.", 403);
  if (action === "objective") return rpc("methus_exam_submit_objective", { ...attempt, p_answers: answers });
  if (action === "finalize") return rpc("methus_exam_finalize", { ...attempt, p_score: score, p_feedback: body.feedback ?? null });
  if (action === "viva" && existing.data.status !== "objective_submitted") return reply("Lượt thi đã qua bước vấn đáp.", 409);
  if (action === "written" && existing.data.written_assessment) return NextResponse.json({ data: existing.data });

  if (action === "written" && existing.data.status === "viva_completed") {
    const saved = await rpc("methus_exam_submit_written", { ...attempt, p_answers: answers });
    if (!saved.ok) return saved;
  } else if (!(action === "written" && existing.data.status === "written_submitted") && action !== "viva") {
    return reply("Thao tác không phù hợp với bước hiện tại.", 409);
  }
  const [grading, info, questions] = await Promise.all([
    service.rpc("methus_exam_get_grading_context", attempt),
    session.client.from("methus_exam_sessions").select("subject").eq("id", examId).single(),
    session.client.from("methus_exam_items").select("id,problem_text").eq("exam_id", examId),
  ]);
  if (grading.error || info.error || questions.error) return reply("Không thể đọc ngữ cảnh đánh giá.", 409);
  const context = grading.data as GradingContext;
  const objective = action === "viva";
  const results = await mapAssessment(Object.keys(context), async (id) => {
    const item = context[id];
    const answer = objective && typeof answers?.[id] === "string" ? answers[id].slice(0, 4000) : (item.answer_text ?? "");
    const outcome = await evaluateEvidence({
      attemptId,
      questionId: objective ? item.viva?.question_id ?? id : id,
      subject: info.data.subject,
      prompt: objective ? item.viva?.prompt_text ?? "Trình bày lập luận." : questions.data.find((row) => row.id === id)?.problem_text ?? "Giải bài toán.",
      answer,
      rubric: (objective ? item.viva?.rubric : item.reference?.rubric) ?? [],
      skills: item.reference?.skill_ids,
    });
    if (objective) return {
      verdict: outcome.score == null ? "unverified" : outcome.score >= 0.8 ? "pass" : outcome.score > 0 ? "partial" : "fail",
      rubric_score: outcome.score, feedback: outcome.feedback, student_response: answer,
    };
    return {
      status: outcome.score == null ? "unverified" : "assessed",
      score: outcome.score == null ? null : Number((outcome.score * (item.max_score ?? 0)).toFixed(2)),
      feedback: outcome.feedback,
    };
  });
  const payload = objective ? { p_results: results } : { p_assessments: results };
  return rpc(objective ? "methus_exam_record_viva" : "methus_exam_record_written", { ...attempt, ...payload });
}
