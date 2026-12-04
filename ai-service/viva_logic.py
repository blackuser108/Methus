"""Pure business rules for the 2-tier viva + Tier 3 trigger (no I/O, fully unit-tested)."""

import re
import uuid
from typing import Any, Optional

from schemas import RECOMMENDED_WEIGHTS, TIER3_SESSION_LIMIT_SEC

PASS_THRESHOLD = 0.75
PARTIAL_THRESHOLD = 0.4


# --------------------------------------------------------------------------- topic
def infer_topic(verify_type: Optional[str], skill_ids: list[str], problem_latex: str = "") -> Optional[str]:
    if verify_type in ("limit", "derivative", "integral"):
        return verify_type
    joined = " ".join(skill_ids).lower()
    for topic in ("limit", "derivative", "integral"):
        if f".{topic}" in joined or joined.startswith(topic):
            return topic
    tex = problem_latex or ""
    if "\\lim" in tex:
        return "limit"
    if "\\int" in tex:
        return "integral"
    if re.search(r"\\frac\{d\}\{d[a-z]\}|f'|y'|\\prime|đạo hàm", tex):
        return "derivative"
    return None


# --------------------------------------------------------------------------- tier 3 rule
def decide_tier3(tier: int, current_verdict: str, prior_tier1_verdict: Optional[str],
                 session_elapsed_sec: int) -> tuple[bool, Optional[str]]:
    """Hard rule. Only evaluated after a Tier 2 answer.

    Trigger when: T1/T2 contradict, borderline 'partial', or T2 'unverifiable'.
    Blocked when the session already used >= 480 s.
    """
    if tier != 2:
        return False, None
    reason: Optional[str] = None
    if current_verdict == "unverifiable":
        reason = "t2_unverifiable"
    elif prior_tier1_verdict == "pass" and current_verdict == "fail":
        reason = "contradiction_t1_pass_t2_fail"
    elif prior_tier1_verdict == "fail" and current_verdict == "pass":
        reason = "contradiction_t1_fail_t2_pass"
    elif current_verdict == "partial" or prior_tier1_verdict == "partial":
        reason = "borderline_partial"
    if reason is None:
        return False, None
    if session_elapsed_sec >= TIER3_SESSION_LIMIT_SEC:
        return False, "blocked_session_time_limit"
    return True, reason


# --------------------------------------------------------------------------- scoring
def verdict_from_score(score: Optional[float]) -> str:
    if score is None:
        return "unverifiable"
    if score >= PASS_THRESHOLD:
        return "pass"
    if score >= PARTIAL_THRESHOLD:
        return "partial"
    return "fail"


def rubric_score_from_awards(rubric: list[dict[str, Any]], awards: dict[str, float]) -> Optional[float]:
    total = sum(max(0.0, float(c["max_score"])) for c in rubric)
    if total <= 0:
        return None
    got = 0.0
    for c in rubric:
        mx = max(0.0, float(c["max_score"]))
        got += min(mx, max(0.0, float(awards.get(c["criterion_id"], 0.0))))
    return round(got / total, 4)


def combine_scores(tier: int, sympy_status: str, rubric_score: Optional[float]) -> dict[str, Any]:
    """Return normalized score, verdict and evidence breakdown with recommended weights."""
    s: Optional[float] = None
    if sympy_status == "verified_correct":
        s = 1.0
    elif sympy_status == "verified_incorrect":
        s = 0.0
    r = None if rubric_score is None else max(0.0, min(1.0, float(rubric_score)))

    if tier == 1:
        if r is not None and s is not None:
            norm = 0.7 * r + 0.3 * s
        else:
            norm = r if r is not None else s
        breakdown = [{
            "evidence_type": "viva_tier1", "weight": RECOMMENDED_WEIGHTS["viva_tier1"],
            "score": None if norm is None else round(norm, 4),
            "status": "unverifiable" if norm is None else "scored",
        }]
        evidence_type = "viva_tier1"
    else:
        ev = "variant_tier2" if tier == 2 else "variant_tier3"
        w_s, w_r = RECOMMENDED_WEIGHTS[ev], RECOMMENDED_WEIGHTS["rubric_explanation"]
        if s is not None and r is not None:
            norm = (w_s * s + w_r * r) / (w_s + w_r)
        else:
            norm = s if s is not None else r
        breakdown = [
            {"evidence_type": ev, "weight": w_s, "score": s,
             "status": "scored" if s is not None else "unverifiable"},
            {"evidence_type": "rubric_explanation", "weight": w_r, "score": r,
             "status": "scored" if r is not None else "not_applicable"},
        ]
        evidence_type = ev

    norm = None if norm is None else round(norm, 4)
    if s is not None and r is not None:
        grader = "sympy+gemini"
    elif s is not None:
        grader = "sympy_only"
    elif r is not None:
        grader = "gemini_only"
    else:
        grader = "none"
    return {
        "evidence_type": evidence_type,
        "recommended_weight": RECOMMENDED_WEIGHTS[evidence_type],
        "normalized_score": norm,
        "verdict": verdict_from_score(norm),
        "evidence_breakdown": breakdown,
        "grader": grader,
    }


