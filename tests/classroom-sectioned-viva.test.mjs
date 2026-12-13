import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  encodeAssignmentQuestions,
  encodeExamDescription,
  essayQuestionFromMap,
  essayQuestionToMap,
  evaluateQuizSubmissionDetailed,
  getExamScoreAllocation,
  parseAssignmentExamConfig,
} = await import("../src/lib/models/exam.ts");
const {
  buildSectionedClassroomViva,
  computeClassroomSectionHistoricalStats,
  computeClassroomSectionOutcome,
  getTrueFalseWrongSubItems,
} = await import("../src/lib/services/classroom-viva.ts");
const { callGroqChatJson, isGroqConfigured } = await import(
  "../src/lib/services/groq-fallback.ts"
);

function makeMcqQuestions(count, focusNums = []) {
  const focusSet = new Set(focusNums);
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    type: "singleChoice",
    topic: idx === count - 1 ? "Giới hạn, đạo hàm, tích phân" : "Giới hạn",
    question:
      idx === count - 1
        ? "Khảo sát giới hạn, đạo hàm, liên tục và tiệm cận của hàm số"
        : `Câu trắc nghiệm ${idx + 1}`,
    isFocus: focusSet.has(idx + 1),
    options: [
      { label: "A", text: "Đáp án đúng", isCorrect: true },
      { label: "B", text: "Đáp án sai 1", isCorrect: false },
      { label: "C", text: "Đáp án sai 2", isCorrect: false },
      { label: "D", text: "Đáp án sai 3", isCorrect: false },
    ],
  }));
}

function makeTfQuestions(count, startNumber = 11, focusNums = []) {
  const focusSet = new Set(focusNums);
  return Array.from({ length: count }, (_, idx) => {
    const number = startNumber + idx;
    return {
      number,
      type: "trueFalse",
      topic: "Nhận định Đúng / Sai",
      question: `Xét các mệnh đề ở câu Đúng/Sai ${number}:`,
      isFocus: focusSet.has(number),
      options: [
        { label: "A", text: "Mệnh đề A", isCorrect: true },
        { label: "B", text: "Mệnh đề B", isCorrect: false },
        { label: "C", text: "Mệnh đề C", isCorrect: true },
        { label: "D", text: "Mệnh đề D", isCorrect: false },
        { label: "E", text: "Mệnh đề E", isCorrect: true },
      ],
    };
  });
}

function makeEssayQuestions(count, startNumber = 16, focusNums = []) {
  const focusSet = new Set(focusNums);
  return Array.from({ length: count }, (_, idx) => {
    const number = startNumber + idx;
    return {
      number,
      topic: "Tích phân đổi biến",
      question: `Tính tích phân câu ${number}`,
      maxPoints: 1,
      rubricHint: "Đặt ẩn phụ và đổi cận",
      isFocus: focusSet.has(number),
      expectedAnswerSympy: "8/3",
      verifyType: "integral",
    };
  });
}

