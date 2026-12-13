"""Per-part SymPy Essay Grader (`POST /v1/essay/grade-sympy`).

Pipeline:
1. Extract intermediate step expressions & candidate final expression from raw
   student solution text (Calculus 1 & Linear Algebra, plain math or LaTeX).
2. Run sandboxed SymPy verification (`sympy_verifier.verify_submission` / `check_answer`),
   inheriting `sympy_runner.py` hard subprocess timeout isolation.
3. Compute `sympy_verdict`, `step_checks`, and structured `step_gaps`.
4. Combine with lightweight Gemini rubric scoring (automatic deterministic fallback
   when Gemini is unavailable, times out, or returns invalid output).
"""

from __future__ import annotations

import logging
import re
from typing import Any, Optional

import viva_logic
from schemas import (
    EssayGradeSympyRequest,
    EssayGradeSympyResponse,
    StepCheckResult,
)
from security import is_evasive_answer, is_prompt_injection, scrub_pii
from sympy_verifier import is_parseable, verify_submission

log = logging.getLogger("methus.essay_grader")

_CONCLUSION_PREFIX = re.compile(
    r"^\s*(?:vậy|suy ra|kết luận|đáp\s*số|đáp\s*án|kết\s*quả|final\s*answer|answer|=>|⇒|∴)\s*[:：\-]?\s*",
    re.IGNORECASE,
)
_STEP_PREFIX = re.compile(
    r"^\s*(?:(?:bước\s*\d+|step\s*\d+|b\d+|\(\d+\)|\d+[\).])\s*[:：\-]?\s*|(?:[\-\*•]\s+))",
    re.IGNORECASE,
)
_LABEL_ASSIGN = re.compile(
    r"^\s*(?:I|L|J|A|B|det\s*\([A-Za-z]\)|rank\s*\([A-Za-z]\)|r\s*\([A-Za-z]\)|f'\s*\([a-z]\)|y'|dy/dx|kết quả|đáp số)\s*=\s*(.+)$",
    re.IGNORECASE,
)
_INLINE_LATEX = re.compile(r"\${1,2}([^$]+)\${1,2}")
_VN_TEXT_HINT = re.compile(
    r"\b(vì|do|nên|theo|áp dụng|định lý|quy tắc|khả vi|liên tục|dạng|vô định|biến đổi|độc lập|tuyến tính|hạng|định thức|cơ sở|ma trận|hệ phương trình|nghiệm|điều kiện)\b",
    re.IGNORECASE,
)


def _clean_segment(seg: str) -> str:
    s = seg.strip().rstrip(".,;").strip()
    s = _STEP_PREFIX.sub("", s).strip()
    s = _CONCLUSION_PREFIX.sub("", s).strip()
    return s.rstrip(".,;").strip()


def _is_condition_parseable(text: str, spec: Optional[dict[str, Any]] = None) -> bool:
    if not text or not re.search(r"(!=|≠|<=|>=|≤|≥|<|>|=|∈|R\s*\\)", text):
        return False
    try:
        from real_conditions import parse_condition

        parse_condition(text, spec or {})
        return True
    except Exception:
        return False


