import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  normalizeSubjectId,
  normalizeTopic,
} from "../src/lib/learning/subjects-catalog.mjs";
import {
  aggregateMastery,
  aggregateStudentEvidence,
  classifyMasteryLevel,
  formatMasteryPercentVi,
} from "../src/lib/learning/mastery-engine.mjs";
import {
  buildFsrsSchedule,
  createInitialFsrsCard,
  previewFsrsIntervals,
  reviewFsrsCard,
} from "../src/lib/learning/fsrs-engine.mjs";
import {
  computeBeforeAfterComparison,
} from "../src/lib/learning/before-after-engine.mjs";
import {
  computeComprehensiveReadiness,
  containsPrivateKeyFields,
  gradeComprehensiveSubmission,
  selectComprehensiveQuestions,
} from "../src/lib/learning/comprehensive-builder.mjs";
import {
  buildUnifiedHistory,
  filterHistoryEntries,
  summarizeHistoryCounts,
} from "../src/lib/learning/history-builder.mjs";

// ============================================================================
// AC2: Mastery aggregation — 0% vs "Chưa đủ dữ liệu" & subject/topic mapping
// ============================================================================

test("AC2: aggregateMastery matches L03 weighted formula (33.3% -> 55.6%) and distinguishes 0% from insufficient_data", () => {
  const plan = [
    { id: "diag:calc:limit", subject: "calculus_1", topic: "limit_2d", maxPoints: 4 },
    { id: "diag:calc:continuity", subject: "calculus_1", topic: "continuity", maxPoints: 2 },
    { id: "diag:la:matrix:1", subject: "linear_algebra", topic: "matrix", maxPoints: 3 },
    { id: "diag:la:matrix:2", subject: "linear_algebra", topic: "matrix", maxPoints: 1 },
  ];
  const outcomes = [
    { id: "diag:calc:limit", status: "scored", fraction: 0.5 },
    { id: "diag:calc:continuity", status: "scored", fraction: 0 },
    { id: "diag:la:matrix:1", status: "unverifiable", fraction: null },
  ];

  const first = aggregateMastery(plan, outcomes);
  assert.equal(first.overall.percent, 33.3);
  assert.equal(first.overall.evaluated, 2);
  assert.equal(first.overall.possible, 6);
  assert.equal(first.overall.status, "measured");

  const calc = first.subjects.find((s) => s.subject === "calculus_1");
  const la = first.subjects.find((s) => s.subject === "linear_algebra");
  assert.equal(calc.percent, 33.3);
  assert.equal(calc.topics.find((t) => t.topic === "continuity").percent, 0);
  assert.equal(calc.topics.find((t) => t.topic === "continuity").status, "measured");
  assert.equal(la.percent, null);
  assert.equal(la.status, "insufficient_data");
  assert.equal(la.possible, 0);

  // Adding 3/3 on second subject yields (2 + 3) / (6 + 3) = 55.6%
  const second = aggregateMastery(plan, [
    ...outcomes.slice(0, 2),
    { id: "diag:la:matrix:1", status: "scored", fraction: 1 },
  ]);
  assert.equal(second.overall.percent, 55.6);
});

