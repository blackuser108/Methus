import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  EXAM_TEMPLATE_PRESETS,
  enforceSectionVivaInvariants,
  planSectionVivaDeterministic,
} from "../src/lib/services/viva-selection.mjs";
import {
  computeSectionVivaOutcome,
  maskLecturerFocusInPlan,
  orchestrateSectionViva,
  readVivaInput,
  sealPending,
  stripPrivateOrchestratorDecisions,
  unsealPending,
} from "../src/lib/services/exam-viva.ts";
import {
  assessWrittenWithSympy,
  extractWrittenAnswerText,
} from "../src/lib/services/exam-assessment.ts";
import {
  examImportTemplate,
  readExamImport,
  summarizeImportedExam,
} from "../src/lib/services/exam-import.ts";

test("EXAM_TEMPLATE_PRESETS defines topic (13đ), midterm (30đ), and final (10đ)", () => {
  assert.equal(EXAM_TEMPLATE_PRESETS.topic.mcqCount, 5);
  assert.equal(EXAM_TEMPLATE_PRESETS.topic.tfCount, 5);
  assert.equal(EXAM_TEMPLATE_PRESETS.topic.writtenCount, 3);
  assert.equal(EXAM_TEMPLATE_PRESETS.topic.scoringScale, 13);
  assert.deepEqual(EXAM_TEMPLATE_PRESETS.topic.scoring, {
    multiple_choice: 5,
    true_false: 5,
    written: 3,
  });

  assert.equal(EXAM_TEMPLATE_PRESETS.midterm.mcqCount, 10);
  assert.equal(EXAM_TEMPLATE_PRESETS.midterm.tfCount, 5);
  assert.equal(EXAM_TEMPLATE_PRESETS.midterm.writtenCount, 0);
  assert.equal(EXAM_TEMPLATE_PRESETS.midterm.scoringScale, 30);
  assert.deepEqual(EXAM_TEMPLATE_PRESETS.midterm.scoring, {
    multiple_choice: 20,
    true_false: 10,
    written: 0,
  });

  assert.equal(EXAM_TEMPLATE_PRESETS.final.mcqCount, 0);
  assert.equal(EXAM_TEMPLATE_PRESETS.final.tfCount, 0);
  assert.equal(EXAM_TEMPLATE_PRESETS.final.writtenCount, 10);
  assert.equal(EXAM_TEMPLATE_PRESETS.final.flexibleWrittenCount, true);
  assert.equal(EXAM_TEMPLATE_PRESETS.final.scoringScale, 10);
  assert.deepEqual(EXAM_TEMPLATE_PRESETS.final.scoring, {
    multiple_choice: 0,
    true_false: 0,
    written: 10,
  });
});

test("100% lecturer focus lock in assigned/class scope (even 5 focus items > cap 3)", () => {
  const items = Array.from({ length: 10 }, (_, idx) => ({
    itemId: `q${idx + 1}`,
    code: `Q${idx + 1}`,
    isFocus: idx < 5, // 5 focus items
    studentCorrect: true,
    skillCount: 1,
  }));

  for (const bankScope of ["assigned", "class"]) {
    const plan = planSectionVivaDeterministic({
      sectionType: "mcq",
      bankScope,
      items,
      seriousSampleCount: 0,
      maxExtraQuestions: 3,
    });
    assert.equal(plan.mandatoryCount, 5);
    assert.equal(plan.extraCount, 3);
    assert.equal(plan.selectedIds.length, 8);
    for (let i = 1; i <= 5; i += 1) {
      const entry = plan.selectedItems.find((it) => it.itemId === `q${i}`);
      assert.ok(entry);
      assert.equal(entry.mandatory, true);
      assert.equal(entry.reason, "lecturer_mandatory");
    }
  }
});

test("shared bank ignores lecturer isFocus flags completely", () => {
  const items = Array.from({ length: 8 }, (_, idx) => ({
    itemId: `q${idx + 1}`,
    isFocus: idx < 5, // must be ignored on shared
    studentCorrect: true,
    skillCount: idx === 7 ? 4 : 1,
  }));

  const plan = planSectionVivaDeterministic({
    sectionType: "mcq",
    bankScope: "shared",
    items,
    seriousSampleCount: 0,
    maxExtraQuestions: 3,
  });

  assert.equal(plan.mandatoryCount, 0);
  assert.equal(plan.extraCount, 3);
  assert.ok(plan.selectedIds.includes("q8"));
  assert.ok(plan.selectedItems.every((it) => it.reason !== "lecturer_mandatory"));
});

