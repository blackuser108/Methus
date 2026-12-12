/**
 * Mastery aggregation engine for Methus B05.
 * Strictly follows L03 `contract/muc-hieu.mjs` semantics:
 *  - Scored evidence (status === "scored", fraction in [0, 1]) contributes to earned, possible, evaluated.
 *  - Pending/unverified evidence ("not_attempted" | "unverifiable" | "error") MUST have fraction === null
 *    and NEVER contributes to the denominator or converts into 0%.
 *  - 0% (evaluated > 0, earned === 0) is strictly distinct from "Chưa đủ dữ liệu" (evaluated === 0, percent === null).
 */

import {
  SUBJECT_IDS,
  getCanonicalTopics,
  getSubjectMeta,
  isTrackedSubject,
} from "./subjects-catalog.mjs";

export const PENDING_EVIDENCE_STATUSES = new Set([
  "not_attempted",
  "unverifiable",
  "error",
]);

function nonemptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function newMetric() {
  return { earned: 0, possible: 0, evaluated: 0, planned: 0 };
}

function addEvidence(metric, maxPoints, outcome) {
  metric.planned += 1;
  if (outcome?.status === "scored") {
    metric.earned += outcome.fraction * maxPoints;
    metric.possible += maxPoints;
    metric.evaluated += 1;
  }
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function summarizeMetric(metric) {
  const earned = Math.round(metric.earned * 10000) / 10000;
  const possible = Math.round(metric.possible * 10000) / 10000;
  return {
    percent:
      metric.evaluated === 0 || possible <= 0
        ? null
        : Math.round(1000 * (metric.earned / metric.possible)) / 10,
    earned,
    possible,
    evaluated: metric.evaluated,
    planned: metric.planned,
    status: metric.evaluated === 0 ? "insufficient_data" : "measured",
  };
}

/**
 * Direct implementation of L03 `aggregateMastery(plan, outcomes)`.
 * Each planned item belongs to one primary topic and has positive `maxPoints`.
 */
export function aggregateMastery(plan, outcomes) {
  if (!Array.isArray(plan) || !Array.isArray(outcomes)) {
    throw new TypeError("plan and outcomes must be arrays");
  }

  const items = new Map();
  const subjects = new Map();
  for (const item of plan) {
    if (
      !item ||
      ![item.id, item.subject, item.topic].every(nonemptyString) ||
      !Number.isFinite(item.maxPoints) ||
      item.maxPoints <= 0
    ) {
      throw new TypeError("invalid planned evidence");
    }
    if (items.has(item.id)) {
      throw new TypeError(`duplicate planned evidence: ${item.id}`);
    }
    items.set(item.id, item);
    if (!subjects.has(item.subject)) {
      subjects.set(item.subject, { metric: newMetric(), topics: new Map() });
    }
    const { topics } = subjects.get(item.subject);
    if (!topics.has(item.topic)) {
      topics.set(item.topic, newMetric());
    }
  }

  const resultById = new Map();
  for (const outcome of outcomes) {
    if (!outcome || !items.has(outcome.id) || resultById.has(outcome.id)) {
      throw new TypeError("outcome must match one unique planned evidence id");
    }
    if (outcome.status === "scored") {
      if (
        !Number.isFinite(outcome.fraction) ||
        outcome.fraction < 0 ||
        outcome.fraction > 1
      ) {
        throw new TypeError(`invalid scored fraction: ${outcome.id}`);
      }
    } else if (
      !PENDING_EVIDENCE_STATUSES.has(outcome.status) ||
      outcome.fraction !== null
    ) {
      throw new TypeError(`pending outcomes require a null fraction: ${outcome.id}`);
    }
    resultById.set(outcome.id, outcome);
  }

  const overall = newMetric();
  for (const [id, item] of items) {
    const outcome = resultById.get(id);
    const subject = subjects.get(item.subject);
    addEvidence(overall, item.maxPoints, outcome);
    addEvidence(subject.metric, item.maxPoints, outcome);
    addEvidence(subject.topics.get(item.topic), item.maxPoints, outcome);
  }

  return {
    overall: summarizeMetric(overall),
    subjects: Array.from(subjects, ([subject, value]) => ({
      subject,
      ...summarizeMetric(value.metric),
      topics: Array.from(value.topics, ([topic, metric]) => ({
        topic,
        ...summarizeMetric(metric),
      })),
    })),
  };
}

/**
 * Classify a mastery percentage into clear Vietnamese mastery levels.
 * Explicitly separates 0% (measured weak) from null (insufficient_data).
 */
export function classifyMasteryLevel(percent, status = null) {
  if (status === "insufficient_data" || percent === null || !Number.isFinite(percent)) {
    return {
      level: "insufficient_data",
      label: "Chưa đủ dữ liệu",
      shortLabel: "Chưa đủ dữ liệu",
      tone: "outline",
      isWeak: false,
      eligibleForReview: false,
    };
  }
  if (percent < 50) {
    return {
      level: "weak",
      label: "Lỗ hổng nặng",
      shortLabel: "Yếu",
      tone: "pink",
      isWeak: true,
      eligibleForReview: true,
    };
  }
  if (percent < 70) {
    return {
      level: "needs_work",
      label: "Cần củng cố",
      shortLabel: "Cần ôn",
      tone: "yellow",
      isWeak: true,
      eligibleForReview: true,
    };
  }
  if (percent < 85) {
    return {
      level: "developing",
      label: "Khá vững",
      shortLabel: "Khá",
      tone: "cyan",
      isWeak: false,
      eligibleForReview: true,
    };
  }
  return {
    level: "mastered",
    label: "Nắm vững",
    shortLabel: "Vững",
    tone: "lime",
    isWeak: false,
    eligibleForReview: true,
  };
}

export function isEvidenceEligible(record) {
  return (
    record != null &&
    record.status === "scored" &&
    typeof record.fraction === "number" &&
    Number.isFinite(record.fraction) &&
    record.fraction >= 0 &&
    record.fraction <= 1 &&
    typeof record.maxPoints === "number" &&
    Number.isFinite(record.maxPoints) &&
    record.maxPoints > 0
  );
}

/**
 * Aggregate rich student evidence records across both tracked subjects (Giải tích 1 & ĐSTT)
 * and all their topics (canonical + any custom topics with real evidence).
 */
export function aggregateStudentEvidence(records, options = {}) {
  const includeCanonicalEmptyTopics = options.includeCanonicalEmptyTopics !== false;
  const overallMetric = newMetric();
  let overallUnverified = 0;
  let overallNotAttempted = 0;

  const subjectBuckets = new Map();
  for (const subjectId of SUBJECT_IDS) {
    const meta = getSubjectMeta(subjectId);
    const topicsMap = new Map();
    if (includeCanonicalEmptyTopics) {
      for (const topic of getCanonicalTopics(subjectId)) {
        topicsMap.set(topic.id, {
          topicId: topic.id,
          topicLabel: topic.label,
          metric: newMetric(),
          unverifiedCount: 0,
          notAttemptedCount: 0,
          wrongCount: 0,
          sources: new Set(),
          practiceLinks: new Map(),
          lastMeasuredAt: null,
        });
      }
    }
    subjectBuckets.set(subjectId, {
      subject: subjectId,
      title: meta.title,
      shortLabel: meta.shortLabel,
      description: meta.description,
      metric: newMetric(),
      unverifiedCount: 0,
      notAttemptedCount: 0,
      wrongCount: 0,
      topics: topicsMap,
    });
  }

  for (const rec of records ?? []) {
    if (!rec || !isTrackedSubject(rec.subject)) continue;
    const maxPoints =
      typeof rec.maxPoints === "number" && Number.isFinite(rec.maxPoints) && rec.maxPoints > 0
        ? rec.maxPoints
        : 1;
    const topicId = nonemptyString(rec.topicId) ? rec.topicId.trim() : "general";
    const topicLabel = nonemptyString(rec.topicLabel) ? rec.topicLabel.trim() : topicId;

    const bucket = subjectBuckets.get(rec.subject);
    if (!bucket.topics.has(topicId)) {
      bucket.topics.set(topicId, {
        topicId,
        topicLabel,
        metric: newMetric(),
        unverifiedCount: 0,
        notAttemptedCount: 0,
        wrongCount: 0,
        sources: new Set(),
        practiceLinks: new Map(),
        lastMeasuredAt: null,
      });
    }
    const topicBucket = bucket.topics.get(topicId);

    const normalizedOutcome = isEvidenceEligible(rec)
      ? { status: "scored", fraction: rec.fraction }
      : {
          status: PENDING_EVIDENCE_STATUSES.has(rec.status) ? rec.status : "unverifiable",
          fraction: null,
        };

    addEvidence(overallMetric, maxPoints, normalizedOutcome);
    addEvidence(bucket.metric, maxPoints, normalizedOutcome);
    addEvidence(topicBucket.metric, maxPoints, normalizedOutcome);

    if (normalizedOutcome.status === "scored") {
      if (rec.sourceType) topicBucket.sources.add(rec.sourceType);
      if (normalizedOutcome.fraction < 0.7) {
        bucket.wrongCount += 1;
        topicBucket.wrongCount += 1;
      }
      if (rec.timestamp) {
        if (!topicBucket.lastMeasuredAt || rec.timestamp > topicBucket.lastMeasuredAt) {
          topicBucket.lastMeasuredAt = rec.timestamp;
        }
      }
    } else if (normalizedOutcome.status === "unverifiable" || normalizedOutcome.status === "error") {
      overallUnverified += 1;
      bucket.unverifiedCount += 1;
      topicBucket.unverifiedCount += 1;
    } else {
      overallNotAttempted += 1;
      bucket.notAttemptedCount += 1;
      topicBucket.notAttemptedCount += 1;
    }

    if (rec.practiceHref && rec.practiceLabel) {
      topicBucket.practiceLinks.set(rec.practiceHref, {
        href: rec.practiceHref,
        label: rec.practiceLabel,
        kind: rec.sourceType ?? "exam_session",
      });
    }
  }

  const overallSummary = summarizeMetric(overallMetric);
  const overallClass = classifyMasteryLevel(overallSummary.percent, overallSummary.status);

  const subjects = SUBJECT_IDS.map((subjectId) => {
    const bucket = subjectBuckets.get(subjectId);
    const summary = summarizeMetric(bucket.metric);
    const classification = classifyMasteryLevel(summary.percent, summary.status);

    const topics = Array.from(bucket.topics.values()).map((tb) => {
      const tSummary = summarizeMetric(tb.metric);
      const tClass = classifyMasteryLevel(tSummary.percent, tSummary.status);
      return {
        topicId: tb.topicId,
        topicLabel: tb.topicLabel,
        subject: subjectId,
        ...tSummary,
        ...tClass,
        unverifiedCount: tb.unverifiedCount,
        notAttemptedCount: tb.notAttemptedCount,
        wrongCount: tb.wrongCount,
        sources: Array.from(tb.sources),
        lastMeasuredAt: tb.lastMeasuredAt,
        practiceLinks: Array.from(tb.practiceLinks.values()).slice(0, 3),
      };
    });

    // Priority gaps: strictly eligible measured topics (< 70% first, then any weak measured topics)
    const eligibleTopics = topics.filter((t) => t.status === "measured" && t.evaluated > 0);
    const priorityGaps = eligibleTopics
      .filter((t) => t.percent !== null && t.percent < 70)
      .sort((a, b) => {
        if ((a.percent ?? 100) !== (b.percent ?? 100)) {
          return (a.percent ?? 100) - (b.percent ?? 100);
        }
        return b.wrongCount - a.wrongCount;
      });

    return {
      subject: subjectId,
      title: bucket.title,
      shortLabel: bucket.shortLabel,
      description: bucket.description,
      mastery: {
        ...summary,
        ...classification,
        unverifiedCount: bucket.unverifiedCount,
        notAttemptedCount: bucket.notAttemptedCount,
        wrongCount: bucket.wrongCount,
      },
      topics,
      eligibleTopicsCount: eligibleTopics.length,
      priorityGaps,
    };
  });

  return {
    overall: {
      ...overallSummary,
      ...overallClass,
      unverifiedCount: overallUnverified,
      notAttemptedCount: overallNotAttempted,
      deltaPrecisionNote: round1(overallSummary.percent ?? 0),
    },
    subjects,
  };
}

/**
 * Compute per-written-item max points matching `methus_private.exam_written_item_max`.
 */
export function computeWrittenItemMax(position, writtenTotal, writtenScoringMode) {
  const total = Number(writtenTotal) || 0;
  if (total <= 0) return 1;
  if (writtenScoringMode === "q03_3_3_4") {
    const q03Cap = Math.max(0.01, Math.floor(total * 0.3 * 100) / 100);
    return Number((position === 13 ? total - 2 * q03Cap : q03Cap).toFixed(2));
  }
  const legacyCap = Math.floor((total / 3) * 100) / 100;
  return Number((position === 11 ? total - 2 * legacyCap : legacyCap).toFixed(2));
}

/**
 * Format mastery percent cleanly for display.
 * 0 -> "0%", 33.3 -> "33,3%", null -> "Chưa đủ dữ liệu".
 */
export function formatMasteryPercentVi(percent, status = null) {
  if (status === "insufficient_data" || percent === null || !Number.isFinite(percent)) {
    return "Chưa đủ dữ liệu";
  }
  const rounded = round1(percent);
  return `${String(rounded).replace(".", ",")}%`;
}