test("AC2: explicitly scored 0% vs unverified/error/not_attempted and mastery level classification", () => {
  const res = aggregateStudentEvidence([
    {
      id: "e1",
      subject: "calculus_1",
      topicId: "multivariable",
      topicLabel: "Hàm nhiều biến & giới hạn 2 biến",
      maxPoints: 2,
      status: "scored",
      fraction: 0,
      sourceType: "exam_session",
      sourceId: "att-1",
      sourceTitle: "Kíp GT1",
      timestamp: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "e2",
      subject: "calculus_1",
      topicId: "domain",
      topicLabel: "Tập xác định & hàm số sơ cấp",
      maxPoints: 2,
      status: "unverifiable",
      fraction: null,
      sourceType: "exam_session",
      sourceId: "att-1",
      sourceTitle: "Kíp GT1",
      timestamp: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "e3",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      maxPoints: 2,
      status: "error",
      fraction: null,
      sourceType: "classroom_assignment",
      sourceId: "sub-1",
      sourceTitle: "BT Lớp ĐSTT",
      timestamp: "2026-12-10T11:00:00.000Z",
    },
    {
      id: "e4",
      subject: "linear_algebra",
      topicId: "rank_systems",
      topicLabel: "Hạng ma trận & hệ phương trình",
      maxPoints: 2,
      status: "not_attempted",
      fraction: null,
      sourceType: "classroom_assignment",
      sourceId: "sub-1",
      sourceTitle: "BT Lớp ĐSTT",
      timestamp: "2026-12-10T11:00:00.000Z",
    },
  ]);

  const gt1 = res.subjects.find((s) => s.subject === "calculus_1");
  const dstt = res.subjects.find((s) => s.subject === "linear_algebra");

  // GT1 has 1 scored zero -> 0% measured, NOT insufficient_data
  assert.equal(gt1.mastery.percent, 0);
  assert.equal(gt1.mastery.status, "measured");
  assert.equal(gt1.mastery.level, "weak");
  assert.equal(formatMasteryPercentVi(gt1.mastery.percent, gt1.mastery.status), "0%");

  // GT1 domain only had unverifiable -> null / Chưa đủ dữ liệu (never 0%!)
  const domainTopic = gt1.topics.find((t) => t.topicId === "domain");
  assert.equal(domainTopic.percent, null);
  assert.equal(domainTopic.status, "insufficient_data");
  assert.equal(formatMasteryPercentVi(domainTopic.percent, domainTopic.status), "Chưa đủ dữ liệu");

  // ĐSTT only had error + not_attempted -> null / Chưa đủ dữ liệu
  assert.equal(dstt.mastery.percent, null);
  assert.equal(dstt.mastery.status, "insufficient_data");
  assert.equal(dstt.eligibleTopicsCount, 0);

  // Level thresholds
  assert.equal(classifyMasteryLevel(null, "insufficient_data").level, "insufficient_data");
  assert.equal(classifyMasteryLevel(0, "measured").level, "weak");
  assert.equal(classifyMasteryLevel(49.9, "measured").level, "weak");
  assert.equal(classifyMasteryLevel(50, "measured").level, "needs_work");
  assert.equal(classifyMasteryLevel(70, "measured").level, "developing");
  assert.equal(classifyMasteryLevel(85, "measured").level, "mastered");
});

test("AC2: subject and topic normalization maps Q03 & classroom labels cleanly", () => {
  assert.equal(normalizeSubjectId("Giải tích 1"), "calculus_1");
  assert.equal(normalizeSubjectId("MI1141 - Đại số tuyến tính"), "linear_algebra");
  assert.equal(normalizeSubjectId("Vật lý đại cương", "Cơ học cổ điển"), null);

  assert.equal(
    normalizeTopic("calculus_1", "Giới hạn hàm hai biến").topicId,
    "multivariable"
  );
  assert.equal(
    normalizeTopic("calculus_1", "Tích phân suy rộng").topicId,
    "improper_integrals"
  );
  assert.equal(
    normalizeTopic("linear_algebra", "Định thức và ma trận phụ hợp").topicId,
    "matrices_det"
  );
  assert.equal(
    normalizeTopic("linear_algebra", "Không gian vectơ và ánh xạ tuyến tính").topicId,
    "vector_spaces"
  );
});

// ============================================================================
// AC3: FSRS eligibility gate, 4-rating intervals & optional target exam date
// ============================================================================

test("AC3: FSRS strictly excludes topics without eligible measured evidence (zero fake cards)", () => {
  const emptyAgg = aggregateStudentEvidence([
    {
      id: "unv-1",
      subject: "calculus_1",
      topicId: "limits_expansion",
      topicLabel: "Giới hạn, liên tục & khai triển",
      maxPoints: 2,
      status: "unverifiable",
      fraction: null,
      sourceType: "exam_session",
      sourceId: "a1",
      sourceTitle: "Kíp 1",
      timestamp: "2026-12-10T08:00:00.000Z",
    },
  ]);

  const schedule = buildFsrsSchedule({
    subjects: emptyAgg.subjects,
    savedCards: {},
    targetExamDates: {},
    now: new Date("2026-12-12T10:00:00.000Z"),
  });

  assert.equal(schedule.eligibleCount, 0);
  assert.equal(schedule.queue.length, 0);
  assert.equal(schedule.dueNowCount, 0);
  assert.equal(
    createInitialFsrsCard({
      subject: "calculus_1",
      topicId: "domain",
      topicLabel: "Tập xác định",
      status: "insufficient_data",
      evaluated: 0,
      percent: null,
    }),
    null
  );
});

