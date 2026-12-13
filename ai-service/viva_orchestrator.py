"""Hybrid token-aware Viva Orchestrator (per section: mcq / true_false / written).

Hard invariants enforced in Python BEFORE and AFTER any LLM call:
1. bank_scope == "assigned": 100% of items with is_focus=True are ALWAYS selected
   (mandatory=True, reason="lecturer_mandatory"), regardless of student_correct or max_extra_questions.
   When bank_scope == "shared", is_focus is ignored completely.
2. 100% of wrong or skipped items (student_correct is False or student_skipped is True,
   and for written: sympy_status == "verified_incorrect" or non-empty step_gaps)
   are ALWAYS selected as mandatory=True, NEVER capped or dropped by max_extra_questions.
3. max_extra_questions (bounded 0..3 per section) applies ONLY to the remaining
   correctly answered non-mandatory items.
4. Historical wrong-rate stats are strictly gated on serious_sample_count >= 10
   (stats_eligible). When < 10, historical_wrong_rate is never sent to Gemini
   and never used for selection or boosting (stats_used=False).
"""

from __future__ import annotations

import logging
from typing import Any, Optional

from schemas import (
    OrchestratedVivaItem,
    SectionType,
    VivaOrchestrateItem,
    VivaOrchestrateRequest,
    VivaOrchestrateResponse,
    VivaStrategy,
)
from security import scrub_pii

log = logging.getLogger("methus.orchestrator")

MIN_SERIOUS_SAMPLES_FOR_STATS = 10
MAX_EXTRA_CAP = 3
TOP_HISTORICAL_ERROR_LIMIT = 3
VALID_STRATEGIES: frozenset[str] = frozenset({
    "diagnose_mistake",
    "probe_key_step",
    "similar_variant",
    "counterexample_or_boundary",
    "probe_ocr_step_gap",
})


def _is_written_error_or_gap(section_type: SectionType, item: VivaOrchestrateItem) -> bool:
    if section_type != "written":
        return False
    return item.sympy_status == "verified_incorrect" or bool(item.step_gaps)


def _is_wrong_or_blank(section_type: SectionType, item: VivaOrchestrateItem) -> bool:
    if item.student_correct is False or item.student_skipped is True:
        return True
    if section_type == "true_false" and bool(item.wrong_sub_items):
        return True
    return False


def _default_mandatory_strategy(section_type: SectionType, item: VivaOrchestrateItem) -> VivaStrategy:
    if section_type == "written":
        if _is_written_error_or_gap(section_type, item) or item.sympy_status == "unverifiable":
            return "probe_ocr_step_gap"
        if _is_wrong_or_blank(section_type, item):
            return "diagnose_mistake"
        return "probe_key_step"
    if section_type == "true_false":
        return "counterexample_or_boundary"
    # mcq
    if _is_wrong_or_blank(section_type, item):
        return "diagnose_mistake"
    return "probe_key_step"


def _default_extra_strategy(
    section_type: SectionType,
    item: VivaOrchestrateItem,
    is_high_error: bool,
) -> VivaStrategy:
    if section_type == "true_false":
        return "counterexample_or_boundary"
    if section_type == "written":
        if item.sympy_status == "unverifiable":
            return "probe_ocr_step_gap"
        return "probe_key_step"
    # mcq (student answered correctly)
    if is_high_error or item.skill_count >= 2:
        return "similar_variant"
    return "probe_key_step"


def _mandatory_rationale_vi(reason: str, section_type: SectionType, item: VivaOrchestrateItem) -> str:
    label = item.code or item.item_id
    if reason == "lecturer_mandatory":
        return f"Câu trọng tâm {label} được giảng viên đánh dấu bắt buộc vấn đáp."
    if reason == "written_step_gap":
        if item.step_gaps:
            return f"Bài tự luận {label} có lỗ hổng bước giải ({', '.join(item.step_gaps[:2])}) cần hỏi sâu."
        return f"Bài tự luận {label} có kết quả SymPy chưa khớp, bắt buộc kiểm tra lỗi biến đổi."
    if item.student_skipped:
        return f"Câu {label} ({section_type}) bị bỏ trống, bắt buộc vấn đáp để xác định phần chưa nắm."
    if section_type == "true_false" and item.wrong_sub_items:
        subs = ", ".join(s.strip().upper() for s in item.wrong_sub_items if s.strip())
        return f"Câu {label} (true_false) làm sai các ý {subs}, bắt buộc vấn đáp trực tiếp đúng các ý sai."
    return f"Câu {label} ({section_type}) làm sai, bắt buộc vấn đáp để định vị chính xác bước gãy."


