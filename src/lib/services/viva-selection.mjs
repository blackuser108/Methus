/**
 * Selective viva question selection shared by both flows:
 * - Exam sessions (/sv/kip-thi)
 * - Classroom assignments (/sv/lop/.../van-dap)
 */

export const SKIPPED_CORRECT_FEEDBACK =
  "Câu làm đúng, không nằm trong nhóm ưu tiên vấn đáp (đã ghi nhận kết quả khách quan).";

export const MIN_SERIOUS_SAMPLES_FOR_STATS = 10;
export const MAX_EXTRA_VIVA_PER_SECTION = 3;

export const EXAM_TEMPLATE_PRESETS = Object.freeze({
  topic: Object.freeze({
    id: "topic",
    label: "Đề chuyên đề",
    mcqCount: 5,
    tfCount: 5,
    writtenCount: 3,
    flexibleWrittenCount: false,
    scoring: Object.freeze({ multiple_choice: 5, true_false: 5, written: 3 }),
    scoringScale: 13,
  }),
  midterm: Object.freeze({
    id: "midterm",
    label: "Đề giữa kì",
    mcqCount: 10,
    tfCount: 5,
    writtenCount: 0,
    flexibleWrittenCount: false,
    scoring: Object.freeze({ multiple_choice: 20, true_false: 10, written: 0 }),
    scoringScale: 30,
  }),
  final: Object.freeze({
    id: "final",
    label: "Đề cuối kì",
    mcqCount: 0,
    tfCount: 0,
    writtenCount: 10,
    flexibleWrittenCount: true,
    scoring: Object.freeze({ multiple_choice: 0, true_false: 0, written: 10 }),
    scoringScale: 10,
  }),
});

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

const VALID_SECTION_STRATEGIES = new Set([
  "diagnose_mistake",
  "probe_key_step",
  "similar_variant",
  "target_wrong_sub_items",
  "counterexample_or_boundary",
  "probe_ocr_step_gap",
]);

