import assert from "node:assert/strict";
import test from "node:test";
import { decodeFastApiOcr, ocrSubject, ownedEssayObjectKey } from "../src/lib/services/handwriting-ocr.ts";

test("accepts only relative essay keys in the signed-in student's folder", () => {
  const path = "assignment/student-a/essay_q11_p1_123456_id_photo.jpg";
  assert.equal(ownedEssayObjectKey(path, "student-a"), path);
  for (const rejected of [path.replace("student-a", "student-b"), "https://other.test/a.jpg", "../student-a/essay_q1_photo.jpg",
    "assignment/student-a/../essay_q11_photo.jpg", "assignment/student-a/essay_q11_photo.jpg?token=abc"]) {
    assert.equal(ownedEssayObjectKey(rejected, "student-a"), null);
  }
});

test("retains manual review and its highlighted symbol from FastAPI", () => {
  const data = decodeFastApiOcr({ ok: true, data: { overall_confidence: 0.99, final_answer_needs_check: true,
    steps: [{ latex: "x=-2", needs_user_check: true }], quality_warning: "Rà dấu trừ" } });
  assert.equal(data.needsReview, true);
  assert.equal(data.warning, "Rà dấu trừ");
  assert.equal(data.highlightSnippet, "x=-2");
});

test("asks for manual input for blurry pictures and keeps the old flow for unavailable service", () => {
  const blurry = decodeFastApiOcr({ ok: false, error: { code: "OCR_IMAGE_BLURRY" } });
  assert.equal(blurry.needsReview, true);
  assert.equal(blurry.ocrText, "");
  assert.equal(decodeFastApiOcr({ ok: false, error: { code: "AI_NOT_CONFIGURED" } }), null);
  assert.equal(ocrSubject(undefined, "Đại số tuyến tính", "Tìm m"), "linear_algebra");
});