def _extract_parseable_from_line(
    line: str,
    subject: str,
    verify_type: str = "other",
    spec: Optional[dict[str, Any]] = None,
) -> Optional[str]:
    """Try to pull a SymPy/Linear-Algebra parseable expression or equality chain from a line."""
    raw = _clean_segment(line)
    if not raw:
        return None
    if verify_type == "condition" and _is_condition_parseable(raw, spec):
        return raw
    if is_parseable(raw, subject):
        return raw

    # Try stripping common LHS labels like "det(A) = 5", "f'(x) = 2*x", "I = x**2/2 + C".
    m_lbl = _LABEL_ASSIGN.match(raw)
    if m_lbl:
        rhs = m_lbl.group(1).strip().rstrip(".,;").strip()
        if verify_type == "condition" and _is_condition_parseable(rhs, spec):
            return rhs
        if is_parseable(rhs, subject):
            return rhs

    # Try inline $...$ LaTeX segments (prefer the rightmost parseable one on the line).
    latex_matches = _INLINE_LATEX.findall(raw)
    for lm in reversed(latex_matches):
        cand = lm.strip().rstrip(".,;").strip()
        if verify_type == "condition" and _is_condition_parseable(cand, spec):
            return cand
        if is_parseable(cand, subject):
            return cand
        m_sub = _LABEL_ASSIGN.match(cand)
        if m_sub and is_parseable(m_sub.group(1).strip(), subject):
            return m_sub.group(1).strip()

    # Try after ':' or '=>' or '⇒' or 'là'
    for sep in ("=>", "⇒", ":", " là "):
        if sep in raw:
            tail = raw.rsplit(sep, 1)[-1].strip().rstrip(".,;").strip()
            if tail and verify_type == "condition" and _is_condition_parseable(tail, spec):
                return tail
            if tail and is_parseable(tail, subject):
                return tail
            m_tail = _LABEL_ASSIGN.match(tail)
            if m_tail and is_parseable(m_tail.group(1).strip(), subject):
                return m_tail.group(1).strip()

    # For linear algebra, try extracting matrix literal [[...]] or basis {(...)} or condition m != ...
    if subject == "linear_algebra":
        for pat in (
            r"(\[\s*\[[^\]]+\](?:\s*,\s*\[[^\]]+\])*\s*\])",
            r"(\{\s*\([^)]+\)(?:\s*,\s*\([^)]+\))*\s*\})",
            r"((?:x\d?|[xyz])\s*=\s*[^.;\n]+(?:,\s*(?:x\d?|[xyz])\s*=\s*[^.;\n]+)+)",
            r"([a-z]\s*(?:!=|≠|<=|>=|<|>|=)\s*[^.;\n]+(?:\s+(?:và|hoặc|and|or)\s+[a-z]\s*(?:!=|≠|<=|>=|<|>|=)\s*[^.;\n]+)*)",
        ):
            m = re.search(pat, raw, re.IGNORECASE)
            if m:
                cand = m.group(1).strip().rstrip(".,;").strip()
                if verify_type == "condition" and _is_condition_parseable(cand, spec):
                    return cand
                if is_parseable(cand, subject):
                    return cand

    # Fallback: if the line contains '=' and RHS is parseable (e.g. "Tính được kết quả = -1/6")
    if "=" in raw:
        rhs = raw.rsplit("=", 1)[-1].strip().rstrip(".,;").strip()
        if rhs and is_parseable(rhs, subject):
            return rhs
    return None


def extract_solution_parts(
    solution_text: str,
    subject: str,
    verify_type: str = "other",
    spec: Optional[dict[str, Any]] = None,
) -> tuple[list[dict[str, Any]], Optional[str]]:
    """Extract ordered step dicts (MathStep-shaped) and final SymPy candidate from raw text."""
    text = (solution_text or "").strip()
    if not text:
        return [], None

    raw_lines: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        # Split on '=>' / '⇒' only if there are distinct math clauses on one line
        if ("=>" in line or "⇒" in line) and len(line) > 12:
            parts = [p.strip() for p in re.split(r"=>|⇒", line) if p.strip()]
            raw_lines.extend(parts)
        else:
            raw_lines.append(line)

    steps: list[dict[str, Any]] = []
    explicit_final: Optional[str] = None
    last_parseable: Optional[str] = None

    for idx, line in enumerate(raw_lines[:30], start=1):
        cand = _extract_parseable_from_line(line, subject, verify_type, spec)
        if cand is not None:
            last_parseable = cand
            if _CONCLUSION_PREFIX.match(line):
                explicit_final = cand
        steps.append({
            "step_id": f"s{idx}",
            "order": idx,
            "latex": line[:4000],
            "sympy_candidate": cand[:1000] if cand else None,
            "text_note": None,
            "confidence": 1.0,
            "was_edited_by_user": False,
        })

    final_candidate = explicit_final or last_parseable
    if final_candidate and "=" in final_candidate and subject != "linear_algebra":
        # For Calculus equality chains like "A = B = -1/6", use the final RHS as final answer
        parts = [p.strip() for p in final_candidate.split("=") if p.strip()]
        if parts:
            final_candidate = parts[-1]
    return steps, final_candidate


def _infer_verify_type(req: EssayGradeSympyRequest) -> str:
    if req.verify_type:
        return req.verify_type
    inferred = viva_logic.infer_topic(None, [], req.question_text, req.subject)
    if inferred in (
        "limit", "derivative", "integral",
        "matrix_op", "determinant", "rank", "linear_system", "subspace_basis", "condition",
    ):
        return inferred
    return "other"


