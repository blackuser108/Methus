export const MAX_EXAM_IMPORT_BYTES = 150 * 1024;

export function readExamImport(input: unknown) {
  if (!Array.isArray(input) || input.length !== 13) return null;
  if (!input.every((item) => item && typeof item === "object" && !Array.isArray(item) &&
      typeof item.problem_text === "string" && item.problem_text.trim() &&
      Object.hasOwn(item, "options") && Object.hasOwn(item, "answer") &&
      item.reference && typeof item.reference === "object" && !Array.isArray(item.reference))) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(input)).length;
  return bytes <= MAX_EXAM_IMPORT_BYTES ? input : null;
}

export function examImportTemplate() {
  const rubric = [{ criterion_id: "reasoning", description: "Thay bằng tiêu chí đánh giá lập luận.", max_score: 1 }];
  const viva = {
    correct: { prompt_text: "Thay bằng câu hỏi kiểm tra cách làm khi trả lời đúng.", rubric },
    incorrect: { prompt_text: "Thay bằng câu hỏi tìm điểm sai trong cách làm.", rubric },
  };
  return Array.from({ length: 13 }, (_, index) => ({
    problem_text: `Câu ${index + 1}. Nhập đề bài tại đây.`,
    options: index < 5
      ? ["A", "B", "C", "D"].map((label) => ({ label, text: `Nhập phương án ${label}` }))
      : index < 10
        ? [{ label: "true", text: "Đúng" }, { label: "false", text: "Sai" }]
        : null,
    answer: index < 5 ? "A" : index < 10 ? "true" : null,
    reference: { solution: "Thay bằng lời giải chuẩn.", rubric, ...(index < 10 ? { viva } : {}) },
  }));
}