test("100% wrong/blank items mandatory (5 wrong -> all 5 selected + up to 3 extra correct)", () => {
  const items = Array.from({ length: 10 }, (_, idx) => ({
    itemId: `q${idx + 1}`,
    isFocus: false,
    studentCorrect: idx >= 5,
    studentSkipped: idx === 4,
    skillCount: idx === 9 ? 3 : 1,
  }));

  const plan = planSectionVivaDeterministic({
    sectionType: "mcq",
    bankScope: "shared",
    items,
    seriousSampleCount: 5,
    maxExtraQuestions: 3,
  });

  assert.equal(plan.mandatoryCount, 5);
  assert.equal(plan.extraCount, 3);
  assert.equal(plan.selectedIds.length, 8);
  for (let i = 1; i <= 5; i += 1) {
    const entry = plan.selectedItems.find((it) => it.itemId === `q${i}`);
    assert.equal(entry.mandatory, true);
    assert.equal(entry.reason, "wrong_or_blank");
    assert.equal(entry.strategy, "diagnose_mistake");
  }
  // Extra 3 applied ONLY to remaining correct items (q6..q10), prioritizing multi-skill q10
  assert.ok(plan.selectedIds.includes("q10"));
  assert.equal(plan.skippedCorrectIds.length, 2);
});

test("historical error stats strictly gated on seriousSampleCount >= 10", () => {
  const items = [
    { itemId: "q1", studentCorrect: true, historicalWrongRate: 0.1, skillCount: 3 },
    { itemId: "q2", studentCorrect: true, historicalWrongRate: 0.1, skillCount: 3 },
    { itemId: "q3", studentCorrect: true, historicalWrongRate: 0.1, skillCount: 3 },
    { itemId: "q4", studentCorrect: true, historicalWrongRate: 0.95, skillCount: 1 },
  ];

  // < 10 serious samples -> statsEligible=false, statsUsed=false, q4's 95% rate ignored!
  const ineligible = planSectionVivaDeterministic({
    sectionType: "mcq",
    bankScope: "shared",
    items,
    seriousSampleCount: 9,
    maxExtraQuestions: 2,
  });
  assert.equal(ineligible.statsEligible, false);
  assert.equal(ineligible.statsUsed, false);
  assert.deepEqual(ineligible.selectedIds, ["q1", "q2"]);

  // >= 10 serious samples -> statsEligible=true, statsUsed=true, q4 jumps to #1!
  const eligible = planSectionVivaDeterministic({
    sectionType: "mcq",
    bankScope: "shared",
    items,
    seriousSampleCount: 10,
    maxExtraQuestions: 2,
  });
  assert.equal(eligible.statsEligible, true);
  assert.equal(eligible.statsUsed, true);
  assert.equal(eligible.selectedIds[0], "q4");
  assert.equal(eligible.selectedItems[0].reason, "high_historical_error");
  assert.equal(eligible.selectedItems[0].strategy, "similar_variant");
});

test("Part 2 true_false targets wrongSubItems strictly vs boundary probing for 5/5 correct", () => {
  const items = [
    { itemId: "tf1", studentCorrect: false, wrongSubItems: ["b", "D"], skillCount: 2 },
    { itemId: "tf2", studentCorrect: true, wrongSubItems: [], skillCount: 2 },
    { itemId: "tf3", studentCorrect: true, wrongSubItems: [], skillCount: 1 },
  ];

  const plan = planSectionVivaDeterministic({
    sectionType: "true_false",
    bankScope: "shared",
    items,
    seriousSampleCount: 0,
    maxExtraQuestions: 2,
  });

  const tf1 = plan.selectedItems.find((it) => it.itemId === "tf1");
  const tf2 = plan.selectedItems.find((it) => it.itemId === "tf2");
  assert.equal(tf1.mandatory, true);
  assert.equal(tf1.strategy, "target_wrong_sub_items");
  assert.deepEqual(tf1.wrongSubItems, ["B", "D"]);
  assert.equal(tf2.mandatory, false);
  assert.equal(tf2.strategy, "counterexample_or_boundary");
});