def _rubric_keyword_coverage(solution_text: str, rubric_steps: list[dict[str, Any]]) -> tuple[float, list[str]]:
    """Lightweight deterministic check of rubric step coverage when Gemini is unavailable."""
    if not rubric_steps:
        return 1.0 if len(solution_text.strip()) >= 15 else 0.0, []
    low = solution_text.lower()
    covered = 0
    missing_gaps: list[str] = []
    for idx, step in enumerate(rubric_steps, start=1):
        keywords = step.get("keywords") or []
        desc = str(step.get("description") or step.get("title") or step.get("step") or "").strip()
        step_label = str(step.get("step_id") or step.get("id") or f"r{idx}")
        if keywords:
            matched = any(str(kw).strip().lower() in low for kw in keywords if str(kw).strip())
        elif desc:
            # Extract meaningful tokens (>= 4 chars) from rubric description
            tokens = [t for t in re.findall(r"[0-9a-zA-ZÀ-ỹ_]{4,}", desc.lower()) if t not in {
                "tính", "biến", "bước", "đúng", "theo", "công", "thức", "phép", "giải", "được", "chính",
            }]
            matched = (not tokens) or any(tok in low for tok in tokens[:8])
        else:
            matched = True
        if matched:
            covered += 1
        else:
            missing_gaps.append(f"missing_rubric_step:{step_label}")
    ratio = covered / len(rubric_steps) if rubric_steps else 1.0
    return ratio, missing_gaps


def _detect_step_gaps(
    solution_text: str,
    steps: list[dict[str, Any]],
    final_candidate: Optional[str],
    sympy_verdict: str,
    step_checks: list[dict[str, Any]],
    rubric_steps: list[dict[str, Any]],
    missing_rubric_gaps: list[str],
) -> list[str]:
    gaps: list[str] = []
    text = solution_text.strip()
    if not text:
        return ["blank_solution"]

    if final_candidate is None:
        gaps.append("missing_final_answer")

    if sympy_verdict == "verified_incorrect":
        gaps.append("wrong_final_value")

    if any(c.get("status") == "verified_incorrect" for c in step_checks):
        gaps.append("mismatched_intermediate_expression")

    # Detect skipped justification: only 1 short line or no prose/intermediate steps when multi-step expected
    has_reasoning_prose = bool(_VN_TEXT_HINT.search(text))
    has_intermediate_chain = any("=" in (s.get("sympy_candidate") or "") for s in steps)
    if len(steps) <= 1 and not has_reasoning_prose and not has_intermediate_chain:
        if len(rubric_steps) >= 2 or len(text) < 40:
            gaps.append("skipped_justification")

    if sympy_verdict == "unverifiable" and final_candidate is not None:
        gaps.append("unverifiable_symbolic_expression")

    # Add up to 2 missing rubric gaps if solution is short or failed verification
    if sympy_verdict != "verified_correct" or "skipped_justification" in gaps:
        for mg in missing_rubric_gaps[:2]:
            gaps.append(mg)

    # Deduplicate preserving order
    seen: set[str] = set()
    out: list[str] = []
    for g in gaps:
        if g not in seen:
            seen.add(g)
            out.append(g)
    return out


