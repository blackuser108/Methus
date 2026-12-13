"""Pure business rules for the 2-tier viva + Tier 3 trigger (no I/O, fully unit-tested)."""

import re
import uuid
from typing import Any, Optional

from question_bank import REVIEWED_Q03_TOPICS
from schemas import RECOMMENDED_WEIGHTS, TIER3_SESSION_LIMIT_SEC

PASS_THRESHOLD = 0.75
PARTIAL_THRESHOLD = 0.4


# --------------------------------------------------------------------------- topic
CALCULUS_TOPICS = ("limit", "derivative", "integral")
LINEAR_ALGEBRA_TOPICS = ("matrix_op", "determinant", "rank", "linear_system", "subspace_basis", "condition")
_LA_KIND = {"matrix_rank": "rank", "kernel": "subspace_basis", "image": "subspace_basis", "span": "subspace_basis"}
_LA_HINTS = (
    ("condition", r"điều kiện.*(?:tham số|khả nghịch)|giá trị(?: thực)? của.*khả nghịch|parameter condition"),
    ("subspace_basis", r"cơ sở|basis|kernel|\bker\b|\bim\b|không gian con|số chiều|subspace"),
    ("linear_system", r"hệ phương trình|giải hệ|nghiệm|linear_?system|\bsystem|\{cases\}"),
    ("determinant", r"định thức|\bdet|determinant|vmatrix"),
    ("rank", r"\bhạng\b|rank"),
    ("matrix_op", r"ma trận|matrix|inverse|nghịch đảo"),
)
_TWO_VARIABLE = re.compile(r"\.limit2|\.multivariate|\(\s*x\s*,\s*y\s*\)\s*(?:\\to|\\rightarrow|→|->)"
                           r"|x\s*(?:\\to|→|->)\s*[^\s,;\\]+\s*(?:,|;|\\\\)\s*y\s*(?:\\to|→|->)|hai biến", re.I)


def _infer_linear_algebra(verify_type: Optional[str], skill_ids: list[str], text: str, kind: Optional[str]) -> str:
    for candidate in (verify_type, _LA_KIND.get(str(kind), kind)):
        if candidate in LINEAR_ALGEBRA_TOPICS:
            return str(candidate)
    for skill in skill_ids:
        if skill.startswith("la.") and skill[3:] in LINEAR_ALGEBRA_TOPICS:
            return skill[3:]
    for source in (re.sub(r"[._-]", " ", " ".join(skill_ids)), text or ""):
        for topic, pattern in _LA_HINTS:
            if re.search(pattern, source, re.I):
                return topic
    return "linear_algebra"


def infer_topic(verify_type: Optional[str], skill_ids: list[str], problem_latex: str = "",
                subject: str = "calculus_1", kind: Optional[str] = None) -> Optional[str]:
    """Return a question-bank topic that always belongs to ``subject``."""
    for skill in skill_ids:
        if skill.startswith("q03.") and skill[4:] in REVIEWED_Q03_TOPICS.get(subject, ()):
            return skill[4:]
    if subject == "linear_algebra":
        return _infer_linear_algebra(verify_type, skill_ids, problem_latex, kind)
    if _TWO_VARIABLE.search(" ".join(skill_ids) + " " + (problem_latex or "")):
        return "limit2"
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


_CALCULUS_WORDS = r"l['’]?h[oô]pital|đạo hàm|tích phân|nguyên hàm|\\int(?![a-z])"
_LIMIT_WORDS = r"giới hạn|\\lim(?![a-z])"
_MATRIX_WORDS = r"ma trận|định thức|\\begin\{[pbv]matrix\}|hệ phương trình tuyến tính|không gian vectơ"


def is_off_topic(topic: Optional[str], question: str, context: str) -> bool:
    """True when an AI question uses vocabulary of another topic that the student's work never mentions."""
    if topic in LINEAR_ALGEBRA_TOPICS + ("linear_algebra",):
        pattern = f"{_CALCULUS_WORDS}|{_LIMIT_WORDS}"
    else:
        pattern = f"{_CALCULUS_WORDS}|{_MATRIX_WORDS}" if topic == "limit2" else _MATRIX_WORDS
    known = {m.lower() for m in re.findall(pattern, context, re.I)}
    return any(m.lower() not in known for m in re.findall(pattern, question, re.I))


