import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  SKIPPED_CORRECT_FEEDBACK,
  computeHistoricalErrorRates,
  inferAppliedSkillCount,
  selectVivaQuestions,
} from "../src/lib/services/viva-selection.mjs";
import { assessVivaTurn, planExamVivaItems, vivaView } from "../src/lib/services/exam-viva.ts";
import { buildSelectiveClassroomViva } from "../src/lib/services/classroom-viva.ts";

function makeExamFixture(correctPositions) {
  const correctSet = new Set(correctPositions);
  const items = Array.from({ length: 10 }, (_, idx) => ({
    id: `q${idx + 1}`,
    position: idx + 1,
    problem_text: `Bài toán số ${idx + 1}`,
    problem_latex: null,
  }));
  const context = Object.fromEntries(
    items.map((item) => [
      item.id,
      {
        correct: correctSet.has(item.position),
        reference: {
          topic: item.position === 8 ? "Giới hạn hàm hai biến" : "Giới hạn",
          // Give q9 the most skills (4), q7 moderate (2), others 1
          skill_ids:
            item.position === 9
              ? ["s1", "s2", "s3", "s4"]
              : item.position === 7
                ? ["s1", "s2"]
                : ["s1"],
        },
        viva: {
          question_id: `v-${item.id}`,
          prompt_text: `Giải thích câu ${item.position}`,
        },
      },
    ])
  );
  return { items, context };
}