def _build_default_feedback_and_viva(
    sympy_verdict: str,
    step_gaps: list[str],
    expected: str,
    extracted_final: Optional[str],
) -> tuple[str, str]:
    if "blank_solution" in step_gaps:
        return (
            "Bạn chưa nộp lời giải cho phần tự luận này.",
            "Hãy trình bày hướng tiếp cận và bước biến đổi đầu tiên cho bài toán này.",
        )
    if sympy_verdict == "verified_correct":
        if "skipped_justification" in step_gaps:
            return (
                "Đáp số cuối cùng khớp kết quả kiểm chứng SymPy, nhưng lời giải còn nhảy bước/thiếu giải thích trung gian.",
                "Đáp số của bạn khớp SymPy nhưng bài viết bị nhảy bước. Hãy trình bày rõ các phép biến đổi trung gian và điều kiện áp dụng định lý đã dùng.",
            )
        if "mismatched_intermediate_expression" in step_gaps:
            return (
                "Đáp số cuối khớp SymPy nhưng có phép biến đổi trung gian không tương đương.",
                "SymPy phát hiện bước biến đổi trung gian chưa khớp dù đáp số cuối đúng. Bạn hãy giải thích lại phép biến đổi ở bước trung gian đó.",
            )
        return (
            "Lời giải và đáp số cuối cùng đã được kiểm chứng chính xác bằng SymPy.",
            "Hãy nêu rõ điều kiện áp dụng quan trọng nhất của định lý/quy tắc bạn đã dùng trong lời giải này.",
        )
    if sympy_verdict == "verified_incorrect":
        if "mismatched_intermediate_expression" in step_gaps:
            return (
                "SymPy phát hiện lỗi sai ở cả bước biến đổi trung gian và đáp số cuối cùng.",
                "Trong bài làm có phép biến đổi đại số chưa tương đương dẫn tới sai đáp số. Hãy rà lại từng bước và chỉ ra chính xác bước bị sai.",
            )
        return (
            "Đáp số cuối cùng chưa khớp đáp án chuẩn (đã kiểm chứng bằng SymPy).",
            "Kết quả cuối của bạn chưa khớp đáp án chuẩn. Hãy trình bày lại bước biến đổi then chốt để tìm lỗi sai dấu, hệ số hoặc điều kiện.",
        )
    # unverifiable
    if not expected.strip():
        return (
            "Bài tự luận này không có biểu thức đáp án chuẩn để kiểm chứng SymPy; cần kết hợp chấm rubric và vấn đáp.",
            "Hãy giải thích ngắn gọn lập luận chính và điều kiện định lý đảm bảo kết luận trong bài làm của bạn là đúng.",
        )
    if extracted_final is None:
        return (
            "Chưa trích xuất được biểu thức đáp số cuối dạng SymPy từ bài làm; kết quả được đánh dấu chưa xác minh tự động.",
            "Hãy nêu rõ đáp số cuối cùng và giải thích bước biến đổi chính dẫn tới kết quả đó.",
        )
    return (
        "SymPy chưa thể tự động xác minh tính tương đương của bài làm này; kết quả sẽ được rà soát qua rubric và vấn đáp.",
        "Hãy trình bày rõ hơn các bước biến đổi đại số trung gian và điều kiện áp dụng quy tắc trong bài giải của bạn.",
    )