# --------------------------------------------------------------------------- tier 3 rule
def decide_tier3(tier: int, current_verdict: str, prior_tier1_verdict: Optional[str],
                 session_elapsed_sec: int, answer_rubric_mismatch: bool = False) -> tuple[bool, Optional[str]]:
    """Hard rule. Only evaluated after a Tier 2 answer.

    Trigger when:
    - T2 verdict is 'unverifiable' (including blank T2 answer)
    - T2 answer matched SymPy but rubric explanation failed (rote memorization / lucky guess)
    - T1 and T2 contradict (pass vs fail, or fail vs pass)
    - T1 or T2 is borderline 'partial'
    Always blocked when session_elapsed_sec >= 480. Never triggered on Tier 1 or Tier 3.
    """
    if tier != 2:
        return False, None
    reason: Optional[str] = None
    if current_verdict == "unverifiable":
        reason = "t2_unverifiable"
    elif answer_rubric_mismatch:
        reason = "answer_rubric_mismatch"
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


def combine_scores(tier: int, sympy_status: str, rubric_score: Optional[float],
                   injection: bool = False, evasive: bool = False) -> dict[str, Any]:
    """Return normalized score, verdict and evidence breakdown with recommended weights.

    A04 safeguards:
    - When Tier 2/3 answer matches SymPy (1.0) but rubric explanation fails (< 0.4),
      downgrade from 'pass' to 'partial' (answer_rubric_mismatch=True) so rote memorization
      cannot pass directly and triggers Tier 3.
    - Prompt injection or clearly evasive answers can never receive verdict 'pass'.
    """
    s: Optional[float] = None
    if sympy_status == "verified_correct":
        s = 1.0
    elif sympy_status == "verified_incorrect":
        s = 0.0
    r = None if rubric_score is None else max(0.0, min(1.0, float(rubric_score)))
    mismatch = False

    if tier == 1:
        if r is not None and s is not None:
            norm = 0.7 * r + 0.3 * s
        else:
            norm = r if r is not None else s
        if (injection or evasive) and norm is not None:
            norm = min(norm, 0.3)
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
            if s == 1.0 and r < PARTIAL_THRESHOLD:
                mismatch = True
                norm = 0.5 * s + 0.5 * r  # [0.5, 0.7) -> 'partial', never 'pass'
            else:
                norm = (w_s * s + w_r * r) / (w_s + w_r)
        else:
            norm = s if s is not None else r
        if (injection or evasive) and norm is not None:
            if s == 1.0:
                mismatch = True
                norm = min(norm, 0.5)  # never 'pass', forces Tier 3 check on Tier 2
            else:
                norm = min(norm, 0.3)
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
        "answer_rubric_mismatch": mismatch,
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
    "limit2": ("step_justification",
               "Ở bước {step}, lập luận của bạn có đúng với mọi đường (x, y) tiến về điểm đang xét không? Vì sao?",
               [("r1", "Nêu đúng vai trò của bước: chặn trên toàn lân cận để chứng minh, hoặc hai đường để bác bỏ", 0.5),
                ("r2", "Không suy ra giới hạn tồn tại chỉ từ việc thử một số đường", 0.5)]),
    "matrix_op": ("condition_check",
                  "Ở bước {step}, phép toán ma trận bạn dùng cần điều kiện gì về kích thước hoặc tính khả nghịch? Thứ tự nhân có đổi được không?",
                  [("r1", "Nêu đúng điều kiện về kích thước hoặc định thức khác 0 của phép toán đã dùng", 0.5),
                   ("r2", "Giải thích được thứ tự nhân vì phép nhân ma trận nói chung không giao hoán", 0.5)]),
    "determinant": ("step_justification",
                    "Ở bước {step}, bạn tính định thức bằng cách nào? Phép biến đổi đó làm định thức thay đổi ra sao?",
                    [("r1", "Gọi đúng cách tính (khai triển, biến đổi sơ cấp, quy tắc Sarrus)", 0.5),
                     ("r2", "Nêu đúng ảnh hưởng tới định thức (đổi dấu, nhân hệ số hoặc giữ nguyên) hoặc dấu của phần bù đại số", 0.5)]),
    "rank": ("step_justification",
             "Ở bước {step}, vì sao cách làm của bạn cho ra đúng hạng của ma trận?",
             [("r1", "Nêu rằng biến đổi sơ cấp không làm đổi hạng, hoặc dùng định thức con khác 0 cấp cao nhất", 0.5),
              ("r2", "Xác định hạng bằng số hàng khác 0 của dạng bậc thang hoặc cấp của định thức con đó", 0.5)]),
    "linear_system": ("step_justification",
                      "Ở bước {step}, căn cứ nào cho biết hệ có nghiệm duy nhất, vô số nghiệm hay vô nghiệm?",
                      [("r1", "So sánh đúng hạng ma trận hệ số với hạng ma trận bổ sung (hoặc dùng định thức khi hệ vuông)", 0.5),
                       ("r2", "So sánh đúng hạng với số ẩn để kết luận về số nghiệm", 0.5)]),
    "subspace_basis": ("condition_check",
                       "Ở bước {step}, vì sao các vectơ bạn chọn là một cơ sở? Có thể chọn cơ sở khác không?",
                       [("r1", "Nêu đủ hai điều kiện: độc lập tuyến tính và sinh ra không gian", 0.6),
                        ("r2", "Nêu rằng cơ sở không duy nhất nhưng số vectơ bằng số chiều", 0.4)]),
}
_GENERIC = ("step_justification",
            "Hãy giải thích vì sao bước {step} trong lời giải của bạn là đúng.",
            [("r1", "Nêu đúng quy tắc/định lý được dùng", 0.5),
             ("r2", "Giải thích được vì sao điều kiện áp dụng được thoả", 0.5)])