test("Part 3 written forces step-gap / sympy-incorrect mandatory with probe_ocr_step_gap", () => {
  const items = [
    { itemId: "w1", sympyStatus: "verified_incorrect", stepGaps: ["Sai dấu nguyên hàm"], skillCount: 2 },
    { itemId: "w2", sympyStatus: "verified_correct", stepGaps: [], studentCorrect: true, skillCount: 1 },
    { itemId: "w3", sympyStatus: "verified_correct", stepGaps: ["Thiếu kiểm tra điều kiện hội tụ"], skillCount: 2 },
  ];

  const plan = planSectionVivaDeterministic({
    sectionType: "written",
    bankScope: "assigned",
    items,
    seriousSampleCount: 0,
    maxExtraQuestions: 1,
  });

  assert.equal(plan.mandatoryCount, 2);
  assert.equal(plan.extraCount, 1);
  const w1 = plan.selectedItems.find((it) => it.itemId === "w1");
  const w3 = plan.selectedItems.find((it) => it.itemId === "w3");
  const w2 = plan.selectedItems.find((it) => it.itemId === "w2");
  assert.equal(w1.reason, "written_step_gap");
  assert.equal(w1.strategy, "probe_ocr_step_gap");
  assert.equal(w3.reason, "written_step_gap");
  assert.equal(w3.strategy, "probe_ocr_step_gap");
  assert.equal(w2.mandatory, false);
  assert.equal(w2.strategy, "probe_key_step");
});

test("enforceSectionVivaInvariants caps upstream extras to 3 and keeps 100% mandatory items", () => {
  const items = Array.from({ length: 8 }, (_, idx) => ({
    itemId: `q${idx + 1}`,
    isFocus: idx === 0,
    studentCorrect: idx > 1,
    skillCount: 1,
  }));
  // Malicious/buggy upstream tries to omit mandatory q1/q2 and pick 5 extra items
  const plan = enforceSectionVivaInvariants({
    sectionType: "mcq",
    bankScope: "assigned",
    items,
    seriousSampleCount: 3,
    maxExtraQuestions: 10, // hard capped to 3
    upstreamSelectedItems: [
      { item_id: "q3", strategy: "probe_key_step", reason: "high_historical_error" },
      { item_id: "q4", strategy: "probe_key_step", reason: "gemini_selected" },
      { item_id: "q5", strategy: "probe_key_step", reason: "gemini_selected" },
      { item_id: "q6", strategy: "probe_key_step", reason: "gemini_selected" },
      { item_id: "q7", strategy: "probe_key_step", reason: "gemini_selected" },
    ],
    orchestratorMode: "gemini_hybrid",
  });

  assert.equal(plan.mandatoryCount, 2);
  assert.equal(plan.extraCount, 3);
  assert.equal(plan.statsUsed, false);
  assert.deepEqual(plan.selectedIds, ["q1", "q2", "q3", "q4", "q5"]);
  assert.equal(plan.selectedItems[2].reason, "verify_mastery"); // stripped bogus high_historical_error when <10
});

test("orchestrateSectionViva falls back to deterministic planner when FastAPI is unavailable", async (t) => {
  const orig = [process.env.AI_SERVICE_URL, process.env.AI_SERVICE_KEY];
  process.env.AI_SERVICE_URL = "https://unreachable.invalid";
  process.env.AI_SERVICE_KEY = "k";
  t.after(() => {
    if (orig[0] === undefined) delete process.env.AI_SERVICE_URL;
    else process.env.AI_SERVICE_URL = orig[0];
    if (orig[1] === undefined) delete process.env.AI_SERVICE_KEY;
    else process.env.AI_SERVICE_KEY = orig[1];
  });
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("network down");
  });

  const plan = await orchestrateSectionViva({
    sectionType: "mcq",
    bankScope: "assigned",
    seriousSampleCount: 0,
    items: [
      { itemId: "q1", isFocus: true, studentCorrect: true, skillCount: 1 },
      { itemId: "q2", isFocus: false, studentCorrect: false, skillCount: 1 },
    ],
  });
  assert.equal(plan.orchestratorMode, "deterministic_fallback");
  assert.deepEqual(plan.selectedIds, ["q1", "q2"]);
});

