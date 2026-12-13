/**
 * FSRS v4.5 / v5 spaced repetition scheduling engine for Methus B05.
 * Strictly schedules ONLY topics with eligible measured evidence (`status === "measured"` and `evaluated > 0`).
 * Supports optional per-subject target exam dates and 4 recall ratings:
 *   1 = Quên (again), 2 = Khó (hard), 3 = Tốt (good), 4 = Dễ (easy).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const FSRS_FACTOR = 19 / 81;
const FSRS_DECAY = -0.5;
const DEFAULT_RETENTION = 0.9;
const MAX_INTERVAL_DAYS = 180;

// Default FSRS-4.5 weights (w0..w18)
export const FSRS_WEIGHTS = Object.freeze([
  0.40255, // w0: initial stability Again
  1.18385, // w1: initial stability Hard
  3.173,   // w2: initial stability Good
  15.69105,// w3: initial stability Easy
  7.1949,  // w4: initial difficulty base
  0.5345,  // w5: initial difficulty grade scaling
  1.4604,  // w6: difficulty delta per rating
  0.0046,  // w7: mean reversion weight
  1.54575, // w8: recall stability factor
  0.1192,  // w9: stability power decay
  1.01925, // w10: retrievability gain
  1.9395,  // w11: lapse stability base
  0.11,    // w12: lapse difficulty power
  0.29605, // w13: lapse stability power
  2.2698,  // w14: lapse retrievability gain
  0.2315,  // w15: hard penalty
  2.9898,  // w16: easy bonus
  0.51655, // w17: same-day stability factor
  0.6621,  // w18: same-day rating offset
]);

export const FSRS_RATINGS = Object.freeze([
  { rating: 1, key: "again", label: "Quên", hint: "Ôn lại ngay", tone: "pink" },
  { rating: 2, key: "hard", label: "Khó", hint: "Nhắc sớm hơn", tone: "yellow" },
  { rating: 3, key: "good", label: "Tốt", hint: "Đúng nhịp giãn cách", tone: "cyan" },
  { rating: 4, key: "easy", label: "Dễ", hint: "Giãn khoảng dài hơn", tone: "lime" },
]);

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

export function makeFsrsCardKey(subject, topicId) {
  return `${subject}:${topicId}`;
}

export function isValidTargetExamDate(dateStr) {
  if (typeof dateStr !== "string") return false;
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const parsed = new Date(`${trimmed}T23:59:59.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(trimmed);
}

export function computeDaysUntilExam(targetExamDate, now = new Date()) {
  if (!isValidTargetExamDate(targetExamDate)) return null;
  const nowDate = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(nowDate.getTime())) return null;
  const target = new Date(`${targetExamDate.trim()}T23:59:59.000Z`);
  const diffDays = (target.getTime() - nowDate.getTime()) / DAY_MS;
  return Math.ceil(diffDays);
}

/**
 * Retrievability R(t, S) = (1 + F * t / S)^C
 */
export function computeRetrievability(elapsedDays, stability) {
  const s = Math.max(0.1, Number(stability) || 0.1);
  const t = Math.max(0, Number(elapsedDays) || 0);
  return clamp(Math.pow(1 + (FSRS_FACTOR * t) / s, FSRS_DECAY), 0.01, 1);
}

/**
 * Convert stability (days) and target retention into review interval (days).
 */
export function stabilityToIntervalDays(stability, desiredRetention = DEFAULT_RETENTION) {
  const s = Math.max(0.1, Number(stability) || 0.1);
  const r = clamp(desiredRetention, 0.75, 0.97);
  const raw = (s / FSRS_FACTOR) * (Math.pow(r, 1 / FSRS_DECAY) - 1);
  return clamp(round2(raw), 0.25, MAX_INTERVAL_DAYS);
}

function initialDifficultyForRating(rating) {
  const d0 = FSRS_WEIGHTS[4] - Math.exp(FSRS_WEIGHTS[5] * (rating - 1)) + 1;
  return clamp(round2(d0), 1, 10);
}