function normalizeWrongSubItems(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const token = String(raw ?? "").trim().toUpperCase();
    if (token && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

function normalizeStepGaps(list) {
  if (!Array.isArray(list)) return [];
  return list.map((s) => String(s ?? "").trim()).filter(Boolean);
}

function normalizeSectionItem(raw) {
  const itemId = String(raw?.itemId ?? raw?.item_id ?? raw?.id ?? "").trim();
  const wrongSubItems = normalizeWrongSubItems(raw?.wrongSubItems ?? raw?.wrong_sub_items);
  const stepGaps = normalizeStepGaps(raw?.stepGaps ?? raw?.step_gaps);
  const rateRaw = raw?.historicalWrongRate ?? raw?.historical_wrong_rate;
  const historicalWrongRate =
    typeof rateRaw === "number" && Number.isFinite(rateRaw)
      ? Math.max(0, Math.min(1, rateRaw))
      : null;
  const skillRaw = raw?.skillCount ?? raw?.skill_count ?? 1;
  const skillCount =
    typeof skillRaw === "number" && Number.isFinite(skillRaw)
      ? Math.max(0, Math.min(50, Math.trunc(skillRaw)))
      : 1;
  return {
    itemId,
    code: raw?.code ? String(raw.code) : null,
    topic: raw?.topic ? String(raw.topic) : null,
    isFocus: Boolean(raw?.isFocus ?? raw?.is_focus),
    studentCorrect:
      typeof raw?.studentCorrect === "boolean"
        ? raw.studentCorrect
        : typeof raw?.student_correct === "boolean"
          ? raw.student_correct
          : null,
    studentSkipped: Boolean(raw?.studentSkipped ?? raw?.student_skipped),
    sympyStatus:
      typeof (raw?.sympyStatus ?? raw?.sympy_status) === "string"
        ? String(raw?.sympyStatus ?? raw?.sympy_status)
        : null,
    stepGaps,
    historicalWrongRate,
    skillCount,
    wrongSubItems,
  };
}

function isWrittenErrorOrGap(sectionType, item) {
  if (sectionType !== "written") return false;
  return item.sympyStatus === "verified_incorrect" || item.stepGaps.length > 0;
}

function isWrongOrBlank(sectionType, item) {
  if (item.studentCorrect === false || item.studentSkipped === true) return true;
  if (sectionType === "true_false" && item.wrongSubItems.length > 0) return true;
  return false;
}

function resolveSectionStrategy(sectionType, item, { isHighError = false } = {}) {
  if (sectionType === "true_false") {
    if (item.wrongSubItems.length > 0) return "target_wrong_sub_items";
    if (isWrongOrBlank(sectionType, item)) return "diagnose_mistake";
    return "counterexample_or_boundary";
  }
  if (sectionType === "written") {
    if (isWrittenErrorOrGap(sectionType, item) || item.sympyStatus === "unverifiable") {
      return "probe_ocr_step_gap";
    }
    if (isWrongOrBlank(sectionType, item)) return "diagnose_mistake";
    return "probe_key_step";
  }
  // mcq
  if (isWrongOrBlank(sectionType, item)) return "diagnose_mistake";
  if (isHighError || item.skillCount >= 2) return "similar_variant";
  return "probe_key_step";
}

function mandatoryRationaleVi(reason, sectionType, item) {
  const label = item.code || item.itemId;
  if (reason === "lecturer_mandatory") {
    return `Câu trọng tâm ${label} được giảng viên đánh dấu bắt buộc vấn đáp 100%.`;
  }
  if (reason === "written_step_gap") {
    if (item.stepGaps.length > 0) {
      return `Bài tự luận ${label} có lỗ hổng bước giải (${item.stepGaps.slice(0, 2).join(", ")}) cần hỏi sâu.`;
    }
    return `Bài tự luận ${label} có kết quả SymPy chưa khớp, bắt buộc kiểm tra lỗi biến đổi.`;
  }
  if (item.studentSkipped) {
    return `Câu ${label} bị bỏ trống, bắt buộc vấn đáp để xác định phần chưa nắm.`;
  }
  if (sectionType === "true_false" && item.wrongSubItems.length > 0) {
    return `Câu ${label} sai các ý ${item.wrongSubItems.join(", ")}, bắt buộc vấn đáp trực tiếp đúng các ý sai.`;
  }
  return `Câu ${label} làm sai, bắt buộc vấn đáp để định vị chính xác bước gãy.`;
}

function extraRationaleVi(reason, strategy, item, statsEligible) {
  const label = item.code || item.itemId;
  if (reason === "high_historical_error" && statsEligible && item.historicalWrongRate) {
    const pct = Math.round(item.historicalWrongRate * 100);
    return `Câu ${label} có tỷ lệ sai lịch sử cao (${pct}%), cần xác minh hiểu thực chất.`;
  }
  if (strategy === "counterexample_or_boundary") {
    return `Kiểm tra lập luận đúng/sai và điều kiện biên cho câu ${label}.`;
  }
  if (strategy === "similar_variant") {
    return `Kiểm tra bằng biến thể tương tự để xác nhận không đoán mò ở câu ${label}.`;
  }
  if (strategy === "probe_ocr_step_gap") {
    return `Kiểm tra chi tiết bước trung gian và điều kiện định lý cho bài tự luận ${label}.`;
  }
  return `Hỏi bước then chốt ở câu ${label} (${item.skillCount} kỹ năng) để xác nhận mức hiểu.`;
}

function findHighErrorIds(candidates, statsEligible) {
  if (!statsEligible) return new Set();
  const scored = candidates
    .map((item, idx) => ({
      itemId: item.itemId,
      rate: item.historicalWrongRate ?? 0,
      idx,
    }))
    .filter((entry) => entry.rate > 0)
    .sort((a, b) => (b.rate !== a.rate ? b.rate - a.rate : a.idx - b.idx));
  return new Set(scored.slice(0, 3).map((entry) => entry.itemId));
}

function partitionSectionItems(sectionType, bankScope, normalizedItems) {
  const mandatory = [];
  const remaining = [];
  const seen = new Set();
  const allowFocus = bankScope === "assigned" || bankScope === "class";

  for (const item of normalizedItems) {
    if (!item.itemId || seen.has(item.itemId)) continue;
    seen.add(item.itemId);

    const isFocusLocked = allowFocus && item.isFocus;
    const isWrittenErr = isWrittenErrorOrGap(sectionType, item);
    const isWrong = isWrongOrBlank(sectionType, item);

    let reason = null;
    if (isFocusLocked) reason = "lecturer_mandatory";
    else if (isWrittenErr) reason = "written_step_gap";
    else if (isWrong) reason = "wrong_or_blank";

    if (reason) {
      const strategy = resolveSectionStrategy(sectionType, item);
      mandatory.push({
        itemId: item.itemId,
        mandatory: true,
        reason,
        strategy,
        rationaleVi: mandatoryRationaleVi(reason, sectionType, item),
        wrongSubItems: item.wrongSubItems,
      });
    } else {
      remaining.push(item);
    }
  }
  return { mandatory, remaining };
}

/**
 * Section-scoped deterministic viva planner mirroring ai-service/viva_orchestrator.py invariants:
 * - 100% lecturer focus items when bankScope === "assigned" | "class" (ignored when "shared")
 * - 100% wrong / skipped / T-F wrongSubItems / written SymPy incorrect or stepGaps
 * - Extra cap (<= min(3, maxExtraQuestions)) applies ONLY to remaining correct non-mandatory items
 * - Historical error rate ONLY used when seriousSampleCount >= 10
 */
export function planSectionVivaDeterministic({
  sectionType,
  bankScope = "shared",
  items = [],
  seriousSampleCount = 0,
  maxExtraQuestions = MAX_EXTRA_VIVA_PER_SECTION,
}) {
  const normalized = (items ?? []).map(normalizeSectionItem).filter((it) => it.itemId);
  const statsEligible = Number(seriousSampleCount || 0) >= MIN_SERIOUS_SAMPLES_FOR_STATS;
  const extraCap = Math.min(
    MAX_EXTRA_VIVA_PER_SECTION,
    Math.max(0, Math.trunc(Number.isFinite(maxExtraQuestions) ? maxExtraQuestions : MAX_EXTRA_VIVA_PER_SECTION))
  );

  const { mandatory, remaining } = partitionSectionItems(sectionType, bankScope, normalized);
  const highErrorIds = findHighErrorIds(remaining, statsEligible);

  let extraSelected = [];
  let statsUsed = false;

  if (extraCap > 0 && remaining.length > 0) {
    const ranked = remaining
      .map((item, idx) => {
        const isHigh = statsEligible && highErrorIds.has(item.itemId);
        const histBoost = isHigh ? 10 + (item.historicalWrongRate ?? 0) : 0;
        const unverifBoost =
          sectionType === "written" && item.sympyStatus === "unverifiable" ? 1.5 : 0;
        const score = histBoost + unverifBoost + Math.min(item.skillCount, 10) * 0.25;
        return { item, idx, isHigh, score };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.item.skillCount !== a.item.skillCount) return b.item.skillCount - a.item.skillCount;
        return a.idx - b.idx;
      });

    extraSelected = ranked.slice(0, extraCap).map(({ item, isHigh }) => {
      if (isHigh) statsUsed = true;
      const reason = isHigh
        ? "high_historical_error"
        : sectionType === "written" && item.sympyStatus === "unverifiable"
          ? "written_unverifiable_check"
          : item.skillCount >= 2
            ? "multi_skill_verification"
            : "verify_mastery";
      const strategy = resolveSectionStrategy(sectionType, item, { isHighError: isHigh });
      return {
        itemId: item.itemId,
        mandatory: false,
        reason,
        strategy,
        rationaleVi: extraRationaleVi(reason, strategy, item, statsEligible),
        wrongSubItems: item.wrongSubItems,
      };
    });
  }

  if (!statsEligible) statsUsed = false;
  const selectedItems = [...mandatory, ...extraSelected];
  const selectedSet = new Set(selectedItems.map((it) => it.itemId));
  const skippedCorrectIds = remaining
    .filter((it) => !selectedSet.has(it.itemId))
    .map((it) => it.itemId);

  return {
    sectionType,
    statsEligible,
    statsUsed,
    mandatoryCount: mandatory.length,
    extraCount: extraSelected.length,
    selectedItems,
    selectedIds: selectedItems.map((it) => it.itemId),
    skippedCorrectIds,
    orchestratorMode: "deterministic_fallback",
  };
}

/**
 * Re-enforce all hard invariants on top of upstream FastAPI /v1/viva/orchestrate output.
 */
export function enforceSectionVivaInvariants({
  sectionType,
  bankScope = "shared",
  items = [],
  seriousSampleCount = 0,
  maxExtraQuestions = MAX_EXTRA_VIVA_PER_SECTION,
  upstreamSelectedItems = [],
  orchestratorMode = "gemini_hybrid",
}) {
  const normalized = (items ?? []).map(normalizeSectionItem).filter((it) => it.itemId);
  const statsEligible = Number(seriousSampleCount || 0) >= MIN_SERIOUS_SAMPLES_FOR_STATS;
  const extraCap = Math.min(
    MAX_EXTRA_VIVA_PER_SECTION,
    Math.max(0, Math.trunc(Number.isFinite(maxExtraQuestions) ? maxExtraQuestions : MAX_EXTRA_VIVA_PER_SECTION))
  );

  const { mandatory, remaining } = partitionSectionItems(sectionType, bankScope, normalized);
  const mandatoryIds = new Set(mandatory.map((it) => it.itemId));
  const remainingMap = new Map(remaining.map((it) => [it.itemId, it]));
  const highErrorIds = findHighErrorIds(remaining, statsEligible);

  const extraSelected = [];
  const seenExtra = new Set();
  let statsUsed = false;

  for (const rawPick of upstreamSelectedItems ?? []) {
    const itemId = String(rawPick?.item_id ?? rawPick?.itemId ?? "").trim();
    if (!itemId || mandatoryIds.has(itemId) || seenExtra.has(itemId) || !remainingMap.has(itemId)) {
      continue;
    }
    if (extraSelected.length >= extraCap) break;
    seenExtra.add(itemId);
    const item = remainingMap.get(itemId);
    const isHigh = statsEligible && highErrorIds.has(itemId);
    const rawStrategy = String(rawPick?.strategy ?? "").trim();
    const strategy = VALID_SECTION_STRATEGIES.has(rawStrategy)
      ? rawStrategy
      : resolveSectionStrategy(sectionType, item, { isHighError: isHigh });
    let reason = String(rawPick?.reason ?? "").trim() || (isHigh ? "high_historical_error" : "gemini_selected");
    if (!statsEligible && reason === "high_historical_error") reason = "verify_mastery";
    if (isHigh) statsUsed = true;
    const rationaleVi =
      String(rawPick?.rationale_vi ?? rawPick?.rationaleVi ?? "").trim() ||
      extraRationaleVi(reason, strategy, item, statsEligible);
    extraSelected.push({
      itemId,
      mandatory: false,
      reason,
      strategy,
      rationaleVi,
      wrongSubItems: item.wrongSubItems,
    });
  }

  // Ensure if upstream returned empty extras even though remaining candidates exist and extraCap > 0,
  // keep deterministic extras if upstream was empty ONLY when mandatory is also empty (so viva isn't skipped unexpectedly when everything is right)
  if (extraSelected.length === 0 && mandatory.length === 0 && remaining.length > 0 && extraCap > 0) {
    return planSectionVivaDeterministic({
      sectionType,
      bankScope,
      items: normalized,
      seriousSampleCount,
      maxExtraQuestions: extraCap,
    });
  }

  if (!statsEligible) statsUsed = false;
  const selectedItems = [...mandatory, ...extraSelected];
  const selectedSet = new Set(selectedItems.map((it) => it.itemId));
  const skippedCorrectIds = remaining
    .filter((it) => !selectedSet.has(it.itemId))
    .map((it) => it.itemId);

  return {
    sectionType,
    statsEligible,
    statsUsed,
    mandatoryCount: mandatory.length,
    extraCount: extraSelected.length,
    selectedItems,
    selectedIds: selectedItems.map((it) => it.itemId),
    skippedCorrectIds,
    orchestratorMode: orchestratorMode === "gemini_hybrid" ? "gemini_hybrid" : "deterministic_fallback",
  };
}
