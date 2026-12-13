"""Methus AI Service (FastAPI) - A03: Calculus 1 and Linear Algebra.

Endpoints (all /v1/* require header X-AI-Service-Key):
  GET  /health
  POST /v1/ocr/parse        Gemini Vision -> steps (LaTeX + sympy_candidate + confidence)
  POST /v1/verify/sympy     SymPy verification (equivalence, +C, unverifiable-safe)
  POST /v1/viva/generate    Tier 1 (step-anchored) + Tier 2 (variant, SymPy pre-checked, bank fallback)
  POST /v1/viva/evaluate    SymPy + rubric grading, weights, Tier 3 hard rule
Every response uses the envelope {ok, data, error}.
"""

import inspect
import logging
from typing import Optional

from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

import essay_grader
import question_bank
import viva_logic
import viva_orchestrator
from config import get_settings
from errors import ServiceError, ai_not_configured, ocr_blurry, ocr_no_math
from gemini_client import get_gemini
from image_fetcher import fetch_image
from schemas import (
    RECOMMENDED_WEIGHTS,
    TIER3_SESSION_LIMIT_SEC,
    ApiResponse,
    EssayGradeSympyRequest,
    EssayGradeSympyResponse,
    EvidenceItem,
    MathStep,
    OcrParseData,
    OcrParseRequest,
    StepCheckResult,
    SympyVerifyData,
    SympyVerifyRequest,
    Tier1Question,
    Tier2Question,
    VivaEvaluateData,
    VivaEvaluateRequest,
    VivaGenerateData,
    VivaGenerateRequest,
    VivaOrchestrateRequest,
    VivaOrchestrateResponse,
)
from security import (
    is_evasive_answer,
    is_prompt_injection,
    require_api_key,
    sanitize_gap_tag,
    scrub_pii,
)
from sympy_verifier import check_answer, is_parseable, verify_submission

VERSION = "0.5.0"
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
# httpx logs every full request URL at INFO, which would leak signed image URLs.
for _name in ("httpx", "httpx2", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)
log = logging.getLogger("methus.api")

app = FastAPI(title="Methus AI Service", version=VERSION)


# --------------------------------------------------------------------------- error envelope
@app.exception_handler(ServiceError)
async def _service_error(_: Request, exc: ServiceError):
    if exc.internal_detail:
        log.warning("ServiceError %s: %s", exc.code, scrub_pii(exc.internal_detail))
    return JSONResponse(status_code=exc.http_status, content=exc.to_envelope())


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    fields = sorted({".".join(str(p) for p in e.get("loc", []) if p != "body") for e in exc.errors()})
    err = ServiceError(
        "INVALID_REQUEST",
        "Request không hợp lệ ở trường: " + ", ".join(f for f in fields if f)[:500],
        http_status=422, retryable=False, fallback_action="fix_request",
    )
    return JSONResponse(status_code=422, content=err.to_envelope())


@app.exception_handler(StarletteHTTPException)
async def _http_error(_: Request, exc: StarletteHTTPException):
    code = "NOT_FOUND" if exc.status_code == 404 else "INVALID_REQUEST"
    err = ServiceError(code, str(exc.detail), http_status=exc.status_code,
                       retryable=False, fallback_action="fix_request")
    return JSONResponse(status_code=exc.status_code, content=err.to_envelope())


@app.exception_handler(Exception)
async def _unhandled(_: Request, exc: Exception):
    log.exception("Unhandled error: %s", type(exc).__name__)
    err = ServiceError("INTERNAL_ERROR", "Lỗi nội bộ AI Service, vui lòng thử lại.",
                       http_status=500, retryable=True, fallback_action="retry")
    return JSONResponse(status_code=500, content=err.to_envelope())


def auth(x_ai_service_key: Optional[str] = Header(default=None)) -> None:
    require_api_key(x_ai_service_key)


# --------------------------------------------------------------------------- health
@app.get("/health")
def health():
    s = get_settings()
    return {
        "ok": True,
        "data": {
            "service": "methus-ai",
            "version": VERSION,
            "gemini_configured": bool(s.gemini_api_keys),
            "gemini_model": s.gemini_model,
            "groq_configured": bool(s.groq_api_keys),
            "groq_model": s.groq_model,
        },
        "error": None,
        # A01 compatibility (flat fields)
        "service": "methus-ai",
        "version": VERSION,
    }