test("computeSectionVivaOutcome emits possible_guess, broken_step, tf_sub_item_gap, essay_step_gap flags", () => {
  const items = [
    { id: "q1", code: "Q1", position: 1, problem_text: "A", problem_latex: null },
    { id: "q2", code: "Q2", position: 2, problem_text: "B", problem_latex: null },
  ];
  const plan = planSectionVivaDeterministic({
    sectionType: "true_false",
    bankScope: "shared",
    items: [
      { itemId: "q1", studentCorrect: true, wrongSubItems: [] },
      { itemId: "q2", studentCorrect: false, wrongSubItems: ["A", "C"] },
    ],
  });
  const outcome = computeSectionVivaOutcome({
    section: "true_false",
    items,
    context: {
      q1: { correct: true, wrong_sub_items: [] },
      q2: { correct: false, wrong_sub_items: ["A", "C"] },
    },
    turns: [
      {
        itemId: "q1",
        tier: 1,
        questionId: "v1",
        prompt: "p",
        answer: "không biết",
        score: 0.2,
        verdict: "fail",
        feedback: "Chưa đúng",
        grader: "gemini_only",
        savedAt: new Date().toISOString(),
      },
      {
        itemId: "q2",
        tier: 1,
        questionId: "v2",
        prompt: "p",
        answer: "nhầm",
        score: 0.3,
        verdict: "fail",
        feedback: "Hổng kiến thức",
        grader: "gemini_only",
        savedAt: new Date().toISOString(),
      },
    ],
    plan,
  });

  assert.equal(outcome.sectionUnderstandingPct, 25);
  const codes = outcome.vivaFlags.map((f) => f.code);
  assert.ok(codes.includes("possible_guess"));
  assert.ok(codes.includes("broken_step"));
  assert.ok(codes.includes("tf_sub_item_gap"));
});

test("sealPending / unsealPending encrypts expectedAnswer and stripPrivateOrchestratorDecisions hides _progress", () => {
  const sealed = sealPending({
    itemId: "q1",
    tier: 2,
    variant: { questionId: "v2", prompt: "Tính đạo hàm", verifyType: "derivative", expectedAnswer: "2*x" },
  });
  assert.equal(sealed.variant.expectedAnswer, undefined);
  assert.ok(sealed.variant.sealedExpectedAnswer);
  assert.ok(!JSON.stringify(sealed).includes("2*x"));
  const unsealed = unsealPending(sealed);
  assert.equal(unsealed.variant.expectedAnswer, "2*x");

  const stripped = stripPrivateOrchestratorDecisions({
    mcq: { mandatoryCount: 1, _progress: { turns: [], pending: sealed }, _writtenAiScore: 2 },
    _internal: "secret",
  });
  assert.equal(stripped._internal, undefined);
  assert.equal(stripped.mcq._progress, undefined);
  assert.equal(stripped.mcq.mandatoryCount, 1);
});

test("assessWrittenWithSympy calls /v1/essay/grade-sympy and parses structured step_gaps", async (t) => {
  const orig = [process.env.AI_SERVICE_URL, process.env.AI_SERVICE_KEY];
  process.env.AI_SERVICE_URL = "https://fake-sympy.invalid";
  process.env.AI_SERVICE_KEY = "test-key";
  t.after(() => {
    if (orig[0] === undefined) delete process.env.AI_SERVICE_URL;
    else process.env.AI_SERVICE_URL = orig[0];
    if (orig[1] === undefined) delete process.env.AI_SERVICE_KEY;
    else process.env.AI_SERVICE_KEY = orig[1];
  });
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.match(String(url), /\/v1\/essay\/grade-sympy$/);
    const body = JSON.parse(opts.body);
    assert.equal(body.expected_answer_sympy, "8/3");
    return Response.json({
      ok: true,
      data: {
        suggested_score: 0.75,
        max_points: 1,
        understanding_pct: 75,
        sympy_verdict: "verified_incorrect",
        step_checks: [{ step_id: "s1", status: "verified_correct", note: "Đổi biến đúng" }],
        step_gaps: ["Quên đổi cận tích phân"],
        feedback_vi: "Đổi biến đúng nhưng quên đổi cận.",
        recommended_viva_prompt: "Khi đặt u = sqrt(x+1), cận x=0..3 đổi sang u bằng bao nhiêu?",
        extracted_final_sympy: "4/3",
        grader_mode: "sympy+gemini",
      },
    });
  });

  const res = await assessWrittenWithSympy({
    attemptId: "att-1",
    questionId: "w1",
    subject: "calculus_1",
    questionText: "Tính tích phân",
    studentSolutionText: extractWrittenAnswerText({ ocr_text: "Đặt u = sqrt(x+1)... = 4/3" }),
    maxPoints: 1,
    expectedAnswerSympy: "8/3",
    rubricSteps: [{ step_id: "s1", description: "Đổi biến" }],
  });
  assert.equal(res.sympy_verdict, "verified_incorrect");
  assert.equal(res.suggested_score, 0.75);
  assert.deepEqual(res.step_gaps, ["Quên đổi cận tích phân"]);
  assert.match(res.recommended_viva_prompt, /cận/);
});