test("AC3: FSRS expands intervals on Hard/Good/Easy, contracts on Again lapse, and respects optional targetExamDate", () => {
  const now = new Date("2026-12-12T10:00:00.000Z");
  const agg = aggregateStudentEvidence([
    {
      id: "s1",
      subject: "calculus_1",
      topicId: "limits_expansion",
      topicLabel: "Giới hạn, liên tục & khai triển",
      maxPoints: 4,
      status: "scored",
      fraction: 0.25,
      sourceType: "exam_session",
      sourceId: "att-1",
      sourceTitle: "Kíp GT1",
      timestamp: "2026-12-11T10:00:00.000Z",
    },
  ]);

  const sched = buildFsrsSchedule({
    subjects: agg.subjects,
    savedCards: {},
    targetExamDates: {},
    now,
  });
  assert.equal(sched.eligibleCount, 1);
  const initialCard = sched.queue[0];
  assert.equal(initialCard.isDue, true);

  // First review: monotonic ordering Again < Hard < Good < Easy
  const rAgain = reviewFsrsCard(initialCard, 1, { now });
  const rHard = reviewFsrsCard(initialCard, 2, { now });
  const rGood = reviewFsrsCard(initialCard, 3, { now });
  const rEasy = reviewFsrsCard(initialCard, 4, { now });

  assert.ok(rAgain.scheduledDays < rHard.scheduledDays);
  assert.ok(rHard.scheduledDays < rGood.scheduledDays);
  assert.ok(rGood.scheduledDays < rEasy.scheduledDays);
  assert.equal(rAgain.lapses, 1);
  assert.equal(rAgain.state, "relearning");

  // Preview matches reviewFsrsCard exactly
  const previews = previewFsrsIntervals(initialCard, { now });
  assert.equal(previews.length, 4);
  assert.equal(previews[0].scheduledDays, rAgain.scheduledDays);
  assert.equal(previews[2].scheduledDays, rGood.scheduledDays);
  assert.equal(previews[3].scheduledDays, rEasy.scheduledDays);

  // Repeated Good reviews monotonically expand interval
  const afterGood1 = rGood;
  const t2 = new Date(afterGood1.dueAt);
  const afterGood2 = reviewFsrsCard(afterGood1, 3, { now: t2 });
  const t3 = new Date(afterGood2.dueAt);
  const afterGood3 = reviewFsrsCard(afterGood2, 3, { now: t3 });
  assert.ok(afterGood2.scheduledDays > afterGood1.scheduledDays);
  assert.ok(afterGood3.scheduledDays > afterGood2.scheduledDays);

  // Lapse ("Quên") after mature reviews contracts stability & interval sharply
  const afterLapse = reviewFsrsCard(afterGood3, 1, { now: new Date(afterGood3.dueAt) });
  assert.ok(afterLapse.scheduledDays < afterGood3.scheduledDays);
  assert.ok(afterLapse.scheduledDays <= 1);
  assert.ok(afterLapse.stability < afterGood3.stability);
  assert.equal(afterLapse.lapses, 1);

  // Target exam date 5 days ahead compresses a long Easy interval so review happens before exam
  const uncappedEasy = reviewFsrsCard(afterGood2, 4, { now: t3 });
  const cappedEasy = reviewFsrsCard(afterGood2, 4, {
    now: t3,
    targetExamDate: new Date(t3.getTime() + 5 * 86400_000).toISOString().slice(0, 10),
  });
  assert.ok(uncappedEasy.scheduledDays > 5);
  assert.ok(cappedEasy.scheduledDays <= 5);
  assert.equal(cappedEasy.cappedByExam, true);
});

// ============================================================================
// AC4: Comprehensive Test selection, early start, server grading & secret safety
// ============================================================================