test("Part 1 MCQ: 100% lecturer isFocus + 100% wrong/blank mandatory + <=3 extra ONLY on remaining correct", () => {
  const questions = makeMcqQuestions(10, [1, 2, 3, 4]); // 4 focus items (> cap 3!)
  // q1..q4 focus & correct; q5 wrong, q6 blank; q7..q10 non-focus correct
  const answers = {
    "1": "A",
    "2": "A",
    "3": "A",
    "4": "A",
    "5": "B",
    "6": "",
    "7": "A",
    "8": "A",
    "9": "A",
    "10": "A",
  };

  const res = buildSectionedClassroomViva({
    section: "mcq",
    questions,
    answers,
    seriousSampleCount: 0,
  });

  // 4 focus + 2 wrong/blank = 6 mandatory; +3 extra on remaining 4 correct = 9 total
  assert.equal(res.plan.mandatoryCount, 6);
  assert.equal(res.plan.extraCount, 3);
  assert.equal(res.items.length, 9);
  for (const num of [1, 2, 3, 4, 5, 6]) {
    const item = res.items.find((it) => it.sourceQuestionNumber === num);
    assert.ok(item, `Missing mandatory MCQ ${num}`);
    assert.equal(item.mandatory, true);
  }
  // Multi-skill q10 prioritized in extras
  assert.ok(res.items.some((it) => it.sourceQuestionNumber === 10 && !it.mandatory));

  // Even if upstream orchestrator tries to drop focus items and pick 5 extras, invariants hold!
  const enforced = buildSectionedClassroomViva({
    section: "mcq",
    questions,
    answers,
    seriousSampleCount: 4,
    orchestratorSelection: {
      orchestratorMode: "gemini_hybrid",
      selectedItems: [
        { item_id: "7", strategy: "probe_key_step", reason: "high_historical_error" },
        { item_id: "8", strategy: "probe_key_step", reason: "gemini_selected" },
        { item_id: "9", strategy: "probe_key_step", reason: "gemini_selected" },
        { item_id: "10", strategy: "similar_variant", reason: "gemini_selected" },
      ],
    },
  });
  assert.equal(enforced.plan.mandatoryCount, 6);
  assert.equal(enforced.plan.extraCount, 3);
  assert.equal(enforced.plan.statsUsed, false);
});

test("Historical error stats require >= 10 serious attempts (answered ratio >= 70%)", () => {
  const questions = makeMcqQuestions(5);
  // 9 serious attempts + 5 unserious attempts (only 1/5 = 20% answered -> excluded!)
  const seriousSubs = Array.from({ length: 9 }, () => ({
    answers: { "1": "A", "2": "A", "3": "B", "4": "A", "5": "A" }, // q3 wrong 100%
    trueFalseAnswers: {},
  }));
  const unseriousSubs = Array.from({ length: 5 }, () => ({
    answers: { "3": "B" }, // only 20% answered -> must NOT count as serious
    trueFalseAnswers: {},
  }));

  const belowGate = computeClassroomSectionHistoricalStats(
    [...seriousSubs, ...unseriousSubs],
    questions
  );
  assert.equal(belowGate.seriousSampleCount, 9);
  assert.deepEqual(belowGate.historicalErrors, {});

  // Add 10th serious attempt (4/5 = 80% >= 70% answered) -> activates stats!
  const atGate = computeClassroomSectionHistoricalStats(
    [
      ...seriousSubs,
      ...unseriousSubs,
      { answers: { "1": "A", "2": "A", "3": "B", "4": "A" }, trueFalseAnswers: {} },
    ],
    questions
  );
  assert.equal(atGate.seriousSampleCount, 10);
  assert.equal(atGate.historicalErrors["3"].wrongRate, 1);

  const plan = buildSectionedClassroomViva({
    section: "mcq",
    questions,
    answers: { "1": "A", "2": "A", "3": "A", "4": "A", "5": "A" },
    historicalErrors: atGate.historicalErrors,
    seriousSampleCount: atGate.seriousSampleCount,
    maxExtraQuestions: 1,
  });
  assert.equal(plan.plan.statsEligible, true);
  assert.equal(plan.plan.statsUsed, true);
  assert.equal(plan.items[0].sourceQuestionNumber, 3);
  assert.equal(plan.items[0].strategy, "similar_variant");
});

