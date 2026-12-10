export function ownedEssayObjectKey(value: unknown, userId: string): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  const parts = value.split("/");
  if (parts.length !== 3 || parts[1] !== userId) return null;
  const [assignment, , file] = parts;
  return /^[a-zA-Z0-9_-]+$/.test(assignment) &&
    /^(?:essay|viva)_q\d+_[a-zA-Z0-9._-]+$/.test(file) ? value : null;
}

export function ocrSubject(hint: unknown, topic: string, question: string) {
  if (hint === "calculus_1" || hint === "linear_algebra") return hint;
  return /đại số|ma trận|định thức|vectơ|véc.tơ|tuyến tính|không gian con|số phức|chéo hóa|matrix|\brank\b|\bdet\b/i.test(`${topic} ${question}`)
    ? "linear_algebra" : "calculus_1";
}

export type FastApiOcrEnvelope = {
  ok?: boolean;
  error?: { code?: string };
  data?: {
    steps?: Array<{ latex?: string; text_note?: string; needs_user_check?: boolean }>;
    final_answer_latex?: string | null;
    quality_warning?: string | null;
    overall_confidence?: number | null;
    needs_manual_confirm?: boolean;
    final_answer_needs_check?: boolean;
  };
};

export function decodeFastApiOcr(response: FastApiOcrEnvelope) {
  if (response.error?.code === "OCR_IMAGE_BLURRY" || response.error?.code === "OCR_NO_MATH_FOUND") {
    const warning = response.error.code === "OCR_IMAGE_BLURRY"
      ? "Ảnh quá mờ. Hãy chụp lại hoặc nhập bản gõ thủ công."
      : "Chưa đọc được lời giải trong ảnh. Hãy chọn đúng ảnh hoặc nhập bản gõ thủ công.";
    return { provider: "methus_fastapi", ocrText: "", confidence: 0, needsReview: true,
      warning, highlightSnippet: null, qualityNote: warning };
  }
  const data = response.data;
  if (!response.ok || !data || !Array.isArray(data.steps)) return null;
  const lines = data.steps.map((step) => step.latex?.trim() || step.text_note?.trim() || "").filter(Boolean);
  const final = data.final_answer_latex?.trim();
  if (final && !lines.some((line) => line.endsWith(final))) lines.push(`Đáp số: ${final}`);
  const confidence = typeof data.overall_confidence === "number" && Number.isFinite(data.overall_confidence)
    ? Math.round(Math.min(1, Math.max(0, data.overall_confidence)) * 100) : 0;
  const needsReview = !lines.length || confidence < 88 || Boolean(data.needs_manual_confirm ||
    data.final_answer_needs_check || data.steps.some((step) => step.needs_user_check));
  return {
    provider: "methus_fastapi", ocrText: lines.join("\n"), confidence, needsReview,
    warning: data.quality_warning || (needsReview ? "Hãy rà lại bản gõ trước khi xác nhận." : null),
    highlightSnippet: data.steps.find((step) => step.needs_user_check && step.latex)?.latex || null,
    qualityNote: `Độ tin cậy OCR ${confidence}%`,
  };
}