test("AC4: comprehensive test prioritizes weak topics, guarantees coverage, allows early start, and leaks zero private keys", () => {
  const pool = [
    { id: "q1", subject: "calculus_1", topicId: "multivariable", topicLabel: "Hàm nhiều biến", submissionType: "multiple_choice", problemText: "Q1", options: [{ label: "A", text: "0" }, { label: "B", text: "1" }], answer: "A" },
    { id: "q2", subject: "calculus_1", topicId: "multivariable", topicLabel: "Hàm nhiều biến", submissionType: "true_false", problemText: "Q2", options: [{ label: "true", text: "Đúng" }, { label: "false", text: "Sai" }], answer: "false" },
    { id: "q3", subject: "calculus_1", topicId: "multivariable", topicLabel: "Hàm nhiều biến", submissionType: "multiple_choice", problemText: "Q3", options: [{ label: "A", text: "2" }, { label: "B", text: "3" }], answer: "B" },
    { id: "q4", subject: "calculus_1", topicId: "improper_integrals", topicLabel: "Tích phân suy rộng", submissionType: "multiple_choice", problemText: "Q4", options: [{ label: "A", text: "1" }, { label: "B", text: "2" }], answer: "A" },
    { id: "q5", subject: "calculus_1", topicId: "improper_integrals", topicLabel: "Tích phân suy rộng", submissionType: "true_false", problemText: "Q5", options: [{ label: "true", text: "Đúng" }, { label: "false", text: "Sai" }], answer: "true" },
    { id: "q6", subject: "calculus_1", topicId: "domain", topicLabel: "Tập xác định", submissionType: "multiple_choice", problemText: "Q6", options: [{ label: "A", text: "x>0" }, { label: "B", text: "x<0" }], answer: "A" },
    { id: "q7", subject: "calculus_1", topicId: "derivatives_diff", topicLabel: "Đạo hàm", submissionType: "multiple_choice", problemText: "Q7", options: [{ label: "A", text: "2x" }, { label: "B", text: "x" }], answer: "A" },
    { id: "q8", subject: "calculus_1", topicId: "curve_study", topicLabel: "Khảo sát hàm số", submissionType: "true_false", problemText: "Q8", options: [{ label: "true", text: "Đúng" }, { label: "false", text: "Sai" }], answer: "false" },
  ];

  const topicMastery = [
    { topicId: "multivariable", status: "measured", evaluated: 2, percent: 25 },
    { topicId: "improper_integrals", status: "measured", evaluated: 2, percent: 50 },
    { topicId: "domain", status: "measured", evaluated: 2, percent: 90 },
    { topicId: "derivatives_diff", status: "insufficient_data", evaluated: 0, percent: null },
  ];

  const selection = selectComprehensiveQuestions({
    subject: "calculus_1",
    pool,
    topicMastery,
    targetCount: 6,
  });

  assert.equal(selection.publicQuestions.length, 6);
  // Weak topics prioritized (~65%) AND non-weak coverage reserved (>= 2)
  assert.ok(selection.summary.weakGapCount >= 3);
  assert.ok(selection.summary.coverageCount >= 2);
  // ZERO private key fields in public questions!
  assert.equal(containsPrivateKeyFields(selection.publicQuestions), false);

  // Readiness recommends waiting when no baseline or unreviewed weak gaps, but ALWAYS allows early start
  const earlyNoBaseline = computeComprehensiveReadiness({
    subject: "calculus_1",
    hasBaseline: false,
    weakTopicsCount: 0,
    reviewedTopicsCount: 0,
  });
  assert.equal(earlyNoBaseline.recommended, false);
  assert.equal(earlyNoBaseline.canStart, true);

  const readyNow = computeComprehensiveReadiness({
    subject: "calculus_1",
    hasBaseline: true,
    weakTopicsCount: 2,
    reviewedTopicsCount: 1,
  });
  assert.equal(readyNow.recommended, true);
  assert.equal(readyNow.canStart, true);

  // Server-side grading: 1 right, 1 wrong, rest unanswered -> 50% on evaluated items, zero leaked keys
  const [firstQ, secondQ] = selection.publicQuestions;
  const firstKey = selection.privateKeysById[firstQ.id].answer;
  const wrongChoice = firstQ.submissionType === "true_false" ? (firstKey === "true" ? "false" : "true") : firstKey === "A" ? "B" : "A";
  const secondKey = selection.privateKeysById[secondQ.id].answer;
  const secondWrong = secondQ.submissionType === "true_false" ? (secondKey === "true" ? "false" : "true") : secondKey === "A" ? "B" : "A";

  const graded = gradeComprehensiveSubmission({
    attemptId: "comp-1",
    subject: "calculus_1",
    publicQuestions: selection.publicQuestions,
    privateKeysById: selection.privateKeysById,
    answers: {
      [firstQ.id]: firstKey,
      [secondQ.id]: secondWrong,
    },
  });

  assert.equal(graded.correctCount, 1);
  assert.equal(graded.wrongCount, 1);
  assert.equal(graded.unansweredCount, 4);
  assert.equal(graded.evaluatedCount, 2);
  assert.equal(graded.understandingPercent, 50);
  assert.equal(containsPrivateKeyFields(graded), false);
  assert.ok(wrongChoice !== firstKey);

  // All blank submission -> Chưa đủ dữ liệu (null), NOT 0%
  const allBlank = gradeComprehensiveSubmission({
    attemptId: "comp-blank",
    subject: "calculus_1",
    publicQuestions: selection.publicQuestions,
    privateKeysById: selection.privateKeysById,
    answers: {},
  });
  assert.equal(allBlank.understandingPercent, null);
  assert.equal(allBlank.understandingStatus, "insufficient_data");

  // Answered wrong -> explicitly 0% (measured), distinct from blank
  const allWrongOne = gradeComprehensiveSubmission({
    attemptId: "comp-zero",
    subject: "calculus_1",
    publicQuestions: selection.publicQuestions,
    privateKeysById: selection.privateKeysById,
    answers: { [secondQ.id]: secondWrong },
  });
  assert.equal(allWrongOne.understandingPercent, 0);
  assert.equal(allWrongOne.understandingStatus, "measured");
});

