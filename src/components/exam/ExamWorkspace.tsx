"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Clock, Loader2, Sparkles } from "lucide-react";
import { authenticatedFetch } from "@/lib/services/ai-fetch";
import { LatexText } from "@/components/ui/LatexText";
import {
  MascotCubeCyan,
  MascotDropPink,
  PuzzleCornerLime,
} from "@/components/ui/MethusMascots";

type Scoring = { multiple_choice: number; true_false: number; written: number };
type Exam = {
  id: string;
  title: string;
  code: string;
  status: string;
  scoring: Scoring;
};
type Bank = { id: string; title: string; code: string };
type Question = {
  id: string;
  position: number;
  problem_text: string;
  submission_type: string;
  options: { label: string; text: string }[] | null;
};
type Viva = {
  rubric_score: number | null;
  feedback: string;
  student_response?: string;
};
type Written = { score: number | null; feedback: string };
type Attempt = {
  id: string;
  student_id: string;
  status: string;
  final_score: number | null;
  final_feedback: string | null;
  objective_result: { points_earned: number; points_possible: number } | null;
  viva_result: Record<string, Viva> | null;
  written_answers: Record<string, string> | null;
  written_assessment: Record<string, Written> | null;
};
type Detail = {
  exam: Exam;
  items: Question[];
  attempts: Attempt[];
  prompts: Record<string, string>;
  canWrite: boolean;
};

const SUBJECTS = [
  {
    id: "all",
    title: "Giải tích",
    badge: "Môn đang chọn",
    desc: "Giới hạn, Đạo hàm, Tích phân, Tích phân suy rộng, Chuỗi số",
    topics: [
      "Tất cả chuyên đề (Chẩn đoán tổng hợp)",
      "Giới hạn & Liên tục",
      "Đạo hàm & Vi phân",
      "Tích phân",
      "Chuỗi số",
    ],
  },
  {
    id: "linalg",
    title: "Đại số tuyến tính",
    badge: "Chẩn đoán",
    desc: "Ma trận, Định thức, Hệ PTTT, Không gian vectơ, Chéo hóa",
    topics: [
      "Tất cả chuyên đề",
      "Ma trận & Định thức",
      "Hệ phương trình tuyến tính",
      "Không gian vectơ",
      "Chéo hóa ma trận",
    ],
  },
];

const CARD_PASTELS = ["bg-[#F2FFC4]", "bg-[#EEFBE8]", "bg-[#FFF6E0]"];

const card =
  "space-y-4 rounded-[24px] border border-[#E9EAE5] bg-white p-6";
const field =
  "w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 py-2.5 text-sm text-[#161514] outline-none focus:border-[#161514] focus:bg-white";
const primaryBtn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#161514] px-5 text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]";
const statusLabel: Record<string, string> = {
  draft: "Phần khách quan",
  objective_submitted: "Vấn đáp AI",
  viva_completed: "Tự luận",
  written_submitted: "Chờ giảng viên chốt điểm",
  scored: "Đã chốt điểm",
};

async function examRequest<T>(path: `/api/${string}`, data?: object): Promise<T> {
  const response = await authenticatedFetch(
    path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {}
  );
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Không thể tải kíp thi.");
  return payload as T;
}