function nextDifficulty(currentD, rating) {
  const d0Good = initialDifficultyForRating(3);
  const delta = -FSRS_WEIGHTS[6] * (rating - 3);
  const linear = currentD + delta * ((10 - currentD) / 9);
  const meanReverted = FSRS_WEIGHTS[7] * d0Good + (1 - FSRS_WEIGHTS[7]) * linear;
  return clamp(round2(meanReverted), 1, 10);
}

function nextRecallStability(d, s, r, rating) {
  const hardPenalty = rating === 2 ? FSRS_WEIGHTS[15] : 1;
  const easyBonus = rating === 4 ? FSRS_WEIGHTS[16] : 1;
  const growth =
    Math.exp(FSRS_WEIGHTS[8]) *
    (11 - d) *
    Math.pow(Math.max(0.1, s), -FSRS_WEIGHTS[9]) *
    (Math.exp(FSRS_WEIGHTS[10] * (1 - r)) - 1) *
    hardPenalty *
    easyBonus;
  const nextS = s * (1 + growth);
  // Ensure strict progress even on immediate/early reviews where (1 - r) is near 0
  const floorMultiplier = rating === 2 ? 1.15 : rating === 3 ? 1.45 : 2.1;
  return round2(Math.max(s * floorMultiplier, nextS));
}

function nextForgetStability(d, s, r) {
  const raw =
    FSRS_WEIGHTS[11] *
    Math.pow(Math.max(1, d), -FSRS_WEIGHTS[12]) *
    (Math.pow(Math.max(0.1, s) + 1, FSRS_WEIGHTS[13]) - 1) *
    Math.exp(FSRS_WEIGHTS[14] * (1 - r));
  return round2(clamp(Math.min(raw, s * 0.5, 0.9), 0.2, Math.max(0.25, s * 0.6)));
}

/**
 * Create an initial FSRS card from an eligible measured topic.
 * Returns null if the topic does NOT have eligible measured data.
 */
export function createInitialFsrsCard(topicSummary, options = {}) {
  if (
    !topicSummary ||
    topicSummary.status !== "measured" ||
    !(topicSummary.evaluated > 0) ||
    topicSummary.percent === null
  ) {
    return null;
  }

  const nowDate = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const pct = clamp(Number(topicSummary.percent), 0, 100);
  const daysUntilExam = computeDaysUntilExam(options.targetExamDate, nowDate);

  let stability = 0.5;
  let difficulty = 7.4;
  let initialOffsetDays = 0;

  if (pct < 50) {
    stability = 0.5;
    difficulty = 7.6;
    initialOffsetDays = 0; // Due immediately
  } else if (pct < 70) {
    stability = 1.1;
    difficulty = 6.2;
    initialOffsetDays = 0; // Due today for priority reinforcement
  } else if (pct < 85) {
    stability = 2.6;
    difficulty = 4.9;
    initialOffsetDays = 2;
  } else {
    stability = 5.2;
    difficulty = 3.6;
    initialOffsetDays = 5;
  }

  if (daysUntilExam !== null && daysUntilExam > 0 && initialOffsetDays > Math.max(0, daysUntilExam - 1)) {
    initialOffsetDays = Math.max(0, Math.floor(daysUntilExam - 1));
  }

  const dueAt = new Date(nowDate.getTime() + initialOffsetDays * DAY_MS).toISOString();
  return {
    key: makeFsrsCardKey(topicSummary.subject, topicSummary.topicId),
    subject: topicSummary.subject,
    topicId: topicSummary.topicId,
    topicLabel: topicSummary.topicLabel,
    stability,
    difficulty,
    reps: 0,
    lapses: 0,
    state: "new",
    lastReviewAt: null,
    dueAt,
    scheduledDays: initialOffsetDays,
    lastRating: null,
  };
}

function applyExamCap(intervalDays, rating, daysUntilExam) {
  if (daysUntilExam === null || daysUntilExam <= 0) {
    return { intervalDays, cappedByExam: false };
  }
  if (rating === 1) {
    return { intervalDays: Math.min(intervalDays, 0.5), cappedByExam: false };
  }
  const latestSafeDay = Math.max(1, daysUntilExam - 1);
  if (intervalDays <= latestSafeDay) {
    return { intervalDays, cappedByExam: false };
  }
  // Keep Hard < Good < Easy spacing even when compressed toward an upcoming exam
  const factor = rating === 2 ? 0.55 : rating === 3 ? 0.78 : 1;
  const compressed = round2(Math.max(0.5, Math.min(intervalDays, latestSafeDay * factor)));
  return { intervalDays: compressed, cappedByExam: true };
}