test("exam-import parses legacy 13-item, 15-item midterm, and 7/9-item final exams flexibly", () => {
  // Legacy 13-item without submission_type
  const legacy13 = examImportTemplate("topic").map((it) => {
    const clone = { ...it };
    delete clone.submission_type;
    return clone;
  });
  const parsedLegacy = readExamImport(legacy13);
  assert.ok(parsedLegacy);
  assert.equal(parsedLegacy.length, 13);
  assert.equal(parsedLegacy[0].submission_type, "multiple_choice");
  assert.equal(parsedLegacy[5].submission_type, "true_false");
  assert.equal(parsedLegacy[10].submission_type, "written");

  // 15-item midterm (10 MCQ + 5 T/F)
  const midterm15 = examImportTemplate("midterm");
  const parsedMidterm = readExamImport(midterm15);
  assert.ok(parsedMidterm);
  assert.equal(parsedMidterm.length, 15);
  const midSummary = summarizeImportedExam(parsedMidterm);
  assert.equal(midSummary.inferredTemplate, "midterm");
  assert.deepEqual(midSummary.counts, { multiple_choice: 10, true_false: 5, written: 0 });
  assert.equal(midSummary.recommendedScale, 30);

  // Flexible 7-item and 9-item final exams (100% written with SymPy keys)
  for (const count of [7, 9]) {
    const finalItems = examImportTemplate("final")
      .slice(0, count)
      .map((it, idx) => ({
        ...it,
        points: Number((10 / count).toFixed(2)),
        expected_answer_sympy: `x^${idx + 1}`,
        core_viva_prompts: ["Giải thích bước chính"],
      }));
    const parsedFinal = readExamImport(finalItems);
    assert.ok(parsedFinal);
    assert.equal(parsedFinal.length, count);
    assert.equal(parsedFinal[0].expected_answer_sympy, "x^1");
    const finSummary = summarizeImportedExam(parsedFinal);
    assert.equal(finSummary.inferredTemplate, "final");
    assert.equal(finSummary.counts.written, count);
    assert.equal(finSummary.recommendedScale, 10);
  }
});

test("SA-6 audit regression: sealPending fails closed in production without key & readVivaInput allows revision up to 299", (t) => {
  assert.deepEqual(
    readVivaInput({ revision: 299, itemId: "q1", tier: 1, answer: "ok" }),
    { revision: 299, itemId: "q1", tier: 1, answer: "ok" }
  );
  assert.equal(readVivaInput({ revision: 300, itemId: "q1", tier: 1, answer: "ok" }), null);

  const orig = [process.env.NODE_ENV, process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.AI_SERVICE_KEY];
  process.env.NODE_ENV = "production";
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.AI_SERVICE_KEY;
  t.after(() => {
    const keys = ["NODE_ENV", "SUPABASE_SERVICE_ROLE_KEY", "AI_SERVICE_KEY"];
    for (let i = 0; i < keys.length; i += 1) {
      if (orig[i] === undefined) delete process.env[keys[i]];
      else process.env[keys[i]] = orig[i];
    }
  });

  assert.throws(
    () =>
      sealPending({
        itemId: "q1",
        tier: 2,
        variant: { questionId: "v2", prompt: "P", verifyType: "limit", expectedAnswer: "1" },
      }),
    /Missing SUPABASE_SERVICE_ROLE_KEY or AI_SERVICE_KEY/
  );
});

test("SA-6 audit regression: /api/exams enforces section locks, atomic advance, exclude_attempt_id, and error checks", () => {
  const routeSrc = fs.readFileSync(path.resolve("src/app/api/exams/route.ts"), "utf8");
  assert.ok(routeSrc.includes('if (action === "objective")'));
  assert.ok(routeSrc.includes("examCheck.supportsSectionedDb || hasSectionLocks"));
  assert.ok(routeSrc.includes("methus_exam_section_viva_advance"));
  assert.ok(routeSrc.includes("p_next_progress: nextProgress"));
  assert.ok(!routeSrc.includes("p_next_progress: updatedSectionDecision"));
  assert.ok(routeSrc.includes('advRes.error.code === "40001"'));
  assert.ok(routeSrc.includes("p_exclude_attempt_id: excludeAttemptId"));
  assert.ok(routeSrc.includes("if (recordRes.error)"));
  assert.ok(routeSrc.includes("if (vivaUpd.error)"));
  assert.ok(routeSrc.includes("if (contextRes.error || !contextRes.data)"));
  assert.ok(routeSrc.includes("initializeSectionVivaState"));
  assert.ok(routeSrc.includes("sanitizeMaybeAttempt(result.data)"));

  const wsSrc = fs.readFileSync(path.resolve("src/components/exam/ExamWorkspace.tsx"), "utf8");
  assert.ok(wsSrc.includes('if (question.submission_type === "written")'));
  assert.ok(wsSrc.includes('return isSectionedAttempt ? "viva_written" : "finished"'));
  assert.ok(wsSrc.includes('item.status === "written_submitted" && Boolean(item.written_assessment) && !isSectionedAttempt'));
});