def grade_essay_sympy(
    req: EssayGradeSympyRequest,
    gemini_client: Optional[Any] = None,
) -> EssayGradeSympyResponse:
    """Grade an essay solution using sandboxed SymPy + optional lightweight Gemini rubric."""
    solution_text = (req.student_solution_text or "").strip()
    max_pts = float(req.max_points)

    if not solution_text:
        fb, viva = _build_default_feedback_and_viva("unverifiable", ["blank_solution"], req.expected_answer_sympy, None)
        return EssayGradeSympyResponse(
            suggested_score=0.0,
            max_points=max_pts,
            understanding_pct=0,
            sympy_verdict="unverifiable",
            step_checks=[],
            step_gaps=["blank_solution"],
            feedback_vi=fb,
            recommended_viva_prompt=viva,
            extracted_final_sympy=None,
            grader_mode="sympy_deterministic",
        )

    injection = is_prompt_injection(solution_text)
    evasive = (not injection) and is_evasive_answer(solution_text)

    verify_type = _infer_verify_type(req)
    steps, final_candidate = extract_solution_parts(solution_text, req.subject, verify_type, req.problem_spec)

    sym_res = verify_submission(
        verify_type=verify_type,
        spec=req.problem_spec or {},
        expected=req.expected_answer_sympy or "",
        student_final=final_candidate,
        steps=steps,
        subject=req.subject,
    )
    sympy_verdict = sym_res.overall_status
    step_checks = [StepCheckResult(**c) for c in sym_res.step_checks]

    rubric_cov, missing_rubric = _rubric_keyword_coverage(solution_text, req.rubric_steps)
    step_gaps = _detect_step_gaps(
        solution_text, steps, final_candidate, sympy_verdict, sym_res.step_checks, req.rubric_steps, missing_rubric
    )
    if injection and "suspected_prompt_injection" not in step_gaps:
        step_gaps.append("suspected_prompt_injection")

    # Deterministic base ratio (0..1)
    correct_steps = sum(1 for c in sym_res.step_checks if c.get("status") == "verified_correct")
    wrong_steps = sum(1 for c in sym_res.step_checks if c.get("status") == "verified_incorrect")
    total_checked = correct_steps + wrong_steps

    if sympy_verdict == "verified_correct":
        if "skipped_justification" in step_gaps:
            det_ratio = 0.65
        elif "mismatched_intermediate_expression" in step_gaps:
            det_ratio = 0.6
        else:
            det_ratio = 0.85 + 0.15 * rubric_cov
    elif sympy_verdict == "verified_incorrect":
        step_bonus = (correct_steps / total_checked) * 0.25 if total_checked > 0 else 0.0
        det_ratio = min(0.4, 0.1 + step_bonus + 0.15 * rubric_cov)
        if wrong_steps > 0 and correct_steps == 0:
            det_ratio = min(det_ratio, 0.2)
    else:  # unverifiable
        if evasive:
            det_ratio = 0.05
        else:
            det_ratio = min(0.6, 0.15 + 0.45 * rubric_cov)

    # Optional lightweight Gemini rubric scoring
    gem_out = None
    grader_mode = "sympy_deterministic"
    if gemini_client is not None and hasattr(gemini_client, "grade_essay_sympy"):
        try:
            gem_out = gemini_client.grade_essay_sympy(
                subject=req.subject,
                question_text=req.question_text,
                expected_answer_sympy=req.expected_answer_sympy,
                rubric_steps=req.rubric_steps,
                student_solution_text=solution_text,
                sympy_verdict=sympy_verdict,
                step_gaps=step_gaps,
            )
            grader_mode = "sympy+gemini"
        except Exception as exc:
            log.warning("essay_grade_sympy gemini fallback: %s", type(exc).__name__)
            gem_out = None
            grader_mode = "sympy_deterministic"

    if gem_out is not None:
        gem_ratio = max(0.0, min(1.0, float(gem_out.rubric_ratio)))
        if sympy_verdict == "verified_correct":
            ratio = 0.55 * det_ratio + 0.45 * gem_ratio
        elif sympy_verdict == "verified_incorrect":
            # SymPy verified wrong final answer -> never exceed 0.5
            ratio = min(0.5, 0.4 * det_ratio + 0.6 * gem_ratio)
        else:
            ratio = gem_ratio
        for extra_gap in getattr(gem_out, "extra_step_gaps", []) or []:
            cleaned_gap = str(extra_gap).strip().lower().replace(" ", "_")[:64]
            if cleaned_gap and cleaned_gap not in step_gaps:
                step_gaps.append(cleaned_gap)
    else:
        ratio = det_ratio

    if injection or evasive:
        ratio = min(ratio, 0.25)

    ratio = max(0.0, min(1.0, ratio))
    suggested_score = round(ratio * max_pts, 2)
    understanding_pct = max(0, min(100, int(round(ratio * 100))))

    default_fb, default_viva = _build_default_feedback_and_viva(
        sympy_verdict, step_gaps, req.expected_answer_sympy or "", final_candidate
    )
    feedback_vi = (
        scrub_pii(gem_out.feedback_vi.strip())
        if gem_out is not None and getattr(gem_out, "feedback_vi", "").strip()
        else default_fb
    )[:1500]
    if injection:
        feedback_vi = "Phát hiện nội dung cố can thiệp vào việc chấm điểm. Hệ thống chỉ đánh giá nội dung toán học thực tế."
        recommended_viva = default_viva[:1000]
    else:
        recommended_viva = (
            scrub_pii(gem_out.recommended_viva_prompt.strip())
            if gem_out is not None and getattr(gem_out, "recommended_viva_prompt", "").strip()
            else default_viva
        )[:1000]

    return EssayGradeSympyResponse(
        suggested_score=suggested_score,
        max_points=max_pts,
        understanding_pct=understanding_pct,
        sympy_verdict=sympy_verdict,  # type: ignore[arg-type]
        step_checks=step_checks,
        step_gaps=step_gaps,
        feedback_vi=feedback_vi,
        recommended_viva_prompt=recommended_viva,
        extracted_final_sympy=final_candidate,
        grader_mode=grader_mode,  # type: ignore[arg-type]
    )