@app.get("/v1/meta", dependencies=[Depends(auth)])
def meta():
    s = get_settings()
    return {"ok": True, "error": None, "data": {
        "recommended_weights": RECOMMENDED_WEIGHTS,
        "tier3_session_limit_sec": TIER3_SESSION_LIMIT_SEC,
        "verified_bank_size": len(question_bank.BANK),
        "supported_verify_types": [*question_bank.TOPICS, *question_bank.LINEAR_ALGEBRA_TOPICS],
        "sympy_isolation_mode": s.sympy_isolation_mode,
    }}


# --------------------------------------------------------------------------- OCR
@app.post("/v1/ocr/parse", response_model=ApiResponse[OcrParseData], dependencies=[Depends(auth)])
def ocr_parse(payload: OcrParseRequest):
    gem = get_gemini()
    if gem is None:
        raise ai_not_configured()
    image_bytes, mime = fetch_image(payload.image_url)
    out = gem.parse_solution_image(image_bytes, mime, payload.problem_latex)

    if out.image_quality == "blurry":
        raise ocr_blurry()
    if out.image_quality == "no_math" or not out.steps:
        raise ocr_no_math()

    threshold = get_settings().ocr_confidence_threshold
    steps: list[MathStep] = []
    for i, st in enumerate(out.steps[:40], start=1):
        raw_candidate = (st.sympy_candidate or "").strip() or None
        cand = scrub_pii(raw_candidate)
        cand_ok = raw_candidate is None or (cand == raw_candidate and is_parseable(cand, payload.subject))
        conf = round(max(0.0, min(1.0, st.confidence)), 3)
        steps.append(MathStep(
            step_id=f"s{i}", order=i,
            latex=(scrub_pii(st.latex) or "")[:4000],
            sympy_candidate=cand[:1000] if cand_ok and cand else None,
            text_note=(scrub_pii(st.text_note) or None) if st.text_note else None,
            confidence=conf,
            needs_user_check=(conf < threshold) or not cand_ok,
        ))
    final_latex = scrub_pii(out.final_answer_latex) if out.final_answer_latex else None
    raw_final_sympy = (out.final_answer_sympy or "").strip() or None
    final_sympy = scrub_pii(raw_final_sympy)
    final_sympy_ok = raw_final_sympy is None or (
        final_sympy == raw_final_sympy and is_parseable(final_sympy, payload.subject)
    )
    final_needs_check = (not final_sympy_ok) or (bool(final_latex) and final_sympy is None)
    if final_needs_check and steps:
        steps[-1].needs_user_check = True
    n_check = sum(1 for s in steps if s.needs_user_check)
    needs_manual_confirm = n_check > 0 or final_needs_check
    warning = scrub_pii(out.quality_warning) if out.quality_warning else None
    if needs_manual_confirm and not warning:
        if final_needs_check and not final_sympy_ok:
            warning = "Đáp số cuối chưa chuyển được sang biểu thức kiểm toán tự động; hãy kiểm tra và sửa bản gõ trước khi xác nhận."
        elif n_check:
            warning = f"Có {n_check} bước AI chưa chắc chắn, hãy kiểm tra và sửa bản gõ trước khi xác nhận."
        else:
            warning = "Ảnh chỉ đọc được một phần; hãy kiểm tra và sửa bản gõ trước khi xác nhận."
    data = OcrParseData(
        submission_id=payload.submission_id,
        ocr_status="ok",
        quality_warning=warning,
        steps=steps,
        final_answer_latex=final_latex,
        final_answer_sympy=final_sympy if final_sympy_ok else None,
        overall_confidence=min(s.confidence for s in steps),
        model=gem.model,
        needs_manual_confirm=needs_manual_confirm,
        final_answer_needs_check=final_needs_check,
    )
    return ApiResponse(ok=True, data=data)