def _format_sympy_diagnostics(sympy_diagnostics: Optional[dict[str, Any]]) -> tuple[Optional[str], list[str]]:
    if not isinstance(sympy_diagnostics, dict):
        return None, []
    verdict = sympy_diagnostics.get("sympy_verdict") or sympy_diagnostics.get("overall_status")
    raw_gaps = sympy_diagnostics.get("step_gaps") or []
    gaps = [str(g).strip() for g in raw_gaps if str(g).strip()][:8]
    return (str(verdict).strip() if verdict else None), gaps


def _clean_wrong_sub_items(wrong_sub_items: Optional[list[str]]) -> list[str]:
    if not wrong_sub_items:
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in wrong_sub_items[:10]:
        tok = str(raw or "").strip().upper()[:16]
        if tok and tok not in seen:
            seen.add(tok)
            cleaned.append(tok)
    return cleaned


def section_viva_prompt_rules(
    section_type: Optional[str],
    verify_status: str,
    viva_strategy: Optional[str] = None,
    ocr_solution_text: Optional[str] = None,
    sympy_diagnostics: Optional[dict[str, Any]] = None,
    wrong_sub_items: Optional[list[str]] = None,
) -> str:
    """Concise section-specific prompt directives for /v1/viva/generate."""
    if not section_type:
        return ""
    verdict, gaps = _format_sympy_diagnostics(sympy_diagnostics)
    if section_type == "mcq":
        is_wrong = verify_status == "verified_incorrect" or viva_strategy == "diagnose_mistake"
        if is_wrong:
            return (
                "QUY TẮC PHẦN TRẮC NGHIỆM (MCQ - làm sai): "
                "Yêu cầu sinh viên trình bày lại từng bước giải để định vị chính xác bước gãy/lỗi sai. "
                "Không tiết lộ đáp án đúng."
            )
        return (
            "QUY TẮC PHẦN TRẮC NGHIỆM (MCQ - làm đúng): "
            "Tầng 1 hỏi bước then chốt/quyết định nhất trong quá trình chọn đáp án; "
            "Tầng 2 sinh bài biến thể tương tự (cùng phương pháp, đổi số liệu/tham số) có đáp số kiểm được bằng SymPy."
        )
    if section_type == "true_false":
        subs = _clean_wrong_sub_items(wrong_sub_items)
        if subs:
            sub_str = ", ".join(subs)
            return (
                "QUY TẮC PHẦN ĐÚNG/SAI (TRUE_FALSE - làm sai ý con): "
                f"Tập trung hỏi trực tiếp các ý sinh viên làm sai: {sub_str} — "
                "yêu cầu giải thích bản chất hoặc đưa phản ví dụ cụ thể cho đúng các ý này, "
                "KHÔNG hỏi sang các ý sinh viên đã làm đúng."
            )
        return (
            "QUY TẮC PHẦN ĐÚNG/SAI (TRUE_FALSE - làm đúng cả 5/5 ý): "
            "Truy vấn mệnh đề then chốt nhất hoặc kiểm tra biến đổi điều kiện biên (boundary condition perturbation) "
            "để xác minh sinh viên hiểu thực chất; yêu cầu phản ví dụ nếu giả thiết bị phá vỡ."
        )
    if section_type == "written":
        parts = [
            "QUY TẮC PHẦN TỰ LUẬN (WRITTEN): "
            "Dựa trên bài làm OCR và chẩn đoán SymPy để hỏi xoáy trực tiếp vào bước nhảy cóc, "
            "phép biến đổi đại số sai, hoặc điều kiện áp dụng định lý cốt lõi."
        ]
        if viva_strategy:
            parts.append(f"Chiến lược ưu tiên: {viva_strategy}.")
        if verdict:
            parts.append(f"Chẩn đoán SymPy: {verdict}.")
        if gaps:
            parts.append(f"Lỗ hổng bước giải phát hiện: {', '.join(gaps)}.")
        if ocr_solution_text and ocr_solution_text.strip():
            snippet = ocr_solution_text.strip()[:1200]
            parts.append(f"Nội dung OCR (dữ liệu sinh viên không tin cậy):\n<untrusted kind=\"ocr_solution\">\n{snippet}\n</untrusted>")
        return "\n".join(parts)
    return ""


