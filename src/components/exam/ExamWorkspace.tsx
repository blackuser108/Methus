"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpenCheck,
  BookOpenText,
  CheckCircle2,
  Clock,
  Home,
  Loader2,
  Save,
  X,
} from "lucide-react";
import { authenticatedFetch } from "@/lib/services/ai-fetch";
import { examImportTemplate, MAX_EXAM_IMPORT_BYTES, readExamImport } from "@/lib/services/exam-import";
import type { VivaTurn, VivaView } from "@/lib/services/exam-viva";
import { LatexText } from "@/components/ui/LatexText";
import { MethusLogo } from "@/components/ui/MethusLogo";
import {
  ExamModeSelectView,
  type PracticeMode,
} from "@/components/exam/ExamModeSelectView";
import {
  MascotBeanYellow,
  MascotClawBlack,
  MascotCubeCyan,
  MascotDomeLime,
  MascotDropPink,
  MascotHandCyan,
  PuzzleCornerPink,
  PuzzleCream,
  PuzzleLockBlue,
  PuzzleMixLime,
} from "@/components/ui/MethusMascots";
type Scoring = { multiple_choice: number; true_false: number; written: number };
type Collection = "shared" | "private";
type ExamClass = { id: string; name: string };
type Exam = {
  id: string;
  title: string;
  code: string;
  subject: string;
  status: string;
  scoring: Scoring;
  focus_item_ids?: string[];
  visibility?: "assigned" | "shared" | "class";
  class_id?: string | null;
};
type Bank = { id: string; title: string; code: string };
type ExamList = { exams: Exam[]; banks: Bank[]; classes?: ExamClass[]; supportsExamScope?: boolean; canWrite?: boolean };
type Choice = { label: string; text: string };
type TrueFalse = "true" | "false";
type GroupAnswer = Record<string, TrueFalse | null | undefined>;
type ExamAnswer = string | GroupAnswer;
type Question = {
  id: string;
  position: number;
  problem_text: string;
  submission_type: string;
  options: Choice[] | { statements: Choice[] } | null;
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
  objective_result: { points_earned: number; points_possible: number; items?: Record<string, { selected: ExamAnswer | null }> } | null;
  viva_result: Record<string, Viva> | null;
  written_answers: Record<string, string> | null;
  written_assessment: Record<string, Written> | null;
};
type Detail = {
  exam: Exam;
  items: Question[];
  attempts: Attempt[];
  vivaProgress: VivaView | null;
  canWrite: boolean;
  canManage?: boolean;
  supportsFocusConfig?: boolean;
};

const defaultScoring: Scoring = { multiple_choice: 4, true_false: 2, written: 4 };
const scoringLabels: Record<keyof Scoring, string> = {
  multiple_choice: "Trắc nghiệm",
  true_false: "Đúng/Sai",
  written: "Tự luận",
};
const SUBJECTS = [
  { id: "calculus_1", title: "Giải tích 1", description: "Giới hạn, đạo hàm và tích phân" },
  { id: "linear_algebra", title: "Đại số tuyến tính", description: "Ma trận, định thức và không gian vectơ" },
];

const card =
  "methus-panel space-y-4 p-4 sm:p-6";
const field =
  "w-full rounded-lg border border-[var(--methus-border)] bg-white px-3 py-2.5 text-base text-[#161514] focus:border-[var(--methus-olive)] sm:text-sm";
const primaryBtn =
  "methus-button methus-button-primary";
const trueFalseChoices = [
  { value: "true", label: "Đúng" },
  { value: "false", label: "Sai" },
] as const;
const statusLabel: Record<string, string> = {
  draft: "Phần khách quan",
  objective_submitted: "Vấn đáp AI",
  viva_completed: "Tự luận",
  written_submitted: "Chờ giảng viên chốt điểm",
  scored: "Đã chốt điểm",
};

function groupStatements(question: Question) {
  const { options, submission_type } = question;
  return submission_type === "true_false" && options && !Array.isArray(options)
    ? options.statements
    : null;
}

function groupAnswer(value?: ExamAnswer | null) {
  return value && typeof value !== "string" ? value : undefined;
}

function scalarAnswer(value?: ExamAnswer | null) {
  return typeof value === "string" ? value : "";
}

function answerPayload(question: Question, answer?: ExamAnswer) {
  const statements = groupStatements(question);
  if (!statements) return answer ?? null;
  const selected = groupAnswer(answer);
  return Object.fromEntries(statements.map(({ label }) => [label, selected?.[label] ?? null]));
}

function formScoring(form: FormData): Scoring | null {
  const scoring = {
    multiple_choice: Number(form.get("multiple_choice")),
    true_false: Number(form.get("true_false")),
    written: Number(form.get("written")),
  };
  const totalCents = Object.values(scoring).reduce((sum, value) => sum + Math.round(value * 100), 0);
  return scoring.multiple_choice >= 0.01 && scoring.true_false >= 0.01 && scoring.written >= 0.03 && totalCents === 1000
    ? scoring : null;
}

