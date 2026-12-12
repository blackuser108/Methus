/**
 * Subject-specific Comprehensive Test ("Bài kiểm tra tổng") builder and server-side grader (AC4).
 * - Prioritizes topics where the student currently has weak mastery (< 70%)
 * - Guarantees coverage questions from other topics in the subject
 * - Suggests taking after baseline + reviewing priority topics, while ALWAYS allowing early start
 * - Keeps all answer keys / rubrics strictly server-side (never included in public payloads)
 */

import { aggregateStudentEvidence, classifyMasteryLevel } from "./mastery-engine.mjs";
import { getSubjectMeta, isTrackedSubject } from "./subjects-catalog.mjs";

const PRIVATE_KEY_FIELDS = new Set([
  "answer",
  "expectedAnswer",
  "expected_answer",
  "groupAnswers",
  "group_answers",
  "solution",
  "rubric",
  "viva",
  "viva_parts",
  "reference",
  "privateKey",
]);

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

/**
 * Strip all private answer/rubric/solution fields before any question is sent to the browser.
 */
export function sanitizePublicQuestion(item, position) {
  const safeOptions = Array.isArray(item.options)
    ? item.options.map((opt) => ({
        label: String(opt.label ?? ""),
        text: String(opt.text ?? ""),
      }))
    : item.options &&
        typeof item.options === "object" &&
        Array.isArray(item.options.statements)
      ? {
          statements: item.options.statements.map((st) => ({
            label: String(st.label ?? ""),
            text: String(st.text ?? ""),
          })),
        }
      : null;

  return {
    id: String(item.id),
    code: String(item.code ?? `Q${String(position).padStart(2, "0")}`),
    position,
    subject: item.subject,
    topicId: String(item.topicId ?? "general"),
    topicLabel: String(item.topicLabel ?? "Chuyên đề chung"),
    submissionType: item.submissionType ?? "multiple_choice",
    title: String(item.title ?? `Câu ${position}`),
    problemText: String(item.problemText ?? ""),
    problemLatex: item.problemLatex ? String(item.problemLatex) : null,
    options: safeOptions,
    maxPoints:
      typeof item.maxPoints === "number" && Number.isFinite(item.maxPoints) && item.maxPoints > 0
        ? round2(item.maxPoints)
        : 1,
    selectionBucket: item.selectionBucket === "weak_gap" ? "weak_gap" : "coverage",
  };
}

/**
 * Defensive recursive check used in tests & serialization to guarantee zero leaked keys.
 */
export function containsPrivateKeyFields(value) {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsPrivateKeyFields(item));
  }
  for (const [k, v] of Object.entries(value)) {
    if (PRIVATE_KEY_FIELDS.has(k)) return true;
    if (v && typeof v === "object" && containsPrivateKeyFields(v)) return true;
  }
  return false;
}

/**
 * Compute readiness guidance for a subject's Comprehensive Test.
 * Always keeps `canStart: true` so students can voluntarily start early (AC4).
 */
