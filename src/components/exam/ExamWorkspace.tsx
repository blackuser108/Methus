"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  BookOpenText,
  Camera,
  CheckCircle2,
  Clock,
  Home,
  Loader2,
  Lock,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { authenticatedFetch } from "@/lib/services/ai-fetch";
import { essayStorageService } from "@/lib/services/essay-storage";
import {
  examImportTemplate,
  MAX_EXAM_IMPORT_BYTES,
  readExamImport,
  summarizeImportedExam,
} from "@/lib/services/exam-import";
import type { VivaFlag, VivaTurn, VivaView } from "@/lib/services/exam-viva";
import { EXAM_TEMPLATE_PRESETS, type ExamTemplateId } from "@/lib/services/viva-selection.mjs";
import { getSupabaseClient } from "@/lib/supabase/client";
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
  exam_template?: ExamTemplateId;
  scoring_scale?: number;
  section_config?: Record<string, unknown>;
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
  points?: number | null;
};
type Viva = {
  rubric_score: number | null;
  feedback: string;
  student_response?: string;
  section?: string;
  strategy?: string;
};
type Written = { score: number | null; feedback: string };
type SympyItemSummary = {
  suggested_score?: number | null;
  max_points?: number;
  understanding_pct?: number | null;
  sympy_verdict?: "verified_correct" | "verified_incorrect" | "unverifiable";
  step_gaps?: string[];
  feedback_vi?: string;
};
type WrittenImageItem = {
  imageUrl: string;
  storagePath: string | null;
  fileName: string;
  ocrText?: string | null;
};
type WrittenAnswerRecord =
  | string
  | {
      text?: string;
      ocr_text?: string;
      images?: WrittenImageItem[];
    };
type Attempt = {
  id: string;
  student_id: string;
  status: string;
  final_score: number | null;
  final_feedback: string | null;
  current_section?: "mcq" | "true_false" | "written" | "done";
  section_locks?: Record<string, string>;
  raw_total_score?: number | null;
  understanding_pct?: number | null;
  section_understanding?: Record<string, number>;
  section_sympy_results?: Record<string, Record<string, SympyItemSummary>>;
  orchestrator_decisions?: Record<string, unknown>;
  viva_flags?: VivaFlag[];
  objective_result: {
    points_earned: number;
    points_possible: number;
    items?: Record<string, { selected: ExamAnswer | null; correct?: boolean; wrong_sub_items?: string[] }>;
    sections?: Record<string, { points_earned: number; points_possible: number; correct_count: number; total_count: number }>;
  } | null;
  viva_result: Record<string, Viva> | null;
  written_answers: Record<string, WrittenAnswerRecord> | null;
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
  supportsSectionedFlow?: boolean;
};

const defaultScoring: Scoring = { multiple_choice: 5, true_false: 5, written: 3 };
const TEMPLATE_OPTIONS: Array<{ id: ExamTemplateId; subtitle: string }> = [
  { id: "topic", subtitle: "13đ · 5 MCQ + 5 Đ/S + 3 TL" },
  { id: "midterm", subtitle: "30đ · 10 MCQ + 5 Đ/S (2đ/câu)" },
  { id: "final", subtitle: "10đ · 100% Tự luận" },
];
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
  draft: "Đang làm bài",
  mcq_submitted: "Vấn đáp Phần 1 (Trắc nghiệm)",
  mcq_viva_completed: "Đã mở khóa phần tiếp theo",
  tf_submitted: "Vấn đáp Phần 2 (Đúng/Sai)",
  tf_viva_completed: "Đã hoàn thành Phần 2",
  objective_submitted: "Vấn đáp AI",
  viva_completed: "Phần 3 · Tự luận",
  written_submitted: "Vấn đáp Phần 3 · Tự luận",
  written_viva_completed: "Chờ giảng viên chốt điểm",
  scored: "Đã chốt điểm",
};

function getExamScale(exam?: Exam): number {
  if (!exam) return 10;
  if (typeof exam.scoring_scale === "number" && exam.scoring_scale > 0) return exam.scoring_scale;
  const sum =
    Number(exam.scoring?.multiple_choice ?? 0) +
    Number(exam.scoring?.true_false ?? 0) +
    Number(exam.scoring?.written ?? 0);
  return sum > 0 ? Number(sum.toFixed(2)) : 10;
}

function isAttemptAwaitingFinalize(item: Attempt, supportsSectionedFlow?: boolean): boolean {
  if (item.status === "written_viva_completed") return true;
  const isSectionedAttempt =
    Boolean(supportsSectionedFlow) ||
    Object.keys(item.section_locks ?? {}).length > 0 ||
    Boolean(item.orchestrator_decisions?.written);
  if (item.status === "written_submitted" && Boolean(item.written_assessment) && !isSectionedAttempt) {
    return true;
  }
  if (
    (item.status === "tf_viva_completed" || item.status === "mcq_viva_completed") &&
    item.current_section === "done"
  ) {
    return true;
  }
  return false;
}

function readWrittenText(raw: WrittenAnswerRecord | undefined | null): string {
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    if (raw.text || raw.ocr_text) return raw.text || raw.ocr_text || "";
    if (Array.isArray(raw.images)) {
      return raw.images
        .map((img) => img.ocrText?.trim() || "")
        .filter(Boolean)
        .join("\n");
    }
  }
  return "";
}

function readWrittenImages(raw: WrittenAnswerRecord | undefined | null): WrittenImageItem[] {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.images)) return [];
  return raw.images.filter(
    (img): img is WrittenImageItem =>
      Boolean(img && typeof img === "object" && typeof img.imageUrl === "string" && img.imageUrl.trim())
  );
}

function buildWrittenSubmitPayload(
  text: string,
  images: WrittenImageItem[] | undefined
): WrittenAnswerRecord {
  const cleanText = text ?? "";
  if (!images || images.length === 0) return cleanText;
  const ocrCombined = images
    .map((img) => img.ocrText?.trim() || "")
    .filter(Boolean)
    .join("\n");
  const normalizedImages = images.map((img) => ({
    imageUrl: img.imageUrl,
    storagePath: img.storagePath ?? null,
    fileName: img.fileName,
    ...(img.ocrText ? { ocrText: img.ocrText } : {}),
  }));
  const payload = {
    text: cleanText,
    ocr_text: ocrCombined || cleanText,
    images: normalizedImages,
  };
  // Stay well under DB exam_submit_section_impl 40KB/item JSON limit if inline base64 fallback was large
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 38000) {
    return {
      text: cleanText,
      ocr_text: ocrCombined || cleanText,
      images: normalizedImages.map((img) => ({
        ...img,
        imageUrl: img.imageUrl.startsWith("data:") ? "" : img.imageUrl,
      })),
    };
  }
  return payload;
}

type FlowMode =
  | "answering_mcq"
  | "viva_mcq"
  | "answering_tf"
  | "viva_tf"
  | "answering_written"
  | "viva_written"
  | "legacy_objective"
  | "legacy_viva"
  | "finished";