test("Part 2 T/F: all-or-nothing scoring, wrongSubItems targeting, and boundary probing when 5/5 right", () => {
  const tfQuestions = makeTfQuestions(3, 11);
  // Q11: missed B and D; Q12: all 5/5 correct; Q13: all 5/5 correct
  const tfAnswers = {
    "11": { A: true, B: true, C: true, D: true, E: true }, // B & D wrong!
    "12": { A: true, B: false, C: true, D: false, E: true },
    "13": { A: true, B: false, C: true, D: false, E: true },
  };

  assert.deepEqual(getTrueFalseWrongSubItems(tfQuestions[0], tfAnswers), ["B", "D"]);
  assert.deepEqual(getTrueFalseWrongSubItems(tfQuestions[1], tfAnswers), []);

  // Template / separate score mode -> all-or-nothing (Q11 gets 0 points, Q12 & Q13 get 2 points each = 4/6)
  const evalAllOrNothing = evaluateQuizSubmissionDetailed(
    {
      answers: {},
      trueFalseAnswers: tfAnswers,
      selectedQuestionNumbers: [11, 12, 13],
      note: "",
      autoSubmitted: false,
      focusViolations: 0,
      interviewCompleted: false,
      interviewRecords: [],
      essayAnswers: [],
    },
    tfQuestions,
    6,
    { mcqMaxScore: 0, trueFalseMaxScore: 6, allOrNothingTrueFalse: true }
  );
  assert.equal(evalAllOrNothing.trueFalseScore, 4);
  assert.equal(evalAllOrNothing.items[0].earnedPoints, 0);
  assert.equal(evalAllOrNothing.items[0].status, "wrong");
  assert.deepEqual(evalAllOrNothing.items[0].wrongSubItems, ["B", "D"]);

  // Legacy mode without options still preserves partial T/F credit (3/5 matched -> 0.5 in legacy >=4 branch)
  const evalLegacy = evaluateQuizSubmissionDetailed(
    {
      answers: {},
      trueFalseAnswers: tfAnswers,
      selectedQuestionNumbers: [11, 12, 13],
      note: "",
      autoSubmitted: false,
      focusViolations: 0,
      interviewCompleted: false,
      interviewRecords: [],
      essayAnswers: [],
    },
    tfQuestions,
    6
  );
  assert.equal(evalLegacy.items[0].status, "partial");
  assert.equal(evalLegacy.items[0].earnedPoints, 1);

  // Part 2 Viva: Q11 probes ONLY wrongSubItems ["B", "D"]; Q12 probes boundary/core statement
  const viva = buildSectionedClassroomViva({
    section: "true_false",
    questions: tfQuestions,
    trueFalseAnswers: tfAnswers,
    maxExtraQuestions: 1,
  });
  const q11 = viva.items.find((it) => it.sourceQuestionNumber === 11);
  const q12 = viva.items.find((it) => it.sourceQuestionNumber === 12);
  assert.ok(q11);
  assert.equal(q11.mandatory, true);
  assert.equal(q11.strategy, "target_wrong_sub_items");
  assert.deepEqual(q11.wrongSubItems, ["B", "D"]);
  assert.deepEqual(
    q11.options.map((o) => o.label),
    ["B", "D"]
  );
  assert.match(q11.vivaPrompt ?? "", /B, D/);

  assert.ok(q12);
  assert.equal(q12.mandatory, false);
  assert.equal(q12.strategy, "counterexample_or_boundary");
});