# --------------------------------------------------------------------------- tier 1 template
def pick_target_step(steps: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    if not steps:
        return None
    ordered = sorted(steps, key=lambda s: s.get("order", 0))
    with_expr = [s for s in ordered if s.get("sympy_candidate")]
    return (with_expr or ordered)[-1]


_TEMPLATES = {
    "limit": ("condition_check",
              "Ở bước {step}, bạn đã dùng phép biến đổi/quy tắc nào để tính giới hạn? Trước khi áp dụng, cần kiểm tra điều kiện gì (dạng vô định, tính khả vi, ...)?",
              [("r1", "Gọi đúng tên quy tắc/phép biến đổi đã dùng ở bước đó", 0.4),
               ("r2", "Nêu đúng dạng của giới hạn (ví dụ vô định 0/0, ∞/∞) tại bước đó", 0.3),
               ("r3", "Nêu đúng điều kiện áp dụng (tử, mẫu khả vi lân cận điểm; đạo hàm mẫu khác 0)", 0.3)]),
    "derivative": ("step_justification",
                   "Ở bước {step}, bạn đã áp dụng quy tắc đạo hàm nào (tổng, tích, thương, hàm hợp)? Hãy giải thích vì sao.",
                   [("r1", "Gọi đúng quy tắc đạo hàm được dùng", 0.5),
                    ("r2", "Chỉ ra đúng các hàm thành phần và đạo hàm của chúng", 0.5)]),
    "integral": ("step_justification",
                 "Ở bước {step}, bạn đã dùng phương pháp tính tích phân nào (bảng nguyên hàm, đổi biến, từng phần)? Vì sao chọn cách đó, và hằng số C xuất hiện khi nào?",
                 [("r1", "Gọi đúng phương pháp tích phân đã dùng", 0.5),
                  ("r2", "Giải thích được lựa chọn (đặt u/dv hoặc phép đổi biến) và vai trò của hằng số C", 0.5)]),
}
_GENERIC = ("step_justification",
            "Hãy giải thích vì sao bước {step} trong lời giải của bạn là đúng.",
            [("r1", "Nêu đúng quy tắc/định lý được dùng", 0.5),
             ("r2", "Giải thích được vì sao điều kiện áp dụng được thoả", 0.5)])


def template_tier1(topic: Optional[str], steps: list[dict[str, Any]]) -> dict[str, Any]:
    target = pick_target_step(steps)
    qtype, text, rubric = _TEMPLATES.get(topic or "", _GENERIC)
    label = f"{target.get('order')}" if target else "cuối"
    return {
        "question_id": str(uuid.uuid4()),
        "target_step_id": target.get("step_id") if target else None,
        "question_type": qtype,
        "prompt_text": text.format(step=label),
        "rubric": [{"criterion_id": c, "description": d, "max_score": m} for c, d, m in rubric],
        "source": "template_fallback",
    }


def normalise_rubric(rubric: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Clamp and rescale so that max_score sums to 1.0 (2-4 criteria)."""
    cleaned = []
    for i, c in enumerate(rubric[:4]):
        desc = str(c.get("description", "")).strip()[:500]
        if not desc:
            continue
        try:
            mx = float(c.get("max_score", 0))
        except (TypeError, ValueError):
            mx = 0.0
        cleaned.append({"criterion_id": f"r{i + 1}", "description": desc, "max_score": max(mx, 0.0)})
    if not cleaned:
        return []
    total = sum(c["max_score"] for c in cleaned)
    if total <= 0:
        for c in cleaned:
            c["max_score"] = round(1.0 / len(cleaned), 4)
    else:
        for c in cleaned:
            c["max_score"] = round(c["max_score"] / total, 4)
    return cleaned