/**
 * Apply one FSRS review rating (1=Quên, 2=Khó, 3=Tốt, 4=Dễ) to a card and return the updated card.
 */
export function reviewFsrsCard(card, rating, options = {}) {
  if (!card || !card.subject || !card.topicId) {
    throw new TypeError("Invalid FSRS card");
  }
  const rInt = Number(rating);
  if (![1, 2, 3, 4].includes(rInt)) {
    throw new TypeError("FSRS rating must be 1, 2, 3, or 4");
  }

  const nowDate = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const daysUntilExam = computeDaysUntilExam(options.targetExamDate, nowDate);
  const desiredRetention =
    daysUntilExam !== null && daysUntilExam > 0 && daysUntilExam <= 14 ? 0.93 : DEFAULT_RETENTION;

  const elapsedDays = card.lastReviewAt
    ? Math.max(0, (nowDate.getTime() - new Date(card.lastReviewAt).getTime()) / DAY_MS)
    : 0;

  let nextS;
  let nextD;
  let nextState;
  let nextLapses = card.lapses ?? 0;

  if ((card.reps ?? 0) === 0) {
    // First review uses FSRS initial stability w[0..3] modulated mildly by current difficulty
    const baseS = FSRS_WEIGHTS[rInt - 1];
    const diffScale = clamp(1.15 - ((card.difficulty ?? 5) - 5) * 0.04, 0.8, 1.2);
    nextS = round2(Math.max(0.25, baseS * diffScale));
    nextD = initialDifficultyForRating(rInt);
    if (rInt === 1) {
      nextLapses += 1;
      nextState = "relearning";
    } else if (rInt === 2) {
      nextState = "learning";
    } else {
      nextState = "review";
    }
  } else {
    const retrievability = computeRetrievability(elapsedDays, card.stability);
    nextD = nextDifficulty(card.difficulty, rInt);
    if (rInt === 1) {
      nextS = nextForgetStability(nextD, card.stability, retrievability);
      nextLapses += 1;
      nextState = "relearning";
    } else {
      nextS = nextRecallStability(nextD, card.stability, retrievability, rInt);
      nextState = "review";
    }
  }

  let rawInterval;
  if (rInt === 1) {
    // Lapse always schedules an immediate / short-interval re-review (<= 1 day, strictly shorter than recall)
    rawInterval = round2(clamp(Math.min(nextS, 0.5), 0.25, 0.5));
  } else {
    rawInterval = stabilityToIntervalDays(nextS, desiredRetention);
    if (rInt === 2) {
      rawInterval = Math.max(1, Math.round(rawInterval * 0.85));
    } else if (rInt === 3) {
      const hardCandidate = Math.max(1, Math.round(stabilityToIntervalDays(nextS * 0.8, desiredRetention) * 0.85));
      rawInterval = Math.max(hardCandidate + 1, Math.round(rawInterval));
    } else if (rInt === 4) {
      const goodApprox = Math.max(2, Math.round(rawInterval * 0.72));
      rawInterval = Math.max(goodApprox + 2, Math.round(rawInterval));
    }
  }

  const { intervalDays, cappedByExam } = applyExamCap(rawInterval, rInt, daysUntilExam);
  const dueAt = new Date(nowDate.getTime() + intervalDays * DAY_MS).toISOString();

  return {
    ...card,
    stability: nextS,
    difficulty: nextD,
    reps: (card.reps ?? 0) + 1,
    lapses: nextLapses,
    state: nextState,
    lastReviewAt: nowDate.toISOString(),
    dueAt,
    scheduledDays: intervalDays,
    lastRating: rInt,
    cappedByExam,
  };
}

export function formatIntervalLabelVi(days) {
  const num = Number(days);
  if (!Number.isFinite(num) || num <= 0) return "Ngay hôm nay";
  if (num < 1) {
    const hours = Math.max(1, Math.round(num * 24));
    return `${hours} giờ`;
  }
  const rounded = Math.round(num);
  if (rounded === 1) return "1 ngày";
  return `${rounded} ngày`;
}

