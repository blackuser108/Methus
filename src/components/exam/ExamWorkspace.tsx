"use client";

import { FormEvent, useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/services/ai-fetch";
import { LatexText } from "@/components/ui/LatexText";

type Scoring = { multiple_choice: number; true_false: number; written: number };
type Exam = { id: string; title: string; code: string; status: string; scoring: Scoring };
type Bank = { id: string; title: string; code: string };
type Question = { id: string; position: number; problem_text: string; submission_type: string; options: { label: string; text: string }[] | null };
type Viva = { rubric_score: number | null; feedback: string; student_response?: string };
type Written = { score: number | null; feedback: string };
type Attempt = { id: string; student_id: string; status: string; final_score: number | null; final_feedback: string | null;
  objective_result: { points_earned: number; points_possible: number } | null;
  viva_result: Record<string, Viva> | null; written_answers: Record<string, string> | null; written_assessment: Record<string, Written> | null;
};
type Detail = { exam: Exam; items: Question[]; attempts: Attempt[]; prompts: Record<string, string>; canWrite: boolean };

const card = "space-y-4 rounded-2xl border border-slate-200 bg-white p-5";
const field = "w-full rounded-lg border border-slate-300 px-3 py-2";
const button = "rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-40";
const status: Record<string, string> = { draft: "Phần khách quan", objective_submitted: "Vấn đáp", viva_completed: "Tự luận", written_submitted: "Chờ giảng viên", scored: "Đã chốt điểm" };

async function examRequest<T>(path: `/api/${string}`, data?: object): Promise<T> {
  const response = await authenticatedFetch(path, data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {});
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Không thể tải kíp thi.");
  return payload as T;
}

export function ExamWorkspace({ lecturer }: { lecturer: boolean }) {
  const [list, setList] = useState<{ exams: Exam[]; banks: Bank[] }>({ exams: [], banks: [] });
  const [detail, setDetail] = useState<Detail>();
  const [bank, setBank] = useState<Question[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function execute(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Có lỗi khi tải kíp thi."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    void execute(async () => setList(await examRequest("/api/exams")));
  }, []);

  async function open(id: string) {
    setDetail(await examRequest(`/api/exams?exam=${id}`));
    setAnswers({});
  }

  const exam = detail?.exam;
  const attempt = detail?.attempts[0];

  function change(action: string, args: object = {}) {
    if (!exam) return;
    void execute(async () => {
      await examRequest("/api/exams", { action, examId: exam.id, attemptId: attempt?.id, ...args });
      await open(exam.id);
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exam) return;
    const form = new FormData(event.currentTarget);
    const examId = crypto.randomUUID();
    const scoring = Object.fromEntries(Object.keys(exam.scoring).map((key) => [key, Number(form.get(key))]));
    void execute(async () => {
      await examRequest("/api/exams", { action: "create", examId, sourceId: exam.id, title: form.get("title"), code: form.get("code"), scoring });
      setList(await examRequest("/api/exams"));
      await open(examId);
    });
  }

  const stage = attempt?.status;
  const active = stage === "draft" || stage === "objective_submitted" || stage === "viva_completed";
  const questions = detail?.items.filter((q) => (stage === "viva_completed") === (q.submission_type === "written")) ?? [];

  return <div className="mx-auto max-w-4xl space-y-6 py-4">
    <h1 className="text-2xl font-bold">{lecturer ? "Kíp thi và ngân hàng đề" : "Kíp thi"}</h1>
    {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-red-800">{error}</p>}
    {busy && <p role="status">Đang xử lý…</p>}
    <div className={card}>
      {list.exams.length === 0 && !busy && <p>Chưa có kíp thi trong tài khoản này.</p>}
      <div className="flex flex-wrap gap-3">{list.exams.map((item) => <button key={item.id} className={button} disabled={busy} onClick={() => void execute(() => open(item.id))}>{item.title}</button>)}</div>
      {lecturer && list.banks.length > 0 && <div className="flex flex-wrap gap-3">{list.banks.map((item) => <button key={item.id} className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void execute(async () => setBank((await examRequest<{bankItems: Question[]}>(`/api/exams?bank=${item.id}`)).bankItems))}>{item.title}</button>)}</div>}
      {bank && <details open><summary>{bank.length} mục từ đề nguồn</summary><ol className="mt-3 list-decimal space-y-2 pl-6">{bank.map((q) => <li key={q.id}><LatexText text={q.problem_text} /></li>)}</ol></details>}
    </div>
    {exam && detail && <section className={card}>
      <h2 className="text-lg font-semibold">{exam.title}</h2>
      <p>{exam.code} · Trắc nghiệm {exam.scoring.multiple_choice} · Đúng/Sai {exam.scoring.true_false} · Tự luận {exam.scoring.written}</p>
      {!detail.canWrite && <p role="status">Máy chủ chưa cấu hình thao tác nộp bài hoặc cập nhật điểm.</p>}
      {lecturer ? <>
        {exam.status === "published" && <form onSubmit={create} className="space-y-3"><h3 className="font-semibold">Tạo kíp từ đề này</h3>
          <label className="block">Mã kíp<input name="code" className={field} required /></label><label className="block">Tên kíp<input name="title" className={field} required /></label>
          <div className="grid gap-3 sm:grid-cols-3">{Object.entries(exam.scoring).map(([kind, points]) => <label key={kind}>{({ multiple_choice: "Trắc nghiệm", true_false: "Đúng/Sai", written: "Tự luận" })[kind]}<input type="number" name={kind} min="0.01" max="10" step="0.01" defaultValue={points} className={field} required /></label>)}</div>
          <button className={button} disabled={busy || !detail.canWrite}>Tạo kíp nháp</button>
        </form>}
        {exam.status === "draft" && <button className={button} disabled={busy || !detail.canWrite} onClick={() => change("publish", { scoring: exam.scoring })}>Phát hành</button>}
        <form onSubmit={(event) => { event.preventDefault(); change("enroll", { studentId: new FormData(event.currentTarget).get("student") }); }} className="space-y-2"><label className="block">UUID sinh viên<input name="student" className={field} required /></label><button className={button} disabled={busy || !detail.canWrite}>Thêm vào kíp</button></form>
        {detail.attempts.map((item) => <section key={item.id} className={card}><p>Lượt {item.id} · {status[item.status]}</p><Result attempt={item} />
          {item.status === "written_submitted" && item.written_assessment && <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); change("finalize", { attemptId: item.id, score: Number(form.get("score")), feedback: form.get("feedback") }); }} className="space-y-2">
            <label className="block">Điểm cuối<input name="score" type="number" min="0" max="10" step="0.01" className={field} required /></label><label className="block">Nhận xét<textarea name="feedback" className={field} /></label><button className={button} disabled={busy || !detail.canWrite}>Chốt điểm</button>
          </form>}
        </section>)}
      </> : <>
        {!attempt && <button className={button} disabled={busy || !detail.canWrite} onClick={() => change("start", { attemptId: crypto.randomUUID() })}>Bắt đầu</button>}
        {attempt && <p className="font-semibold">{status[attempt.status]}</p>}
        {active && questions.map((q) => <fieldset key={q.id} className="space-y-2 border-t pt-3">
          <legend className="font-semibold">Câu {q.position}</legend>
          <LatexText text={stage === "objective_submitted" ? detail.prompts[q.id] ?? q.problem_text : q.problem_text} />
          {stage === "draft" ? q.options?.map((o) => <label key={o.label} className="flex items-center gap-2"><input type="radio" name={q.id} checked={answers[q.id] === o.label} onChange={() => setAnswers((a) => ({ ...a, [q.id]: o.label }))} /><LatexText text={o.text} /></label>) :
            <textarea className={field} aria-label={`Trả lời câu ${q.position}`} value={answers[q.id] ?? ""} onChange={(event) => setAnswers((a) => ({ ...a, [q.id]: event.target.value }))} />}
        </fieldset>)}
        {active && <button className={button} disabled={busy || !detail.canWrite || (stage === "viva_completed" && questions.some((q) => !answers[q.id]?.trim()))}
          onClick={() => change(stage === "draft" ? "objective" : stage === "objective_submitted" ? "viva" : "written", { answers: Object.fromEntries(questions.map((q) => [q.id, answers[q.id] ?? null])) })}>
          {stage === "draft" ? "Khóa câu trả lời và sang vấn đáp" : stage === "objective_submitted" ? "Nộp phần vấn đáp" : "Nộp tự luận"}
        </button>}
        {attempt && !active && <Result attempt={attempt} />}
        {attempt?.status === "written_submitted" && !attempt.written_assessment && <button className={button} onClick={() => change("written")} disabled={busy || !detail.canWrite}>Thử lại đánh giá tự luận</button>}
      </>}
    </section>}
  </div>;
}