def _extra_rationale_vi(
    reason: str,
    strategy: VivaStrategy,
    item: VivaOrchestrateItem,
    stats_eligible: bool,
) -> str:
    label = item.code or item.item_id
    if reason == "high_historical_error" and stats_eligible and item.historical_wrong_rate:
        pct = int(round(item.historical_wrong_rate * 100))
        return f"Câu {label} có tỷ lệ sai lịch sử cao ({pct}%), cần xác minh hiểu thực chất bằng {strategy}."
    if strategy == "counterexample_or_boundary":
        return f"Kiểm tra lập luận đúng/sai và điều kiện biên cho câu {label}."
    if strategy == "similar_variant":
        return f"Kiểm tra bằng biến thể tương tự để xác nhận không đoán mò ở câu {label}."
    if strategy == "probe_ocr_step_gap":
        return f"Kiểm tra chi tiết bước trung gian và điều kiện định lý cho bài tự luận {label}."
    return f"Hỏi bước then chốt ở câu {label} ({item.skill_count} kỹ năng) để xác nhận mức hiểu."


def partition_items(
    req: VivaOrchestrateRequest,
) -> tuple[list[OrchestratedVivaItem], list[VivaOrchestrateItem]]:
    """Enforce mandatory invariants BEFORE any LLM call.

    Returns (mandatory_selected, remaining_correct_candidates).
    """
    mandatory: list[OrchestratedVivaItem] = []
    remaining: list[VivaOrchestrateItem] = []
    seen: set[str] = set()

    for item in req.items:
        if item.item_id in seen:
            continue
        seen.add(item.item_id)

        is_lecturer_focus = req.bank_scope == "assigned" and bool(item.is_focus)
        is_written_err = _is_written_error_or_gap(req.section_type, item)
        is_wrong = _is_wrong_or_blank(req.section_type, item)

        if is_lecturer_focus:
            reason = "lecturer_mandatory"
        elif is_written_err:
            reason = "written_step_gap"
        elif is_wrong:
            reason = "wrong_or_blank"
        else:
            remaining.append(item)
            continue

        strategy = _default_mandatory_strategy(req.section_type, item)
        mandatory.append(OrchestratedVivaItem(
            item_id=item.item_id,
            mandatory=True,
            reason=reason,
            strategy=strategy,
            rationale_vi=_mandatory_rationale_vi(reason, req.section_type, item),
        ))

    return mandatory, remaining


def find_high_error_item_ids(
    items: list[VivaOrchestrateItem],
    stats_eligible: bool,
) -> set[str]:
    """Identify top 2-3 highest historical_wrong_rate (> 0) items when stats_eligible."""
    if not stats_eligible:
        return set()
    scored = [
        (float(it.historical_wrong_rate), idx, it.item_id)
        for idx, it in enumerate(items)
        if it.historical_wrong_rate is not None and float(it.historical_wrong_rate) > 0.0
    ]
    if not scored:
        return set()
    scored.sort(key=lambda t: (-t[0], t[1]))
    return {item_id for _, _, item_id in scored[:TOP_HISTORICAL_ERROR_LIMIT]}


def _deterministic_select_extras(
    section_type: SectionType,
    candidates: list[VivaOrchestrateItem],
    extra_cap: int,
    stats_eligible: bool,
    high_error_ids: set[str],
) -> tuple[list[OrchestratedVivaItem], bool]:
    """Deterministic ranking over correctly answered non-mandatory candidates."""
    if extra_cap <= 0 or not candidates:
        return [], False

    ranked: list[tuple[tuple[float, int, int], VivaOrchestrateItem, bool]] = []
    for idx, item in enumerate(candidates):
        is_high = stats_eligible and item.item_id in high_error_ids
        # When stats_eligible is False, historical_wrong_rate MUST NOT affect score or order!
        hist_boost = (10.0 + float(item.historical_wrong_rate or 0.0)) if is_high else 0.0
        unverif_boost = 1.5 if (section_type == "written" and item.sympy_status == "unverifiable") else 0.0
        score = hist_boost + unverif_boost + min(item.skill_count, 10) * 0.25
        ranked.append(((score, item.skill_count, -idx), item, is_high))

    ranked.sort(key=lambda entry: entry[0], reverse=True)
    chosen = ranked[:extra_cap]

    selected: list[OrchestratedVivaItem] = []
    stats_used = False
    for _, item, is_high in chosen:
        if is_high:
            stats_used = True
            reason = "high_historical_error"
        elif section_type == "written" and item.sympy_status == "unverifiable":
            reason = "written_unverifiable_check"
        elif item.skill_count >= 2:
            reason = "multi_skill_verification"
        else:
            reason = "verify_mastery"
        strategy = _default_extra_strategy(section_type, item, is_high)
        selected.append(OrchestratedVivaItem(
            item_id=item.item_id,
            mandatory=False,
            reason=reason,
            strategy=strategy,
            rationale_vi=_extra_rationale_vi(reason, strategy, item, stats_eligible),
        ))
    return selected, stats_used