export function ExamWorkspace({ lecturer }: { lecturer: boolean }) {
  const [list, setList] = useState<{ exams: Exam[]; banks: Bank[] }>({
    exams: [],
    banks: [],
  });
  const [detail, setDetail] = useState<Detail>();
  const [bank, setBank] = useState<Question[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [subjectIdx, setSubjectIdx] = useState(0);
  const [topicFilter, setTopicFilter] = useState(0);

  async function execute(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Có lỗi khi tải kíp thi."
      );
    } finally {
      setBusy(false);
    }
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
      await examRequest("/api/exams", {
        action,
        examId: exam.id,
        attemptId: attempt?.id,
        ...args,
      });
      await open(exam.id);
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exam) return;
    const form = new FormData(event.currentTarget);
    const examId = crypto.randomUUID();
    const scoring = Object.fromEntries(
      Object.keys(exam.scoring).map((key) => [key, Number(form.get(key))])
    );
    void execute(async () => {
      await examRequest("/api/exams", {
        action: "create",
        examId,
        sourceId: exam.id,
        title: form.get("title"),
        code: form.get("code"),
        scoring,
      });
      setList(await examRequest("/api/exams"));
      await open(examId);
    });
  }

  const stage = attempt?.status;
  const active =
    stage === "draft" ||
    stage === "objective_submitted" ||
    stage === "viva_completed";
  const questions =
    detail?.items.filter(
      (q) => (stage === "viva_completed") === (q.submission_type === "written")
    ) ?? [];
  const currentSubject = SUBJECTS[subjectIdx];

  return (
    <div className="space-y-8">
      {/* Header matching Figma [SV]: kho đề (50:507) */}
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
          {lecturer ? "Quản lý đề & Kíp thi" : "Hôm nay mình luyện gì?"}
        </h1>
        <p className="mt-2 text-sm text-[#55585C] sm:text-base">
          {lecturer
            ? "Quản lý ngân hàng đề, phát hành kíp thi và theo dõi lượt nộp bài của sinh viên."
            : "Chọn môn học và chuyên đề muốn kiểm tra hoặc đánh giá năng lực."}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-[16px] border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {busy && (
        <div
          role="status"
          className="inline-flex items-center gap-2 rounded-full bg-[#FFF04A] px-4 py-2 text-xs font-bold text-[#161514]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Đang đồng bộ dữ liệu đề thi...
        </div>
      )}

      {/* Step 1 & Step 2 Selector (Figma 50:507) */}
      {!lecturer && (
        <>
          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-[#161514]">
              Bước 1 · Chọn môn học
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              {SUBJECTS.map((subj, idx) => {
                const isSelected = idx === subjectIdx;
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => {
                      setSubjectIdx(idx);
                      setTopicFilter(0);
                    }}
                    className={`relative flex items-center justify-between gap-4 overflow-hidden rounded-[24px] border p-6 text-left transition ${
                      isSelected
                        ? "methus-dark-hero border-[#161514] text-white"
                        : "border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span
                        className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                          isSelected
                            ? "bg-[#CBF71F] text-[#161514]"
                            : "bg-[#F8F9F4] text-[#55585C]"
                        }`}
                      >
                        {isSelected ? "Đang chọn" : subj.badge}
                      </span>
                      <h3 className="mt-3 text-xl font-extrabold">
                        {subj.title}
                      </h3>
                      <p
                        className={`mt-1.5 text-sm leading-relaxed ${
                          isSelected ? "text-white/75" : "text-[#55585C]"
                        }`}
                      >
                        {subj.desc}
                      </p>
                    </div>
                    {isSelected && (
                      <div className="shrink-0" aria-hidden="true">
                        <PuzzleCornerLime size={74} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-extrabold text-[#161514]">
              Bước 2 · Chọn chuyên đề (Môn {currentSubject.title})
            </h2>
            <div className="flex flex-wrap gap-2">
              {currentSubject.topics.map((topic, idx) => {
                const isActive = idx === topicFilter;
                return (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setTopicFilter(idx)}
                    className={`rounded-full px-4 py-2 text-xs font-bold transition sm:text-sm ${
                      isActive
                        ? "bg-[#161514] text-white"
                        : "border border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514] hover:bg-[#F2FFC4]"
                    }`}
                  >
                    {topic}
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Step 3: Exam List Grid (Real /api/exams items styled as Figma 50:507 pastel cards) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#161514]">
            {lecturer
              ? `Danh sách kíp thi (${list.exams.length})`
              : `Bước 3 · Danh sách đề mở từ ngân hàng (${list.exams.length} đề phù hợp)`}
          </h2>
        </div>

        {list.exams.length === 0 && !busy ? (
          <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-8 text-center text-sm text-[#55585C]">
            Chưa có kíp thi mở trong tài khoản này. Bạn có thể xem các bài tập
            được giao trong mục Lớp học.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {list.exams.map((item, idx) => {
              const pastel = CARD_PASTELS[idx % CARD_PASTELS.length];
              const isSelected = detail?.exam.id === item.id;
              return (
                <article
                  key={item.id}
                  className={`flex flex-col justify-between rounded-[24px] border p-6 transition ${pastel} ${
                    isSelected
                      ? "border-2 border-[#161514]"
                      : "border-[#E9EAE5] hover:border-[#161514]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-white px-3 py-1 font-mono text-xs font-bold text-[#161514]">
                        {item.code}
                      </span>
                      <span className="rounded-full bg-[#161514] px-2.5 py-0.5 text-[11px] font-bold text-[#CBF71F]">
                        {item.status === "published" ? "Đang mở" : item.status}
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-extrabold leading-snug text-[#161514]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#55585C]">
                      Trắc nghiệm {item.scoring.multiple_choice}đ · Đúng/Sai{" "}
                      {item.scoring.true_false}đ · Tự luận {item.scoring.written}
                      đ
                    </p>
                    <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#161514]">
                      <Clock className="h-3.5 w-3.5" />
                      Gồm Trắc nghiệm + Vấn đáp AI + Tự luận
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void execute(() => open(item.id))}
                    className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#161514] px-4 text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-50"
                  >
                    {lecturer ? "Quản lý kíp thi" : "Mở đề & Bắt đầu làm bài"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {lecturer && list.banks.length > 0 && (
          <div className={card}>
            <h3 className="text-base font-extrabold text-[#161514]">
              Đề nguồn ngân hàng
            </h3>
            <div className="flex flex-wrap gap-2.5">
              {list.banks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="rounded-full border border-[#161514] bg-white px-4 py-2 text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
                  disabled={busy}
                  onClick={() =>
                    void execute(async () =>
                      setBank(
                        (
                          await examRequest<{ bankItems: Question[] }>(
                            `/api/exams?bank=${item.id}`
                          )
                        ).bankItems
                      )
                    )
                  }
                >
                  {item.title}
                </button>
              ))}
            </div>
            {bank && (
              <details
                open
                className="rounded-[16px] bg-[#F8F9F4] p-4 text-sm"
              >
                <summary className="cursor-pointer font-bold text-[#161514]">
                  {bank.length} mục từ đề nguồn
                </summary>
                <ol className="mt-3 list-decimal space-y-2 pl-6">
                  {bank.map((q) => (
                    <li key={q.id}>
                      <LatexText text={q.problem_text} />
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )}
      </section>

      {/* Active Selected Exam Workspace */}
      {exam && detail && (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-extrabold text-[#161514]">
                {exam.title}
              </h2>
              <p className="mt-1 text-xs font-medium text-[#55585C]">
                {exam.code} · Trắc nghiệm {exam.scoring.multiple_choice} ·
                Đúng/Sai {exam.scoring.true_false} · Tự luận{" "}
                {exam.scoring.written}
              </p>
            </div>
            {attempt && (
              <span className="rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-bold text-[#161514]">
                {statusLabel[attempt.status] ?? attempt.status}
              </span>
            )}
          </div>

          {!detail.canWrite && (
            <p
              role="status"
              className="rounded-[16px] bg-[#FFF6E0] px-4 py-3 text-xs font-semibold text-[#161514]"
            >
              Máy chủ chưa cấu hình thao tác nộp bài hoặc cập nhật điểm.
            </p>
          )}

          {lecturer ? (
            <div className="space-y-5">
              {exam.status === "published" && (
                <form
                  onSubmit={create}
                  className="space-y-3 rounded-[20px] bg-[#F8F9F4] p-5"
                >
                  <h3 className="text-sm font-extrabold text-[#161514]">
                    Tạo kíp từ đề này
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-[#161514]">
                      Mã kíp
                      <input name="code" className={`mt-1.5 ${field}`} required />
                    </label>
                    <label className="block text-xs font-bold text-[#161514]">
                      Tên kíp
                      <input
                        name="title"
                        className={`mt-1.5 ${field}`}
                        required
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {Object.entries(exam.scoring).map(([kind, points]) => (
                      <label
                        key={kind}
                        className="block text-xs font-bold text-[#161514]"
                      >
                        {
                          (
                            {
                              multiple_choice: "Trắc nghiệm",
                              true_false: "Đúng/Sai",
                              written: "Tự luận",
                            } as Record<string, string>
                          )[kind]
                        }
                        <input
                          type="number"
                          name={kind}
                          min="0.01"
                          max="10"
                          step="0.01"
                          defaultValue={points}
                          className={`mt-1.5 ${field}`}
                          required
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    className={primaryBtn}
                    disabled={busy || !detail.canWrite}
                  >
                    Tạo kíp nháp
                  </button>
                </form>
              )}

              {exam.status === "draft" && (
                <button
                  className={primaryBtn}
                  disabled={busy || !detail.canWrite}
                  onClick={() => change("publish", { scoring: exam.scoring })}
                >
                  Phát hành kíp thi
                </button>
              )}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  change("enroll", {
                    studentId: new FormData(event.currentTarget).get("student"),
                  });
                }}
                className="flex flex-wrap items-end gap-3 rounded-[20px] bg-[#F8F9F4] p-5"
              >
                <label className="min-w-[240px] flex-1 text-xs font-bold text-[#161514]">
                  UUID sinh viên
                  <input name="student" className={`mt-1.5 ${field}`} required />
                </label>
                <button
                  className={primaryBtn}
                  disabled={busy || !detail.canWrite}
                >
                  Thêm vào kíp
                </button>
              </form>

              {detail.attempts.map((item) => (
                <section
                  key={item.id}
                  className="space-y-3 rounded-[20px] border border-[#E9EAE5] bg-[#F8F9F4] p-5"
                >
                  <p className="text-sm font-bold text-[#161514]">
                    Lượt {item.id} · {statusLabel[item.status] ?? item.status}
                  </p>
                  <Result attempt={item} />
                  {item.status === "written_submitted" &&
                    item.written_assessment && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = new FormData(event.currentTarget);
                          change("finalize", {
                            attemptId: item.id,
                            score: Number(form.get("score")),
                            feedback: form.get("feedback"),
                          });
                        }}
                        className="space-y-3 pt-2"
                      >
                        <label className="block text-xs font-bold text-[#161514]">
                          Điểm cuối
                          <input
                            name="score"
                            type="number"
                            min="0"
                            max="10"
                            step="0.01"
                            className={`mt-1.5 ${field}`}
                            required
                          />
                        </label>
                        <label className="block text-xs font-bold text-[#161514]">
                          Nhận xét
                          <textarea
                            name="feedback"
                            className={`mt-1.5 ${field}`}
                          />
                        </label>
                        <button
                          className={primaryBtn}
                          disabled={busy || !detail.canWrite}
                        >
                          Xác nhận &amp; Chốt điểm
                        </button>
                      </form>
                    )}
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {!attempt && (
                <button
                  className={primaryBtn}
                  disabled={busy || !detail.canWrite}
                  onClick={() =>
                    change("start", { attemptId: crypto.randomUUID() })
                  }
                >
                  Bắt đầu làm bài
                </button>
              )}
              {active &&
                questions.map((q) => (
                  <fieldset
                    key={q.id}
                    className="space-y-3 rounded-[20px] border border-[#E9EAE5] bg-[#F8F9F4] p-5"
                  >
                    <legend className="rounded-full bg-[#161514] px-3 py-0.5 text-xs font-bold text-[#CBF71F]">
                      Câu {q.position}
                    </legend>
                    <div className="text-sm leading-relaxed text-[#161514]">
                      <LatexText
                        text={
                          stage === "objective_submitted"
                            ? (detail.prompts[q.id] ?? q.problem_text)
                            : q.problem_text
                        }
                      />
                    </div>
                    {stage === "draft" ? (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {q.options?.map((o) => {
                          const picked = answers[q.id] === o.label;
                          return (
                            <label
                              key={o.label}
                              className={`flex cursor-pointer items-center gap-3 rounded-[16px] border px-4 py-3 text-sm font-semibold transition ${
                                picked
                                  ? "border-[#161514] bg-[#161514] text-white"
                                  : "border-[#E9EAE5] bg-white text-[#161514] hover:border-[#161514]"
                              }`}
                            >
                              <input
                                type="radio"
                                name={q.id}
                                className="sr-only"
                                checked={picked}
                                onChange={() =>
                                  setAnswers((a) => ({ ...a, [q.id]: o.label }))
                                }
                              />
                              <span
                                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                                  picked
                                    ? "bg-[#CBF71F] text-[#161514]"
                                    : "bg-[#F8F9F4] text-[#161514]"
                                }`}
                              >
                                {o.label}
                              </span>
                              <LatexText text={o.text} />
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <textarea
                        className={field}
                        rows={3}
                        aria-label={`Trả lời câu ${q.position}`}
                        value={answers[q.id] ?? ""}
                        onChange={(event) =>
                          setAnswers((a) => ({
                            ...a,
                            [q.id]: event.target.value,
                          }))
                        }
                      />
                    )}
                  </fieldset>
                ))}
              {active && (
                <button
                  className={primaryBtn}
                  disabled={
                    busy ||
                    !detail.canWrite ||
                    (stage === "viva_completed" &&
                      questions.some((q) => !answers[q.id]?.trim()))
                  }
                  onClick={() =>
                    change(
                      stage === "draft"
                        ? "objective"
                        : stage === "objective_submitted"
                          ? "viva"
                          : "written",
                      {
                        answers: Object.fromEntries(
                          questions.map((q) => [q.id, answers[q.id] ?? null])
                        ),
                      }
                    )
                  }
                >
                  {stage === "draft"
                    ? "Khóa câu trả lời và sang Vấn đáp AI"
                    : stage === "objective_submitted"
                      ? "Nộp phần Vấn đáp AI"
                      : "Nộp bài Tự luận"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
              {attempt && !active && <Result attempt={attempt} />}
              {attempt?.status === "written_submitted" &&
                !attempt.written_assessment && (
                  <button
                    className={primaryBtn}
                    onClick={() => change("written")}
                    disabled={busy || !detail.canWrite}
                  >
                    Thử lại đánh giá tự luận
                  </button>
                )}
            </div>
          )}
        </section>
      )}

      {/* Bottom Reassurance Banner (Figma 50:507) */}
      {!lecturer && (
        <section className="flex flex-col items-start justify-between gap-4 rounded-[24px] bg-[#EEFBE8] p-6 sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#CBF71F] text-[#161514]">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-extrabold text-[#161514]">
                Đừng ngại! Chưa biết chọn đề nào?
              </h3>
              <p className="mt-0.5 text-sm text-[#55585C]">
                Đề chẩn đoán tổng hợp là điểm khởi đầu được khuyên dùng để xác
                định nhanh các chuyên đề còn yếu.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2" aria-hidden="true">
            <MascotDropPink size={68} />
            <MascotCubeCyan size={68} />
          </div>
        </section>
      )}
    </div>
  );
}

function Result({ attempt }: { attempt: Attempt }) {
  const verdicts = Object.values(attempt.viva_result ?? {});
  const scored = verdicts.flatMap((item) =>
    item.rubric_score == null ? [] : [item.rubric_score]
  );
  const percent = scored.length
    ? Math.round(
        (scored.reduce((sum, n) => sum + n, 0) * 100) / scored.length
      )
    : null;
  return (
    <div className="space-y-2 rounded-[16px] bg-white p-4 text-sm text-[#161514]">
      {attempt.objective_result && (
        <p className="font-bold">
          Khách quan: {attempt.objective_result.points_earned}/
          {attempt.objective_result.points_possible}
        </p>
      )}
      <p>
        Mức hiểu:{" "}
        <strong>
          {percent == null
            ? "Chưa đủ dữ liệu"
            : `${percent}% · ${scored.length}/${verdicts.length} câu đã đánh giá`}
        </strong>
      </p>
      {verdicts.map((item, index) => (
        <p key={index} className="text-xs text-[#55585C]">
          {item.student_response && `${item.student_response} · `}
          {item.feedback}
        </p>
      ))}
      {Object.entries(attempt.written_answers ?? {}).map(([id, answer]) => (
        <div key={id} className="rounded-xl bg-[#F8F9F4] p-3 text-xs">
          <p className="font-semibold text-[#161514]">{answer}</p>
          <p className="mt-1 text-[#55585C]">
            {attempt.written_assessment?.[id]?.feedback ?? "Chờ đánh giá"}
          </p>
          {attempt.written_assessment?.[id]?.score != null && (
            <p className="mt-1 font-bold text-[#4D6300]">
              Điểm AI đề xuất: {attempt.written_assessment[id].score}
            </p>
          )}
        </div>
      ))}
      {attempt.final_score != null && (
        <p className="rounded-xl bg-[#F2FFC4] px-3 py-2 font-extrabold text-[#161514]">
          Điểm giảng viên: {attempt.final_score}/10{" "}
          {attempt.final_feedback && `· ${attempt.final_feedback}`}
        </p>
      )}
    </div>
  );
}