# --------------------------------------------------------------------------- SymPy verify
@app.post("/v1/verify/sympy", response_model=ApiResponse[SympyVerifyData], dependencies=[Depends(auth)])
def verify_sympy(payload: SympyVerifyRequest):
    res = verify_submission(
        payload.verify_type, payload.problem_spec, payload.expected_answer,
        payload.student_final_answer, [s.model_dump() for s in payload.confirmed_steps],
        subject=payload.subject,
    )
    data = SympyVerifyData(
        submission_id=payload.submission_id,
        overall_status=res.overall_status,
        is_final_equivalent=res.is_final_equivalent,
        canonical_expected=res.canonical_expected,
        canonical_student=res.canonical_student,
        parse_error=res.parse_error,
        step_checks=[StepCheckResult(**c) for c in res.step_checks],
        unverifiable_step_ids=res.unverifiable_step_ids,
        execution_ms=res.execution_ms,
        reference_source=res.reference_source,
        reference_note=res.reference_note,
    )
    return ApiResponse(ok=True, data=data)


def _call_with_section_instructions(fn, *args, section_instructions: str = ""):
    if not section_instructions:
        return fn(*args)
    try:
        sig = inspect.signature(fn)
        accepts = (
            "section_instructions" in sig.parameters
            or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
        )
    except (TypeError, ValueError):
        accepts = False
    if accepts:
        return fn(*args, section_instructions=section_instructions)
    return fn(*args)


# --------------------------------------------------------------------------- viva generate
def _bank_question(topic: Optional[str], seed: str, reason: str, exclude: Optional[set[str]] = None,
                   prefer_mutation: Optional[str] = None,
                   exclude_prompts: Optional[set[str]] = None) -> Optional[Tier2Question]:
    item = question_bank.select_item(topic, seed, exclude, prefer_mutation, exclude_prompts)
    if item is None:
        return None
    return Tier2Question(
        question_id=item["question_id"], source="verified_bank_fallback",
        mutation_type=item["mutation_type"], prompt_latex=item["prompt_latex"],
        expected_answer_sympy=item["expected_answer_sympy"], verify_type=item["verify_type"],
        # Two-variable items have no SymPy-checkable answer and are graded by rubric only.
        sympy_precheck_status="passed" if item["problem_spec"] else "skipped", fallback_reason=reason,
        problem_spec=item["problem_spec"], bank_item_id=item["key"],
        answer_format_hint=item.get("answer_format_hint"),
    )