// ============================================================================
// AC5: Before / After comparison & Remaining Weaknesses
// ============================================================================

test("AC5: reports missing milestones honestly for 0 or 1 milestone and computes accurate Before/After deltas for >= 2 milestones", () => {
  // 0 milestones
  const zero = computeBeforeAfterComparison({
    subject: "linear_algebra",
    records: [],
    currentTopics: [],
  });
  assert.equal(zero.hasComparison, false);
  assert.equal(zero.status, "no_baseline");
  assert.equal(zero.overallDelta, null);

  // 1 measured milestone + 1 unverified-only attempt (must STILL be missing_post!)
  const oneMilestoneRecords = [
    {
      id: "m1-1",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      maxPoints: 5,
      status: "scored",
      fraction: 0.4,
      sourceType: "exam_session",
      sourceId: "exam-1",
      sourceTitle: "Kíp ĐSTT 1",
      timestamp: "2026-12-08T10:00:00.000Z",
    },
    {
      id: "m1-2",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      maxPoints: 5,
      status: "scored",
      fraction: 0.2,
      sourceType: "exam_session",
      sourceId: "exam-1",
      sourceTitle: "Kíp ĐSTT 1",
      timestamp: "2026-12-08T10:00:00.000Z",
    },
    {
      id: "unv-attempt",
      subject: "linear_algebra",
      topicId: "rank_systems",
      topicLabel: "Hạng ma trận & hệ phương trình",
      maxPoints: 5,
      status: "unverifiable",
      fraction: null,
      sourceType: "exam_session",
      sourceId: "exam-unv",
      sourceTitle: "Kíp lỗi",
      timestamp: "2026-12-09T10:00:00.000Z",
    },
  ];
  const one = computeBeforeAfterComparison({
    subject: "linear_algebra",
    records: oneMilestoneRecords,
  });
  assert.equal(one.hasComparison, false);
  assert.equal(one.status, "missing_post");
  assert.equal(one.milestoneCount, 1);
  assert.equal(one.overallBeforePercent, 30);
  assert.equal(one.overallAfterPercent, null);
  assert.equal(one.overallDelta, null);

  // Add second measured milestone (Comprehensive Test): matrices_det 40% -> 80% (+40), vector_spaces 20% -> 40% (+20, still remaining weakness!)
  const twoMilestoneRecords = [
    ...oneMilestoneRecords,
    {
      id: "m2-1",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      maxPoints: 5,
      status: "scored",
      fraction: 0.8,
      sourceType: "comprehensive_test",
      sourceId: "comp-1",
      sourceTitle: "Bài kiểm tra tổng ĐSTT #1",
      timestamp: "2026-12-12T10:00:00.000Z",
    },
    {
      id: "m2-2",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      maxPoints: 5,
      status: "scored",
      fraction: 0.4,
      sourceType: "comprehensive_test",
      sourceId: "comp-1",
      sourceTitle: "Bài kiểm tra tổng ĐSTT #1",
      timestamp: "2026-12-12T10:00:00.000Z",
    },
  ];
  const two = computeBeforeAfterComparison({
    subject: "linear_algebra",
    records: twoMilestoneRecords,
  });
  assert.equal(two.hasComparison, true);
  assert.equal(two.status, "ready");
  assert.equal(two.overallBeforePercent, 30);
  assert.equal(two.overallAfterPercent, 60);
  assert.equal(two.overallDelta, 30);
  assert.equal(two.improvedTopicsCount, 2);
  assert.equal(two.remainingWeaknesses.length, 1);
  assert.equal(two.remainingWeaknesses[0].topicId, "vector_spaces");
});