def _compact_candidate_payload(
    item: VivaOrchestrateItem,
    stats_eligible: bool,
    is_high_error: bool,
) -> dict[str, Any]:
    """Compact token-aware representation for Gemini. Strips historical stats when ineligible."""
    row: dict[str, Any] = {
        "item_id": item.item_id,
        "code": item.code or item.item_id,
        "topic": item.topic or "",
        "skill_count": item.skill_count,
    }
    if item.sympy_status:
        row["sympy_status"] = item.sympy_status
    if stats_eligible and item.historical_wrong_rate is not None:
        row["historical_wrong_rate"] = round(float(item.historical_wrong_rate), 3)
        row["top_high_error"] = is_high_error
    return row


def orchestrate_viva(
    req: VivaOrchestrateRequest,
    gemini_client: Optional[Any] = None,
) -> VivaOrchestrateResponse:
    """Run hybrid orchestration with strict Python-enforced hard invariants."""
    stats_eligible = req.serious_sample_count >= MIN_SERIOUS_SAMPLES_FOR_STATS
    extra_cap = min(MAX_EXTRA_CAP, max(0, req.max_extra_questions))

    mandatory_items, extra_candidates = partition_items(req)
    high_error_ids = find_high_error_item_ids(extra_candidates, stats_eligible)

    extra_selected: list[OrchestratedVivaItem] = []
    stats_used = False
    mode: str = "deterministic_fallback"

    if gemini_client is not None and extra_cap > 0 and extra_candidates and hasattr(gemini_client, "orchestrate_viva"):
        candidate_map = {it.item_id: it for it in extra_candidates}
        compact_rows = [
            _compact_candidate_payload(it, stats_eligible, it.item_id in high_error_ids)
            for it in extra_candidates
        ]
        try:
            llm_out = gemini_client.orchestrate_viva(
                section_type=req.section_type,
                max_extra=extra_cap,
                stats_eligible=stats_eligible,
                candidates=compact_rows,
            )
            seen_extra: set[str] = set()
            parsed_extras: list[OrchestratedVivaItem] = []
            for pick in getattr(llm_out, "selected", []) or []:
                item_id = getattr(pick, "item_id", None)
                if not item_id or item_id not in candidate_map or item_id in seen_extra:
                    continue
                if len(parsed_extras) >= extra_cap:
                    break
                seen_extra.add(item_id)
                item = candidate_map[item_id]
                is_high = stats_eligible and item_id in high_error_ids
                raw_strategy = getattr(pick, "strategy", "")
                strategy: VivaStrategy = (
                    raw_strategy
                    if raw_strategy in VALID_STRATEGIES
                    else _default_extra_strategy(req.section_type, item, is_high)
                )
                raw_reason = str(getattr(pick, "reason", "") or "").strip()[:64]
                if not stats_eligible and raw_reason == "high_historical_error":
                    raw_reason = "verify_mastery"
                if is_high and not raw_reason:
                    raw_reason = "high_historical_error"
                reason = raw_reason or ("high_historical_error" if is_high else "gemini_selected")
                rationale = (
                    scrub_pii(str(getattr(pick, "rationale_vi", "") or "").strip())
                    or _extra_rationale_vi(reason, strategy, item, stats_eligible)
                )[:300]
                if is_high:
                    stats_used = True
                parsed_extras.append(OrchestratedVivaItem(
                    item_id=item_id,
                    mandatory=False,
                    reason=reason,
                    strategy=strategy,
                    rationale_vi=rationale,
                ))
            if not parsed_extras and not mandatory_items and extra_candidates and extra_cap > 0:
                extra_selected, stats_used = _deterministic_select_extras(
                    req.section_type, extra_candidates, extra_cap, stats_eligible, high_error_ids
                )
                mode = "deterministic_fallback"
            else:
                extra_selected = parsed_extras
                mode = "gemini_hybrid"
        except Exception as exc:
            log.warning("viva_orchestrate gemini fallback: %s", type(exc).__name__)
            extra_selected, stats_used = _deterministic_select_extras(
                req.section_type, extra_candidates, extra_cap, stats_eligible, high_error_ids
            )
            mode = "deterministic_fallback"
    else:
        extra_selected, stats_used = _deterministic_select_extras(
            req.section_type, extra_candidates, extra_cap, stats_eligible, high_error_ids
        )
        mode = "deterministic_fallback"

    # Final post-invariant guard: never allow stats_used=True when stats_eligible=False,
    # and never exceed extra_cap on non-mandatory items.
    if not stats_eligible:
        stats_used = False
    extra_selected = extra_selected[:extra_cap]

    all_selected = mandatory_items + extra_selected
    return VivaOrchestrateResponse(
        section_type=req.section_type,
        stats_eligible=stats_eligible,
        stats_used=stats_used,
        mandatory_count=len(mandatory_items),
        extra_count=len(extra_selected),
        selected_items=all_selected,
        orchestrator_mode=mode,  # type: ignore[arg-type]
    )
