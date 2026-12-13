/**
 * Before / After comparison and Remaining Weaknesses engine (AC5).
 * Strictly requires >= 2 distinct measured milestones for a subject before computing deltas.
 * Never fabricates baseline/post numbers when 0 or 1 milestone exists.
 */

import {
  aggregateStudentEvidence,
  classifyMasteryLevel,
  isEvidenceEligible,
} from "./mastery-engine.mjs";

function round1(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Group raw evidence records of a single subject into chronological measured milestones.
 * Each distinct (sourceType, sourceId) with >= 1 scored evidence record forms one milestone.
 */
export function buildSubjectMilestones(subject, records) {
  const bySource = new Map();

  for (const rec of records ?? []) {
    if (!rec || rec.subject !== subject) continue;
    const key = `${rec.sourceType}:${rec.sourceId}`;
    if (!bySource.has(key)) {
      bySource.set(key, {
        id: rec.sourceId,
        sourceType: rec.sourceType,
        title: rec.sourceTitle || "Đề đánh giá",
        timestamp: rec.timestamp || null,
        records: [],
      });
    }
    const group = bySource.get(key);
    group.records.push(rec);
    if (rec.timestamp && (!group.timestamp || rec.timestamp > group.timestamp)) {
      group.timestamp = rec.timestamp;
    }
  }

  const milestones = [];
  for (const group of bySource.values()) {
    const scoredCount = group.records.filter(isEvidenceEligible).length;
    if (scoredCount === 0) continue; // Only measured milestones count as valid before/after checkpoints

    const agg = aggregateStudentEvidence(group.records, {
      includeCanonicalEmptyTopics: false,
    });
    const subjSummary = agg.subjects.find((s) => s.subject === subject);
    if (!subjSummary || subjSummary.mastery.status !== "measured") continue;

    const topicMap = {};
    for (const t of subjSummary.topics) {
      topicMap[t.topicId] = {
        topicId: t.topicId,
        topicLabel: t.topicLabel,
        percent: t.percent,
        earned: t.earned,
        possible: t.possible,
        evaluated: t.evaluated,
        planned: t.planned,
        status: t.status,
      };
    }

    milestones.push({
      id: group.id,
      sourceType: group.sourceType,
      title: group.title,
      timestamp: group.timestamp || "1970-01-01T00:00:00.000Z",
      overallPercent: subjSummary.mastery.percent,
      evaluated: subjSummary.mastery.evaluated,
      planned: subjSummary.mastery.planned,
      topics: topicMap,
    });
  }

  // Chronological order: earliest first
  milestones.sort((a, b) => {
    const ta = new Date(a.timestamp).getTime() || 0;
    const tb = new Date(b.timestamp).getTime() || 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  return milestones;
}

/**
 * Compute Before / After comparison and remaining weaknesses for one subject.
 */
export function computeBeforeAfterComparison({
  subject,
  records,
  currentTopics = [],
}) {
  const milestones = buildSubjectMilestones(subject, records);
  const milestoneCount = milestones.length;

  const currentTopicById = new Map(currentTopics.map((t) => [t.topicId, t]));

  if (milestoneCount < 2) {
    const baseline = milestones[0] ?? null;
    const status = milestoneCount === 0 ? "no_baseline" : "missing_post";
    const message =
      milestoneCount === 0
        ? "Chưa đủ mốc so sánh (0/2 mốc). Hãy làm ít nhất 1 đề chẩn đoán hoặc bài tập lớp có chấm điểm để lập mốc Trước."
        : "Mới có 1 mốc đo ban đầu (1/2 mốc). Hãy ôn các chuyên đề yếu rồi làm Bài kiểm tra tổng để tạo mốc Sau và đối chiếu tiến bộ.";

    return {
      subject,
      hasComparison: false,
      status,
      milestoneCount,
      message,
      baseline: baseline
        ? {
            id: baseline.id,
            sourceType: baseline.sourceType,
            title: baseline.title,
            timestamp: baseline.timestamp,
            overallPercent: baseline.overallPercent,
            evaluated: baseline.evaluated,
          }
        : null,
      latest: null,
      overallBeforePercent: baseline ? baseline.overallPercent : null,
      overallAfterPercent: null,
      overallDelta: null,
      improvedTopicsCount: 0,
      declinedTopicsCount: 0,
      unchangedTopicsCount: 0,
      comparedTopicsCount: 0,
      topicComparisons: [],
      remainingWeaknesses: [],
    };
  }

  const baseline = milestones[0];
  const latest = milestones[milestones.length - 1];

  const overallBeforePercent = baseline.overallPercent;
  const overallAfterPercent = latest.overallPercent;
  const overallDelta =
    overallBeforePercent !== null && overallAfterPercent !== null
      ? round1(overallAfterPercent - overallBeforePercent)
      : null;

  const topicIds = new Set([
    ...Object.keys(baseline.topics),
    ...Object.keys(latest.topics),
  ]);
  for (const t of currentTopics) {
    if (t.status === "measured") topicIds.add(t.topicId);
  }

  const topicComparisons = [];
  let improvedTopicsCount = 0;
  let declinedTopicsCount = 0;
  let unchangedTopicsCount = 0;
  let comparedTopicsCount = 0;

  for (const topicId of topicIds) {
    const bTopic = baseline.topics[topicId] ?? null;
    const lTopic = latest.topics[topicId] ?? null;
    const curTopic = currentTopicById.get(topicId) ?? null;

    const topicLabel =
      lTopic?.topicLabel ?? bTopic?.topicLabel ?? curTopic?.topicLabel ?? topicId;
    const beforePercent =
      bTopic && bTopic.status === "measured" ? bTopic.percent : null;
    const afterPercent =
      lTopic && lTopic.status === "measured" ? lTopic.percent : null;
    const currentPercent =
      curTopic && curTopic.status === "measured" ? curTopic.percent : afterPercent ?? beforePercent;

    let delta = null;
    let trend = "insufficient_data";

    if (beforePercent !== null && afterPercent !== null) {
      delta = round1(afterPercent - beforePercent);
      comparedTopicsCount += 1;
      if (delta > 0) {
        trend = "improved";
        improvedTopicsCount += 1;
      } else if (delta < 0) {
        trend = "declined";
        declinedTopicsCount += 1;
      } else {
        trend = "unchanged";
        unchangedTopicsCount += 1;
      }
    } else if (beforePercent === null && afterPercent !== null) {
      trend = "newly_measured";
    } else if (beforePercent !== null && afterPercent === null) {
      trend = "not_retested";
    }

    const effectiveLatestPercent = afterPercent !== null ? afterPercent : currentPercent;
    const classification = classifyMasteryLevel(
      effectiveLatestPercent,
      effectiveLatestPercent === null ? "insufficient_data" : "measured"
    );

    topicComparisons.push({
      topicId,
      topicLabel,
      beforePercent,
      afterPercent,
      currentPercent,
      delta,
      trend,
      latestLevel: classification.level,
      latestLabel: classification.label,
      isRemainingWeakness:
        effectiveLatestPercent !== null && effectiveLatestPercent < 70,
      practiceLinks: curTopic?.practiceLinks ?? [],
    });
  }

  // Sort comparisons: remaining weaknesses first (lowest latest % first), then largest improvement
  topicComparisons.sort((a, b) => {
    if (a.isRemainingWeakness !== b.isRemainingWeakness) {
      return a.isRemainingWeakness ? -1 : 1;
    }
    const aPct = a.afterPercent ?? a.currentPercent ?? 101;
    const bPct = b.afterPercent ?? b.currentPercent ?? 101;
    if (aPct !== bPct) return aPct - bPct;
    return (b.delta ?? -999) - (a.delta ?? -999);
  });

  const remainingWeaknesses = topicComparisons
    .filter((t) => t.isRemainingWeakness)
    .map((t) => {
      const latestPct = t.afterPercent ?? t.currentPercent ?? 0;
      const recommendation =
        latestPct < 50
          ? `Mức hiểu còn thấp (${String(latestPct).replace(".", ",")}%). Ưu tiên ôn lại kiến thức nền, làm lại câu sai và đánh giá nhịp FSRS.`
          : t.trend === "declined"
            ? `Mức hiểu giảm ${String(Math.abs(t.delta ?? 0)).replace(".", ",")}% điểm phần trăm so với mốc Trước. Nên ôn củng cố lại ngay.`
            : "Đã có tiến triển nhưng chưa đạt ngưỡng vững (70%). Tiếp tục ôn giãn cách rồi kiểm tra tổng lại.";
      return {
        topicId: t.topicId,
        topicLabel: t.topicLabel,
        beforePercent: t.beforePercent,
        afterPercent: t.afterPercent,
        currentPercent: t.currentPercent,
        delta: t.delta,
        trend: t.trend,
        level: t.latestLevel,
        label: t.latestLabel,
        recommendation,
        practiceLinks: t.practiceLinks,
      };
    });

  return {
    subject,
    hasComparison: true,
    status: "ready",
    milestoneCount,
    message:
      overallDelta !== null && overallDelta > 0
        ? `Tiến bộ +${String(overallDelta).replace(".", ",")}% điểm phần trăm so với mốc ban đầu.`
        : overallDelta !== null && overallDelta < 0
          ? `Giảm ${String(Math.abs(overallDelta)).replace(".", ",")}% điểm phần trăm so với mốc ban đầu — hãy tập trung vào các điểm yếu còn lại.`
          : "Mức hiểu tổng môn giữ nguyên giữa hai mốc đo.",
    baseline: {
      id: baseline.id,
      sourceType: baseline.sourceType,
      title: baseline.title,
      timestamp: baseline.timestamp,
      overallPercent: baseline.overallPercent,
      evaluated: baseline.evaluated,
    },
    latest: {
      id: latest.id,
      sourceType: latest.sourceType,
      title: latest.title,
      timestamp: latest.timestamp,
      overallPercent: latest.overallPercent,
      evaluated: latest.evaluated,
    },
    overallBeforePercent,
    overallAfterPercent,
    overallDelta,
    improvedTopicsCount,
    declinedTopicsCount,
    unchangedTopicsCount,
    comparedTopicsCount,
    topicComparisons,
    remainingWeaknesses,
  };
}