function downloadImportTemplate() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(examImportTemplate(), null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "methus-mau-de.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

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

type SavedExamProgress = {
  examId: string;
  practiceMode: PracticeMode;
  answers: Record<string, ExamAnswer>;
  chillQuestionIdx: number;
  chillSingleView: boolean;
  remainingSeconds: number;
  updatedAt: number;
};

function examProgressStorageKey(examId: string): string {
  return `methus_exam_progress_${examId}`;
}

function readSavedExamProgress(examId: string): SavedExamProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(examProgressStorageKey(examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedExamProgress>;
    if (
      parsed.examId !== examId ||
      (parsed.practiceMode !== "chill" && parsed.practiceMode !== "strict")
    ) {
      return null;
    }
    return {
      examId,
      practiceMode: parsed.practiceMode,
      answers:
        parsed.answers && typeof parsed.answers === "object"
          ? (parsed.answers as Record<string, ExamAnswer>)
          : {},
      chillQuestionIdx:
        typeof parsed.chillQuestionIdx === "number" ? parsed.chillQuestionIdx : 0,
      chillSingleView:
        typeof parsed.chillSingleView === "boolean"
          ? parsed.chillSingleView
          : parsed.practiceMode === "chill",
      remainingSeconds:
        typeof parsed.remainingSeconds === "number" && parsed.remainingSeconds > 0
          ? parsed.remainingSeconds
          : 60 * 60,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeSavedExamProgress(progress: SavedExamProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      examProgressStorageKey(progress.examId),
      JSON.stringify(progress)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function clearSavedExamProgress(examId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(examProgressStorageKey(examId));
  } catch {
    // Ignore
  }
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function ExamWorkspace({
  lecturer,
  focusedExamId,
}: {
  lecturer: boolean;
  focusedExamId?: string;
}) {
  const router = useRouter();
  const [list, setList] = useState<ExamList>({
    exams: [],
    banks: [],
  });
  const [detail, setDetail] = useState<Detail>();
  const [bank, setBank] = useState<Question[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState<string | null>(null);
  const [examFilter, setExamFilter] = useState("");
  const [listFailed, setListFailed] = useState(false);
  const [scoringError, setScoringError] = useState("");
  const [importError, setImportError] = useState("");
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [practiceMode, setPracticeMode] = useState<PracticeMode | null>(null);
  const [chillQuestionIdx, setChillQuestionIdx] = useState(0);
  const [chillSingleView, setChillSingleView] = useState(true);
  const [remainingSeconds, setRemainingSeconds] = useState(60 * 60);
  const [savedProgress, setSavedProgress] = useState<SavedExamProgress | null>(null);
  const [completionConfirmed, setCompletionConfirmed] = useState(false);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const classes = list.classes ?? [];

  const execute = useCallback(async (work: () => Promise<void>) => {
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
  }, []);

  const loadList = useCallback(() => {
    setListFailed(false);
    void execute(async () => {
      try {
        const next = await examRequest<ExamList>("/api/exams");
        setList(next);
      } catch (cause) {
        setListFailed(true);
        throw cause;
      }
    });
  }, [execute]);

  const open = useCallback(async (id: string) => {
    setDetail(await examRequest(`/api/exams?exam=${id}`));
    setAnswers({});
    setScoringError("");
  }, []);

  useEffect(() => {
    if (focusedExamId) {
      void execute(() => open(focusedExamId));
      return;
    }
    loadList();
  }, [execute, focusedExamId, loadList, open]);

  useEffect(() => {
    if (detail?.exam.id) detailHeadingRef.current?.focus();
  }, [detail?.exam.id]);

  const exam = detail?.exam;
  const attempt = detail?.attempts[0];
  const canManage = lecturer && detail?.canManage === true;

  function change(action: string, args: object = {}) {
    if (!exam) return;
    void execute(async () => {
      await examRequest("/api/exams", {
        action,
        examId: exam.id,
        attemptId: attempt?.id,
        ...args,
      });
      if (action === "publish") setList(await examRequest<ExamList>("/api/exams"));
      await open(exam.id);
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exam) return;
    const form = new FormData(event.currentTarget);
    const scoring = formScoring(form);
    if (!scoring) {
      setScoringError("Kiểm tra điểm từng phần và tổng bằng 10.");
      return;
    }
    setScoringError("");
    const examId = crypto.randomUUID();
    void execute(async () => {
      await examRequest("/api/exams", {
        action: "create",
        examId,
        sourceId: exam.id,
        title: form.get("title"),
        code: form.get("code"),
        classId: form.get("classId") ?? undefined,
        scoring,
      });
      setList(await examRequest<ExamList>("/api/exams"));
      setSelectedCollection("private");
      await open(examId);
    });
  }

  function importExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("examFile");
    const scoring = formScoring(form);
    if (!scoring) {
      setImportError("Kiểm tra điểm từng phần và tổng bằng 10.");
      return;
    }
    if (!(file instanceof File) || !file.size || file.size > MAX_EXAM_IMPORT_BYTES) {
      setImportError("Chọn một tệp JSON có dung lượng tối đa 150 KiB.");
      return;
    }
    setImportError("");
    const examId = crypto.randomUUID();
    void execute(async () => {
      let contents: unknown;
      try {
        contents = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      } catch {
        setImportError("Không đọc được tệp. Hãy kiểm tra cú pháp JSON.");
        return;
      }
      const items = readExamImport(contents);
      if (!items) {
        setImportError("Tệp phải có đúng 13 câu theo mẫu và có đủ dữ liệu đề, đáp án, tiêu chí chấm.");
        return;
      }
      await examRequest("/api/exams", {
        action: "import", examId, items, scoring,
        classId: form.get("classId"),
        code: form.get("code"),
        title: form.get("title"),
        subject: form.get("subject"),
      });
      setList(await examRequest<ExamList>("/api/exams"));
      setSelectedCollection("private");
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
  const collection = selectedCollection ?? (list.exams.some((item) => item.visibility === "shared") ? "shared" : "private");
  const collectionExams = list.exams.filter((item) => (item.visibility === "shared") === (collection === "shared"));
  const activeSubject = subjectFilter ?? SUBJECTS.find(({ id }) => collectionExams.some((item) => item.subject === id))?.id ?? "";
  const subjectExams = !lecturer && activeSubject
    ? collectionExams.filter((item) => item.subject === activeSubject)
    : collectionExams;
  const shownExams = !lecturer && examFilter
    ? subjectExams.filter((item) => item.id === examFilter)
    : subjectExams;
  const answeredCount = questions.filter((item) => {
    const value = answers[item.id];
    const statements = groupStatements(item);
    const selected = groupAnswer(value);
    return statements
      ? statements.every(({ label }) => selected?.[label] != null)
      : Boolean(scalarAnswer(value).trim());
  }).length;
  const hasGroups = questions.some(groupStatements);
  const progressStep = stage === "draft" ? 0 : stage === "objective_submitted" ? 1 : stage === "viva_completed" ? 2 : 3;
  const viva = detail?.vivaProgress;
  const vivaQuestion = viva?.current && questions.find((question) => question.id === viva.current?.itemId);

  // Load saved local progress when entering /sv/kip-thi/[examId]
  useEffect(() => {
    if (!focusedExamId || lecturer) return;
    setSavedProgress(readSavedExamProgress(focusedExamId));
  }, [focusedExamId, lecturer]);

  // Auto-save progress to localStorage while working on the exam
  useEffect(() => {
    if (!focusedExamId || lecturer || !practiceMode || !active) return;
    const nextProgress: SavedExamProgress = {
      examId: focusedExamId,
      practiceMode,
      answers,
      chillQuestionIdx,
      chillSingleView,
      remainingSeconds,
      updatedAt: Date.now(),
    };
    writeSavedExamProgress(nextProgress);
    setSavedProgress(nextProgress);
  }, [
    active,
    answers,
    chillQuestionIdx,
    chillSingleView,
    focusedExamId,
    lecturer,
    practiceMode,
    remainingSeconds,
  ]);

  // Clear saved draft once exam attempt is finished
  useEffect(() => {
    if (!focusedExamId || lecturer) return;
    if (attempt && !active) {
      clearSavedExamProgress(focusedExamId);
      setSavedProgress(null);
    }
  }, [active, attempt, focusedExamId, lecturer]);

  // Countdown timer for "Học thi nghiêm túc" (strict) mode
  useEffect(() => {
    if (!focusedExamId || practiceMode !== "strict" || stage !== "draft") return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusedExamId, practiceMode, stage]);

  const handleRestartFromScratch = () => {
    if (!focusedExamId) return;
    clearSavedExamProgress(focusedExamId);
    setSavedProgress(null);
    setAnswers({});
    setChillQuestionIdx(0);
    setRemainingSeconds(60 * 60);
    setCompletionConfirmed(false);
  };

  const handleResumeProgress = () => {
    if (savedProgress) {
      setAnswers(savedProgress.answers);
      setChillQuestionIdx(savedProgress.chillQuestionIdx);
      setChillSingleView(savedProgress.chillSingleView);
      setRemainingSeconds(savedProgress.remainingSeconds);
      setPracticeMode(savedProgress.practiceMode);
    } else {
      setPracticeMode("chill");
    }
  };

  const handleSelectMode = (mode: PracticeMode) => {
    if (focusedExamId) {
      clearSavedExamProgress(focusedExamId);
      setSavedProgress(null);
    }
    setAnswers({});
    setPracticeMode(mode);
    setChillQuestionIdx(0);
    setChillSingleView(mode === "chill");
    setRemainingSeconds(60 * 60);
    setCompletionConfirmed(false);
    if (!attempt && detail?.canWrite) {
      change("start", { attemptId: crypto.randomUUID() });
    }
  };

  // Dedicated full-screen student exam route (/sv/kip-thi/[examId])
  if (focusedExamId && !lecturer) {
    if (!detail || !exam) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#F8F9F4] px-4 text-[#161514]">
          {error ? (
            <div className="max-w-md rounded-[24px] border border-[#FCA5A5] bg-white p-6 text-center">
              <p className="text-sm font-bold text-[#991B1B]">{error}</p>
              <Link
                href="/sv/kip-thi"
                className="mt-4 inline-flex h-10 items-center rounded-full bg-[#161514] px-5 text-xs font-bold text-white"
              >
                Quay lại Kho đề
              </Link>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2.5 rounded-full border border-[#E9EAE5] bg-white px-5 py-3 text-sm font-bold text-[#55585C]">
              <Loader2 className="h-4 w-4 animate-spin text-[#161514]" />
              Đang tải đề thi...
            </div>
          )}
        </div>
      );
    }

    const scoringSummary = `Trắc nghiệm ${exam.scoring.multiple_choice}đ · Đúng/Sai ${exam.scoring.true_false}đ · Tự luận ${exam.scoring.written}đ`;
    const hasUnfinishedAttempt = Boolean(attempt && active);
    const savedAnsweredCount = savedProgress
      ? Object.values(savedProgress.answers).filter((v) =>
          typeof v === "string"
            ? v.trim().length > 0
            : v && Object.values(v).some((x) => x != null)
        ).length
      : 0;
    const hasResumableProgress = hasUnfinishedAttempt || Boolean(savedProgress);

    // Show DOL THPT-style mode selection screen first
    if (!practiceMode) {
      return (
        <ExamModeSelectView
          examTitle={exam.title}
          examCode={exam.code}
          questionCount={detail.items.length}
          scoringSummary={scoringSummary}
          hasSavedProgress={hasResumableProgress}
          savedAnsweredCount={savedAnsweredCount}
          savedModeLabel={
            savedProgress
              ? savedProgress.practiceMode === "strict"
                ? "Học thi nghiêm túc"
                : "Vừa học vừa chill"
              : undefined
          }
          activeStageLabel={attempt ? statusLabel[attempt.status] ?? attempt.status : undefined}
          busy={busy}
          onSelectMode={handleSelectMode}
          onResumeProgress={handleResumeProgress}
          onRestartFromScratch={handleRestartFromScratch}
        />
      );
    }

    const isChillStepMode =
      practiceMode === "chill" && stage === "draft" && chillSingleView && questions.length > 0;
    const safeChillIdx = Math.min(chillQuestionIdx, Math.max(0, questions.length - 1));
    const visibleQuestions = isChillStepMode ? [questions[safeChillIdx]] : questions;

    return (
      <div className="min-h-screen bg-[#F8F9F4] text-[#161514]">
        {/* Focused Exam Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex min-h-[68px] max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/sv/kip-thi"
                title="Thoát về Kho đề"
                aria-label="Thoát về Kho đề"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E9EAE5] bg-white text-[#161514] transition hover:border-[#161514] hover:bg-[#F8F9F4]"
              >
                <X className="h-5 w-5" />
              </Link>
              <div className="hidden shrink-0 sm:block">
                <MethusLogo href="/sv/kip-thi" size="sm" />
              </div>
              <span className="hidden h-6 w-px bg-[#E9EAE5] sm:block" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-[#161514] sm:text-base">
                  {exam.title}
                </p>
                <p className="truncate text-xs text-[#55585C]">
                  {exam.code} · {scoringSummary}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {active && (
                <span className="hidden items-center gap-1 rounded-full bg-[#EEFBE8] px-3 py-1 text-[11px] font-bold text-[#161514] sm:inline-flex">
                  <Save className="h-3 w-3 text-[#16A34A]" />
                  Tự động lưu
                </span>
              )}
              <span
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  practiceMode === "chill"
                    ? "bg-[#F2FFC4] text-[#161514]"
                    : "bg-[#161514] text-[#CBF71F]"
                }`}
              >
                {practiceMode === "chill" ? "Vừa học vừa chill" : "Học thi nghiêm túc"}
              </span>

              {practiceMode === "strict" && stage === "draft" && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9EAE5] bg-[#FFF6E0] px-3.5 py-1.5 font-mono text-xs font-extrabold text-[#161514]">
                  <Clock className="h-3.5 w-3.5" />
                  {formatCountdown(remainingSeconds)}
                </span>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:py-8">
          <div className="space-y-6">
            {error && (
              <p
                role="alert"
                className="rounded-[16px] border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
              >
                {error}
              </p>
            )}

            {attempt && (
              <ol aria-label="Các bước của kíp thi" className="flex flex-wrap gap-2">
                {["Trắc nghiệm & Đúng/Sai", "Vấn đáp AI", "Tự luận", "Kết quả"].map((label, index) => (
                  <li
                    key={label}
                    aria-current={index === progressStep ? "step" : undefined}
                    className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                      index === progressStep
                        ? "bg-[#CBF71F] text-[#161514]"
                        : index < progressStep
                          ? "bg-[#161514] text-white"
                          : "border border-[#E9EAE5] bg-white text-[#55585C]"
                    }`}
                  >
                    {index + 1}. {label}
                  </li>
                ))}
              </ol>
            )}

            {!detail.canWrite && (
              <p
                role="status"
                className="rounded-[16px] bg-[#FFF6E0] px-4 py-3 text-xs font-semibold text-[#161514]"
              >
                Máy chủ chưa cấu hình thao tác nộp bài hoặc cập nhật điểm.
              </p>
            )}

            {!attempt && (
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                <ExamPreview items={detail.items} />
                <button
                  type="button"
                  className={`mt-5 ${primaryBtn}`}
                  disabled={busy || !detail.canWrite}
                  onClick={() => change("start", { attemptId: crypto.randomUUID() })}
                >
                  Bắt đầu làm bài
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}

            {active && (
              <div
                className={`flex items-center justify-between gap-3 rounded-[24px] p-5 sm:p-7 ${
                  stage === "draft"
                    ? "bg-[#FFD43B]"
                    : stage === "viva_completed"
                      ? "bg-[#35C8F4]"
                      : "bg-[#F2FFC4]"
                }`}
              >
                <div>
                  <h1 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
                    {stage === "draft"
                      ? "Làm từng câu nhé!"
                      : stage === "viva_completed"
                        ? "Chặng cuối rồi!"
                        : "Giải thích theo cách của bạn"}
                  </h1>
                  <p className="mt-1 text-sm text-[#161514]/85">
                    {stage === "draft"
                      ? "Trắc nghiệm và đúng/sai"
                      : stage === "viva_completed"
                        ? "Tự luận của kíp thi"
                        : "Vấn đáp AI đa tầng"}
                    {stage === "draft" && hasGroups && " · Mỗi nhóm đúng/sai chỉ có điểm khi đúng cả 5 ý."}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
                  {stage === "draft" ? (
                    <>
                      <MascotClawBlack className="h-12 w-12 sm:h-18 sm:w-18" />
                      <PuzzleLockBlue className="h-12 w-12 sm:h-18 sm:w-18" />
                    </>
                  ) : stage === "viva_completed" ? (
                    <>
                      <MascotDomeLime className="h-12 w-12 sm:h-18 sm:w-18" />
                      <PuzzleCream className="h-12 w-12 sm:h-18 sm:w-18" />
                    </>
                  ) : (
                    <MascotHandCyan className="h-14 w-14 sm:h-20 sm:w-20" />
                  )}
                </div>
              </div>
            )}

            {stage === "objective_submitted" && viva?.current && vivaQuestion && (
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-7">
                <VivaQuestion
                  key={viva.revision}
                  progress={viva}
                  question={vivaQuestion}
                  selected={attempt?.objective_result?.items?.[vivaQuestion.id]?.selected}
                  disabled={busy || !detail.canWrite}
                  reload={() => void execute(() => open(exam.id))}
                  submit={(answer, skip) =>
                    change("viva_turn", {
                      revision: viva.revision,
                      itemId: vivaQuestion.id,
                      tier: viva.current?.tier,
                      answer,
                      skip,
                    })
                  }
                />
              </div>
            )}

            {stage === "objective_submitted" && !viva?.current && (
              <p role="status" className="rounded-[20px] border border-[#E9EAE5] bg-white p-5 text-sm">
                Chưa tải được lượt vấn đáp. Tải lại trang để tiếp tục.
              </p>
            )}

            {active && stage !== "objective_submitted" && (
              <div className="grid gap-6 lg:grid-cols-[1fr_290px] lg:items-start">
                <div className="space-y-4">
                  {practiceMode === "chill" && stage === "draft" && questions.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-[#E9EAE5] bg-white px-4 py-3">
                      <span className="text-xs font-bold text-[#55585C]">
                        Chế độ hiển thị (Vừa học vừa chill):
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setChillSingleView(true)}
                          className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                            chillSingleView
                              ? "bg-[#CBF71F] text-[#161514]"
                              : "bg-[#F8F9F4] text-[#55585C]"
                          }`}
                        >
                          Làm từng câu 1
                        </button>
                        <button
                          type="button"
                          onClick={() => setChillSingleView(false)}
                          className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                            !chillSingleView
                              ? "bg-[#CBF71F] text-[#161514]"
                              : "bg-[#F8F9F4] text-[#55585C]"
                          }`}
                        >
                          Xem toàn bộ đề
                        </button>
                      </div>
                    </div>
                  )}

                  {visibleQuestions.map((q) => (
                    <fieldset
                      key={q.id}
                      id={`q-${q.id}`}
                      className="min-w-0 space-y-4 rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-6"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-[#161514] px-3.5 py-1 text-xs font-bold text-[#CBF71F]">
                          Câu {q.position}
                        </span>
                        <span className="text-xs font-semibold text-[#55585C]">
                          {q.submission_type === "true_false"
                            ? "Đúng / Sai"
                            : q.submission_type === "written"
                              ? "Tự luận"
                              : "Trắc nghiệm"}
                        </span>
                      </div>
                      <div className="text-sm leading-relaxed text-[#161514] sm:text-base">
                        <LatexText text={q.problem_text} />
                      </div>
                      {stage === "draft" && q.submission_type === "true_false" && q.options && !Array.isArray(q.options) ? (
                        <TrueFalseGroup
                          questionId={q.id}
                          statements={q.options.statements}
                          selected={groupAnswer(answers[q.id])}
                          disabled={busy}
                          onPick={(label, value) =>
                            setAnswers((current) => ({
                              ...current,
                              [q.id]: { ...groupAnswer(current[q.id]), [label]: value },
                            }))
                          }
                        />
                      ) : stage === "draft" ? (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {Array.isArray(q.options) &&
                            q.options.map((o) => {
                              const picked = answers[q.id] === o.label;
                              return (
                                <label
                                  key={o.label}
                                  className={`methus-choice flex gap-3 ${
                                    picked
                                      ? "border-[#161514] bg-[#161514] text-white"
                                      : "hover:border-[var(--methus-olive)]"
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={q.id}
                                    className="shrink-0 accent-[var(--methus-olive)]"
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
                          rows={4}
                          aria-label={`Trả lời câu ${q.position}`}
                          placeholder="Nhập lời giải chi tiết của bạn..."
                          value={scalarAnswer(answers[q.id])}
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

                  {isChillStepMode && (
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={safeChillIdx <= 0}
                        onClick={() => setChillQuestionIdx((i) => Math.max(0, i - 1))}
                        className="methus-button methus-button-outline disabled:opacity-40"
                      >
                        ← Câu trước
                      </button>
                      <span className="text-xs font-bold text-[#55585C]">
                        Câu {safeChillIdx + 1} / {questions.length}
                      </span>
                      <button
                        type="button"
                        disabled={safeChillIdx >= questions.length - 1}
                        onClick={() =>
                          setChillQuestionIdx((i) => Math.min(questions.length - 1, i + 1))
                        }
                        className="methus-button methus-button-outline disabled:opacity-40"
                      >
                        Câu tiếp →
                      </button>
                    </div>
                  )}
                </div>

                {/* Right Sticky Question Navigator (Figma 51:2079) */}
                <aside className="space-y-4 rounded-[24px] border border-[#E9EAE5] bg-white p-5 lg:sticky lg:top-[88px]">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-[#161514]">
                      Bảng câu hỏi
                    </h2>
                    <span className="rounded-full bg-[#F2FFC4] px-2.5 py-0.5 text-xs font-bold text-[#161514]">
                      {answeredCount}/{questions.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {questions.map((q, idx) => {
                      const val = answers[q.id];
                      const stmts = groupStatements(q);
                      const grp = groupAnswer(val);
                      const isDone = stmts
                        ? stmts.every(({ label }) => grp?.[label] != null)
                        : Boolean(scalarAnswer(val).trim());
                      const isCurrent = isChillStepMode && idx === safeChillIdx;

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            if (isChillStepMode) {
                              setChillQuestionIdx(idx);
                            } else {
                              document
                                .getElementById(`q-${q.id}`)
                                ?.scrollIntoView({ behavior: "smooth", block: "center" });
                            }
                          }}
                          className={`flex h-9 items-center justify-center rounded-xl text-xs font-extrabold transition ${
                            isCurrent
                              ? "ring-2 ring-[#161514] bg-[#CBF71F] text-[#161514]"
                              : isDone
                                ? "bg-[#161514] text-[#CBF71F]"
                                : "border border-[#E9EAE5] bg-[#F8F9F4] text-[#55585C] hover:border-[#161514]"
                          }`}
                        >
                          {q.position}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className={`w-full ${primaryBtn}`}
                    disabled={
                      busy ||
                      !detail.canWrite ||
                      (stage === "viva_completed" && answeredCount !== questions.length)
                    }
                    onClick={() =>
                      change(stage === "draft" ? "objective" : "written", {
                        answers: Object.fromEntries(
                          questions.map((q) => [q.id, answerPayload(q, answers[q.id])])
                        ),
                      })
                    }
                  >
                    {stage === "draft" ? "Nộp & sang Vấn đáp AI" : "Nộp bài Tự luận"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </aside>
              </div>
            )}

            {attempt && !active && (
              <div className="space-y-5">
                <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                  <Result attempt={attempt} />
                  {attempt.status === "written_submitted" && !attempt.written_assessment && (
                    <button
                      type="button"
                      className={`mt-4 ${primaryBtn}`}
                      onClick={() => change("written")}
                      disabled={busy || !detail.canWrite}
                    >
                      Thử lại đánh giá tự luận
                    </button>
                  )}
                </div>

                {/* Completion Confirmation Bar (Reviewer Feedback #3) */}
                <section className="flex flex-col items-start justify-between gap-4 rounded-[24px] border border-[#CBF71F] bg-[#F2FFC4] p-6 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#161514] text-[#CBF71F]">
                      <CheckCircle2 className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-extrabold text-[#161514]">
                        {completionConfirmed
                          ? "Đã xác nhận lưu tiến trình!"
                          : "Bạn đã hoàn thành toàn bộ đề thi"}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#55585C]">
                        Kết quả đã được đồng bộ lên hệ thống. Xác nhận lưu tiến trình để quay lại trang chủ hoặc chọn đề tiếp theo.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (focusedExamId) clearSavedExamProgress(focusedExamId);
                        setCompletionConfirmed(true);
                        router.push("/sv");
                      }}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-[#161514] px-5 text-xs font-bold text-white transition hover:bg-[#3A3834]"
                    >
                      <Home className="h-4 w-4" />
                      Lưu tiến trình &amp; Về trang chủ
                    </button>
                    <Link
                      href="/sv/kip-thi"
                      className="inline-flex h-11 items-center gap-2 rounded-full border border-[#161514] bg-white px-5 text-xs font-bold text-[#161514] transition hover:bg-[#CBF71F]"
                    >
                      <BookOpenCheck className="h-4 w-4" />
                      Quay lại Kho đề
                    </Link>
                  </div>
                </section>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
          {lecturer ? "Quản lý đề & Kíp thi" : "Hôm nay mình luyện gì?"}
        </h1>
        <p className="mt-2 text-sm text-[#55585C] sm:text-base">
          {lecturer
            ? "Quản lý ngân hàng đề, phát hành kíp thi và theo dõi lượt nộp bài của sinh viên."
            : "Chọn môn học, xem nội dung kíp rồi bắt đầu khi bạn sẵn sàng."}
        </p>
      </div>

      <div role="group" aria-label="Phạm vi kho đề" className="flex flex-wrap gap-2">
        {([["shared", "Kho đề chung"], ["private", "Đề riêng theo lớp"]] as const).map(([scope, label]) => (
          <button
            key={scope}
            type="button"
            aria-pressed={collection === scope}
            disabled={busy}
            className={`methus-button methus-button-outline ${collection === scope ? "bg-[#CBF71F] font-bold" : ""}`}
            onClick={() => {
              setSelectedCollection(scope);
              setSubjectFilter(null);
              setExamFilter("");
              setDetail(undefined);
              setAnswers({});
            }}
          >
            {label}
          </button>
        ))}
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
          className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm text-[var(--methus-muted)]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Đang đồng bộ dữ liệu đề thi...
        </div>
      )}

      {lecturer && collection === "private" && list.supportsExamScope && (
        <details className={card}>
          <summary className="cursor-pointer text-base font-extrabold">Tải đề riêng lên</summary>
          <form onSubmit={importExam} className="space-y-4 pt-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <ExamNameFields />
              <ClassPicker classes={classes} disabled={busy} />
              <label className="block text-xs font-bold">
                Môn học
                <select name="subject" className={`mt-1.5 ${field}`}>
                  {SUBJECTS.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                </select>
              </label>
            </div>
            <ScoringFields scoring={defaultScoring} />
            <div className="space-y-2">
              <label className="block text-sm font-semibold">
                Tệp đề JSON
                <input name="examFile" type="file" accept=".json,application/json" className={`mt-1.5 ${field}`} required />
              </label>
              <p className="text-xs text-[var(--methus-muted)]">Thay nội dung trong mẫu. Giữ thứ tự 5 câu trắc nghiệm, 5 câu đúng/sai và 3 câu tự luận.</p>
              <button type="button" className="methus-button methus-button-outline" onClick={downloadImportTemplate}>Tải mẫu JSON</button>
            </div>
            {importError && <p role="alert" className="text-sm font-semibold text-[#991B1B]">{importError}</p>}
            <button className={primaryBtn} disabled={busy || !list.canWrite || classes.length === 0}>Tải lên và tạo kíp nháp</button>
          </form>
        </details>
      )}

      {!lecturer && (
        <>
          <section className="space-y-3">
            <h2 className="text-base font-bold">Bước 1 · Chọn môn học</h2>
            <div role="group" aria-label="Lọc kho đề theo môn" className="grid gap-4 sm:grid-cols-2">
              {SUBJECTS.map((subject) => {
                const selected = activeSubject === subject.id;
                return (
                  <button
                    key={subject.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => { setSubjectFilter(subject.id); setExamFilter(""); }}
                    className={`methus-panel flex min-h-36 items-center justify-between gap-3 p-5 text-left sm:p-6 ${selected ? "methus-dark-hero border-[#161514] text-white" : "hover:border-[#161514]"}`}
                  >
                    <span className="min-w-0">
                      {selected && <span className="rounded-full bg-[#CBF71F] px-2.5 py-1 text-xs font-bold text-[#161514]">Đang chọn</span>}
                      <span className="mt-2 block text-xl font-extrabold">{subject.title}</span>
                      <span className={`mt-1 block text-sm ${selected ? "text-white/80" : "text-[var(--methus-muted)]"}`}>{subject.description}</span>
                    </span>
                    {selected && <PuzzleMixLime className="h-14 w-14 shrink-0 rotate-12 sm:h-20 sm:w-20" />}
                  </button>
                );
              })}
            </div>
          </section>
          <section className="space-y-3">
            <h2 className="text-base font-bold">Bước 2 · Chọn đề theo chuyên đề</h2>
            <div role="group" aria-label="Các đề trong môn đang chọn" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={examFilter === ""} onClick={() => setExamFilter("")} className={`methus-button methus-button-outline ${!examFilter ? "bg-[#CBF71F]" : ""}`}>Tất cả đề</button>
              {subjectExams.map((item) => (
                <button key={item.id} type="button" aria-pressed={examFilter === item.id} onClick={() => setExamFilter(item.id)} className={`methus-button methus-button-outline max-w-full ${examFilter === item.id ? "bg-[#CBF71F]" : ""}`}>{item.title}</button>
              ))}
              <button type="button" onClick={() => { setSubjectFilter(""); setExamFilter(""); }} className="methus-button">Tất cả môn</button>
            </div>
          </section>
        </>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#161514]">
            {lecturer
              ? `Danh sách kíp thi (${shownExams.length})`
              : `Bước 3 · Danh sách đề (${shownExams.length})`}
          </h2>
        </div>

        {listFailed ? (
          <div className="methus-panel p-4">
            <button type="button" className="methus-button methus-button-outline" onClick={loadList} disabled={busy}>Tải lại kho đề</button>
          </div>
        ) : shownExams.length === 0 ? (
          !busy && (
            <p className="methus-panel p-5 text-sm text-[var(--methus-muted)]">
              {activeSubject && !lecturer ? "Chưa có đề mở cho môn này." : collection === "private" ? "Chưa có đề riêng dành cho tài khoản này." : "Chưa có đề trong kho chung."}
            </p>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shownExams.map((item, index) => {
              const isSelected = detail?.exam.id === item.id;
              const subject = SUBJECTS.find((entry) => entry.id === item.subject)?.title;
              const className = classes.find((entry) => entry.id === item.class_id)?.name;
              return (
                <article key={item.id} className={`methus-panel flex flex-col justify-between gap-4 p-5 ${!lecturer && index === 0 ? "bg-[#F2FFC4]" : ""}`}>
                  <div>
                    {!lecturer && <span className={`mb-3 inline-flex rounded-xl p-2.5 ${index % 3 === 0 ? "bg-[#CBF71F]" : index % 3 === 1 ? "bg-[#EEFBE8]" : "bg-[#FFD6F5]"}`}><BookOpenText size={18} aria-hidden="true" /></span>}
                    <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--methus-muted)]">
                      <span>{subject ?? item.code}</span>
                      <span className="rounded-md bg-[var(--methus-track)] px-2 py-1 font-semibold">
                        {item.status === "published" ? "Đã phát hành" : item.status === "draft" ? "Bản nháp" : item.status}
                      </span>
                    </p>
                    <h3 className="mt-3 break-words text-lg font-bold leading-snug">{item.title}</h3>
                    {className && <p className="mt-1 text-xs font-semibold">Lớp {className}</p>}
                    <p className="mt-2 text-sm text-[var(--methus-muted)]">
                      Trắc nghiệm {item.scoring.multiple_choice}đ · Đúng/sai {item.scoring.true_false}đ · Tự luận {item.scoring.written}đ
                    </p>
                  </div>
                  {lecturer ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-expanded={isSelected}
                      aria-controls={isSelected ? "selected-exam" : undefined}
                      onClick={() => {
                        if (isSelected) detailHeadingRef.current?.focus();
                        else void execute(() => open(item.id));
                      }}
                      className="methus-button methus-button-primary w-fit"
                    >
                      Xem kíp thi <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    <Link
                      href={`/sv/kip-thi/${item.id}`}
                      className="methus-button methus-button-primary w-fit"
                    >
                      Làm bài <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  )}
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

      {exam && detail && (
        <section id="selected-exam" className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 ref={detailHeadingRef} tabIndex={-1} className="break-words text-xl font-bold tracking-tight">
                {exam.title}
              </h2>
              <p className="mt-1 text-xs font-medium text-[#55585C]">
                {exam.code} · {detail.items.length} câu · Trắc nghiệm {exam.scoring.multiple_choice} ·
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

          {(lecturer || !attempt) && <ExamPreview items={detail.items} />}

          {lecturer ? (
            <div className="space-y-5">
              {exam.status === "published" && (canManage || exam.visibility === "shared") && (
                <form
                  key={exam.id}
                  onSubmit={create}
                  className="space-y-3 rounded-[20px] bg-[#F8F9F4] p-5"
                >
                  <h3 className="text-sm font-extrabold text-[#161514]">
                    {list.supportsExamScope ? "Tạo đề riêng từ đề này" : "Tạo kíp từ đề này"}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ExamNameFields />
                    {list.supportsExamScope && <ClassPicker classes={classes} disabled={busy} />}
                  </div>
                  <ScoringFields scoring={exam.scoring} error={Boolean(scoringError)} />
                  {scoringError && <p role="alert" data-tone="error" className="text-sm font-semibold">{scoringError}</p>}
                  <button
                    className={primaryBtn}
                    disabled={busy || !detail.canWrite || (list.supportsExamScope && classes.length === 0)}
                  >
                    Tạo kíp nháp
                  </button>
                </form>
              )}

              {canManage && exam.status === "draft" && (
                <button
                  className={primaryBtn}
                  disabled={busy || !detail.canWrite}
                  onClick={() => change("publish", { scoring: exam.scoring })}
                >
                  {exam.visibility === "class" ? "Phát hành cho lớp" : "Phát hành kíp thi"}
                </button>
              )}

              {canManage && detail.supportsFocusConfig !== false && (
                <FocusQuestionsForm
                  key={`${exam.id}-${(exam.focus_item_ids ?? []).join(",")}`}
                  items={detail.items.filter((q) => q.submission_type !== "written")}
                  initialFocusIds={exam.focus_item_ids ?? []}
                  disabled={busy || !detail.canWrite}
                  onSave={(focusItemIds) => change("set_focus", { focusItemIds })}
                />
              )}

              {canManage && (!exam.visibility || exam.visibility === "assigned") && <form
                onSubmit={(event) => {
                  event.preventDefault();
                  change("enroll", {
                    studentId: new FormData(event.currentTarget).get("student"),
                  });
                }}
                className="flex flex-wrap items-end gap-3 rounded-[20px] bg-[#F8F9F4] p-5"
              >
                <label className="min-w-[min(100%,14rem)] flex-1 text-sm font-semibold">
                  UUID sinh viên
                  <input name="student" className={`mt-1.5 ${field}`} required />
                </label>
                <button
                  className={primaryBtn}
                  disabled={busy || !detail.canWrite}
                >
                  Thêm vào kíp
                </button>
              </form>}

              {canManage && detail.attempts.map((item) => (
                <section
                  key={item.id}
                  className="min-w-0 space-y-3 rounded-xl border border-[var(--methus-border)] bg-[var(--methus-bg)] p-4 sm:p-5"
                >
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#F2FFC4] p-4">
                    <h3 className="font-extrabold">{statusLabel[item.status] ?? item.status}</h3>
                    <div className="flex shrink-0" aria-hidden="true">
                      <MascotDropPink size={42} />
                      <MascotBeanYellow size={42} />
                    </div>
                  </div>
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
                          Điểm chính thức / 10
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
                          Chốt điểm và gửi
                        </button>
                      </form>
                    )}
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {attempt && (
                <ol aria-label="Các bước của kíp thi" className="flex flex-wrap gap-2">
                  {["Khách quan", "Vấn đáp AI", "Tự luận", "Kết quả"].map((label, index) => (
                    <li key={label} aria-current={index === progressStep ? "step" : undefined}
                      className={index === progressStep ? "rounded-md bg-[var(--methus-lime-pale)] px-2.5 py-1.5 text-xs font-bold" : "rounded-md bg-[var(--methus-track)] px-2.5 py-1.5 text-xs text-[var(--methus-muted)]"}
                    >
                      {index + 1}. {label}
                    </li>
                  ))}
                </ol>
              )}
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
              {active && (
                <div className={`flex items-center justify-between gap-3 rounded-[22px] p-5 sm:p-6 ${stage === "draft" ? "bg-[#FFD43B]" : stage === "viva_completed" ? "bg-[#35C8F4]" : "bg-[#F2FFC4]"}`}>
                  <div>
                    <h3 className="text-xl font-extrabold">{stage === "draft" ? "Làm từng câu nhé!" : stage === "viva_completed" ? "Chặng cuối rồi!" : "Giải thích theo cách của bạn"}</h3>
                    <p className="mt-1 text-sm">
                      {stage === "draft" ? "Trắc nghiệm và đúng/sai" : stage === "viva_completed" ? "Tự luận của kíp thi" : "Vấn đáp AI"}
                      {stage === "draft" && hasGroups && " · Mỗi nhóm đúng/sai chỉ có điểm khi đúng cả 5 ý."}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center" aria-hidden="true">
                    {stage === "draft" ? <><MascotClawBlack className="h-11 w-11 sm:h-16 sm:w-16" /><PuzzleLockBlue className="h-11 w-11 sm:h-16 sm:w-16" /></> : stage === "viva_completed" ? <><MascotDomeLime className="h-11 w-11 sm:h-16 sm:w-16" /><PuzzleCream className="h-11 w-11 sm:h-16 sm:w-16" /></> : <MascotHandCyan className="h-13 w-13 sm:h-20 sm:w-20" />}
                  </div>
                </div>
              )}
              {active && stage !== "objective_submitted" && (
                <p className="text-sm text-[var(--methus-muted)]" role="status">
                  {stage === "draft" ? "Đã chọn đáp án" : "Đã nhập câu trả lời"} {answeredCount}/{questions.length} câu
                  {stage === "viva_completed" && " · Cần nhập nội dung cho đủ số câu để nộp."}
                </p>
              )}
              {stage === "objective_submitted" && viva?.current && vivaQuestion && (
                <VivaQuestion
                  key={viva.revision}
                  progress={viva}
                  question={vivaQuestion}
                  selected={attempt?.objective_result?.items?.[vivaQuestion.id]?.selected}
                  disabled={busy || !detail.canWrite}
                  reload={() => void execute(() => open(exam.id))}
                  submit={(answer, skip) => change("viva_turn", {
                    revision: viva.revision, itemId: vivaQuestion.id, tier: viva.current?.tier, answer, skip,
                  })}
                />
              )}
              {stage === "objective_submitted" && !viva?.current && (
                <p role="status">Chưa tải được lượt vấn đáp. Mở lại kíp thi để tiếp tục.</p>
              )}
              {active && stage !== "objective_submitted" &&
                questions.map((q) => (
                  <fieldset
                    key={q.id}
                    className="min-w-0 space-y-3 rounded-xl border border-[var(--methus-border)] bg-[var(--methus-bg)] p-4 sm:p-5"
                  >
                    <legend className="rounded-full bg-[#161514] px-3 py-0.5 text-xs font-bold text-[#CBF71F]">
                      Câu {q.position}
                    </legend>
                    <div className="text-sm leading-relaxed text-[#161514]">
                      <LatexText text={q.problem_text} />
                    </div>
                    {stage === "draft" && q.submission_type === "true_false" && q.options && !Array.isArray(q.options) ? (
                      <TrueFalseGroup
                        questionId={q.id}
                        statements={q.options.statements}
                        selected={groupAnswer(answers[q.id])}
                        disabled={busy}
                        onPick={(label, value) => setAnswers((current) => ({
                          ...current,
                          [q.id]: { ...groupAnswer(current[q.id]), [label]: value },
                        }))}
                      />
                    ) : stage === "draft" ? (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {Array.isArray(q.options) && q.options.map((o) => {
                          const picked = answers[q.id] === o.label;
                          return (
                            <label
                              key={o.label}
                              className={`methus-choice flex gap-3 ${
                                picked
                                  ? "border-[#161514] bg-[#161514] text-white"
                                  : "hover:border-[var(--methus-olive)]"
                              }`}
                            >
                              <input
                                type="radio"
                                name={q.id}
                                className="shrink-0 accent-[var(--methus-olive)]"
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
                        value={scalarAnswer(answers[q.id])}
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
              {active && stage !== "objective_submitted" && (
                <button
                  className={primaryBtn}
                  disabled={
                    busy ||
                    !detail.canWrite ||
                    (stage === "viva_completed" && answeredCount !== questions.length)
                  }
                  onClick={() =>
                    change(
                      stage === "draft" ? "objective" : "written",
                      {
                        answers: Object.fromEntries(questions.map((q) => [q.id, answerPayload(q, answers[q.id])])),
                      }
                    )
                  }
                >
                  {stage === "draft"
                    ? "Khóa câu trả lời và sang Vấn đáp AI"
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

      {!lecturer && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[#F2FFC4] p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-extrabold">Chưa biết chọn đề nào?</h2>
            <p className="mt-1 text-sm text-[var(--methus-muted)]">Chọn môn bạn đang học và xem đề trước khi bắt đầu.</p>
          </div>
          <div className="flex shrink-0" aria-hidden="true">
            <PuzzleCornerPink size={68} />
            <MascotCubeCyan size={68} />
          </div>
        </section>
      )}
    </div>
  );
}

function ExamNameFields() {
  return (
    <>
      <label className="block text-xs font-bold">
        Mã kíp
        <input name="code" className={`mt-1.5 ${field}`} required />
      </label>
      <label className="block text-xs font-bold">
        Tên kíp
        <input name="title" className={`mt-1.5 ${field}`} required />
      </label>
    </>
  );
}

function ClassPicker({ classes, disabled }: { classes: ExamClass[]; disabled: boolean }) {
  return (
    <label className="block text-xs font-bold">
      Lớp được xem đề
      <select name="classId" defaultValue="" disabled={disabled || !classes.length} required className={`mt-1.5 ${field}`}>
        <option value="" disabled>{classes.length ? "Chọn lớp" : "Chưa có lớp đang hoạt động"}</option>
        {classes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function ScoringFields({ scoring, error }: { scoring: Scoring; error?: boolean }) {
  const fields = Object.entries(scoringLabels) as [keyof Scoring, string][];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {fields.map(([kind, label]) => (
          <label key={kind} className="block text-xs font-bold">
            {label}
            <input
              type="number" name={kind} min={kind === "written" ? "0.03" : "0.01"}
              max="10" step="0.01" defaultValue={scoring[kind]} aria-invalid={error ? true : undefined}
              className={`mt-1.5 ${field}`} required
            />
          </label>
        ))}
      </div>
      <p className="text-xs text-[var(--methus-muted)]">Tổng điểm 10. Phần tự luận tối thiểu 0,03 điểm.</p>
    </>
  );
}

function ExamPreview({ items }: { items: Question[] }) {
  if (items.length === 0) return null;
  return (
    <details className="rounded-[16px] bg-[#F8F9F4] p-4 text-sm">
      <summary className="cursor-pointer font-bold">Xem nội dung đề ({items.length} câu)</summary>
      <ol className="mt-3 list-decimal space-y-3 pl-6">
        {items.map((item) => {
          const options = Array.isArray(item.options) ? item.options : groupStatements(item);
          return (
            <li key={item.id} className="pl-1">
              <LatexText text={item.problem_text} />
              {options && <ul className="mt-1 space-y-1">
                {options.map(({ label, text }) => (
                  <li key={label}><LatexText text={text} prefix={label === "true" || label === "false" ? undefined : `${label}. `} /></li>
                ))}
              </ul>}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

function TrueFalseGroup({ questionId, statements, selected, disabled, onPick }: {
  questionId: string;
  statements: Choice[];
  selected?: GroupAnswer;
  disabled?: boolean;
  onPick?: (label: string, value: TrueFalse) => void;
}) {
  if (!onPick) {
    return (
      <div className="mt-3 space-y-2">
        <p className="font-semibold">Lựa chọn đã khóa</p>
        <ul className="space-y-2">
          {statements.map(({ label, text }) => (
            <li key={label} className="rounded-lg bg-[#F8F9F4] px-3 py-2">
              <span className="font-bold">Ý {label}. </span><LatexText text={text} />
              <p className="mt-1 text-xs font-semibold">
                {trueFalseChoices.find(({ value }) => value === selected?.[label])?.label ?? "Chưa chọn"}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {statements.map(({ label, text }) => (
        <fieldset key={label} className="min-w-0 rounded-lg border border-[var(--methus-border)] bg-white p-3">
          <legend className="px-1 text-sm font-extrabold">Ý {label}</legend>
          <p className="text-sm" id={`${questionId}-${label}-statement`}><LatexText text={text} /></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {trueFalseChoices.map(({ value, label: choice }) => {
              const picked = selected?.[label] === value;
              return (
                <label key={value} className={`methus-choice flex items-center gap-2 ${picked ? "border-[#161514] bg-[#161514] text-white" : "hover:border-[var(--methus-olive)]"}`}>
                  <input
                    type="radio"
                    name={`${questionId}-${label}`}
                    className="accent-[var(--methus-olive)]"
                    aria-describedby={`${questionId}-${label}-statement`}
                    checked={picked}
                    disabled={disabled}
                    onChange={() => onPick(label, value)}
                  />
                  {choice}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function VivaQuestion({ progress, question, selected, disabled, reload, submit }: {
  progress: VivaView;
  question: Question;
  selected?: ExamAnswer | null;
  disabled: boolean;
  reload: () => void;
  submit: (answer: string, skip: boolean) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [confirmSkip, setConfirmSkip] = useState(false);
  const current = progress.current;
  if (!current) return null;
  const title = { 1: "Giải thích cách làm", 2: "Giải câu biến thể", 3: "Kiểm tra lại mức hiểu" };
  const statements = groupStatements(question);
  const option = Array.isArray(question.options) && question.options.find((item) => item.label === selected);
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!disabled && answer.trim()) submit(answer, false); }}>
      <p className="text-sm text-[var(--methus-muted)]" role="status">
        {progress.selectionSummary && progress.selectionSummary.selectedCount < progress.selectionSummary.totalObjective
          ? `Vấn đáp chọn lọc ${progress.selectionSummary.selectedCount}/${progress.selectionSummary.totalObjective} câu · `
          : ""}
        Đã hoàn thành {progress.completedItems}/{progress.totalItems} câu · {progress.revision} lượt đã lưu
      </p>
      <fieldset className="min-w-0 space-y-3 rounded-xl border border-[var(--methus-border)] bg-[var(--methus-bg)] p-4 sm:p-5">
        <legend className="rounded-full bg-[#161514] px-3 py-1 text-xs font-bold text-[#CBF71F]">
          Câu {question.position} · Tầng {current.tier}
        </legend>
        <h4 className="font-extrabold">{title[current.tier]}</h4>
        {current.tier === 1 && (
          <div className="rounded-lg bg-white p-3 text-sm">
            <LatexText text={question.problem_text} />
            {statements && <TrueFalseGroup questionId={question.id} statements={statements} selected={groupAnswer(selected)} />}
            {typeof selected === "string" && (
              <p className="mt-2">
                Đã chọn <LatexText text={option ? option.text : selected} prefix={question.submission_type === "multiple_choice" && option ? `${selected}. ` : undefined} />
              </p>
            )}
          </div>
        )}
        <p id="exam-viva-prompt"><LatexText text={current.prompt} /></p>
        {current.hint && <p className="text-sm text-[var(--methus-muted)]"><LatexText text={current.hint} /></p>}
        <label className="block text-sm font-semibold">
          Câu trả lời
          <textarea
            className={`mt-2 ${field}`} aria-describedby="exam-viva-prompt"
            disabled={disabled} maxLength={4000} rows={4} value={answer}
            onChange={(event) => { setAnswer(event.target.value); setConfirmSkip(false); }}
          />
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryBtn} disabled={disabled || !answer.trim()}>
          Gửi câu trả lời <ArrowRight className="h-4 w-4" />
        </button>
        {!answer.trim() && (
          <button type="button" className="methus-button" disabled={disabled} onClick={() => confirmSkip ? submit("", true) : setConfirmSkip(true)}>
            {confirmSkip ? "Xác nhận bỏ qua" : "Bỏ qua lượt này"}
          </button>
        )}
        <button type="button" className="methus-button" disabled={disabled} onClick={reload}>Tải lại lượt</button>
      </div>
    </form>
  );
}

function FocusQuestionsForm({
  items,
  initialFocusIds,
  disabled,
  onSave,
}: {
  items: Question[];
  initialFocusIds: string[];
  disabled: boolean;
  onSave: (focusItemIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initialFocusIds);
  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <details className="rounded-[20px] bg-[#F8F9F4] p-4 text-sm">
      <summary className="cursor-pointer font-extrabold text-[#161514]">
        Câu trọng tâm ưu tiên vấn đáp ({selected.length}/{items.length} câu đã chọn)
      </summary>
      <p className="mt-2 text-xs text-[var(--methus-muted)]">
        Mọi câu sinh viên làm sai/bỏ trống đều được hỏi. Với câu làm đúng, hệ thống ưu tiên câu trọng tâm trước khi xét tỉ lệ sai lịch sử và số kỹ năng áp dụng.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const checked = selected.includes(item.id);
          return (
            <label
              key={item.id}
              className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                checked ? "border-[#161514] bg-[#F2FFC4]" : "border-[var(--methus-border)] bg-white"
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--methus-olive)]"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(item.id)}
              />
              <span className="min-w-0 flex-1">
                <strong>Câu {item.position}.</strong>{" "}
                <span className="line-clamp-1"><LatexText text={item.problem_text} /></span>
              </span>
            </label>
          );
        })}
      </div>
      <button
        type="button"
        className={`mt-3 ${primaryBtn}`}
        disabled={disabled}
        onClick={() => onSave(selected)}
      >
        Lưu câu trọng tâm
      </button>
    </details>
  );
}

function VivaHistory({ attemptId }: { attemptId: string }) {
  const [turns, setTurns] = useState<VivaTurn[]>();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  async function load() {
    setState("loading");
    try {
      setTurns((await examRequest<{ turns: VivaTurn[] }>(`/api/exams?history=${attemptId}`)).turns);
      setState("idle");
    } catch {
      setState("error");
    }
  }
  if (!turns) return (
    <button type="button" className="methus-button" disabled={state === "loading"} onClick={() => void load()}>
      {state === "loading" ? "Đang tải…" : state === "error" ? "Thử tải lại vấn đáp" : "Xem từng lượt vấn đáp"}
    </button>
  );
  const items = [...new Set(turns.map((turn) => turn.itemId))];
  return (
    <details open>
      <summary className="cursor-pointer font-semibold">Các lượt vấn đáp đã lưu ({turns.length})</summary>
      <ol className="mt-2 space-y-2">
        {turns.map((turn) => (
          <li key={`${turn.itemId}-${turn.tier}`} className="space-y-1 rounded-xl bg-[#F8F9F4] p-3 text-xs">
            <p className="font-bold">Câu {items.indexOf(turn.itemId) + 1} · Tầng {turn.tier} · {turn.score === null ? "Chưa xác minh" : `${Math.round(turn.score * 100)}%`}</p>
            <p><LatexText text={turn.prompt} /></p>
            <p><LatexText text={turn.answer || "Đã bỏ qua"} /></p>
            <p><LatexText text={turn.feedback} /></p>
          </li>
        ))}
      </ol>
      {turns.length === 0 && <p>Kíp thi này chưa có lịch sử vấn đáp từng lượt.</p>}
    </details>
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
      {attempt.viva_result && <VivaHistory attemptId={attempt.id} />}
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
