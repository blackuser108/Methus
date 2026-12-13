import { EXAM_TEMPLATE_PRESETS, type ExamTemplateId } from "./viva-selection.mjs";

export const MAX_EXAM_IMPORT_BYTES = 512 * 1024;
export const MAX_EXAM_IMPORT_ITEMS = 100;

export type ImportedSubmissionType = "multiple_choice" | "true_false" | "written";

export type ImportedExamItem = {
  code?: string;
  title?: string;
  submission_type: ImportedSubmissionType;
  problem_text: string;
  problem_latex?: string | null;
  options: unknown;
  answer: string | null;
  points?: number | null;
  expected_answer_sympy?: string | null;
  rubric_steps?: unknown;
  core_viva_prompts?: unknown;
  reference: Record<string, unknown>;
};

const VALID_TYPES = new Set<ImportedSubmissionType>([
  "multiple_choice",
  "true_false",
  "written",
]);

function inferSubmissionType(
  raw: Record<string, unknown>,
  index: number,
  total: number
): ImportedSubmissionType | null {
  const explicit = typeof raw.submission_type === "string" ? raw.submission_type.trim() : "";
  if (VALID_TYPES.has(explicit as ImportedSubmissionType)) {
    return explicit as ImportedSubmissionType;
  }
  if (explicit) return null;

  // Legacy 13-item format without submission_type
  if (total === 13) {
    if (index < 5) return "multiple_choice";
    if (index < 10) return "true_false";
    return "written";
  }

  // Infer from options structure for flexible templates
  if (raw.options === null || raw.options === undefined) return "written";
  if (typeof raw.options === "object" && !Array.isArray(raw.options)) {
    const obj = raw.options as Record<string, unknown>;
    if (Array.isArray(obj.statements)) return "true_false";
  }
  if (Array.isArray(raw.options)) {
    const labels = new Set(
      raw.options
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === "object"))
        .map((o) => String(o.label ?? "").toLowerCase())
    );
    if (labels.size === 2 && labels.has("true") && labels.has("false")) {
      return "true_false";
    }
    if (raw.options.length >= 2) return "multiple_choice";
  }
  return null;
}

function isValidOptionalObjectOrArray(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return typeof value === "object";
}

export function readExamImport(input: unknown): ImportedExamItem[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_EXAM_IMPORT_ITEMS) {
    return null;
  }

  const normalized: ImportedExamItem[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;

    if (typeof item.problem_text !== "string" || !item.problem_text.trim() || item.problem_text.trim().length > 4000) {
      return null;
    }
    if (item.problem_latex !== undefined && item.problem_latex !== null) {
      if (typeof item.problem_latex !== "string" || item.problem_latex.length > 4000) return null;
    }
    if (!item.reference || typeof item.reference !== "object" || Array.isArray(item.reference)) {
      return null;
    }

    const submissionType = inferSubmissionType(item, i, input.length);
    if (!submissionType) return null;

    if (submissionType === "written") {
      if (item.options !== undefined && item.options !== null) return null;
      if (item.answer !== undefined && item.answer !== null) return null;
    } else {
      if (!Object.hasOwn(item, "options") || item.options === null || typeof item.options !== "object") {
        return null;
      }
      if (Array.isArray(item.options)) {
        if (typeof item.answer !== "string" || !item.answer.trim()) return null;
      } else {
        // Grouped T/F expects answer === null and reference.group_answers
        if (item.answer !== undefined && item.answer !== null) return null;
      }
    }

    if (item.points !== undefined && item.points !== null) {
      if (typeof item.points !== "number" || !Number.isFinite(item.points) || item.points <= 0 || item.points > 1000) {
        return null;
      }
    }
    if (item.expected_answer_sympy !== undefined && item.expected_answer_sympy !== null) {
      if (typeof item.expected_answer_sympy !== "string" || item.expected_answer_sympy.length > 1000) {
        return null;
      }
    }
    if (!isValidOptionalObjectOrArray(item.rubric_steps) || !isValidOptionalObjectOrArray(item.core_viva_prompts)) {
      return null;
    }

    normalized.push({
      ...(typeof item.code === "string" && item.code.trim() ? { code: item.code.trim() } : {}),
      ...(typeof item.title === "string" && item.title.trim() ? { title: item.title.trim() } : {}),
      submission_type: submissionType,
      problem_text: item.problem_text.trim(),
      ...(item.problem_latex !== undefined ? { problem_latex: item.problem_latex as string | null } : {}),
      options: submissionType === "written" ? null : item.options,
      answer: submissionType === "written" ? null : (item.answer as string | null) ?? null,
      ...(typeof item.points === "number" ? { points: item.points } : {}),
      ...(typeof item.expected_answer_sympy === "string" && item.expected_answer_sympy.trim()
        ? { expected_answer_sympy: item.expected_answer_sympy.trim() }
        : {}),
      ...(item.rubric_steps !== undefined && item.rubric_steps !== null ? { rubric_steps: item.rubric_steps } : {}),
      ...(item.core_viva_prompts !== undefined && item.core_viva_prompts !== null
        ? { core_viva_prompts: item.core_viva_prompts }
        : {}),
      reference: item.reference as Record<string, unknown>,
    });
  }

  const bytes = new TextEncoder().encode(JSON.stringify(normalized)).length;
  return bytes <= MAX_EXAM_IMPORT_BYTES ? normalized : null;
}