/**
 * Preview next interval for all 4 FSRS ratings without mutating the card.
 */
export function previewFsrsIntervals(card, options = {}) {
  return FSRS_RATINGS.map((meta) => {
    const updated = reviewFsrsCard(card, meta.rating, options);
    return {
      ...meta,
      scheduledDays: updated.scheduledDays,
      intervalLabel: formatIntervalLabelVi(updated.scheduledDays),
      dueAt: updated.dueAt,
      cappedByExam: Boolean(updated.cappedByExam),
    };
  });
}

/**
 * Build the active FSRS review queue STRICTLY from eligible measured topics.
 * Topics with `status === "insufficient_data"` or `evaluated === 0` are NEVER included.
 */
export function buildFsrsSchedule({
  subjects,
  savedCards = {},
  targetExamDates = {},
  now = new Date(),
}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  const cardsByKey = {};
  const queue = [];

  for (const subj of subjects ?? []) {
    const targetExamDate = isValidTargetExamDate(targetExamDates?.[subj.subject])
      ? targetExamDates[subj.subject].trim()
      : null;
    const daysUntilExam = computeDaysUntilExam(targetExamDate, nowDate);

    for (const topic of subj.topics ?? []) {
      // STRICT AC3 GATE: never generate FSRS cards for unmeasured / insufficient topics
      if (topic.status !== "measured" || !(topic.evaluated > 0) || topic.percent === null) {
        continue;
      }
      const key = makeFsrsCardKey(subj.subject, topic.topicId);
      const existing = savedCards?.[key];

      let card;
      if (
        existing &&
        typeof existing.stability === "number" &&
        Number.isFinite(existing.stability) &&
        typeof existing.difficulty === "number" &&
        Number.isFinite(existing.difficulty) &&
        typeof existing.dueAt === "string"
      ) {
        card = {
          ...existing,
          key,
          subject: subj.subject,
          topicId: topic.topicId,
          topicLabel: topic.topicLabel,
        };
      } else {
        card = createInitialFsrsCard(topic, { now: nowDate, targetExamDate });
      }
      if (!card) continue;

      const dueMs = new Date(card.dueAt).getTime();
      const isDue = Number.isNaN(dueMs) ? true : dueMs <= nowMs;
      const overdueDays = isDue ? Math.max(0, round2((nowMs - dueMs) / DAY_MS)) : 0;
      const daysUntilDue = isDue ? 0 : Math.max(0, round2((dueMs - nowMs) / DAY_MS));
      const elapsedSinceLast = card.lastReviewAt
        ? Math.max(0, (nowMs - new Date(card.lastReviewAt).getTime()) / DAY_MS)
        : 0;
      const retrievability =
        card.reps > 0 ? round2(computeRetrievability(elapsedSinceLast, card.stability) * 100) : null;

      const item = {
        ...card,
        subjectTitle: subj.title,
        subjectShortLabel: subj.shortLabel,
        masteryPercent: topic.percent,
        masteryLevel: topic.level,
        masteryLabel: topic.label,
        evaluated: topic.evaluated,
        wrongCount: topic.wrongCount ?? 0,
        isDue,
        overdueDays,
        daysUntilDue,
        retrievabilityPercent: retrievability,
        targetExamDate,
        daysUntilExam,
        practiceLinks: topic.practiceLinks ?? [],
        previewIntervals: previewFsrsIntervals(card, { now: nowDate, targetExamDate }),
      };

      cardsByKey[key] = item;
      queue.push(item);
    }
  }

  // Sort: due items first -> weakest mastery % -> oldest dueAt
  queue.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    if (a.masteryPercent !== b.masteryPercent) return a.masteryPercent - b.masteryPercent;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  });

  const dueNowCount = queue.filter((c) => c.isDue).length;
  const reviewedCount = queue.filter((c) => (c.reps ?? 0) > 0).length;

  return {
    queue,
    cardsByKey,
    eligibleCount: queue.length,
    dueNowCount,
    upcomingCount: queue.length - dueNowCount,
    reviewedCount,
  };
}