@app.post("/v1/viva/generate", response_model=ApiResponse[VivaGenerateData], dependencies=[Depends(auth)])
def viva_generate(payload: VivaGenerateRequest):
    import uuid

    topic = viva_logic.infer_topic(payload.verify_type, payload.skill_ids, payload.problem_latex,
                                   payload.subject, (payload.problem_spec or {}).get("kind"))
    steps = [s.model_dump() for s in payload.confirmed_steps]
    step_ids = {s["step_id"] for s in steps}
    context = " ".join([payload.problem_latex] + [f"{s['latex']} {s['text_note'] or ''}" for s in steps])
    seed = f"{payload.session_id}:{payload.submission_id}"

    tier1: Optional[Tier1Question] = None
    tier2: Optional[Tier2Question] = None
    fallback_reason: Optional[str] = None

    section_rules = viva_logic.section_viva_prompt_rules(
        payload.section_type,
        payload.verify_status,
        payload.viva_strategy,
        payload.ocr_solution_text,
        payload.sympy_diagnostics,
        payload.wrong_sub_items,
    )

    out = None
    reviewed_q03 = topic in question_bank.REVIEWED_Q03_TOPICS.get(payload.subject, ())
    gem = None if reviewed_q03 else get_gemini()
    if reviewed_q03:
        fallback_reason = "q03_reviewed_topic"
    elif gem is None:
        fallback_reason = "gemini_not_configured"
    else:
        try:
            out = _call_with_section_instructions(
                gem.generate_viva,
                payload.problem_latex,
                steps,
                payload.verify_status,
                topic or "calculus_1",
                payload.skill_ids,
                section_instructions=section_rules,
            )
        except ServiceError as exc:
            log.warning("viva_generate gemini failed: %s", exc.code)
            fallback_reason = f"gemini_{exc.code.lower()}"

    if out is not None and not viva_logic.is_off_topic(topic, out.tier1.prompt_text, context):
        rubric = viva_logic.normalise_rubric([r.model_dump() for r in out.tier1.rubric])
        tpl = viva_logic.template_tier1(
            topic,
            steps,
            section_type=payload.section_type,
            verify_status=payload.verify_status,
            viva_strategy=payload.viva_strategy,
            ocr_solution_text=payload.ocr_solution_text,
            sympy_diagnostics=payload.sympy_diagnostics,
            wrong_sub_items=payload.wrong_sub_items,
        )
        target = out.tier1.target_step_id if out.tier1.target_step_id in step_ids else tpl["target_step_id"]
        tier1 = Tier1Question(
            question_id=str(uuid.uuid4()), target_step_id=target,
            question_type=out.tier1.question_type,
            prompt_text=out.tier1.prompt_text.strip()[:1000] or tpl["prompt_text"],
            rubric=rubric or tpl["rubric"], source="ai_generated",
        )
    if out is not None and topic == "limit2":
        fallback_reason = "two_variable_limit_not_sympy_checkable"
    elif out is not None and topic == "condition":
        fallback_reason = "parameter_condition_reviewed_bank"
    elif out is not None:
        t2 = out.tier2
        if hasattr(t2.problem_spec, "to_spec"):
            spec = t2.problem_spec.to_spec()
        else:
            spec = {k: (str(v) if k != "order" else v)
                    for k, v in t2.problem_spec.model_dump(exclude_none=True).items()}
        chk = check_answer(None, t2.expected_answer_sympy, t2.verify_type, spec)
        allowed = {it["verify_type"] for it in question_bank.items_for_topic(topic)}
        if t2.verify_type not in allowed or viva_logic.is_off_topic(topic, t2.prompt_latex, context):
            fallback_reason = "topic_mismatch"
        elif chk.status == "verified_correct":
            tier2 = Tier2Question(
                question_id=str(uuid.uuid4()), source="ai_generated", mutation_type=t2.mutation_type,
                prompt_latex=t2.prompt_latex[:2000], expected_answer_sympy=t2.expected_answer_sympy.strip(),
                verify_type=t2.verify_type, sympy_precheck_status="passed", fallback_reason=None,
                problem_spec=spec, answer_format_hint=(t2.answer_format_hint or None),
            )
        elif chk.status == "verified_incorrect":
            fallback_reason = "sympy_precheck_mismatch"
        else:
            fallback_reason = "sympy_precheck_unverifiable"
        if tier2 is None:
            log.info("tier2 fallback: %s (%s)", fallback_reason, scrub_pii(chk.parse_error))

    if tier1 is None:
        tier1 = Tier1Question(**viva_logic.template_tier1(
            topic,
            steps,
            section_type=payload.section_type,
            verify_status=payload.verify_status,
            viva_strategy=payload.viva_strategy,
            ocr_solution_text=payload.ocr_solution_text,
            sympy_diagnostics=payload.sympy_diagnostics,
            wrong_sub_items=payload.wrong_sub_items,
        ))
    if tier2 is None:
        tier2 = _bank_question(topic, seed, fallback_reason or "fallback")
        if tier2 is None:
            raise ServiceError("QUESTION_BANK_EMPTY", "Chưa có câu hỏi cho chủ đề này.",
                               http_status=503, retryable=False, fallback_action="contact_admin")

    return ApiResponse(ok=True, data=VivaGenerateData(
        session_id=payload.session_id, submission_id=payload.submission_id,
        skill_ids=payload.skill_ids, tier1=tier1, tier2=tier2,
    ))