export function summarizeImportedExam(items: ImportedExamItem[]) {
  let multiple_choice = 0;
  let true_false = 0;
  let written = 0;
  for (const item of items) {
    if (item.submission_type === "multiple_choice") multiple_choice += 1;
    else if (item.submission_type === "true_false") true_false += 1;
    else written += 1;
  }
  const inferredTemplate: ExamTemplateId =
    multiple_choice === 0 && true_false === 0 && written > 0
      ? "final"
      : written === 0 && multiple_choice > 0
        ? "midterm"
        : "topic";
  const preset = EXAM_TEMPLATE_PRESETS[inferredTemplate];
  const recommendedScoring = {
    multiple_choice:
      multiple_choice > 0
        ? inferredTemplate === "midterm"
          ? multiple_choice * 2
          : multiple_choice
        : 0,
    true_false:
      true_false > 0
        ? inferredTemplate === "midterm"
          ? true_false * 2
          : true_false
        : 0,
    written:
      written > 0
        ? inferredTemplate === "final"
          ? preset.scoring.written
          : written
        : 0,
  };
  const recommendedScale = Number(
    (
      recommendedScoring.multiple_choice +
      recommendedScoring.true_false +
      recommendedScoring.written
    ).toFixed(2)
  );
  return {
    counts: { multiple_choice, true_false, written },
    inferredTemplate,
    recommendedScoring,
    recommendedScale,
  };
}

export function examImportTemplate(template: ExamTemplateId = "topic"): ImportedExamItem[] {
  const rubric = [
    { criterion_id: "reasoning", description: "Thay bằng tiêu chí đánh giá lập luận.", max_score: 1 },
  ];
  const viva = {
    correct: { prompt_text: "Thay bằng câu hỏi kiểm tra cách làm khi trả lời đúng.", rubric },
    incorrect: { prompt_text: "Thay bằng câu hỏi tìm điểm sai trong cách làm.", rubric },
  };
  const preset = EXAM_TEMPLATE_PRESETS[template] ?? EXAM_TEMPLATE_PRESETS.topic;
  const items: ImportedExamItem[] = [];
  let pos = 1;

  for (let i = 0; i < preset.mcqCount; i += 1, pos += 1) {
    items.push({
      submission_type: "multiple_choice",
      problem_text: `Câu ${pos} (Trắc nghiệm). Nhập đề bài tại đây.`,
      options: ["A", "B", "C", "D"].map((label) => ({ label, text: `Nhập phương án ${label}` })),
      answer: "A",
      points: preset.mcqCount > 0 ? Number((preset.scoring.multiple_choice / preset.mcqCount).toFixed(2)) : undefined,
      reference: { solution: "Thay bằng lời giải chuẩn.", rubric, viva },
    });
  }

  for (let i = 0; i < preset.tfCount; i += 1, pos += 1) {
    items.push({
      submission_type: "true_false",
      problem_text: `Câu ${pos} (Đúng/Sai - chấm cả câu). Nhập đề bài tại đây.`,
      options: {
        statements: ["A", "B", "C", "D", "E"].map((label) => ({
          label,
          text: `Nhập mệnh đề ${label}`,
        })),
      },
      answer: null,
      points: preset.tfCount > 0 ? Number((preset.scoring.true_false / preset.tfCount).toFixed(2)) : undefined,
      reference: {
        solution: "Thay bằng lời giải chuẩn cho cả 5 ý A-E.",
        rubric,
        group_answers: { A: "true", B: "false", C: "true", D: "false", E: "true" },
      },
    });
  }

  for (let i = 0; i < preset.writtenCount; i += 1, pos += 1) {
    items.push({
      submission_type: "written",
      problem_text: `Câu ${pos} (Tự luận). Nhập đề bài tại đây.`,
      options: null,
      answer: null,
      points: preset.writtenCount > 0 ? Number((preset.scoring.written / preset.writtenCount).toFixed(2)) : undefined,
      expected_answer_sympy: "",
      rubric_steps: [
        { step_id: "s1", description: "Nêu điều kiện hoặc công thức áp dụng", points: 0.5 },
        { step_id: "s2", description: "Biến đổi và rút gọn ra đáp số cuối cùng", points: 0.5 },
      ],
      reference: { solution: "Thay bằng lời giải chuẩn.", rubric },
    });
  }

  return items;
}
