/**
 * Canonical subject and topic taxonomy for Methus B05 (Giải tích 1 & Đại số tuyến tính).
 * Normalizes raw topics from Q03 banks, exam sessions, and classroom assignments.
 */

export const SUBJECT_IDS = ["calculus_1", "linear_algebra"];

export const SUBJECT_CATALOG = {
  calculus_1: {
    id: "calculus_1",
    title: "Giải tích 1",
    shortLabel: "GT1",
    description: "Tập xác định, giới hạn, đạo hàm, khảo sát hàm số, tích phân suy rộng và hàm nhiều biến",
    topics: [
      {
        id: "domain",
        label: "Tập xác định & hàm số sơ cấp",
        patterns: [/tập xác định/i, /miền xác định/i, /hàm ngược/i, /hàm chẵn|hàm lẻ/i],
      },
      {
        id: "limits_expansion",
        label: "Giới hạn, liên tục & khai triển",
        patterns: [
          /giới hạn(?!.*(hai biến|nhiều biến))/i,
          /khai triển/i,
          /taylor|maclaurin/i,
          /vô cùng bé|vô cùng lớn/i,
          /liên tục|gián đoạn/i,
          /l['’]?h[oô]pital/i,
          /\\lim(?!_\{\(x)/i,
        ],
      },
      {
        id: "derivatives_diff",
        label: "Đạo hàm & vi phân",
        patterns: [/đạo hàm/i, /khả vi/i, /vi phân/i, /\bf'\(/i, /\by'/i, /định lý lagrange|rolle|cauchy/i],
      },
      {
        id: "curve_study",
        label: "Khảo sát hàm số & tiệm cận",
        patterns: [/khảo sát/i, /tiệm cận/i, /cực trị(?!.*(hai biến|nhiều biến))/i, /đơn điệu/i, /lồi|lõm|điểm uốn/i],
      },
      {
        id: "improper_integrals",
        label: "Tích phân & tích phân suy rộng",
        patterns: [/tích phân/i, /nguyên hàm/i, /suy rộng/i, /hội tụ|phân kỳ/i, /đổi biến/i, /từng phần/i, /\\int/i],
      },
      {
        id: "multivariable",
        label: "Hàm nhiều biến & giới hạn 2 biến",
        patterns: [/hai biến/i, /nhiều biến/i, /limit_2d/i, /\(x\s*,\s*y\)/i, /đạo hàm riêng/i, /nguyên lý kẹp.*2 biến/i],
      },
    ],
  },
  linear_algebra: {
    id: "linear_algebra",
    title: "Đại số tuyến tính",
    shortLabel: "ĐSTT",
    description: "Logic mệnh đề, số phức, ánh xạ, ma trận, định thức, hạng, hệ phương trình và không gian vectơ",
    topics: [
      {
        id: "logic_sets",
        label: "Logic mệnh đề & ánh xạ",
        patterns: [/logic/i, /mệnh đề/i, /ánh xạ(?!\s*tuyến tính)/i, /nghịch ảnh/i, /đơn ánh|toàn ánh|song ánh/i, /tập hợp/i],
      },
      {
        id: "complex_numbers",
        label: "Số phức",
        patterns: [/số phức/i, /môđun|module/i, /argument/i, /dạng lượng giác/i, /\bi\^2\s*=\s*-1/i, /phần thực|phần ảo/i],
      },
      {
        id: "matrices_det",
        label: "Ma trận, định thức & khả nghịch",
        patterns: [
          /định thức/i,
          /khả nghịch/i,
          /nghịch đảo/i,
          /phụ hợp/i,
          /phương trình ma trận/i,
          /\bdet\b/i,
          /ma trận(?!.*(hạng|ánh xạ))/i,
        ],
      },
      {
        id: "rank_systems",
        label: "Hạng ma trận & hệ phương trình",
        patterns: [/hạng ma trận|\bhạng\b|\brank\b/i, /hệ phương trình/i, /cramer|gauss/i, /vô nghiệm|vô số nghiệm/i, /nghiệm duy nhất/i],
      },
      {
        id: "vector_spaces",
        label: "Không gian vectơ & ánh xạ tuyến tính",
        patterns: [
          /không gian vect[oơ]/i,
          /ánh xạ tuyến tính/i,
          /độc lập tuyến tính|phụ thuộc tuyến tính/i,
          /cơ sở|số chiều|\bdim\b/i,
          /hạt nhân|\bker\b|\bim\b/i,
          /chéo hóa|trị riêng|vectơ riêng/i,
        ],
      },
    ],
  },
};

export function isTrackedSubject(value) {
  return value === "calculus_1" || value === "linear_algebra";
}

export function getSubjectMeta(subjectId) {
  return isTrackedSubject(subjectId) ? SUBJECT_CATALOG[subjectId] : null;
}

export function getCanonicalTopics(subjectId) {
  const meta = getSubjectMeta(subjectId);
  if (!meta) return [];
  return meta.topics.map(({ id, label }) => ({ id, label }));
}

function slugifyTopic(label) {
  return String(label || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

/**
 * Resolve raw subject identifier or Vietnamese course/class/exam title into
 * "calculus_1" | "linear_algebra" | null.
 */
export function normalizeSubjectId(rawSubject, hintText = "") {
  const direct = String(rawSubject ?? "").trim().toLowerCase();
  if (direct === "calculus_1" || direct === "gt1" || direct === "calculus") {
    return "calculus_1";
  }
  if (direct === "linear_algebra" || direct === "dstt" || direct === "đstt" || direct === "linear") {
    return "linear_algebra";
  }

  const combined = `${rawSubject ?? ""} ${hintText ?? ""}`.toLowerCase();

  // Explicit course/subject mentions
  if (/(giải tích\s*1|giải tích\s*i\b|gt1\b|mi1111|mi1114|calculus\s*1)/i.test(combined)) {
    return "calculus_1";
  }
  if (/(đại số tuyến tính|đstt\b|dstt\b|mi1141|mi1144|linear\s*algebra)/i.test(combined)) {
    return "linear_algebra";
  }

  // Fallback by strong domain keywords in hintText / topic / question text
  let calcHits = 0;
  let laHits = 0;
  for (const topic of SUBJECT_CATALOG.calculus_1.topics) {
    if (topic.patterns.some((rx) => rx.test(combined))) calcHits += 1;
  }
  for (const topic of SUBJECT_CATALOG.linear_algebra.topics) {
    if (topic.patterns.some((rx) => rx.test(combined))) laHits += 1;
  }
  if (calcHits > laHits && calcHits > 0) return "calculus_1";
  if (laHits > calcHits && laHits > 0) return "linear_algebra";

  return null;
}

/**
 * Normalize a raw topic label (from Q03 bank, exam session, or classroom assignment)
 * into a stable { topicId, topicLabel } pair within the given subject.
 */
export function normalizeTopic(subjectId, rawTopic, questionText = "") {
  const meta = getSubjectMeta(subjectId);
  const rawClean = String(rawTopic ?? "").trim();
  const haystack = `${rawClean} ${String(questionText ?? "").trim()}`.trim();

  if (meta) {
    // Check multivariable before generic limits/derivatives so "Giới hạn hàm hai biến" maps accurately
    if (subjectId === "calculus_1") {
      const multi = meta.topics.find((t) => t.id === "multivariable");
      if (multi && multi.patterns.some((rx) => rx.test(haystack))) {
        return { topicId: multi.id, topicLabel: multi.label };
      }
    }
    // Check vector_spaces before logic_sets so "ánh xạ tuyến tính" maps to vector_spaces
    if (subjectId === "linear_algebra") {
      const vec = meta.topics.find((t) => t.id === "vector_spaces");
      if (vec && vec.patterns.some((rx) => rx.test(haystack))) {
        return { topicId: vec.id, topicLabel: vec.label };
      }
      const rankSys = meta.topics.find((t) => t.id === "rank_systems");
      if (rankSys && rankSys.patterns.some((rx) => rx.test(haystack))) {
        return { topicId: rankSys.id, topicLabel: rankSys.label };
      }
    }

    // Match explicit rawTopic first so item metadata dominates incidental words in problem statement
    if (rawClean) {
      for (const topic of meta.topics) {
        if (topic.id === rawClean || topic.patterns.some((rx) => rx.test(rawClean))) {
          return { topicId: topic.id, topicLabel: topic.label };
        }
      }
    }
    // Then match combined haystack
    if (haystack) {
      for (const topic of meta.topics) {
        if (topic.patterns.some((rx) => rx.test(haystack))) {
          return { topicId: topic.id, topicLabel: topic.label };
        }
      }
    }
  }

  // Preserve custom topic cleanly if it's meaningful (avoid generic placeholders)
  const genericPlaceholders = /^(trắc nghiệm khách quan|nhận định đúng \/ sai|tự luận|đề thử giữa kỳ q03|general|khác)$/i;
  if (rawClean && !genericPlaceholders.test(rawClean)) {
    const slug = slugifyTopic(rawClean) || "general";
    return { topicId: slug, topicLabel: rawClean };
  }

  return {
    topicId: "general",
    topicLabel: meta ? `Tổng hợp ${meta.title}` : "Chuyên đề chung",
  };
}