# --------------------------------------------------------------------------- viva evaluate
_DEFAULT_FEEDBACK = {
    "pass": "Câu trả lời đúng trọng tâm. Tốt lắm!",
    "partial": "Bạn đã nắm được một phần ý chính, hãy nêu rõ hơn điều kiện và lý do của bước giải.",
    "fail": "Câu trả lời chưa đúng. Hãy xem lại điều kiện áp dụng của quy tắc đã dùng.",
    "unverifiable": "Hệ thống chưa tự động chấm được câu trả lời này; kết quả sẽ được rà soát thêm.",
}
_BLANK_FEEDBACK = "Bạn chưa nhập câu trả lời. Hãy trình bày ngắn gọn cách làm hoặc lý do cho bước giải để hệ thống đánh giá."


def _tier3_followup(payload: VivaEvaluateRequest, topic: Optional[str], verdict: str,
                    answer_rubric_mismatch: bool = False) -> tuple[Optional[Tier2Question], Optional[str]]:
    trigger, reason = viva_logic.decide_tier3(
        payload.tier, verdict, payload.prior_tier1_verdict, payload.session_elapsed_sec,
        answer_rubric_mismatch=answer_rubric_mismatch,
    )
    if not trigger:
        return None, reason
    question = _bank_question(
        topic, f"{payload.session_id}:t3:{payload.question_id}", reason or "tier3",
        exclude={payload.question_id}, exclude_prompts={payload.prompt_text},
    )
    return question, reason if question is not None else "no_distinct_question"