export function computeComprehensiveReadiness({
  subject,
  hasBaseline = false,
  weakTopicsCount = 0,
  reviewedTopicsCount = 0,
  recentAttemptsCount = 0,
}) {
  const meta = getSubjectMeta(subject);
  const subjectName = meta?.title ?? subject;

  if (!hasBaseline) {
    return {
      subject,
      recommended: false,
      canStart: true,
      stage: "early_no_baseline",
      badge: "Có thể làm sớm",
      reason: `Môn ${subjectName} chưa có mốc chẩn đoán ban đầu. Gợi ý làm 1 đề trong Ngân hàng đề trước để nhắm đúng lỗ hổng — bạn vẫn có thể chủ động làm Bài kiểm tra tổng ngay để lập mốc đầu tiên.`,
      recentAttemptsCount,
    };
  }

  if (weakTopicsCount > 0 && reviewedTopicsCount === 0) {
    return {
      subject,
      recommended: false,
      canStart: true,
      stage: "review_priority_first",
      badge: "Gợi ý ôn lỗ hổng trước",
      reason: `Bạn đang có ${weakTopicsCount} chuyên đề yếu ở môn ${subjectName}. Gợi ý ôn và đánh giá nhịp nhớ FSRS trước khi kiểm tra tổng — hoặc chủ động làm sớm ngay nếu bạn đã sẵn sàng.`,
      recentAttemptsCount,
    };
  }

  return {
    subject,
    recommended: true,
    canStart: true,
    stage: "recommended_now",
    badge: "Đề xuất làm ngay",
    reason:
      weakTopicsCount > 0
        ? `Bạn đã có mốc đầu vào và đã ôn ${reviewedTopicsCount} chuyên đề ưu tiên ở môn ${subjectName}. Đây là thời điểm tốt để làm Bài kiểm tra tổng đo tiến bộ Trước / Sau!`
        : `Các chuyên đề đã đo ở môn ${subjectName} đang ở mức khá/vững. Làm Bài kiểm tra tổng để kiểm chứng độ bao phủ toàn môn và cập nhật tiến bộ.`,
    recentAttemptsCount,
  };
}

/**
 * Select questions for a Comprehensive Test:
 *  - Only uses objective items (multiple_choice / true_false) by default for reliable instant grading
 *  - Prioritizes weak topics (~60-70% of slots, weakest first) when the student has measured gaps
 *  - Reserves ~30-40% (at least 2 items when pool permits) from other topics for coverage
 */