test("Part 3 Essay: lecturer isFocus + SymPy verified_incorrect / stepGaps mandatory + separate understandingPct & flags", () => {
  const essays = makeEssayQuestions(3, 16, [17]); // 17 is lecturer focus
  const essayAnswers = essays.map((e) => ({
    questionNumber: e.number,
    uploadStatus: "uploaded",
    ocrText: `Lời giải câu ${e.number}`,
    ocrStatus: "confirmed",
  }));
  const essaySympyResults = {
    "16": {
      questionNumber: 16,
      suggestedScore: 0.5,
      maxPoints: 1,
      understandingPct: 50,
      sympyVerdict: "verified_incorrect",
      stepGaps: ["Quên đổi cận tích phân"],
      feedbackVi: "Sai cận",
      recommendedVivaPrompt: "Khi đặt u = sqrt(x+1), cận x=0..3 đổi thành gì?",
    },
    "17": {
      questionNumber: 17,
      suggestedScore: 1,
      maxPoints: 1,
      understandingPct: 100,
      sympyVerdict: "verified_correct",
      stepGaps: [],
      feedbackVi: "Đúng hoàn toàn",
      recommendedVivaPrompt: "Nêu điều kiện áp dụng định lý.",
    },
    "18": {
      questionNumber: 18,
      suggestedScore: 1,
      maxPoints: 1,
      understandingPct: 100,
      sympyVerdict: "verified_correct",
      stepGaps: [],
      feedbackVi: "Đúng hoàn toàn",
      recommendedVivaPrompt: "Giải thích bước 2.",
    },
  };

  const viva = buildSectionedClassroomViva({
    section: "essay",
    essayQuestions: essays,
    essayAnswers,
    essaySympyResults,
    maxExtraQuestions: 1,
  });

  assert.equal(viva.plan.mandatoryCount, 2); // 16 (sympy incorrect + gap) + 17 (isFocus)
  assert.equal(viva.plan.extraCount, 1); // 18
  const item16 = viva.items.find((it) => it.sourceQuestionNumber === 16);
  const item17 = viva.items.find((it) => it.sourceQuestionNumber === 17);
  assert.equal(item16.strategy, "probe_ocr_step_gap");
  assert.match(item16.vivaPrompt ?? "", /cận/);
  assert.equal(item17.mandatory, true);

  const outcome = computeClassroomSectionOutcome({
    section: "essay",
    items: viva.items,
    records: [
      {
        number: item16.number,
        question: item16.vivaPrompt,
        isCorrect: false,
        rating: "can_cai_thien",
        stepGaps: item16.stepGaps,
      },
      {
        number: item17.number,
        question: item17.vivaPrompt,
        isCorrect: true,
        rating: "dat",
      },
    ],
  });
  assert.equal(outcome.sectionUnderstandingPct, 63);
  const flagCodes = outcome.vivaFlags.map((f) => f.code);
  assert.ok(flagCodes.includes("broken_step"));
  assert.ok(flagCodes.includes("essay_step_gap"));
});

test("3 Template score allocations (13đ / 30đ / 10đ) and config/essay serialization round-trip", () => {
  const topicCfg = {
    note: "",
    questions: [...makeMcqQuestions(5), ...makeTfQuestions(5, 6)],
    essayQuestions: makeEssayQuestions(3, 11, [11]),
    shuffleQuestions: true,
    examTemplate: "topic",
    sectionLockedMode: true,
    vivaEnabled: true,
    vivaQuestionCount: 10,
    maxFocusViolations: 3,
  };
  const topicAlloc = getExamScoreAllocation(topicCfg, 13);
  assert.equal(topicAlloc.mcqMaxScore, 5);
  assert.equal(topicAlloc.trueFalseMaxScore, 5);
  assert.equal(topicAlloc.objectiveMaxScore, 10);
  assert.equal(topicAlloc.essayMaxScore, 3);
  assert.equal(topicAlloc.vivaMaxScore, 0);
  assert.equal(topicAlloc.scoringScale, 13);

  const midtermCfg = {
    ...topicCfg,
    questions: [...makeMcqQuestions(10), ...makeTfQuestions(5, 11)],
    essayQuestions: [],
    examTemplate: "midterm",
  };
  const midAlloc = getExamScoreAllocation(midtermCfg, 30);
  assert.equal(midAlloc.mcqMaxScore, 20);
  assert.equal(midAlloc.trueFalseMaxScore, 10);
  assert.equal(midAlloc.essayMaxScore, 0);
  assert.equal(midAlloc.scoringScale, 30);

  const finalCfg = {
    ...topicCfg,
    questions: [],
    essayQuestions: makeEssayQuestions(7, 1, [1, 3]),
    examTemplate: "final",
  };
  const finAlloc = getExamScoreAllocation(finalCfg, 10);
  assert.equal(finAlloc.mcqMaxScore, 0);
  assert.equal(finAlloc.trueFalseMaxScore, 0);
  assert.equal(finAlloc.essayMaxScore, 10);
  assert.equal(finAlloc.scoringScale, 10);

  // Round-trip encode/parse assignment config & essay fields (isFocus, expectedAnswerSympy, verifyType)
  const encodedDesc = encodeExamDescription({
    ...topicCfg,
    scoringScale: 13,
    mcqMaxScore: 5,
    trueFalseMaxScore: 5,
    objectiveMaxScore: 10,
    vivaMaxScore: 0,
    essayMaxScore: 3,
  });
  const encodedQuestions = encodeAssignmentQuestions(topicCfg);
  const parsed = parseAssignmentExamConfig({
    id: "a1",
    classId: "c1",
    title: "Đề chuyên đề",
    description: encodedDesc,
    maxScore: 13,
    questionsJson: encodedQuestions,
  });
  assert.equal(parsed.examTemplate, "topic");
  assert.equal(parsed.scoringScale, 13);
  assert.equal(parsed.mcqMaxScore, 5);
  assert.equal(parsed.trueFalseMaxScore, 5);
  assert.equal(parsed.sectionLockedMode, true);
  assert.equal(parsed.essayQuestions[0].isFocus, true);
  assert.equal(parsed.essayQuestions[0].expectedAnswerSympy, "8/3");
  assert.equal(parsed.essayQuestions[0].verifyType, "integral");

  const roundTripEssay = essayQuestionFromMap(
    essayQuestionToMap(topicCfg.essayQuestions[0])
  );
  assert.equal(roundTripEssay.isFocus, true);
  assert.equal(roundTripEssay.expectedAnswerSympy, "8/3");
  assert.equal(roundTripEssay.verifyType, "integral");
});