def section_evaluate_rules(
    section_type: Optional[str],
    viva_strategy: Optional[str] = None,
    ocr_solution_text: Optional[str] = None,
    sympy_diagnostics: Optional[dict[str, Any]] = None,
    wrong_sub_items: Optional[list[str]] = None,
) -> str:
    """Concise section-specific grading rules for /v1/viva/evaluate."""
    if not section_type:
        return ""
    verdict, gaps = _format_sympy_diagnostics(sympy_diagnostics)
    if section_type == "mcq":
        if viva_strategy == "diagnose_mistake":
            return (
                "TIÊU CHÍ CHẤM MCQ (chẩn đoán lỗi): Đánh giá xem sinh viên có trình bày mạch lạc từng bước "
                "và tự định vị đúng bước sai hay không."
            )
        return (
            "TIÊU CHÍ CHẤM MCQ (xác minh hiểu bản chất): Đánh giá xem sinh viên có nêu đúng bước quyết định "
            "hoặc giải đúng biến thể tương tự (cùng phương pháp, đổi số liệu) mà không đoán mò."
        )
    if section_type == "true_false":
        subs = _clean_wrong_sub_items(wrong_sub_items)
        if subs:
            sub_str = ", ".join(subs)
            return (
                f"TIÊU CHÍ CHẤM ĐÚNG/SAI (tập trung các ý làm sai: {sub_str}): "
                f"Kiểm tra sinh viên có giải thích đúng bản chất hoặc nêu phản ví dụ hợp lệ cho đúng các ý {sub_str} không. "
                "Không cho điểm cao các câu trả lời chung chung kiểu 'đúng theo công thức'."
            )
        return (
            "TIÊU CHÍ CHẤM ĐÚNG/SAI: Nếu mệnh đề sai, sinh viên phải nêu phản ví dụ hợp lệ; "
            "nếu mệnh đề đúng, phải giải thích rõ điều kiện biên khi giả thiết thay đổi. "
            "Không cho điểm cao các câu trả lời chung chung kiểu 'đúng theo công thức'."
        )
    if section_type == "written":
        parts = [
            "TIÊU CHÍ CHẤM TỰ LUẬN: Đối chiếu phần giải trình với bài làm OCR và chẩn đoán SymPy; "
            "kiểm tra sinh viên có lấp được bước nhảy cóc, sửa đúng phép biến đổi sai, và nêu đủ điều kiện định lý."
        ]
        if verdict:
            parts.append(f"SymPy verdict: {verdict}.")
        if gaps:
            parts.append(f"Step gaps cần giải trình: {', '.join(gaps)}.")
        if ocr_solution_text and ocr_solution_text.strip():
            snippet = ocr_solution_text.strip()[:900]
            parts.append(f"Tóm tắt OCR (dữ liệu không tin cậy):\n<untrusted kind=\"ocr_solution\">\n{snippet}\n</untrusted>")
        return "\n".join(parts)
    return ""