export function selectComprehensiveQuestions({
  subject,
  pool,
  topicMastery = [],
  targetCount = 10,
  excludeIds = [],
  seed = 0,
}) {
  if (!isTrackedSubject(subject)) {
    throw new TypeError(`Unsupported subject: ${subject}`);
  }
  const excluded = new Set(excludeIds);
  const candidates = (pool ?? []).filter(
    (item) =>
      item &&
      item.subject === subject &&
      item.submissionType !== "written" &&
      !excluded.has(item.id)
  );
  if (candidates.length === 0) {
    return {
      publicQuestions: [],
      privateKeysById: {},
      summary: {
        totalQuestions: 0,
        weakGapCount: 0,
        coverageCount: 0,
        weakTopicsCovered: [],
        otherTopicsCovered: [],
      },
    };
  }

  const desiredTotal = Math.min(Math.max(4, Math.trunc(targetCount)), candidates.length);

  // Deterministic lightweight rotation so repeated tests vary question selection nicely
  const rotate = (arr, offset) => {
    if (arr.length <= 1) return arr;
    const shift = Math.abs(Math.trunc(offset)) % arr.length;
    return [...arr.slice(shift), ...arr.slice(0, shift)];
  };

  // Group candidates by topicId, preferring multiple_choice mixed with true_false
  const byTopic = new Map();
  for (const item of candidates) {
    const tId = item.topicId || "general";
    if (!byTopic.has(tId)) byTopic.set(tId, []);
    byTopic.get(tId).push(item);
  }
  for (const [tId, list] of byTopic.entries()) {
    const mc = list.filter((x) => x.submissionType === "multiple_choice");
    const tf = list.filter((x) => x.submissionType !== "multiple_choice");
    const interleaved = [];
    const maxLen = Math.max(mc.length, tf.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (mc[i]) interleaved.push(mc[i]);
      if (tf[i]) interleaved.push(tf[i]);
    }
    byTopic.set(tId, rotate(interleaved, seed));
  }

  // Classify topics into weak (<70% measured) vs other (coverage)
  const measuredWeakIds = (topicMastery ?? [])
    .filter((t) => t.status === "measured" && t.evaluated > 0 && t.percent !== null && t.percent < 70)
    .sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100))
    .map((t) => t.topicId)
    .filter((tId) => byTopic.has(tId));

  const weakSet = new Set(measuredWeakIds);
  const otherTopicIds = Array.from(byTopic.keys()).filter((tId) => !weakSet.has(tId));

  // Round-robin picker across ordered topic lists
  const takenIds = new Set();
  const picked = [];

  const pickFromTopics = (topicList, limit, bucket) => {
    let added = 0;
    let progressed = true;
    while (added < limit && progressed && topicList.length > 0) {
      progressed = false;
      for (const tId of topicList) {
        if (added >= limit) break;
        const list = byTopic.get(tId) ?? [];
        const nextItem = list.find((it) => !takenIds.has(it.id));
        if (nextItem) {
          takenIds.add(nextItem.id);
          picked.push({ item: nextItem, bucket });
          added += 1;
          progressed = true;
        }
      }
    }
    return added;
  };

  if (measuredWeakIds.length > 0 && otherTopicIds.length > 0) {
    // Prioritize weak topics (~65%), guarantee coverage (~35%, at least 2 when possible)
    const minCoverage = Math.min(
      otherTopicIds.reduce((sum, id) => sum + (byTopic.get(id)?.length ?? 0), 0),
      Math.max(2, Math.floor(desiredTotal * 0.35))
    );
    const weakTarget = Math.max(1, desiredTotal - minCoverage);
    const weakPicked = pickFromTopics(measuredWeakIds, weakTarget, "weak_gap");
    const remainingForCoverage = desiredTotal - weakPicked;
    pickFromTopics(otherTopicIds, remainingForCoverage, "coverage");

    // Top up if still short
    if (picked.length < desiredTotal) {
      pickFromTopics(measuredWeakIds, desiredTotal - picked.length, "weak_gap");
    }
    if (picked.length < desiredTotal) {
      pickFromTopics(otherTopicIds, desiredTotal - picked.length, "coverage");
    }
  } else {
    // Either no weak topics yet (early start / all strong) or all topics are weak
    const bucket = measuredWeakIds.length > 0 ? "weak_gap" : "coverage";
    const allTopics = measuredWeakIds.length > 0 ? measuredWeakIds : otherTopicIds;
    pickFromTopics(allTopics, desiredTotal, bucket);
  }

  // Normalize points so total max score is cleanly 10 points
  const count = picked.length;
  const basePoint = count > 0 ? Math.floor((10 / count) * 100) / 100 : 1;
  const publicQuestions = [];
  const privateKeysById = {};
  const weakTopicsCovered = new Set();
  const otherTopicsCovered = new Set();

  picked.forEach(({ item, bucket }, index) => {
    const position = index + 1;
    const isLast = index === count - 1;
    const points = isLast
      ? round2(10 - basePoint * (count - 1))
      : round2(basePoint);

    const pub = sanitizePublicQuestion(
      { ...item, maxPoints: points, selectionBucket: bucket },
      position
    );
    publicQuestions.push(pub);

    if (bucket === "weak_gap") weakTopicsCovered.add(pub.topicLabel);
    else otherTopicsCovered.add(pub.topicLabel);

    privateKeysById[pub.id] = {
      submissionType: pub.submissionType,
      answer: item.answer ?? null,
      groupAnswers: item.groupAnswers ?? null,
      maxPoints: points,
      topicId: pub.topicId,
      topicLabel: pub.topicLabel,
      hintTopic: pub.topicLabel,
    };
  });

  return {
    publicQuestions,
    privateKeysById,
    summary: {
      totalQuestions: publicQuestions.length,
      weakGapCount: publicQuestions.filter((q) => q.selectionBucket === "weak_gap").length,
      coverageCount: publicQuestions.filter((q) => q.selectionBucket === "coverage").length,
      weakTopicsCovered: Array.from(weakTopicsCovered),
      otherTopicsCovered: Array.from(otherTopicsCovered),
    },
  };
}

function normalizeScalarAnswer(val) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Grade a Comprehensive Test submission strictly server-side using private keys.
 * NEVER returns expectedAnswer, solution, or rubric in the graded payload!
 */
