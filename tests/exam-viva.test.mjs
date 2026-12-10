import assert from "node:assert/strict";
import test from "node:test";
import { assessVivaTurn, formatVivaPrompt, readVivaInput, vivaView, VivaUnavailable } from "../src/lib/services/exam-viva.ts";

const items = ["q1", "q2"].map((id) => ({ id, problem_text: "Giới hạn hàm hai biến", problem_latex: null }));
const context = {
  q1: { correct: true, viva: { question_id: "correct-q1", prompt_text: "Vì sao cách làm đúng?" } },
  q2: { correct: false, viva: { question_id: "missed-q2", prompt_text: "Trình bày từng bước em đã làm." } },
};
const expected = "private variant solution";
const bankVariant = (id) => ({ question_id: id, prompt_latex: `Prompt ${id}`, verify_type: "condition", expected_answer_sympy: expected });

test("explicit skip and submitted answer are distinct", () => {
  const base = { revision: 0, itemId: "q1", tier: 1 };
  assert.equal(readVivaInput({ ...base, answer: " " }), null);
  assert.equal(readVivaInput({ ...base, answer: "text", skip: true }), null);
  assert.equal(readVivaInput({ ...base, answer: "a".repeat(4001) }), null);
  assert.deepEqual(readVivaInput({ ...base, answer: "", skip: true }), { ...base, answer: "" });
  assert.deepEqual(readVivaInput({ ...base, answer: " answer " }), { ...base, answer: "answer" });
});

test("formats raw math from the existing bank and preserves inline prompts", () => {
  assert.equal(formatVivaPrompt(String.raw`\text{Tìm } x^2`), String.raw`\[\text{Tìm } x^2\]`);
  assert.equal(formatVivaPrompt("Tìm $x^2$"), "Tìm $x^2$");
  assert.equal(formatVivaPrompt("Trình bày lập luận"), "Trình bày lập luận");
});

test("resumes from saved tiers, uses private answers, and finishes only after the last item's final tier", async (t) => {
  const originalEnv = [process.env.AI_SERVICE_URL, process.env.AI_SERVICE_KEY];
  process.env.AI_SERVICE_URL = "https://fake.invalid";
  process.env.AI_SERVICE_KEY = "test-key";
  t.after(() => {
    for (const [index, key] of ["AI_SERVICE_URL", "AI_SERVICE_KEY"].entries()) {
      if (originalEnv[index] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[index];
    }
  });
  const gradingCalls = [];
  let upstreamDown = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const input = JSON.parse(options.body);
    assert.equal(options.headers["X-AI-Service-Key"], "test-key");
    if (upstreamDown) return Response.json({ ok: false }, { status: 503 });
    if (url.endsWith("/generate")) {
      assert.match(input.problem_latex, /hai biến/);
      assert.equal(input.verify_status, input.submission_id === "q1" ? "verified_correct" : "verified_incorrect");
      return Response.json({ ok: true, data: {
        session_id: input.session_id, submission_id: input.submission_id, tier2: bankVariant(`variant-${input.submission_id}`),
      } });
    }
    assert.match(url, /\/evaluate$/);
    gradingCalls.push(input);
    const trigger = input.question_id === "variant-q1";
    const skipped = input.student_answer_text === "";
    return Response.json({ ok: true, data: {
      session_id: input.session_id, tier: input.tier, question_id: input.question_id,
      verdict: skipped ? "unverifiable" : trigger ? "partial" : "pass",
      normalized_score: skipped ? null : trigger ? 0.5 : 0.8,
      feedback_for_student: "Feedback", grader: skipped ? "none" : "gemini_only",
      should_trigger_tier3: trigger, tier3_reason_code: trigger ? "borderline_partial" : null,
      tier3_question: trigger ? bankVariant("followup-q1") : null,
    } });
  });
  let state = null;
  async function submit(itemId, tier, answer = "Reasoning") {
    const view = vivaView(items, context, state);
    assert.equal(view.current.itemId, itemId);
    assert.equal(view.current.tier, tier);
    assert.ok(!JSON.stringify(view).includes(expected));
    const result = await assessVivaTurn({ attemptId: "attempt", subject: "calculus_1", items, context, state, current: view.current, answer });
    assert.ok(!JSON.stringify(result.turn).includes(expected));
    state = {
      turns: [...(state?.turns ?? []), { ...result.turn, savedAt: new Date(Date.now() - 6000).toISOString() }],
      pending: result.pending,
    };
    return result;
  }

  assert.equal(vivaView(items, context, state).current.prompt, context.q1.viva.prompt_text);
  await submit("q1", 1);
  assert.equal(vivaView(items, context, state).revision, 1);
  upstreamDown = true;
  await assert.rejects(submit("q1", 2), VivaUnavailable);
  assert.equal(vivaView(items, context, state).revision, 1);
  upstreamDown = false;
  assert.equal((await submit("q1", 2)).results, null);
  assert.equal(gradingCalls.at(-1).expected_answer_sympy, expected);
  assert.equal(gradingCalls.at(-1).prior_tier1_verdict, "pass");
  assert.ok(gradingCalls.at(-1).session_elapsed_sec >= 6);
  assert.equal((await submit("q1", 3)).results, null);
  const next = vivaView(items, context, state);
  assert.equal(next.completedItems, 1);
  assert.equal(next.current.prompt, context.q2.viva.prompt_text);
  await submit("q2", 1, "");
  const final = await submit("q2", 2, "");
  assert.equal(final.results.q1.rubric_score, 0.6875);
  assert.equal(final.results.q2.rubric_score, null);
  assert.equal(final.results.q2.verdict, "unverified");
  assert.equal(vivaView(items, context, state).current, null);
});