@app.post("/v1/viva/evaluate", response_model=ApiResponse[VivaEvaluateData], dependencies=[Depends(auth)])
def viva_evaluate(payload: VivaEvaluateRequest):
    item = question_bank.get_item(payload.question_id) or {}
    topic = item.get("topic") or viva_logic.infer_topic(payload.verify_type, payload.skill_ids, payload.prompt_text,
                                                        payload.subject)
    verify_type = payload.verify_type or item.get("verify_type") or \
        (topic if topic not in (None, "limit2", "linear_algebra") else "other")
    rubric = [r.model_dump() for r in payload.rubric] or item.get("rubric", [])

    text_stripped = (payload.student_answer_text or "").strip()
    sympy_stripped = (payload.student_answer_sympy or "").strip()
    is_blank = not text_stripped and not sympy_stripped

    if is_blank:
        combo = viva_logic.combine_scores(payload.tier, "unverifiable", None)
        tier3_q, reason = _tier3_followup(payload, topic, combo["verdict"])
        return ApiResponse(ok=True, data=VivaEvaluateData(
            session_id=payload.session_id, tier=payload.tier, question_id=payload.question_id,
            skill_ids=payload.skill_ids, evidence_type=combo["evidence_type"],
            recommended_weight=combo["recommended_weight"], sympy_status="unverifiable",
            rubric_score=None, normalized_score=None, verdict="unverifiable",
            feedback_for_student=_BLANK_FEEDBACK, detected_gap_tag="blank_answer",
            should_trigger_tier3=tier3_q is not None, tier3_reason_code=reason,
            evidence_breakdown=[EvidenceItem(**e) for e in combo["evidence_breakdown"]],
            tier3_question=tier3_q, grader="none",
        ))

    injection = is_prompt_injection(text_stripped)
    evasive = (not injection) and is_evasive_answer(text_stripped)

    eval_rules = viva_logic.section_evaluate_rules(
        payload.section_type,
        payload.viva_strategy,
        payload.ocr_solution_text,
        payload.sympy_diagnostics,
        payload.wrong_sub_items,
    )

    grade = None
    grade_err: Optional[ServiceError] = None
    gem = get_gemini()
    if gem is None:
        grade_err = ai_not_configured()
    elif text_stripped:
        try:
            grade = _call_with_section_instructions(
                gem.grade_answer,
                payload.tier,
                payload.prompt_text,
                rubric,
                text_stripped,
                payload.expected_answer_sympy,
                verify_type,
                section_instructions=eval_rules,
            )
        except ServiceError as exc:
            grade_err = exc

    # ---- SymPy component
    student_expr = sympy_stripped or None
    if student_expr is None and verify_type == "condition":
        student_expr = text_stripped or None
    if student_expr is None and grade is not None and grade.student_final_answer_sympy:
        student_expr = grade.student_final_answer_sympy.strip() or None
    if student_expr is None and is_parseable(text_stripped, payload.subject):
        student_expr = text_stripped
    sympy_status = "unverifiable"
    expected_answer = payload.expected_answer_sympy
    if verify_type == "condition":
        expected_answer = item.get("expected_answer_sympy") or expected_answer
    if expected_answer and student_expr:
        sympy_status = check_answer(expected_answer, student_expr, verify_type,
                                    item.get("problem_spec"), payload.subject).status

    # ---- rubric component
    rubric_score: Optional[float] = None
    if grade is not None:
        if rubric:
            awards = {a.criterion_id: a.awarded for a in grade.awards}
            rubric_score = viva_logic.rubric_score_from_awards(rubric, awards)
        else:
            rubric_score = round(grade.overall_rubric_score, 4)
        injection = injection or grade.injection_suspected
        if injection:
            evasive = False
    if (injection or evasive) and rubric_score is not None:
        rubric_score = min(rubric_score, 0.3)

    if rubric_score is None and sympy_status == "unverifiable" and grade_err is not None:
        raise grade_err  # nothing could be graded -> standard retryable error

    combo = viva_logic.combine_scores(payload.tier, sympy_status, rubric_score,
                                      injection=injection, evasive=evasive)
    verdict = combo["verdict"]
    tier3_q, reason = _tier3_followup(payload, topic, verdict, combo["answer_rubric_mismatch"])

    feedback = scrub_pii(grade.feedback_for_student.strip()) if grade and grade.feedback_for_student.strip() \
        else _DEFAULT_FEEDBACK[verdict]
    if injection:
        feedback = "Phát hiện nội dung cố can thiệp vào việc chấm điểm. Hãy chỉ trình bày lập luận toán học thực tế của bạn."
    elif combo["answer_rubric_mismatch"]:
        feedback = "Đáp số khớp SymPy nhưng phần giải thích chưa đúng bản chất, cần kiểm tra thêm để xác nhận mức hiểu. " + feedback
    elif sympy_status == "verified_correct":
        feedback = "Đáp số của bạn đúng (đã kiểm chứng bằng SymPy). " + feedback
    elif sympy_status == "verified_incorrect":
        feedback = "Đáp số của bạn chưa khớp với đáp số đúng (đã kiểm chứng bằng SymPy). " + feedback

    gap = sanitize_gap_tag(grade.detected_gap_tag) if grade else None
    if injection:
        gap = "suspected_prompt_injection"
    elif evasive:
        gap = "evasive_or_hollow_answer"
    elif combo["answer_rubric_mismatch"] and not gap:
        gap = "correct_answer_wrong_reasoning"

    data = VivaEvaluateData(
        session_id=payload.session_id, tier=payload.tier, question_id=payload.question_id,
        skill_ids=payload.skill_ids, evidence_type=combo["evidence_type"],
        recommended_weight=combo["recommended_weight"], sympy_status=sympy_status,
        rubric_score=rubric_score, normalized_score=combo["normalized_score"], verdict=verdict,
        feedback_for_student=feedback[:1500], detected_gap_tag=gap,
        should_trigger_tier3=tier3_q is not None, tier3_reason_code=reason,
        evidence_breakdown=[EvidenceItem(**e) for e in combo["evidence_breakdown"]],
        tier3_question=tier3_q, grader=combo["grader"],
    )
    return ApiResponse(ok=True, data=data)


# --------------------------------------------------------------------------- viva orchestrate
@app.post("/v1/viva/orchestrate", response_model=ApiResponse[VivaOrchestrateResponse], dependencies=[Depends(auth)])
def viva_orchestrate(payload: VivaOrchestrateRequest):
    data = viva_orchestrator.orchestrate_viva(payload, get_gemini())
    return ApiResponse(ok=True, data=data)


# --------------------------------------------------------------------------- essay SymPy grader
@app.post("/v1/essay/grade-sympy", response_model=ApiResponse[EssayGradeSympyResponse], dependencies=[Depends(auth)])
def essay_grade_sympy(payload: EssayGradeSympyRequest):
    data = essay_grader.grade_essay_sympy(payload, get_gemini())
    return ApiResponse(ok=True, data=data)