export function gradeComprehensiveSubmission({
  attemptId,
  subject,
  publicQuestions,
  privateKeysById,
  answers = {},
  submittedAt = new Date().toISOString(),
}) {
  const itemResults = [];
  const evidenceRecords = [];
  let totalEarned = 0;
  let totalPossible = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  for (const question of publicQuestions ?? []) {
    const key = privateKeysById?.[question.id];
    const maxPoints =
      typeof question.maxPoints === "number" && question.maxPoints > 0
        ? question.maxPoints
        : 1;
    totalPossible += maxPoints;

    const rawAns = answers?.[question.id];

    // Grouped True/False (A..E statements)
    if (key?.groupAnswers && typeof key.groupAnswers === "object") {
      const expectedEntries = Object.entries(key.groupAnswers);
      const studentObj =
        rawAns && typeof rawAns === "object" && !Array.isArray(rawAns) ? rawAns : {};
      let answeredSubs = 0;
      let matchedSubs = 0;

      for (const [label, expectedVal] of expectedEntries) {
        const picked = normalizeScalarAnswer(studentObj[label])?.toLowerCase() ?? null;
        if (picked === "true" || picked === "false") {
          answeredSubs += 1;
          if (picked === String(expectedVal).toLowerCase()) {
            matchedSubs += 1;
          }
        }
      }

      if (answeredSubs === 0) {
        unansweredCount += 1;
        itemResults.push({
          questionId: question.id,
          position: question.position,
          topicId: question.topicId,
          topicLabel: question.topicLabel,
          selectionBucket: question.selectionBucket,
          submittedAnswer: null,
          status: "not_attempted",
          isCorrect: null,
          fraction: null,
          earnedPoints: 0,
          maxPoints,
          feedback: "Bạn bỏ trống câu này (chưa tính vào mẫu số mức hiểu).",
        });
        evidenceRecords.push({
          id: `comp:${attemptId}:${question.id}`,
          subject,
          topicId: question.topicId,
          topicLabel: question.topicLabel,
          maxPoints,
          status: "not_attempted",
          fraction: null,
          sourceType: "comprehensive_test",
          sourceId: attemptId,
          sourceTitle: "Bài kiểm tra tổng",
          timestamp: submittedAt,
        });
        continue;
      }

      const fraction =
        expectedEntries.length > 0 ? round2(matchedSubs / expectedEntries.length) : 0;
      const earned = round2(fraction * maxPoints);
      totalEarned += earned;
      const allRight = matchedSubs === expectedEntries.length;
      if (allRight) correctCount += 1;
      else wrongCount += 1;

      itemResults.push({
        questionId: question.id,
        position: question.position,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        selectionBucket: question.selectionBucket,
        submittedAnswer: studentObj,
        status: "scored",
        isCorrect: allRight,
        fraction,
        earnedPoints: earned,
        maxPoints,
        feedback: allRight
          ? `Chính xác cả ${expectedEntries.length} mệnh đề trong chuyên đề ${question.topicLabel}.`
          : `Đúng ${matchedSubs}/${expectedEntries.length} mệnh đề. Cần rà lại phần ${question.topicLabel}.`,
      });
      evidenceRecords.push({
        id: `comp:${attemptId}:${question.id}`,
        subject,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        maxPoints,
        status: "scored",
        fraction,
        sourceType: "comprehensive_test",
        sourceId: attemptId,
        sourceTitle: "Bài kiểm tra tổng",
        timestamp: submittedAt,
      });
      continue;
    }

    // Scalar MC or single True/False
    const picked = normalizeScalarAnswer(rawAns);
    if (!picked) {
      unansweredCount += 1;
      itemResults.push({
        questionId: question.id,
        position: question.position,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        selectionBucket: question.selectionBucket,
        submittedAnswer: null,
        status: "not_attempted",
        isCorrect: null,
        fraction: null,
        earnedPoints: 0,
        maxPoints,
        feedback: "Bạn chưa chọn đáp án cho câu này (không tính vào mẫu số mức hiểu).",
      });
      evidenceRecords.push({
        id: `comp:${attemptId}:${question.id}`,
        subject,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        maxPoints,
        status: "not_attempted",
        fraction: null,
        sourceType: "comprehensive_test",
        sourceId: attemptId,
        sourceTitle: "Bài kiểm tra tổng",
        timestamp: submittedAt,
      });
      continue;
    }

    if (!key || !normalizeScalarAnswer(key.answer)) {
      itemResults.push({
        questionId: question.id,
        position: question.position,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        selectionBucket: question.selectionBucket,
        submittedAnswer: picked,
        status: "unverifiable",
        isCorrect: null,
        fraction: null,
        earnedPoints: 0,
        maxPoints,
        feedback: "Chưa xác minh được câu này trên máy chủ (không tính là 0%).",
      });
      evidenceRecords.push({
        id: `comp:${attemptId}:${question.id}`,
        subject,
        topicId: question.topicId,
        topicLabel: question.topicLabel,
        maxPoints,
        status: "unverifiable",
        fraction: null,
        sourceType: "comprehensive_test",
        sourceId: attemptId,
        sourceTitle: "Bài kiểm tra tổng",
        timestamp: submittedAt,
      });
      continue;
    }

    const isCorrect =
      picked.toLowerCase() === String(key.answer).trim().toLowerCase();
    const fraction = isCorrect ? 1 : 0;
    const earned = isCorrect ? maxPoints : 0;
    totalEarned += earned;
    if (isCorrect) correctCount += 1;
    else wrongCount += 1;

    itemResults.push({
      questionId: question.id,
      position: question.position,
      topicId: question.topicId,
      topicLabel: question.topicLabel,
      selectionBucket: question.selectionBucket,
      submittedAnswer: picked,
      status: "scored",
      isCorrect,
      fraction,
      earnedPoints: round2(earned),
      maxPoints,
      feedback: isCorrect
        ? `Trả lời chính xác ở chuyên đề ${question.topicLabel}.`
        : `Chưa chính xác ở chuyên đề ${question.topicLabel}. Nên ôn lại lý thuyết và làm thêm bài tập chuyên đề này.`,
    });
    evidenceRecords.push({
      id: `comp:${attemptId}:${question.id}`,
      subject,
      topicId: question.topicId,
      topicLabel: question.topicLabel,
      maxPoints,
      status: "scored",
      fraction,
      sourceType: "comprehensive_test",
      sourceId: attemptId,
      sourceTitle: "Bài kiểm tra tổng",
      timestamp: submittedAt,
    });
  }

  const agg = aggregateStudentEvidence(evidenceRecords, {
    includeCanonicalEmptyTopics: false,
  });
  const subj = agg.subjects.find((s) => s.subject === subject);
  const overallPercent = subj?.mastery.percent ?? null;
  const overallStatus = subj?.mastery.status ?? "insufficient_data";
  const classification = classifyMasteryLevel(overallPercent, overallStatus);

  const topicBreakdown = (subj?.topics ?? []).map((t) => ({
    topicId: t.topicId,
    topicLabel: t.topicLabel,
    percent: t.percent,
    evaluated: t.evaluated,
    planned: t.planned,
    status: t.status,
    level: t.level,
    label: t.label,
  }));

  return {
    scoreEarned: round2(totalEarned),
    scoreMax: round2(totalPossible),
    understandingPercent: overallPercent,
    understandingStatus: overallStatus,
    masteryLevel: classification.level,
    masteryLabel: classification.label,
    evaluatedCount: subj?.mastery.evaluated ?? 0,
    plannedCount: publicQuestions.length,
    correctCount,
    wrongCount,
    unansweredCount,
    topicBreakdown,
    itemResults,
    gradedAt: submittedAt,
    // Keep percentage rounded consistently for callers
    scorePercentOfMax:
      totalPossible > 0 ? round1((totalEarned / totalPossible) * 100) : null,
  };
}