test("Security & PII checks: /api/ai/grade SymPy integration & /api/ai/van_dap_ai never leak PII or answer keys", () => {
  const gradeSrc = fs.readFileSync(
    path.resolve("src/app/api/ai/grade/route.ts"),
    "utf8"
  );
  assert.ok(gradeSrc.includes("/v1/essay/grade-sympy"));
  assert.ok(gradeSrc.includes("scrubPiiForAi"));
  assert.ok(!gradeSrc.includes("${body.studentName}"));
  assert.ok(gradeSrc.includes("essaySympyResults"));
  assert.ok(gradeSrc.includes("recommendedVivaPrompt"));

  const vivaSrc = fs.readFileSync(
    path.resolve("src/app/api/ai/van_dap_ai/route.ts"),
    "utf8"
  );
  assert.ok(vivaSrc.includes("orchestrate_section"));
  assert.ok(vivaSrc.includes("generate_section_viva"));
  assert.ok(vivaSrc.includes("evaluate_section_viva"));
  assert.ok(vivaSrc.includes("/v1/viva/orchestrate"));
  assert.ok(vivaSrc.includes("/v1/viva/generate"));
  assert.ok(vivaSrc.includes("/v1/viva/evaluate"));
  assert.ok(vivaSrc.includes("sanitizeVivaItemForClient"));
  assert.ok(vivaSrc.includes("MIN_SERIOUS_SAMPLES_FOR_STATS"));
});