// ============================================================================
// AC6: Unified Exam & Practice History
// ============================================================================

test("AC6: unified history merges all 3 sources newest-first, filters cleanly, and handles empty state", () => {
  assert.deepEqual(summarizeHistoryCounts([]), {
    total: 0,
    examSessions: 0,
    comprehensiveTests: 0,
    classroomAssignments: 0,
    graded: 0,
    unverified: 0,
    inProgress: 0,
  });

  const entries = buildUnifiedHistory([
    {
      id: "exam:1",
      kind: "exam_session",
      subject: "calculus_1",
      title: "Đề thử GT1 Q03",
      timestamp: "2026-12-09T09:00:00.000Z",
      status: "graded",
      scoreEarned: 6.5,
      scoreMax: 10,
      understandingPercent: 65,
      detailHref: "/sv/kip-thi/1",
    },
    {
      id: "comp:1",
      kind: "comprehensive_test",
      subject: "calculus_1",
      title: "Bài kiểm tra tổng Giải tích 1 #1",
      timestamp: "2026-12-12T12:00:00.000Z",
      status: "graded",
      scoreEarned: 8,
      scoreMax: 10,
      understandingPercent: 80,
      detailHref: "/sv/kiem-tra-tong?attempt=1",
    },
    {
      id: "cls:1",
      kind: "classroom_assignment",
      subject: "linear_algebra",
      title: "Bài tập chương 2",
      timestamp: "2026-12-10T15:00:00.000Z",
      status: "unverified",
      scoreEarned: null,
      scoreMax: 10,
      understandingPercent: null,
      detailHref: "/sv/lop/c1/bai-tap/a1/ket-qua",
      wrongReviewHref: "/sv/cau-sai/c1/a1",
    },
  ]);

  // Sorted newest first
  assert.deepEqual(
    entries.map((e) => e.id),
    ["comp:1", "cls:1", "exam:1"]
  );
  assert.equal(summarizeHistoryCounts(entries).total, 3);
  assert.equal(
    filterHistoryEntries(entries, { subject: "calculus_1" }).length,
    2
  );
  assert.equal(
    filterHistoryEntries(entries, { kind: "comprehensive_test" }).length,
    1
  );
  assert.equal(
    filterHistoryEntries(entries, { status: "unverified" })[0].understandingPercent,
    null
  );
  assert.equal(
    filterHistoryEntries(entries, { query: "chương 2" }).length,
    1
  );
});

// ============================================================================
// AC7 & AC9: Security invariants — auth guards, no client secret imports, no PostgREST methus_private
// ============================================================================

test("AC7: B05 API routes enforce requireSession, avoid PostgREST methus_private calls, and keep private pool server-only", () => {
  const apiRoutes = [
    "src/app/api/learning/overview/route.ts",
    "src/app/api/learning/fsrs/route.ts",
    "src/app/api/learning/comprehensive/route.ts",
  ];
  for (const rel of apiRoutes) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(src.includes("requireSession(request)"), `${rel} must enforce requireSession`);
    assert.ok(src.includes("private, no-store"), `${rel} must set private no-store headers`);
    assert.ok(!src.includes('.schema("methus_private")'), `${rel} must not call PostgREST methus_private`);
  }

  const serverServices = [
    "src/lib/services/learning-store.ts",
    "src/lib/services/learning-aggregator.ts",
    "src/lib/services/comprehensive-pool.ts",
  ];
  for (const rel of serverServices) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(!src.includes('.schema("methus_private")'), `${rel} must not call PostgREST methus_private`);
  }

  const clientPages = [
    "src/app/sv/on-tap/page.tsx",
    "src/app/sv/kiem-tra-tong/page.tsx",
    "src/app/sv/lich-su/page.tsx",
    "src/app/sv/page.tsx",
  ];
  for (const rel of clientPages) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(!src.includes("comprehensive-pool"), `${rel} must never import server question pool`);
    assert.ok(!src.includes("learning-store"), `${rel} must never import server learning store`);
  }
});