test("a legacy attempt with saved turns keeps its original full set", () => {
  const { items, context } = makeExamFixture([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const savedState = { selectedItems: null, turns: [{ itemId: "q1", tier: 1 }] };
  assert.deepEqual(planExamVivaItems(items, context, { savedState }).selectedIds, items.map(({ id }) => id));
  assert.deepEqual(planExamVivaItems(items, context, { savedState: { ...savedState, selectedItems: ["q1", "q7", "q9"] } }).selectedIds, ["q1", "q7", "q9"]);
});

test("AC2: 100% correct selects a small prioritized subset (never empty, never 10/10) using all 3 criteria", () => {
  const { items, context } = makeExamFixture([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const historicalErrors = computeHistoricalErrorRates([
    { q1: true, q2: true, q3: false, q4: true, q5: false, q6: true, q7: true, q8: true, q9: true, q10: true },
    { q1: true, q2: true, q3: false, q4: true, q5: true, q6: true, q7: true, q8: true, q9: true, q10: true },
  ]);
  // Criteria: q2 is lecturer focus; q3 has 100% historical error rate; q9 has 4 skills
  const plan = planExamVivaItems(items, context, {
    focusItemIds: ["q2"],
    historicalErrors,
  });

  assert.equal(plan.selectedIds.length, 3);
  assert.ok(plan.selectedIds.length > 0 && plan.selectedIds.length < 10);
  assert.deepEqual(plan.selectedIds, ["q2", "q3", "q9"]);
  assert.equal(plan.skippedCorrectIds.length, 7);
});

test("AC2: partial wrong asks 100% of wrong/blank + capped prioritized correct items", () => {
  // Wrong/blank: q1, q4, q6 (3 wrong); Correct: remaining 7
  const { items, context } = makeExamFixture([2, 3, 5, 7, 8, 9, 10]);
  const plan = planExamVivaItems(items, context, {
    focusItemIds: ["q10"],
    historicalErrors: {}, // No history -> smoothly falls back to focus + multi-skill
  });

  // All 3 wrong must be selected
  for (const wrongId of ["q1", "q4", "q6"]) {
    assert.ok(plan.selectedIds.includes(wrongId), `Missing wrong item ${wrongId}`);
  }
  // Plus top 2 correct: q10 (focus) and q9 (4 skills)
  assert.deepEqual(plan.selectedIds, ["q1", "q4", "q6", "q9", "q10"]);
  assert.equal(plan.skippedCorrectIds.length, 5);
});

test("AC2: 100% wrong asks all 10/10 wrong items", () => {
  const { items, context } = makeExamFixture([]);
  const plan = planExamVivaItems(items, context);
  assert.equal(plan.selectedIds.length, 10);
  assert.equal(plan.skippedCorrectIds.length, 0);
});

test("AC3: selective exam viva finishes after last selected item and marks unselected correct items cleanly (never 0%)", async (t) => {
  const originalEnv = [process.env.AI_SERVICE_URL, process.env.AI_SERVICE_KEY];
  process.env.AI_SERVICE_URL = "https://fake.invalid";
  process.env.AI_SERVICE_KEY = "test-key";
  t.after(() => {
    for (const [idx, key] of ["AI_SERVICE_URL", "AI_SERVICE_KEY"].entries()) {
      if (originalEnv[idx] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[idx];
    }
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const input = JSON.parse(options.body);
    if (url.endsWith("/generate")) {
      return Response.json({
        ok: true,
        data: {
          session_id: input.session_id,
          submission_id: input.submission_id,
          tier2: { question_id: `var-${input.submission_id}`, prompt_latex: "Biến thể", verify_type: "limit" },
        },
      });
    }
    return Response.json({
      ok: true,
      data: {
        session_id: input.session_id,
        tier: input.tier,
        question_id: input.question_id,
        verdict: "pass",
        normalized_score: 0.9,
        feedback_for_student: "Tốt",
        grader: "gemini_only",
        should_trigger_tier3: false,
      },
    });
  });

  const { items, context } = makeExamFixture([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const plan = planExamVivaItems(items, context, { focusItemIds: ["q2", "q5"] });
  assert.equal(plan.selectedIds.length, 3);

  let state = { turns: [], pending: null, selectedItems: plan.selectedIds };
  let finalResults = null;
  for (const itemId of plan.selectedIds) {
    for (const tier of [1, 2]) {
      const view = vivaView(items, context, state, plan.selectedIds);
      assert.equal(view.totalItems, 3);
      assert.equal(view.current.itemId, itemId);
      assert.equal(view.current.tier, tier);
      const out = await assessVivaTurn({
        attemptId: "att-1",
        subject: "calculus_1",
        items,
        context,
        state,
        current: view.current,
        answer: "Lập luận đúng",
        selectedItemIds: plan.selectedIds,
      });
      state = {
        turns: [...state.turns, { ...out.turn, savedAt: new Date().toISOString() }],
        pending: out.pending,
        selectedItems: plan.selectedIds,
      };
      if (out.results) finalResults = out.results;
    }
  }

  // Must finish after 6 turns (3 selected items x 2 tiers) and still provide all 10 keys for methus_exam_record_viva
  assert.equal(state.turns.length, 6);
  assert.ok(finalResults);
  assert.equal(Object.keys(finalResults).length, 10);
  for (const id of plan.selectedIds) {
    assert.equal(finalResults[id].verdict, "pass");
    assert.equal(finalResults[id].rubric_score, 0.9);
  }
  for (const skippedId of plan.skippedCorrectIds) {
    assert.equal(finalResults[skippedId].verdict, "unverified");
    assert.equal(finalResults[skippedId].rubric_score, null);
    assert.equal(finalResults[skippedId].feedback, SKIPPED_CORRECT_FEEDBACK);
  }
});

test("AC4: classroom selective viva applies same 3 criteria and preserves backward compatibility for legacy questions", () => {
  // Verify backward-compatible optional isFocus/skills handling in exam.ts
  const examModelSrc = fs.readFileSync(path.resolve("src/lib/models/exam.ts"), "utf8");
  assert.ok(examModelSrc.includes("isFocus?: boolean"));
  assert.ok(examModelSrc.includes("isFocus: map.isFocus === true || map.is_focus === true"));

  // Legacy question without isFocus or skills works seamlessly
  const legacyQuestions = Array.from({ length: 8 }, (_, idx) => ({
    number: idx + 1,
    question: idx === 6
      ? "Khảo sát giới hạn, đạo hàm, liên tục và tiệm cận của hàm số"
      : `Câu hỏi số ${idx + 1}`,
    type: "singleChoice",
    options: [
      { label: "A", text: "Đúng", isCorrect: true },
      { label: "B", text: "Sai", isCorrect: false },
    ],
  }));
  const legacyRes = buildSelectiveClassroomViva({
    questions: legacyQuestions,
    answers: Object.fromEntries(legacyQuestions.map((q) => [String(q.number), "A"])),
    trueFalseAnswers: {},
  });
  assert.equal(legacyRes.items.length, 3);
  assert.ok(legacyRes.items.some((it) => it.sourceQuestionNumber === 7));

  const questions = legacyQuestions.map((q) => ({ ...q, isFocus: q.number === 2 }));

  // Case 1: 100% correct -> asks small subset prioritized by focus (q2), historical wrong rate (q4), multi-skill (q7)
  const allCorrectAnswers = Object.fromEntries(questions.map((q) => [String(q.number), "A"]));
  const resAllRight = buildSelectiveClassroomViva({
    questions,
    answers: allCorrectAnswers,
    trueFalseAnswers: {},
    historicalErrors: { "4": { wrongRate: 0.9, sampleCount: 5 } },
  });
  assert.equal(resAllRight.items.length, 3);
  assert.deepEqual(
    resAllRight.items.map((it) => it.sourceQuestionNumber),
    [2, 4, 7]
  );

  // Case 2: 2 wrong (q1, q8) -> asks both wrong as convert_essay + top 2 correct (q2 focus, q4 high error rate)
  const partialAnswers = { ...allCorrectAnswers, "1": "B", "8": "" };
  const resPartial = buildSelectiveClassroomViva({
    questions,
    answers: partialAnswers,
    trueFalseAnswers: {},
    historicalErrors: { "4": { wrongRate: 0.9, sampleCount: 5 } },
  });
  const wrongNums = resPartial.items.filter((it) => it.mode === "convert_essay").map((it) => it.sourceQuestionNumber);
  const rightNums = resPartial.items.filter((it) => it.mode === "repeat_objective").map((it) => it.sourceQuestionNumber);
  assert.deepEqual(wrongNums, [1, 8]);
  assert.deepEqual(rightNums, [2, 4]);

  // Case 3: 100% wrong -> all 8 asked as convert_essay
  const allWrongAnswers = Object.fromEntries(questions.map((q) => [String(q.number), "B"]));
  const resAllWrong = buildSelectiveClassroomViva({
    questions,
    answers: allWrongAnswers,
    trueFalseAnswers: {},
  });
  assert.equal(resAllWrong.items.length, 8);
  assert.ok(resAllWrong.items.every((it) => it.mode === "convert_essay"));
});

test("AC7: classroom /api/ai/grade route never interpolates studentName into Gemini prompt and scrubs PII", () => {
  const gradeRoute = fs.readFileSync(
    path.resolve("src/app/api/ai/grade/route.ts"),
    "utf8"
  );
  assert.ok(!gradeRoute.includes("Sinh viên: ${body.studentName}"));
  assert.ok(!gradeRoute.includes("${body.studentName}"));
  assert.ok(gradeRoute.includes("scrubPiiForAi"));

  const workspace = fs.readFileSync(
    path.resolve("src/components/lecturer/SubmissionGradingWorkspace.tsx"),
    "utf8"
  );
  assert.ok(!workspace.includes("studentName: params.studentName"));
});

test("inferAppliedSkillCount and selectVivaQuestions edge cases", () => {
  assert.ok(inferAppliedSkillCount({ questionText: "Tính giới hạn, đạo hàm và tích phân" }) >= 3);
  assert.equal(inferAppliedSkillCount({ skillIds: ["a", "b", "a"] }), 2);
  const single = selectVivaQuestions([{ id: "only", position: 1, isCorrect: true, skillCount: 1 }]);
  assert.deepEqual(single.selectedIds, ["only"]);
});