function Result({ attempt }: { attempt: Attempt }) {
  const verdicts = Object.values(attempt.viva_result ?? {});
  const scored = verdicts.flatMap((item) => item.rubric_score == null ? [] : [item.rubric_score]);
  const percent = scored.length ? Math.round(scored.reduce((sum, n) => sum + n, 0) * 100 / scored.length) : null;
  return <div className="space-y-2">
    {attempt.objective_result && <p>Khách quan {attempt.objective_result.points_earned}/{attempt.objective_result.points_possible}</p>}
    <p>Mức hiểu {percent == null ? "Chưa đủ dữ liệu" : `${percent}% · ${scored.length}/${verdicts.length} câu đã đánh giá`}</p>
    {verdicts.map((item, index) => <p key={index}>{item.student_response && `${item.student_response} · `}{item.feedback}</p>)}
    {Object.entries(attempt.written_answers ?? {}).map(([id, answer]) => <div key={id}><p>{answer}</p><p>{attempt.written_assessment?.[id]?.feedback ?? "Chờ đánh giá"}</p>{attempt.written_assessment?.[id]?.score != null && <p>Điểm AI đề xuất {attempt.written_assessment[id].score}</p>}</div>)}
    {attempt.final_score != null && <p>Điểm giảng viên {attempt.final_score}/10 {attempt.final_feedback && `· ${attempt.final_feedback}`}</p>}
  </div>;
}