function resolveFlowMode(
  attempt: Attempt | undefined,
  items: Question[],
  vivaProgress: VivaView | null | undefined,
  supportsSectionedFlow: boolean | undefined
): FlowMode {
  if (!attempt) return "finished";
  const st = attempt.status;
  if (st === "scored" || st === "written_viva_completed") return "finished";
  if (st === "objective_submitted") return "legacy_viva";
  if (st === "viva_completed") return "answering_written";
  if (st === "mcq_submitted") return "viva_mcq";
  if (st === "tf_submitted") return "viva_tf";
  if (st === "written_submitted") {
    const isSectionedAttempt =
      Boolean(supportsSectionedFlow) ||
      Object.keys(attempt.section_locks ?? {}).length > 0 ||
      Boolean(attempt.orchestrator_decisions?.written) ||
      vivaProgress?.section === "written";
    return isSectionedAttempt ? "viva_written" : "finished";
  }
  if (st === "mcq_viva_completed" || st === "tf_viva_completed") {
    if (attempt.current_section === "done") return "finished";
    if (attempt.current_section === "true_false") return "answering_tf";
    if (attempt.current_section === "written") return "answering_written";
    return "finished";
  }
  if (st === "draft") {
    const hasMcq = items.some((q) => q.submission_type === "multiple_choice");
    const hasTf = items.some((q) => q.submission_type === "true_false");
    const hasWritten = items.some((q) => q.submission_type === "written");
    if (supportsSectionedFlow || attempt.current_section) {
      if (attempt.current_section === "written" || (!hasMcq && !hasTf && hasWritten)) return "answering_written";
      if (attempt.current_section === "true_false" || (!hasMcq && hasTf)) return "answering_tf";
      if (hasMcq) return "answering_mcq";
    }
    return "legacy_objective";
  }
  return "finished";
}

type StepperItem = {
  id: string;
  label: string;
  locked: boolean;
  done: boolean;
  current: boolean;
};

function buildSectionStepper(
  items: Question[],
  flowMode: FlowMode,
  attempt: Attempt | undefined,
  supportsSectionedFlow: boolean | undefined
): StepperItem[] {
  const hasMcq = items.some((q) => q.submission_type === "multiple_choice");
  const hasTf = items.some((q) => q.submission_type === "true_false");
  const hasWritten = items.some((q) => q.submission_type === "written");

  if (!supportsSectionedFlow && (flowMode === "legacy_objective" || flowMode === "legacy_viva")) {
    const legacySteps = [
      { id: "legacy_objective", label: "Trắc nghiệm & Đúng/Sai" },
      { id: "legacy_viva", label: "Vấn đáp AI" },
      { id: "answering_written", label: "Tự luận" },
      { id: "finished", label: "Kết quả" },
    ];
    const idx = legacySteps.findIndex((s) => s.id === flowMode);
    const activeIdx = idx >= 0 ? idx : legacySteps.length - 1;
    return legacySteps.map((step, i) => ({
      ...step,
      done: i < activeIdx,
      current: i === activeIdx,
      locked: i > activeIdx,
    }));
  }

  const steps: Array<{ id: FlowMode; label: string }> = [];
  if (hasMcq) {
    steps.push({ id: "answering_mcq", label: "Phần 1: Trắc nghiệm" });
    steps.push({ id: "viva_mcq", label: "Vấn đáp P1" });
  }
  if (hasTf) {
    steps.push({ id: "answering_tf", label: "Phần 2: Đúng/Sai" });
    steps.push({ id: "viva_tf", label: "Vấn đáp P2" });
  }
  if (hasWritten) {
    steps.push({ id: "answering_written", label: "Phần 3: Tự luận" });
    steps.push({ id: "viva_written", label: "Vấn đáp P3" });
  }
  steps.push({ id: "finished", label: "Kết quả" });

  const activeIdx = Math.max(
    0,
    steps.findIndex((s) => s.id === flowMode)
  );
  return steps.map((step, i) => ({
    id: step.id,
    label: step.label,
    done: i < activeIdx || (flowMode === "finished" && step.id !== "finished"),
    current: Boolean(attempt) && i === activeIdx,
    locked: Boolean(attempt) && i > activeIdx,
  }));
}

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
  if (!statements) {
    if (question.submission_type === "written") {
      return typeof answer === "string" ? answer : "";
    }
    return answer ?? null;
  }
  const selected = groupAnswer(answer);
  return Object.fromEntries(statements.map(({ label }) => [label, selected?.[label] ?? null]));
}

function formScoring(form: FormData): Scoring | null {
  const scoring = {
    multiple_choice: Number(form.get("multiple_choice")),
    true_false: Number(form.get("true_false")),
    written: Number(form.get("written")),
  };
  if (
    !Number.isFinite(scoring.multiple_choice) ||
    !Number.isFinite(scoring.true_false) ||
    !Number.isFinite(scoring.written) ||
    scoring.multiple_choice < 0 ||
    scoring.true_false < 0 ||
    scoring.written < 0
  ) {
    return null;
  }
  const total = Number(
    (scoring.multiple_choice + scoring.true_false + scoring.written).toFixed(2)
  );
  return total > 0 && total <= 1000 ? scoring : null;
}

