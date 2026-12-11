/**
 * Selective viva question selection shared by both flows:
 * - Exam sessions (/sv/kip-thi)
 * - Classroom assignments (/sv/lop/.../van-dap)
 */

export const SKIPPED_CORRECT_FEEDBACK =
  "Câu làm đúng, không nằm trong nhóm ưu tiên vấn đáp (đã ghi nhận kết quả khách quan).";

const CONCEPT_PATTERNS = [
  /giới hạn|\\lim/i,
  /đạo hàm|khả vi|f'|y'|\\frac\{d\}/i,
  /tích phân|nguyên hàm|\\int/i,
  /liên tục|gián đoạn/i,
  /tiệm cận|cực trị|khảo sát/i,
  /hai biến|nhiều biến|\(x\s*,\s*y\)/i,
  /ma trận|khả nghịch|nghịch đảo|\\begin\{[pbv]matrix\}/i,
  /định thức|\bdet\b/i,
  /hạng|rank/i,
  /hệ phương trình|nghiệm|\\begin\{cases\}/i,
  /không gian|cơ sở|độc lập tuyến tính|số chiều|ker|im\b/i,
  /tham số|điều kiện/i,
];

/**
 * Estimate applied skill/concept count when explicit skill_ids are absent (legacy classroom questions).
 */
export function inferAppliedSkillCount(params) {
  const explicit = Array.isArray(params?.skillIds)
    ? new Set(params.skillIds.map((s) => String(s).trim()).filter(Boolean)).size
    : 0;
  if (explicit > 0) return explicit;

  const combined = `${params?.topic ?? ""} ${params?.questionText ?? ""}`;
  let concepts = 0;
  for (const pattern of CONCEPT_PATTERNS) {
    if (pattern.test(combined)) concepts += 1;
  }
  const statementBonus =
    typeof params?.statementCount === "number" && params.statementCount >= 4 ? 1 : 0;
  return Math.max(1, concepts + statementBonus);
}

/**
 * Compute per-item historical wrong rates from prior exam/assignment outcomes.
 */
export function computeHistoricalErrorRates(attempts) {
  const counts = new Map();
  for (const attempt of attempts ?? []) {
    for (const [id, isCorrect] of Object.entries(attempt)) {
      const cur = counts.get(id) ?? { wrong: 0, total: 0 };
      cur.total += 1;
      if (!isCorrect) cur.wrong += 1;
      counts.set(id, cur);
    }
  }
  const out = {};
  for (const [id, { wrong, total }] of counts.entries()) {
    if (total > 0) {
      out[id] = { wrongRate: Number((wrong / total).toFixed(4)), sampleCount: total };
    }
  }
  return out;
}

function targetCorrectQuota(total, wrongCount, correctCount) {
  if (correctCount <= 0) return 0;
  if (wrongCount === 0) {
    // 100% correct: ask a compact subset (e.g. 3/10, 2/5, 1/1) — never empty, never 10/10.
    if (total <= 2) return 1;
    const raw = Math.min(3, Math.max(2, Math.ceil(total * 0.3)));
    return Math.min(correctCount - 1, raw) || 1;
  }
  // Partial wrong: ask all wrong + small capped subset of top-priority correct items.
  const cap = wrongCount >= 4 ? 1 : 2;
  if (correctCount === 1) return Math.min(1, cap);
  return Math.min(cap, correctCount - 1);
}

function scoreCorrectCandidate(c) {
  let score = 0;
  const reasons = [];

  if (c.isFocus) {
    score += 100;
    reasons.push("lecturer_focus");
  }
  const hasHistory =
    typeof c.historicalWrongRate === "number" &&
    Number.isFinite(c.historicalWrongRate) &&
    (c.historicalSampleCount ?? 1) > 0;
  if (hasHistory) {
    const rate = Math.max(0, Math.min(1, c.historicalWrongRate));
    score += rate * 40;
    if (rate > 0) reasons.push("high_error_rate");
  }
  const skills = Math.max(0, Math.min(6, Math.trunc(c.skillCount || 0)));
  score += skills * 8;
  if (skills >= 2) reasons.push("multi_skill");

  if (reasons.length === 0) reasons.push("priority_check");
  return { score: Number(score.toFixed(4)), reasons };
}

export function selectVivaQuestions(candidates, options) {
  const ordered = [...candidates].sort((a, b) => a.position - b.position);
  const wrong = ordered.filter((c) => !c.isCorrect);
  const correct = ordered.filter((c) => c.isCorrect);

  const quota =
    typeof options?.maxCorrectOverride === "number"
      ? Math.max(0, Math.min(correct.length, Math.trunc(options.maxCorrectOverride)))
      : targetCorrectQuota(ordered.length, wrong.length, correct.length);

  const rankedCorrect = correct
    .map((c) => {
      const { score, reasons } = scoreCorrectCandidate(c);
      return { candidate: c, score, reasons };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const bRate = b.candidate.historicalWrongRate ?? -1;
      const aRate = a.candidate.historicalWrongRate ?? -1;
      if (bRate !== aRate) return bRate - aRate;
      if (b.candidate.skillCount !== a.candidate.skillCount) {
        return b.candidate.skillCount - a.candidate.skillCount;
      }
      return a.candidate.position - b.candidate.position;
    });

  const chosenCorrect = rankedCorrect.slice(0, quota);
  const chosenCorrectSet = new Set(chosenCorrect.map((entry) => entry.candidate.id));
  const chosenMap = new Map(chosenCorrect.map((entry) => [entry.candidate.id, entry]));

  const selectedItems = ordered
    .filter((c) => !c.isCorrect || chosenCorrectSet.has(c.id))
    .map((c) => {
      if (!c.isCorrect) {
        return {
          id: c.id,
          position: c.position,
          isCorrect: false,
          priorityScore: 1000,
          reasons: ["wrong_or_blank"],
        };
      }
      const picked = chosenMap.get(c.id);
      return {
        id: c.id,
        position: c.position,
        isCorrect: true,
        priorityScore: picked.score,
        reasons: picked.reasons,
      };
    });

  const skippedCorrectIds = correct
    .filter((c) => !chosenCorrectSet.has(c.id))
    .map((c) => c.id);

  return {
    selectedIds: selectedItems.map((it) => it.id),
    selectedItems,
    skippedCorrectIds,
    wrongCount: wrong.length,
    correctCount: correct.length,
    selectedCorrectCount: chosenCorrect.length,
    totalObjectiveCount: ordered.length,
  };
}