test("SA-6 audit regressions: section locks, zero answer-key leak, tier1 prompt, per-section subs, no evaluate_batch fallthrough, allOrNothingTrueFalse, anti-injection", () => {
  const vivaRoute = fs.readFileSync(
    path.resolve("src/app/api/ai/van_dap_ai/route.ts"),
    "utf8"
  );
  // #2: evaluate_section_viva strips expectedAnswer, returns 404 on missing assignmentId, legacy init sanitizes items
  assert.ok(vivaRoute.includes("sanitizedRecords"));
  assert.ok(vivaRoute.includes("items: items.map(sanitizeVivaItemForClient)"));
  assert.ok(!vivaRoute.includes("dbE?.expectedAnswerSympy ?? item.expectedAnswer"));
  // #6: uses tier1.prompt_text instead of mutated tier2.prompt_latex
  assert.ok(vivaRoute.includes("gen?.tier1?.prompt_text?.trim()"));
  assert.ok(!vivaRoute.includes("gen?.tier2?.prompt_latex?.trim()"));
  // #7: scrubs PII and wraps untrusted student text in <untrusted> tags with anti-injection instruction
  assert.ok(vivaRoute.includes("<untrusted>"));
  assert.ok(vivaRoute.includes("QUY TẮC BẢO MẬT"));

  const vanDapPage = fs.readFileSync(
    path.resolve("src/app/sv/lop/[classId]/bai-tap/[assignmentId]/van-dap/page.tsx"),
    "utf8"
  );
  // #1: section derived strictly from draft.step + sectionLocks, never overridden by ?section=
  assert.ok(!vanDapPage.includes("querySection ??"));
  assert.ok(vanDapPage.includes("if (resolvedSection === \"mcq\" && !locks.mcqLocked)"));
  assert.ok(vanDapPage.includes("if (resolvedSection === \"true_false\" && !locks.tfLocked)"));
  assert.ok(vanDapPage.includes("if (resolvedSection === \"essay\" && !locks.essayLocked)"));
  // #3: per-section vivaEssaySubmissionsBySection isolation
  assert.ok(vanDapPage.includes("vivaEssaySubmissionsBySection"));
  // #4: retryable error instead of falling through to evaluate_batch
  assert.ok(vanDapPage.includes("setSectionEvalError"));
  assert.ok(vanDapPage.includes("Thử chấm lại"));

  const tuLuanPage = fs.readFileSync(
    path.resolve("src/app/sv/lop/[classId]/bai-tap/[assignmentId]/tu-luan/page.tsx"),
    "utf8"
  );
  // #1: tu-luan enforces section locks even when vivaEnabled === false
  assert.ok(tuLuanPage.includes("if (hasMcq && !locks.mcqLocked)"));
  assert.ok(tuLuanPage.includes("if (hasTf && !locks.tfLocked)"));

  // #5: allOrNothingTrueFalse: isSectionedExamConfig(...) passed at all evaluation call sites
  for (const relPath of [
    "src/lib/services/exam-draft.ts",
    "src/lib/models/exam.ts",
    "src/app/sv/lop/[classId]/bai-tap/[assignmentId]/ket-qua/page.tsx",
    "src/components/lecturer/SubmissionGradingWorkspace.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(relPath), "utf8");
    assert.ok(
      src.includes("allOrNothingTrueFalse: isSectionedExamConfig(") ||
        src.includes("allOrNothingTrueFalse: examConfig ? isSectionedExamConfig("),
      `Missing allOrNothingTrueFalse in ${relPath}`
    );
  }
});

test("Groq fallback reads GROQ_API_KEY from env (zero hardcoded keys), returns null unconfigured, strips fences, and is wired into all 3 /api/ai/* routes", async (t) => {
  const groqSrc = fs.readFileSync(
    path.resolve("src/lib/services/groq-fallback.ts"),
    "utf8"
  );
  assert.ok(groqSrc.includes("process.env.GROQ_API_KEY"));
  assert.ok(!/gsk_[A-Za-z0-9]{20,}/.test(groqSrc), "Must never hardcode Groq API key");

  for (const relPath of [
    "src/app/api/ai/grade/route.ts",
    "src/app/api/ai/van_dap_ai/route.ts",
    "src/app/api/ai/ocr/route.ts",
  ]) {
    const routeSrc = fs.readFileSync(path.resolve(relPath), "utf8");
    assert.ok(
      routeSrc.includes("callGroqChatJson"),
      `Missing callGroqChatJson wiring in ${relPath}`
    );
  }

  const origKey = process.env.GROQ_API_KEY;
  t.after(() => {
    if (origKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = origKey;
  });

  // Unconfigured -> returns false / null cleanly without throwing
  delete process.env.GROQ_API_KEY;
  assert.equal(isGroqConfigured(), false);
  const unconf = await callGroqChatJson({
    systemPrompt: "JSON only",
    userPrompt: "test",
  });
  assert.equal(unconf, null);

  // Configured + markdown-fenced JSON response -> strips fences & parses cleanly
  process.env.GROQ_API_KEY = "test-groq-key";
  assert.equal(isGroqConfigured(), true);
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    const parsedBody = JSON.parse(opts.body);
    assert.equal(parsedBody.response_format.type, "json_object");
    return Response.json({
      choices: [
        { message: { content: "```json\n{\"ok\":true,\"score\":8.5}\n```" } },
      ],
    });
  });

  const parsed = await callGroqChatJson({
    systemPrompt: "JSON only",
    userPrompt: "grade",
  });
  assert.deepEqual(parsed, { ok: true, score: 8.5 });
});