test("Graphify fixes: handwritten multi-image upload/lightbox, B05 essay-only final + all-or-nothing T/F, and lecturer focus masking", () => {
  // 1. Structured written answer with images extracts text / per-image ocrText cleanly
  assert.equal(
    extractWrittenAnswerText({
      text: "",
      ocr_text: "",
      images: [
        { imageUrl: "https://storage.test/p1.jpg", storagePath: "ex/stu/p1.jpg", fileName: "p1.jpg", ocrText: "u = sqrt(x+1)" },
        { imageUrl: "https://storage.test/p2.jpg", storagePath: "ex/stu/p2.jpg", fileName: "p2.jpg", ocrText: "I = 8/3" },
      ],
    }),
    "u = sqrt(x+1)\nI = 8/3"
  );

  // 2. Lecturer focus metadata masked for students, preserved for lecturers
  const plan = planSectionVivaDeterministic({
    sectionType: "mcq",
    bankScope: "assigned",
    items: [
      { itemId: "q1", code: "Q1", isFocus: true, studentCorrect: true, skillCount: 1 },
      { itemId: "q2", code: "Q2", isFocus: false, studentCorrect: false, skillCount: 1 },
    ],
  });
  const maskedPlan = maskLecturerFocusInPlan(plan);
  assert.equal(maskedPlan.selectedItems[0].reason, "prioritized");
  assert.ok(!/giảng viên|trọng tâm/i.test(maskedPlan.selectedItems[0].rationaleVi));
  assert.equal(maskedPlan.selectedItems[1].reason, "wrong_or_blank");

  const maskedDecisions = stripPrivateOrchestratorDecisions(
    { mcq: { ...plan, _progress: { turns: [], pending: null } } },
    { maskLecturerFocus: true }
  );
  assert.equal(maskedDecisions.mcq.selectedItems[0].reason, "prioritized");
  assert.equal(maskedDecisions.mcq._progress, undefined);

  const lecturerDecisions = stripPrivateOrchestratorDecisions(
    { mcq: { ...plan, _progress: { turns: [], pending: null } } },
    { maskLecturerFocus: false }
  );
  assert.equal(lecturerDecisions.mcq.selectedItems[0].reason, "lecturer_mandatory");

  // 3. Source-contract assertions across Pipeline A, B05, and Security
  const wsSrc = fs.readFileSync(path.resolve("src/components/exam/ExamWorkspace.tsx"), "utf8");
  assert.ok(wsSrc.includes("essayStorageService.uploadEssayImage"));
  assert.ok(wsSrc.includes("storagePath: upload.storagePath ?? undefined"));
  assert.ok(wsSrc.includes("imageBase64: upload.previewBase64"));
  assert.ok(wsSrc.includes("buildWrittenSubmitPayload"));
  assert.ok(wsSrc.includes("WrittenImageThumbnails"));
  assert.ok(wsSrc.includes("ImageLightbox"));

  const aggSrc = fs.readFileSync(path.resolve("src/lib/services/learning-aggregator.ts"), "utf8");
  assert.ok(aggSrc.includes("isSectionedExamConfig"));
  assert.ok(aggSrc.includes("allOrNothingTrueFalse: isSectionedExamConfig(config)"));
  assert.ok(aggSrc.includes("essays.length > 0"));
  assert.ok(aggSrc.includes("written_answers: Record<string, string | Record<string, unknown>> | null;"));

  const routeSrc = fs.readFileSync(path.resolve("src/app/api/exams/route.ts"), "utf8");
  assert.ok(routeSrc.includes("sanitizeExamForActor(examRes.data, canManage)"));
  assert.ok(routeSrc.includes("maskLecturerFocusInPlan(initRes.plan)"));
  assert.ok(routeSrc.includes("maskLecturerFocus: !canManage"));
});