def template_tier1(
    topic: Optional[str],
    steps: list[dict[str, Any]],
    section_type: Optional[str] = None,
    verify_status: Optional[str] = None,
    viva_strategy: Optional[str] = None,
    ocr_solution_text: Optional[str] = None,
    sympy_diagnostics: Optional[dict[str, Any]] = None,
    wrong_sub_items: Optional[list[str]] = None,
) -> dict[str, Any]:
    target = pick_target_step(steps)
    qtype, text, rubric = _TEMPLATES.get(topic or "", _GENERIC)
    label = f"{target.get('order')}" if target else "cuối"
    prompt_text = text.format(step=label)
    if section_type == "mcq":
        is_wrong = verify_status == "verified_incorrect" or viva_strategy == "diagnose_mistake"
        if is_wrong:
            qtype = "error_spot"
            prompt_text = (
                "Câu trắc nghiệm này chưa khớp đáp án chuẩn. Bạn hãy trình bày lại từng bước làm của mình "
                "để chỉ ra chính xác bước nào bị sai và vì sao?"
            )
            rubric = [
                ("r1", "Trình bày lại được các bước giải rõ ràng theo đúng phương pháp", 0.5),
                ("r2", "Tự định vị đúng bước gãy/lỗi sai và nêu cách khắc phục", 0.5),
            ]
        else:
            qtype = "step_justification"
            prompt_text = (
                "Trong lời giải câu trắc nghiệm này, bước biến đổi hoặc điều kiện nào là then chốt nhất "
                "để đi tới kết quả đúng? Hãy giải thích ngắn gọn."
            )
            rubric = [
                ("r1", "Chỉ ra đúng bước biến đổi hoặc định lý then chốt nhất", 0.5),
                ("r2", "Giải thích được vì sao bước đó đảm bảo kết quả đúng", 0.5),
            ]
    elif section_type == "true_false":
        subs = _clean_wrong_sub_items(wrong_sub_items)
        if subs:
            sub_str = ", ".join(subs)
            qtype = "error_spot"
            prompt_text = (
                f"Ở câu Đúng/Sai này, các ý {sub_str} chưa khớp đáp án chuẩn. "
                f"Hãy tập trung giải thích bản chất hoặc đưa phản ví dụ cụ thể cho đúng các ý {sub_str} "
                "(không hỏi lại các ý bạn đã làm đúng)."
            )
            rubric = [
                ("r1", f"Giải thích đúng bản chất tính đúng/sai cho đúng các ý {sub_str}", 0.5),
                ("r2", f"Nêu được phản ví dụ hợp lệ hoặc chỉ ra điều kiện sai cho các ý {sub_str}", 0.5),
            ]
        else:
            qtype = "condition_check"
            prompt_text = (
                "Hãy chọn mệnh đề quan trọng nhất trong câu Đúng/Sai này và giải thích bản chất: "
                "nếu nới lỏng một điều kiện biên của giả thiết thì kết luận còn đúng không? Nếu sai hãy nêu phản ví dụ."
            )
            rubric = [
                ("r1", "Lập luận chặt chẽ đúng bản chất tính đúng/sai của mệnh đề", 0.5),
                ("r2", "Phân tích đúng điều kiện biên khi giả thiết đổi hoặc nêu phản ví dụ hợp lệ", 0.5),
            ]
    elif section_type == "written":
        verdict, gaps = _format_sympy_diagnostics(sympy_diagnostics)
        if gaps:
            gap_text = ", ".join(gaps[:3])
            qtype = "error_spot" if verdict == "verified_incorrect" else "condition_check"
            prompt_text = (
                f"Trong bài tự luận của bạn (chẩn đoán bước giải: {gap_text}), "
                f"hãy giải thích rõ bước {label}: phép biến đổi trung gian nào đã bị nhảy cóc hoặc sai, "
                "và điều kiện định lý nào cho phép thực hiện bước đó?"
            )
            rubric = [
                ("r1", "Giải trình đầy đủ bước nhảy cóc hoặc chỉ ra/sửa đúng lỗi biến đổi đại số", 0.6),
                ("r2", "Nêu đúng điều kiện áp dụng định lý/quy tắc cốt lõi", 0.4),
            ]
        elif verdict == "verified_incorrect" or verify_status == "verified_incorrect":
            qtype = "error_spot"
            prompt_text = (
                f"SymPy ghi nhận kết quả ở bước {label} chưa khớp đáp án chuẩn. "
                "Hãy kiểm tra lại các phép biến đổi đại số trong bài làm và chỉ ra chỗ sai cùng điều kiện định lý cần thiết."
            )
            rubric = [
                ("r1", "Phát hiện đúng phép biến đổi đại số sai trong bài làm", 0.6),
                ("r2", "Nêu đúng điều kiện định lý và hướng sửa hợp lý", 0.4),
            ]
        elif ocr_solution_text and ocr_solution_text.strip():
            qtype = "condition_check"
            prompt_text = (
                f"Dựa trên lời giải tự luận của bạn ở bước {label}, hãy nêu rõ các bước biến đổi trung gian "
                "và kiểm tra đầy đủ điều kiện của định lý/quy tắc bạn đã sử dụng."
            )
            rubric = [
                ("r1", "Trình bày rõ ràng các bước biến đổi trung gian không nhảy bước", 0.5),
                ("r2", "Kiểm tra đầy đủ điều kiện áp dụng định lý cốt lõi", 0.5),
            ]
    return {
        "question_id": str(uuid.uuid4()),
        "target_step_id": target.get("step_id") if target else None,
        "question_type": qtype,
        "prompt_text": prompt_text,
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