function downloadImportTemplate(template: ExamTemplateId = "topic") {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(examImportTemplate(template), null, 2)], { type: "application/json" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `methus-mau-de-${template}.json`;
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
  const [ocrBusyId, setOcrBusyId] = useState<string | null>(null);
  const [ocrNotices, setOcrNotices] = useState<Record<string, { note: string; needsReview?: boolean }>>({});
  const [writtenImages, setWrittenImages] = useState<Record<string, WrittenImageItem[]>>({});
  const [lightboxImage, setLightboxImage] = useState<{ imageUrl: string; fileName?: string } | null>(null);
  const [importTemplate, setImportTemplate] = useState<ExamTemplateId>("topic");
  const [importScoring, setImportScoring] = useState<Scoring>(defaultScoring);
  const [cloneTemplate, setCloneTemplate] = useState<ExamTemplateId>("topic");
  const [cloneScoring, setCloneScoring] = useState<Scoring>(defaultScoring);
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
    setWrittenImages({});
    setOcrNotices({});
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
    if (detail?.exam.id) {
      detailHeadingRef.current?.focus();
      setCloneTemplate(detail.exam.exam_template ?? "topic");
      setCloneScoring(detail.exam.scoring ?? defaultScoring);
    }
  }, [detail?.exam.id, detail?.exam.exam_template, detail?.exam.scoring]);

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
      setScoringError("Kiểm tra điểm từng phần (>= 0) và tổng điểm > 0.");
      return;
    }
    const scoringScale = Number(
      (scoring.multiple_choice + scoring.true_false + scoring.written).toFixed(2)
    );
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
        examTemplate: cloneTemplate,
        scoringScale,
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
      setImportError("Kiểm tra điểm từng phần (>= 0) và tổng điểm > 0.");
      return;
    }
    if (!(file instanceof File) || !file.size || file.size > MAX_EXAM_IMPORT_BYTES) {
      setImportError("Chọn một tệp JSON có dung lượng tối đa 512 KiB.");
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
        setImportError("Tệp JSON phải chứa từ 1 đến 100 câu hợp lệ theo mẫu (đề, đáp án, lời giải và tiêu chí chấm).");
        return;
      }
      const summary = summarizeImportedExam(items);
      const scoringScale = Number(
        (scoring.multiple_choice + scoring.true_false + scoring.written).toFixed(2)
      );
      await examRequest("/api/exams", {
        action: "import",
        examId,
        items,
        scoring,
        examTemplate: importTemplate || summary.inferredTemplate,
        scoringScale,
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

  async function handleWrittenOcrUpload(question: Question, fileList: FileList | File[]) {
    if (!exam) return;
    const files = Array.from(fileList).filter((f) => f && f.size > 0);
    if (files.length === 0) return;
    setOcrBusyId(question.id);
    setError("");
    try {
      let studentId = attempt?.student_id;
      if (!studentId) {
        const { data } = await getSupabaseClient().auth.getUser();
        studentId = data.user?.id;
      }
      const existingCount = writtenImages[question.id]?.length ?? 0;
      const uploadedItems: WrittenImageItem[] = [];
      const extractedSnippets: string[] = [];
      let latestNotice = "";
      let needsReviewAny = false;

      for (let idx = 0; idx < files.length; idx += 1) {
        const file = files[idx];
        const pageIndex = existingCount + idx;
        const upload = await essayStorageService.uploadEssayImage({
          file,
          assignmentId: exam.id,
          studentId: studentId || "student",
          questionNumber: question.position,
          scope: "essay",
          pageIndex,
        });

        let pageOcrText: string | null = null;
        try {
          const res = await authenticatedFetch("/api/ai/ocr", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storagePath: upload.storagePath ?? undefined,
              imageBase64: upload.previewBase64,
              subject: exam.subject,
              questionNumber: question.position,
              questionText: question.problem_text,
              fileName: upload.fileName,
              pageIndex: pageIndex + 1,
              totalPages: existingCount + files.length,
            }),
          });
          const payload = await res.json();
          if (res.ok && payload.ocrText) {
            pageOcrText = String(payload.ocrText);
            extractedSnippets.push(pageOcrText);
            latestNotice =
              payload.warning ||
              payload.qualityNote ||
              `Đã nhận diện chữ viết tay (${files.length} ảnh). Kiểm tra kỹ trước khi nộp.`;
            if (payload.needsReview) needsReviewAny = true;
          } else {
            latestNotice =
              payload.error ||
              "Đã lưu ảnh bài làm. OCR chưa đọc được công thức — bạn có thể gõ bổ sung lời giải bên dưới.";
            needsReviewAny = true;
          }
        } catch {
          latestNotice =
            "Đã lưu ảnh bài làm. OCR tạm thời bận — bạn có thể gõ bổ sung lời giải bên dưới.";
          needsReviewAny = true;
        }

        if (upload.bucketWarning && !latestNotice) {
          latestNotice = upload.bucketWarning;
        }
        uploadedItems.push({
          imageUrl: upload.imageUrl,
          storagePath: upload.storagePath,
          fileName: upload.fileName,
          ocrText: pageOcrText,
        });
      }

      setWrittenImages((prev) => ({
        ...prev,
        [question.id]: [...(prev[question.id] ?? []), ...uploadedItems],
      }));
      if (extractedSnippets.length > 0) {
        const combinedOcr = extractedSnippets.join("\n");
        setAnswers((prev) => {
          const existingText = scalarAnswer(prev[question.id]).trim();
          return {
            ...prev,
            [question.id]: existingText ? `${existingText}\n${combinedOcr}` : combinedOcr,
          };
        });
      }
      if (latestNotice) {
        setOcrNotices((prev) => ({
          ...prev,
          [question.id]: { note: latestNotice, needsReview: needsReviewAny },
        }));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tải ảnh hoặc xử lý OCR bài làm.");
    } finally {
      setOcrBusyId(null);
    }
  }

  function handleRemoveWrittenImage(questionId: string, removeIdx: number) {
    const target = writtenImages[questionId]?.[removeIdx];
    setWrittenImages((prev) => ({
      ...prev,
      [questionId]: (prev[questionId] ?? []).filter((_, idx) => idx !== removeIdx),
    }));
    if (target?.storagePath) {
      void essayStorageService.deleteEssayImage(target.storagePath);
    }
  }

  const stage = attempt?.status;
  const viva = detail?.vivaProgress;
  const flowMode = resolveFlowMode(attempt, detail?.items ?? [], viva, detail?.supportsSectionedFlow);
  const isVivaStage =
    flowMode === "viva_mcq" ||
    flowMode === "viva_tf" ||
    flowMode === "viva_written" ||
    flowMode === "legacy_viva";
  const isAnsweringStage =
    flowMode === "answering_mcq" ||
    flowMode === "answering_tf" ||
    flowMode === "answering_written" ||
    flowMode === "legacy_objective";
  const active = isVivaStage || isAnsweringStage;
  const stepperSteps = buildSectionStepper(
    detail?.items ?? [],
    flowMode,
    attempt,
    detail?.supportsSectionedFlow
  );
  const questions =
    (detail?.items ?? []).filter((q) => {
      if (flowMode === "answering_mcq" || flowMode === "viva_mcq") return q.submission_type === "multiple_choice";
      if (flowMode === "answering_tf" || flowMode === "viva_tf") return q.submission_type === "true_false";
      if (flowMode === "answering_written" || flowMode === "viva_written") return q.submission_type === "written";
      if (flowMode === "legacy_objective" || flowMode === "legacy_viva") return q.submission_type !== "written";
      return false;
    });
  const activeSectionKey: "mcq" | "true_false" | "written" | null =
    flowMode === "answering_mcq" || flowMode === "viva_mcq"
      ? "mcq"
      : flowMode === "answering_tf" || flowMode === "viva_tf"
        ? "true_false"
        : flowMode === "answering_written" || flowMode === "viva_written"
          ? "written"
          : null;
  const lockedSectionsInfo = [
    { key: "mcq", label: "Phần 1: Trắc nghiệm", has: (detail?.items ?? []).some((q) => q.submission_type === "multiple_choice") },
    { key: "true_false", label: "Phần 2: Đúng/Sai", has: (detail?.items ?? []).some((q) => q.submission_type === "true_false") },
    { key: "written", label: "Phần 3: Tự luận", has: (detail?.items ?? []).some((q) => q.submission_type === "written") },
  ].filter(
    (s) =>
      s.has &&
      attempt?.section_locks?.[s.key] === "locked" &&
      s.key !== activeSectionKey
  );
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
      : Boolean(scalarAnswer(value).trim()) ||
          (item.submission_type === "written" && (writtenImages[item.id]?.length ?? 0) > 0);
  }).length;
  const hasGroups = questions.some(groupStatements);
  const vivaQuestion =
    viva?.current &&
    (questions.find((question) => question.id === viva.current?.itemId) ??
      detail?.items.find((question) => question.id === viva.current?.itemId));

  function submitCurrentAnsweringSection() {
    const useStructuredWritten =
      flowMode === "answering_written" &&
      Boolean(detail?.supportsSectionedFlow) &&
      stage !== "viva_completed";
    const payloadAnswers = Object.fromEntries(
      questions.map((q) => {
        if (q.submission_type === "written" && useStructuredWritten) {
          return [q.id, buildWrittenSubmitPayload(scalarAnswer(answers[q.id]), writtenImages[q.id])];
        }
        return [q.id, answerPayload(q, answers[q.id])];
      })
    );
    if (flowMode === "legacy_objective") {
      change("objective", { answers: payloadAnswers });
      return;
    }
    if (flowMode === "answering_mcq") {
      change("submit_section", { section: "mcq", answers: payloadAnswers });
      return;
    }
    if (flowMode === "answering_tf") {
      change("submit_section", { section: "true_false", answers: payloadAnswers });
      return;
    }
    if (flowMode === "answering_written") {
      if (useStructuredWritten) {
        change("submit_section", { section: "written", answers: payloadAnswers });
      } else {
        change("written", { answers: payloadAnswers });
      }
    }
  }

  function submitCurrentVivaTurn(answerText: string, skip: boolean) {
    if (!viva?.current || !vivaQuestion) return;
    const actionName = flowMode === "legacy_viva" ? "viva_turn" : "viva_answer";
    change(actionName, {
      revision: viva.revision,
      itemId: vivaQuestion.id,
      tier: viva.current.tier,
      answer: answerText,
      skip,
    });
  }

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

    const examScale = getExamScale(exam);
    const templateLabel = exam.exam_template ? EXAM_TEMPLATE_PRESETS[exam.exam_template]?.label : null;
    const scoringSummary = [
      templateLabel,
      `Thang ${examScale}đ`,
      exam.scoring.multiple_choice > 0 ? `Trắc nghiệm ${exam.scoring.multiple_choice}đ` : null,
      exam.scoring.true_false > 0 ? `Đúng/Sai ${exam.scoring.true_false}đ` : null,
      exam.scoring.written > 0 ? `Tự luận ${exam.scoring.written}đ` : null,
    ]
      .filter(Boolean)
      .join(" · ");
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
      practiceMode === "chill" && isAnsweringStage && chillSingleView && questions.length > 0;
    const safeChillIdx = Math.min(chillQuestionIdx, Math.max(0, questions.length - 1));
    const visibleQuestions = isChillStepMode ? [questions[safeChillIdx]] : questions;
    const sectionBannerTitle =
      flowMode === "answering_mcq"
        ? "Phần 1 · Trắc nghiệm khách quan"
        : flowMode === "answering_tf"
          ? "Phần 2 · Đúng / Sai (chấm cả câu)"
          : flowMode === "answering_written"
            ? "Phần 3 · Tự luận & Kiểm chứng SymPy"
            : flowMode === "viva_mcq"
              ? "Vấn đáp AI · Phần 1 (Trắc nghiệm)"
              : flowMode === "viva_tf"
                ? "Vấn đáp AI · Phần 2 (Đúng / Sai)"
                : flowMode === "viva_written"
                  ? "Vấn đáp AI · Phần 3 (Tự luận)"
                  : flowMode === "legacy_objective"
                    ? "Làm từng câu nhé!"
                    : "Giải thích theo cách của bạn";
    const sectionBannerSub =
      flowMode === "answering_tf"
        ? "Chấm Đúng/Sai cả câu — sai 1 ý mất điểm câu đó. Hoàn thành và vấn đáp P2 để mở khóa bước tiếp theo."
        : flowMode === "answering_mcq"
          ? "Làm xong Phần 1 sẽ chuyển sang Vấn đáp P1 trước khi mở khóa phần tiếp theo."
          : flowMode === "answering_written"
            ? "Bạn có thể nhập lời giải trực tiếp hoặc chụp/tải ảnh viết tay (OCR) để AI + SymPy kiểm tra từng bước."
            : isVivaStage
              ? "Vấn đáp AI đo % Độ hiểu bài — KHÔNG trừ vào điểm làm bài gốc."
              : hasGroups
                ? "Trắc nghiệm và đúng/sai · Chấm Đúng/Sai cả câu — sai 1 ý mất điểm câu đó."
                : "Trắc nghiệm và đúng/sai";
    const submitSectionLabel =
      flowMode === "answering_mcq"
        ? "Nộp Phần 1 & sang Vấn đáp P1"
        : flowMode === "answering_tf"
          ? "Nộp Phần 2 & sang Vấn đáp P2"
          : flowMode === "answering_written"
            ? detail.supportsSectionedFlow && stage !== "viva_completed"
              ? "Nộp Tự luận · Kiểm chứng SymPy & Vấn đáp P3"
              : "Nộp bài Tự luận"
            : "Nộp & sang Vấn đáp AI";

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
              <div className="space-y-2">
                <ol aria-label="Các bước của kíp thi" className="flex flex-wrap gap-2">
                  {stepperSteps.map((step, index) => (
                    <li
                      key={step.id}
                      aria-current={step.current ? "step" : undefined}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                        step.current
                          ? "bg-[#CBF71F] text-[#161514]"
                          : step.done
                            ? "bg-[#161514] text-white"
                            : "border border-[#E9EAE5] bg-white text-[#55585C]"
                      }`}
                    >
                      {step.locked && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                      {index + 1}. {step.label}
                    </li>
                  ))}
                </ol>
                {lockedSectionsInfo.length > 0 && active && (
                  <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-[#E9EAE5] bg-white px-4 py-2.5 text-xs text-[#55585C]">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#161514]" aria-hidden="true" />
                    <span className="font-bold text-[#161514]">Đã khóa — hoàn thành phần hiện tại để mở:</span>
                    {lockedSectionsInfo.map((sec) => (
                      <span
                        key={sec.key}
                        className="rounded-full bg-[#F8F9F4] px-2.5 py-0.5 font-semibold text-[#55585C]"
                      >
                        {sec.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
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
                  flowMode === "answering_written"
                    ? "bg-[#35C8F4]"
                    : isVivaStage
                      ? "bg-[#F2FFC4]"
                      : "bg-[#FFD43B]"
                }`}
              >
                <div>
                  <h1 className="text-xl font-extrabold text-[#161514] sm:text-2xl">
                    {sectionBannerTitle}
                  </h1>
                  <p className="mt-1 text-sm text-[#161514]/85">{sectionBannerSub}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
                  {flowMode === "answering_written" ? (
                    <>
                      <MascotDomeLime className="h-12 w-12 sm:h-18 sm:w-18" />
                      <PuzzleCream className="h-12 w-12 sm:h-18 sm:w-18" />
                    </>
                  ) : isVivaStage ? (
                    <MascotHandCyan className="h-14 w-14 sm:h-20 sm:w-20" />
                  ) : (
                    <>
                      <MascotClawBlack className="h-12 w-12 sm:h-18 sm:w-18" />
                      <PuzzleLockBlue className="h-12 w-12 sm:h-18 sm:w-18" />
                    </>
                  )}
                </div>
              </div>
            )}

            {isVivaStage && viva?.current && vivaQuestion && (
              <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5 sm:p-7">
                <VivaQuestion
                  key={`${viva.section ?? "legacy"}-${viva.revision}`}
                  progress={viva}
                  question={vivaQuestion}
                  selected={
                    vivaQuestion.submission_type === "written"
                      ? readWrittenText(attempt?.written_answers?.[vivaQuestion.id])
                      : attempt?.objective_result?.items?.[vivaQuestion.id]?.selected
                  }
                  sympySummary={attempt?.section_sympy_results?.written?.[vivaQuestion.id]}
                  disabled={busy || !detail.canWrite}
                  reload={() => void execute(() => open(exam.id))}
                  submit={submitCurrentVivaTurn}
                />
              </div>
            )}

            {isVivaStage && !viva?.current && (
              <p role="status" className="rounded-[20px] border border-[#E9EAE5] bg-white p-5 text-sm">
                Chưa tải được lượt vấn đáp. Tải lại trang để tiếp tục.
              </p>
            )}

            {isAnsweringStage && (
              <div className="grid gap-6 lg:grid-cols-[1fr_290px] lg:items-start">
                <div className="space-y-4">
                  {(flowMode === "answering_tf" || (flowMode === "legacy_objective" && hasGroups)) && (
                    <div
                      role="note"
                      className="flex items-start gap-2.5 rounded-[18px] border border-[#F59E0B] bg-[#FFFBEB] px-4 py-3 text-xs font-semibold text-[#92400E]"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Lưu ý Phần Đúng/Sai: <strong>Chấm Đúng/Sai cả câu — sai 1 ý mất điểm câu đó</strong>. Hãy kiểm tra kỹ từng mệnh đề A–E trước khi nộp.
                      </span>
                    </div>
                  )}

                  {practiceMode === "chill" && questions.length > 1 && (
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
                          Xem toàn bộ phần này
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
                          {typeof q.points === "number" ? ` · ${q.points}đ` : ""}
                        </span>
                      </div>
                      <div className="text-sm leading-relaxed text-[#161514] sm:text-base">
                        <LatexText text={q.problem_text} />
                      </div>
                      {q.submission_type === "true_false" && q.options && !Array.isArray(q.options) ? (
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
                      ) : q.submission_type !== "written" ? (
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
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#55585C]">
                              Nhập lời giải hoặc chụp/tải ảnh viết tay để OCR tự động:
                            </span>
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#161514] bg-[#F8F9F4] px-3 py-1.5 text-xs font-bold text-[#161514] transition hover:bg-[#CBF71F]">
                              {ocrBusyId === q.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Camera className="h-3.5 w-3.5" />
                              )}
                              {ocrBusyId === q.id ? "Đang đọc ảnh OCR..." : "Tải ảnh bài làm (OCR)"}
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                className="sr-only"
                                disabled={busy || ocrBusyId === q.id}
                                onChange={(e) => {
                                  const files = e.target.files;
                                  if (files && files.length > 0) {
                                    void handleWrittenOcrUpload(q, files);
                                  }
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          </div>
                          {(writtenImages[q.id]?.length ?? 0) > 0 && (
                            <WrittenImageThumbnails
                              images={writtenImages[q.id]}
                              onZoom={setLightboxImage}
                              onRemove={(idx) => handleRemoveWrittenImage(q.id, idx)}
                              disabled={busy}
                            />
                          )}
                          {ocrNotices[q.id] && (
                            <p
                              className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                                ocrNotices[q.id].needsReview
                                  ? "border border-[#F59E0B] bg-[#FFFBEB] text-[#92400E]"
                                  : "bg-[#EEFBE8] text-[#166534]"
                              }`}
                            >
                              {ocrNotices[q.id].note}
                            </p>
                          )}
                          <textarea
                            className={field}
                            rows={5}
                            aria-label={`Trả lời câu ${q.position}`}
                            placeholder="Nhập lời giải chi tiết từng bước (hoặc chỉnh sửa bản OCR)..."
                            value={scalarAnswer(answers[q.id])}
                            onChange={(event) =>
                              setAnswers((a) => ({
                                ...a,
                                [q.id]: event.target.value,
                              }))
                            }
                          />
                        </div>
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
                      (flowMode === "answering_written" &&
                        stage === "viva_completed" &&
                        answeredCount !== questions.length)
                    }
                    onClick={submitCurrentAnsweringSection}
                  >
                    {submitSectionLabel}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </aside>
              </div>
            )}

            {attempt && !active && (
              <div className="space-y-5">
                <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-6">
                  <Result attempt={attempt} exam={exam} items={detail.items} onZoomImage={setLightboxImage} />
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
        <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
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
            <TemplatePresetPicker
              value={importTemplate}
              onSelect={(tpl) => {
                setImportTemplate(tpl);
                setImportScoring({ ...EXAM_TEMPLATE_PRESETS[tpl].scoring });
              }}
            />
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
            <ScoringFields scoring={importScoring} onChange={setImportScoring} />
            <div className="space-y-2">
              <label className="block text-sm font-semibold">
                Tệp đề JSON
                <input name="examFile" type="file" accept=".json,application/json" className={`mt-1.5 ${field}`} required />
              </label>
              <p className="text-xs text-[var(--methus-muted)]">
                Hỗ trợ đề chuyên đề (5+5+3 · 13đ), đề giữa kì (10+5+0 · 30đ), đề cuối kì (tự luận linh hoạt · 10đ) hoặc đề 1–100 câu tùy chỉnh.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="methus-button methus-button-outline"
                  onClick={() => downloadImportTemplate("topic")}
                >
                  Mẫu Chuyên đề (13đ)
                </button>
                <button
                  type="button"
                  className="methus-button methus-button-outline"
                  onClick={() => downloadImportTemplate("midterm")}
                >
                  Mẫu Giữa kì (30đ)
                </button>
                <button
                  type="button"
                  className="methus-button methus-button-outline"
                  onClick={() => downloadImportTemplate("final")}
                >
                  Mẫu Cuối kì (10đ)
                </button>
              </div>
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
                {exam.code} · {exam.exam_template ? `${EXAM_TEMPLATE_PRESETS[exam.exam_template]?.label} · ` : ""}
                Thang {getExamScale(exam)}đ · {detail.items.length} câu · Trắc nghiệm {exam.scoring.multiple_choice} ·
                Đúng/Sai {exam.scoring.true_false} · Tự luận {exam.scoring.written}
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
                  <TemplatePresetPicker
                    value={cloneTemplate}
                    onSelect={(tpl) => {
                      setCloneTemplate(tpl);
                      setCloneScoring({ ...EXAM_TEMPLATE_PRESETS[tpl].scoring });
                    }}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ExamNameFields />
                    {list.supportsExamScope && <ClassPicker classes={classes} disabled={busy} />}
                  </div>
                  <ScoringFields
                    scoring={cloneScoring}
                    onChange={setCloneScoring}
                    error={Boolean(scoringError)}
                  />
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
                  items={detail.items}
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

              {canManage && detail.attempts.map((item) => {
                const examScale = getExamScale(exam);
                return (
                <section
                  key={item.id}
                  className="min-w-0 space-y-3 rounded-xl border border-[var(--methus-border)] bg-[var(--methus-bg)] p-4 sm:p-5"
                >
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#F2FFC4] p-4">
                    <div>
                      <h3 className="font-extrabold">{statusLabel[item.status] ?? item.status}</h3>
                      <p className="text-xs text-[#55585C]">
                        SV: {item.student_id.slice(0, 8)}… · Thang điểm {examScale}đ
                      </p>
                    </div>
                    <div className="flex shrink-0" aria-hidden="true">
                      <MascotDropPink size={42} />
                      <MascotBeanYellow size={42} />
                    </div>
                  </div>
                  <Result attempt={item} exam={exam} items={detail.items} onZoomImage={setLightboxImage} />
                  {isAttemptAwaitingFinalize(item, detail.supportsSectionedFlow) && (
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
                      className="space-y-3 rounded-xl border border-[#E9EAE5] bg-white p-4"
                    >
                      <p className="text-xs font-semibold text-[#55585C]">
                        Chốt điểm chính thức (0 – {examScale}đ). Điểm làm bài gốc và % Độ hiểu bài được lưu tách biệt.
                      </p>
                      <label className="block text-xs font-bold text-[#161514]">
                        Điểm chính thức / {examScale}
                        <input
                          name="score"
                          type="number"
                          min="0"
                          max={examScale}
                          step="0.01"
                          defaultValue={item.raw_total_score ?? undefined}
                          className={`mt-1.5 ${field}`}
                          required
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#161514]">
                        Nhận xét giảng viên
                        <textarea
                          name="feedback"
                          className={`mt-1.5 ${field}`}
                          placeholder="Ghi chú nhận xét cho sinh viên..."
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
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              {attempt && (
                <div className="space-y-2">
                  <ol aria-label="Các bước của kíp thi" className="flex flex-wrap gap-2">
                    {stepperSteps.map((step, index) => (
                      <li
                        key={step.id}
                        aria-current={step.current ? "step" : undefined}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs ${
                          step.current
                            ? "bg-[var(--methus-lime-pale)] font-bold"
                            : step.done
                              ? "bg-[#161514] font-semibold text-white"
                              : "bg-[var(--methus-track)] text-[var(--methus-muted)]"
                        }`}
                      >
                        {step.locked && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                        {index + 1}. {step.label}
                      </li>
                    ))}
                  </ol>
                  {lockedSectionsInfo.length > 0 && active && (
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--methus-muted)]">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Đã khóa — hoàn thành phần hiện tại để mở:</span>
                      {lockedSectionsInfo.map((s) => (
                        <strong key={s.key} className="text-[#161514]">{s.label}</strong>
                      ))}
                    </p>
                  )}
                </div>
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
                <div className={`flex items-center justify-between gap-3 rounded-[22px] p-5 sm:p-6 ${flowMode === "answering_written" ? "bg-[#35C8F4]" : isVivaStage ? "bg-[#F2FFC4]" : "bg-[#FFD43B]"}`}>
                  <div>
                    <h3 className="text-xl font-extrabold">
                      {flowMode === "answering_mcq"
                        ? "Phần 1 · Trắc nghiệm"
                        : flowMode === "answering_tf"
                          ? "Phần 2 · Đúng / Sai"
                          : flowMode === "answering_written"
                            ? "Phần 3 · Tự luận"
                            : isVivaStage
                              ? "Giải thích theo cách của bạn"
                              : "Làm từng câu nhé!"}
                    </h3>
                    <p className="mt-1 text-sm">
                      {flowMode === "answering_tf"
                        ? "Chấm Đúng/Sai cả câu — sai 1 ý mất điểm câu đó."
                        : isVivaStage
                          ? "Vấn đáp AI đo % Độ hiểu bài (không trừ điểm gốc)"
                          : flowMode === "answering_written"
                            ? "Nhập lời giải hoặc tải ảnh OCR để AI + SymPy kiểm tra"
                            : "Trắc nghiệm và đúng/sai"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center" aria-hidden="true">
                    {flowMode === "answering_written" ? <><MascotDomeLime className="h-11 w-11 sm:h-16 sm:w-16" /><PuzzleCream className="h-11 w-11 sm:h-16 sm:w-16" /></> : isVivaStage ? <MascotHandCyan className="h-13 w-13 sm:h-20 sm:w-20" /> : <><MascotClawBlack className="h-11 w-11 sm:h-16 sm:w-16" /><PuzzleLockBlue className="h-11 w-11 sm:h-16 sm:w-16" /></>}
                  </div>
                </div>
              )}
              {isAnsweringStage && (
                <p className="text-sm text-[var(--methus-muted)]" role="status">
                  {flowMode === "answering_written" ? "Đã nhập lời giải" : "Đã chọn đáp án"} {answeredCount}/{questions.length} câu
                </p>
              )}
              {isVivaStage && viva?.current && vivaQuestion && (
                <VivaQuestion
                  key={`${viva.section ?? "legacy"}-${viva.revision}`}
                  progress={viva}
                  question={vivaQuestion}
                  selected={
                    vivaQuestion.submission_type === "written"
                      ? readWrittenText(attempt?.written_answers?.[vivaQuestion.id])
                      : attempt?.objective_result?.items?.[vivaQuestion.id]?.selected
                  }
                  sympySummary={attempt?.section_sympy_results?.written?.[vivaQuestion.id]}
                  disabled={busy || !detail.canWrite}
                  reload={() => void execute(() => open(exam.id))}
                  submit={submitCurrentVivaTurn}
                />
              )}
              {isVivaStage && !viva?.current && (
                <p role="status">Chưa tải được lượt vấn đáp. Mở lại kíp thi để tiếp tục.</p>
              )}
              {isAnsweringStage &&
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
                    {q.submission_type === "true_false" && q.options && !Array.isArray(q.options) ? (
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
                    ) : q.submission_type !== "written" ? (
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
                      <div className="space-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#161514] bg-white px-3 py-1 text-xs font-bold">
                          {ocrBusyId === q.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                          {ocrBusyId === q.id ? "Đang đọc OCR..." : "Tải ảnh bài làm (OCR)"}
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="sr-only"
                            disabled={busy || ocrBusyId === q.id}
                            onChange={(e) => {
                              const files = e.target.files;
                              if (files && files.length > 0) {
                                void handleWrittenOcrUpload(q, files);
                              }
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {(writtenImages[q.id]?.length ?? 0) > 0 && (
                          <WrittenImageThumbnails
                            images={writtenImages[q.id]}
                            onZoom={setLightboxImage}
                            onRemove={(idx) => handleRemoveWrittenImage(q.id, idx)}
                            disabled={busy}
                          />
                        )}
                        {ocrNotices[q.id] && (
                          <p className="text-xs font-semibold text-[#92400E]">{ocrNotices[q.id].note}</p>
                        )}
                        <textarea
                          className={field}
                          rows={4}
                          aria-label={`Trả lời câu ${q.position}`}
                          value={scalarAnswer(answers[q.id])}
                          onChange={(event) =>
                            setAnswers((a) => ({
                              ...a,
                              [q.id]: event.target.value,
                            }))
                          }
                        />
                      </div>
                    )}
                  </fieldset>
                ))}
              {isAnsweringStage && (
                <button
                  className={primaryBtn}
                  disabled={
                    busy ||
                    !detail.canWrite ||
                    (flowMode === "answering_written" && stage === "viva_completed" && answeredCount !== questions.length)
                  }
                  onClick={submitCurrentAnsweringSection}
                >
                  {flowMode === "answering_mcq"
                    ? "Nộp Phần 1 & sang Vấn đáp P1"
                    : flowMode === "answering_tf"
                      ? "Nộp Phần 2 & sang Vấn đáp P2"
                      : flowMode === "answering_written"
                        ? "Nộp Tự luận & sang Vấn đáp P3"
                        : "Khóa câu trả lời và sang Vấn đáp AI"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
              {attempt && !active && <Result attempt={attempt} exam={exam} items={detail.items} onZoomImage={setLightboxImage} />}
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
      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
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

function TemplatePresetPicker({
  value,
  onSelect,
}: {
  value: ExamTemplateId;
  onSelect: (template: ExamTemplateId) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-[#161514]">Mẫu cấu trúc đề &amp; thang điểm</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {TEMPLATE_OPTIONS.map(({ id, subtitle }) => {
          const preset = EXAM_TEMPLATE_PRESETS[id];
          const picked = value === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={picked}
              onClick={() => onSelect(id)}
              className={`rounded-xl border px-3 py-2.5 text-left transition ${
                picked
                  ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                  : "border-[var(--methus-border)] bg-white text-[#161514] hover:border-[#161514]"
              }`}
            >
              <span className="block text-xs font-extrabold">{preset.label}</span>
              <span className="mt-0.5 block text-[11px] text-[#55585C]">{subtitle}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ScoringFields({
  scoring,
  onChange,
  error,
}: {
  scoring: Scoring;
  onChange?: (next: Scoring) => void;
  error?: boolean;
}) {
  const fields = Object.entries(scoringLabels) as [keyof Scoring, string][];
  const total = Number(
    (scoring.multiple_choice + scoring.true_false + scoring.written).toFixed(2)
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {fields.map(([kind, label]) => (
          <label key={kind} className="block text-xs font-bold">
            {label}
            <input
              type="number"
              name={kind}
              min="0"
              max="1000"
              step="0.01"
              value={onChange ? scoring[kind] : undefined}
              defaultValue={onChange ? undefined : scoring[kind]}
              onChange={
                onChange
                  ? (e) =>
                      onChange({
                        ...scoring,
                        [kind]: Number(e.target.value) || 0,
                      })
                  : undefined
              }
              aria-invalid={error ? true : undefined}
              className={`mt-1.5 ${field}`}
              required
            />
          </label>
        ))}
      </div>
      <p className="text-xs text-[var(--methus-muted)]">
        Tổng thang điểm: <strong className="text-[#161514]">{total}đ</strong> (cho phép 0đ với phần không có trong đề; VD chuyên đề 13đ, giữa kì 30đ, cuối kì 10đ).
      </p>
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

function VivaQuestion({ progress, question, selected, sympySummary, disabled, reload, submit }: {
  progress: VivaView;
  question: Question;
  selected?: ExamAnswer | null;
  sympySummary?: SympyItemSummary;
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
  const wrongSubItems = current.wrongSubItems ?? [];
  const stepGaps = current.stepGaps ?? sympySummary?.step_gaps ?? [];
  const sympyVerdict = current.sympyVerdict ?? sympySummary?.sympy_verdict;

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!disabled && answer.trim()) submit(answer, false); }}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--methus-muted)]" role="status">
        <span>
          {progress.orchestratorSummary
            ? `AI Orchestrator: ${progress.orchestratorSummary.mandatoryCount} câu bắt buộc + ${progress.orchestratorSummary.extraCount} câu kiểm tra sâu · `
            : progress.selectionSummary && progress.selectionSummary.selectedCount < progress.selectionSummary.totalObjective
              ? `Vấn đáp chọn lọc ${progress.selectionSummary.selectedCount}/${progress.selectionSummary.totalObjective} câu · `
              : ""}
          Đã hoàn thành {progress.completedItems}/{progress.totalItems} câu · {progress.revision} lượt đã lưu
        </span>
        {current.rationaleVi && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F2FFC4] px-2.5 py-0.5 font-semibold text-[#161514]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            {current.rationaleVi}
          </span>
        )}
      </div>

      {wrongSubItems.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-bold text-[#92400E]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            AI đang hỏi trực tiếp các ý Đúng/Sai làm chưa đúng:{" "}
            <strong className="underline">Ý {wrongSubItems.join(", ")}</strong>
          </span>
        </div>
      )}

      {question.submission_type === "written" && (sympyVerdict || stepGaps.length > 0) && (
        <div className="space-y-1.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-[#161514]">Kiểm chứng SymPy (Phần Tự luận):</span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-bold ${
                sympyVerdict === "verified_correct"
                  ? "bg-[#DCFCE7] text-[#166534]"
                  : sympyVerdict === "verified_incorrect"
                    ? "bg-[#FEE2E2] text-[#991B1B]"
                    : "bg-[#FEF3C7] text-[#92400E]"
              }`}
            >
              {sympyVerdict === "verified_correct"
                ? "Khớp đáp số SymPy"
                : sympyVerdict === "verified_incorrect"
                  ? "Đáp số chưa khớp SymPy"
                  : "Cần đối chiếu lập luận"}
            </span>
          </div>
          {sympySummary?.feedback_vi && (
            <p className="text-[#475569]">{sympySummary.feedback_vi}</p>
          )}
          {stepGaps.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 font-semibold text-[#991B1B]">
              {stepGaps.map((gap, i) => (
                <li key={i}>{gap}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <fieldset className="min-w-0 space-y-3 rounded-xl border border-[var(--methus-border)] bg-[var(--methus-bg)] p-4 sm:p-5">
        <legend className="rounded-full bg-[#161514] px-3 py-1 text-xs font-bold text-[#CBF71F]">
          Câu {question.position} · Tầng {current.tier}
        </legend>
        <h4 className="font-extrabold">{title[current.tier]}</h4>
        {current.tier === 1 && (
          <div className="rounded-lg bg-white p-3 text-sm">
            <LatexText text={question.problem_text} />
            {statements && <TrueFalseGroup questionId={question.id} statements={statements} selected={groupAnswer(selected)} />}
            {typeof selected === "string" && selected.trim() && (
              <p className="mt-2 whitespace-pre-wrap text-xs text-[#55585C]">
                <strong className="text-[#161514]">
                  {question.submission_type === "written" ? "Bài làm đã nộp: " : "Đã chọn: "}
                </strong>
                <LatexText
                  text={option ? option.text : selected}
                  prefix={question.submission_type === "multiple_choice" && option ? `${selected}. ` : undefined}
                />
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
        Câu bắt buộc AI vấn đáp 100% (dù SV đúng hay sai) · {selected.length}/{items.length} câu
      </summary>
      <p className="mt-2 text-xs text-[var(--methus-muted)]">
        Các câu được đánh dấu sẽ luôn nằm trong nhóm bắt buộc 100% của AI Orchestrator trên đề riêng/đề lớp (áp dụng cho cả Trắc nghiệm, Đúng/Sai và Tự luận). Ngoài ra mọi câu SV làm sai, bỏ trống hoặc hổng bước SymPy đều bắt buộc vấn đáp; giới hạn tối đa +3 câu chỉ áp dụng cho nhóm câu làm đúng còn lại.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const checked = selected.includes(item.id);
          const typeTag =
            item.submission_type === "true_false"
              ? "Đúng/Sai"
              : item.submission_type === "written"
                ? "Tự luận"
                : "Trắc nghiệm";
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
                <span className="flex flex-wrap items-center gap-1.5">
                  <strong>Câu {item.position}</strong>
                  <span className="rounded bg-[#E9EAE5] px-1.5 py-0.5 text-[10px] font-bold text-[#161514]">
                    {typeTag}
                  </span>
                </span>
                <span className="mt-0.5 line-clamp-1 block"><LatexText text={item.problem_text} /></span>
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
        Lưu danh sách câu bắt buộc 100%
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

function Result({
  attempt,
  exam,
  items,
  onZoomImage,
}: {
  attempt: Attempt;
  exam?: Exam;
  items?: Question[];
  onZoomImage?: (img: { imageUrl: string; fileName?: string }) => void;
}) {
  const examScale = getExamScale(exam);
  const verdicts = Object.values(attempt.viva_result ?? {});
  const scored = verdicts.flatMap((item) =>
    item.rubric_score == null ? [] : [item.rubric_score]
  );
  const computedPct = scored.length
    ? Math.round((scored.reduce((sum, n) => sum + n, 0) * 100) / scored.length)
    : null;
  const understandingPct =
    typeof attempt.understanding_pct === "number" && Number.isFinite(attempt.understanding_pct)
      ? Math.round(attempt.understanding_pct)
      : computedPct;
  const rawScore =
    typeof attempt.raw_total_score === "number"
      ? attempt.raw_total_score
      : attempt.objective_result?.points_earned ?? null;
  const sectionScores = attempt.objective_result?.sections;
  const sectionUnderstanding = attempt.section_understanding ?? {};
  const vivaFlags = Array.isArray(attempt.viva_flags) ? attempt.viva_flags : [];
  const writtenSympy = attempt.section_sympy_results?.written ?? {};
  const writtenAiTotal = Object.values(attempt.written_assessment ?? {})
    .map((w) => w.score)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .reduce((sum, v) => sum + v, 0);
  const hasWrittenAi = Object.values(attempt.written_assessment ?? {}).some((w) => w.score != null);
  const itemPosById = new Map((items ?? []).map((it) => [it.id, it.position]));

  return (
    <div className="space-y-4 rounded-[16px] bg-white p-4 text-sm text-[#161514]">
      {/* Two strictly separated primary metrics: Điểm làm bài gốc vs % Độ hiểu bài */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#161514] bg-[#F8F9F4] p-4">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#55585C]">
            1. Điểm làm bài gốc
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#161514]">
            {rawScore != null ? `${rawScore} / ${examScale}` : "Đang cập nhật"}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-[#55585C]">
            {sectionScores?.mcq && (
              <p>
                Phần 1 (Trắc nghiệm): <strong>{sectionScores.mcq.points_earned}/{sectionScores.mcq.points_possible}đ</strong> ({sectionScores.mcq.correct_count}/{sectionScores.mcq.total_count} câu)
              </p>
            )}
            {sectionScores?.true_false && (
              <p>
                Phần 2 (Đúng/Sai): <strong>{sectionScores.true_false.points_earned}/{sectionScores.true_false.points_possible}đ</strong> ({sectionScores.true_false.correct_count}/{sectionScores.true_false.total_count} câu)
              </p>
            )}
            {!sectionScores && attempt.objective_result && (
              <p>
                Khách quan: <strong>{attempt.objective_result.points_earned}/{attempt.objective_result.points_possible}đ</strong>
              </p>
            )}
            {hasWrittenAi && (
              <p>
                Phần 3 (AI SymPy đề xuất): <strong>{Number(writtenAiTotal.toFixed(2))}đ</strong>
              </p>
            )}
          </div>
          {attempt.final_score != null && (
            <p className="mt-2.5 rounded-xl bg-[#CBF71F] px-3 py-1.5 text-xs font-extrabold text-[#161514]">
              Điểm chốt chính thức: {attempt.final_score} / {examScale}
              {attempt.final_feedback ? ` · ${attempt.final_feedback}` : ""}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[#CBD5E1] bg-[#F2FFC4]/50 p-4">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#55585C]">
            2. % Độ hiểu bài (Vấn đáp AI)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#161514]">
            {understandingPct != null ? `${understandingPct}%` : "Chưa đủ dữ liệu"}
          </p>
          <p className="mt-1 text-[11px] text-[#55585C]">
            Chỉ số đánh giá hiểu thực chất — không trừ vào điểm làm bài gốc.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {sectionUnderstanding.mcq != null && (
              <span className="rounded-full bg-white px-2.5 py-0.5 font-bold">
                P1: {Math.round(sectionUnderstanding.mcq)}%
              </span>
            )}
            {sectionUnderstanding.true_false != null && (
              <span className="rounded-full bg-white px-2.5 py-0.5 font-bold">
                P2: {Math.round(sectionUnderstanding.true_false)}%
              </span>
            )}
            {sectionUnderstanding.written != null && (
              <span className="rounded-full bg-white px-2.5 py-0.5 font-bold">
                P3: {Math.round(sectionUnderstanding.written)}%
              </span>
            )}
          </div>
        </div>
      </div>

      {vivaFlags.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 text-xs">
          <p className="flex items-center gap-1.5 font-extrabold text-[#991B1B]">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Cờ chẩn đoán từ Vấn đáp AI ({vivaFlags.length})
          </p>
          <ul className="list-disc space-y-1 pl-5 text-[#7F1D1D]">
            {vivaFlags.map((flag, i) => (
              <li key={`${flag.itemId}-${flag.code}-${i}`}>{flag.messageVi}</li>
            ))}
          </ul>
        </div>
      )}

      {verdicts.length > 0 && (
        <details className="rounded-xl bg-[#F8F9F4] p-3 text-xs">
          <summary className="cursor-pointer font-bold text-[#161514]">
            Chi tiết nhận xét vấn đáp ({scored.length}/{verdicts.length} câu đã chấm)
          </summary>
          <div className="mt-2 space-y-1.5">
            {verdicts.map((item, index) => (
              <p key={index} className="text-[#55585C]">
                {item.student_response && `${item.student_response} · `}
                {item.feedback}
              </p>
            ))}
          </div>
        </details>
      )}

      {(attempt.viva_result || Object.keys(attempt.orchestrator_decisions ?? {}).length > 0) && (
        <VivaHistory attemptId={attempt.id} />
      )}

      {Object.entries(attempt.written_answers ?? {}).map(([id, rawAnswer]) => {
        const answerText = readWrittenText(rawAnswer);
        const images = readWrittenImages(rawAnswer);
        const sympy = writtenSympy[id];
        const pos = itemPosById.get(id);
        return (
          <div key={id} className="space-y-2 rounded-xl bg-[#F8F9F4] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-[#161514]">
                {pos ? `Bài tự luận Câu ${pos}` : "Bài tự luận"}
              </span>
              {sympy?.sympy_verdict && (
                <span
                  className={`rounded-full px-2 py-0.5 font-bold ${
                    sympy.sympy_verdict === "verified_correct"
                      ? "bg-[#DCFCE7] text-[#166534]"
                      : sympy.sympy_verdict === "verified_incorrect"
                        ? "bg-[#FEE2E2] text-[#991B1B]"
                        : "bg-[#FEF3C7] text-[#92400E]"
                  }`}
                >
                  SymPy: {sympy.sympy_verdict === "verified_correct" ? "Đúng" : sympy.sympy_verdict === "verified_incorrect" ? "Chưa khớp" : "Cần rà soát"}
                </span>
              )}
            </div>
            {images.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-[#55585C]">
                  Ảnh bài viết tay đã nộp ({images.length} trang · bấm vào ảnh để phóng to):
                </p>
                <WrittenImageThumbnails images={images} onZoom={onZoomImage} />
              </div>
            )}
            {answerText && (
              <p className="whitespace-pre-wrap font-medium text-[#161514]">{answerText}</p>
            )}
            <p className="text-[#55585C]">
              {attempt.written_assessment?.[id]?.feedback ?? sympy?.feedback_vi ?? "Chờ đánh giá"}
            </p>
            {attempt.written_assessment?.[id]?.score != null && (
              <p className="font-bold text-[#4D6300]">
                Điểm AI SymPy đề xuất: {attempt.written_assessment[id].score}
                {sympy?.max_points ? ` / ${sympy.max_points}` : ""}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function WrittenImageThumbnails({
  images,
  onZoom,
  onRemove,
  disabled,
}: {
  images: WrittenImageItem[];
  onZoom?: (img: { imageUrl: string; fileName?: string }) => void;
  onRemove?: (index: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {images.map((img, idx) => (
        <div
          key={`${img.storagePath ?? img.fileName}-${idx}`}
          className="group relative h-20 w-24 overflow-hidden rounded-xl border border-[#CBD5E1] bg-white"
        >
          <button
            type="button"
            onClick={() => onZoom?.({ imageUrl: img.imageUrl, fileName: img.fileName })}
            className="block h-full w-full focus:outline-none"
            title={`Phóng to ${img.fileName || `Trang ${idx + 1}`}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={img.imageUrl}
              alt={img.fileName || `Trang bài làm ${idx + 1}`}
              className="h-full w-full object-cover transition group-hover:scale-105"
            />
          </button>
          <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
            Trang {idx + 1}
          </span>
          {onRemove && (
            <button
              type="button"
              disabled={disabled}
              aria-label={`Xóa ảnh trang ${idx + 1}`}
              onClick={() => onRemove(idx)}
              className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white transition hover:bg-[#DC2626]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function ImageLightbox({
  image,
  onClose,
}: {
  image: { imageUrl: string; fileName?: string } | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [image, onClose]);

  if (!image) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.fileName || "Xem ảnh bài làm"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] max-w-[92vw] overflow-auto rounded-2xl bg-white p-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-4">
          <p className="truncate text-xs font-bold text-[#161514]">
            {image.fileName || "Ảnh bài làm tự luận"}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem ảnh"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E9EAE5] bg-white text-[#161514] hover:bg-[#F8F9F4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.imageUrl}
          alt={image.fileName || "Ảnh bài làm tự luận"}
          className="max-h-[78vh] w-auto rounded-xl object-contain"
        />
      </div>
    </div>
  );
}
