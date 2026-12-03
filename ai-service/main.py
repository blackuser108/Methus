import os
from fastapi import Depends, FastAPI, Header, HTTPException
from schemas import (
    ApiResponse,
    MathStep,
    OcrParseData,
    OcrParseRequest,
    RubricCriterion,
    StepCheckResult,
    SympyVerifyData,
    SympyVerifyRequest,
    Tier1Question,
    Tier2Question,
    VivaEvaluateData,
    VivaEvaluateRequest,
    VivaGenerateData,
    VivaGenerateRequest,
)

app = FastAPI(title="Methus AI Service", version="0.1.0")
API_KEY = os.getenv("AI_SERVICE_KEY", "dev-secret-key")


def verify_api_key(x_ai_service_key: str = Header(default="")):
    if x_ai_service_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid X-AI-Service-Key")


@app.get("/health")
def health():
    return {"ok": True, "service": "methus-ai", "version": "0.1.0"}


@app.post(
    "/v1/ocr/parse",
    response_model=ApiResponse[OcrParseData],
    dependencies=[Depends(verify_api_key)],
)
def ocr_parse(payload: OcrParseRequest):
    data = OcrParseData(
        submission_id=payload.submission_id,
        ocr_status="ok",
        quality_warning=None,
        steps=[
            MathStep(
                step_id="s1",
                order=1,
                latex=r"\lim_{x \to 0} \frac{\sin x - x}{x^3} \text{ dạng } \frac{0}{0}",
                sympy_candidate=None,
                text_note="Xác định dạng vô định 0/0",
                confidence=0.95,
                needs_user_check=False,
            ),
            MathStep(
                step_id="s2",
                order=2,
                latex=r"= \lim_{x \to 0} \frac{\cos x - 1}{3x^2} = -\frac{1}{6}",
                sympy_candidate="-1/6",
                text_note="Áp dụng L'Hôpital",
                confidence=0.84,
                needs_user_check=True,
            ),
        ],
        final_answer_latex=r"-\frac{1}{6}",
        final_answer_sympy="-1/6",
    )
    return ApiResponse(ok=True, data=data)


@app.post(
    "/v1/verify/sympy",
    response_model=ApiResponse[SympyVerifyData],
    dependencies=[Depends(verify_api_key)],
)
def verify_sympy(payload: SympyVerifyRequest):
    data = SympyVerifyData(
        submission_id=payload.submission_id,
        overall_status="verified_correct",
        is_final_equivalent=True,
        canonical_expected=payload.expected_answer,
        canonical_student=payload.student_final_answer,
        parse_error=None,
        step_checks=[
            StepCheckResult(
                step_id=s.step_id,
                status="verified_correct" if s.sympy_candidate else "unverifiable",
                note="Khớp biểu thức" if s.sympy_candidate else "Bước giải thích bằng lời, bỏ qua kiểm SymPy",
            )
            for s in payload.confirmed_steps
        ],
        unverifiable_step_ids=[
            s.step_id for s in payload.confirmed_steps if not s.sympy_candidate
        ],
        execution_ms=15,
    )
    return ApiResponse(ok=True, data=data)


@app.post(
    "/v1/viva/generate",
    response_model=ApiResponse[VivaGenerateData],
    dependencies=[Depends(verify_api_key)],
)
def viva_generate(payload: VivaGenerateRequest):
    data = VivaGenerateData(
        session_id=payload.session_id,
        submission_id=payload.submission_id,
        skill_ids=payload.skill_ids,
        tier1=Tier1Question(
            question_id="v1_mock_01",
            target_step_id=payload.confirmed_steps[0].step_id if payload.confirmed_steps else None,
            question_type="condition_check",
            prompt_text="Trước khi áp dụng quy tắc L'Hôpital ở bước này, bạn cần kiểm tra điều kiện gì?",
            rubric=[
                RubricCriterion(criterion_id="r1", description="Nêu đúng dạng vô định 0/0 hoặc oo/oo", max_score=0.5),
                RubricCriterion(criterion_id="r2", description="Nêu hàm khả vi lân cận điểm xét và đạo hàm mẫu khác 0", max_score=0.5),
            ],
        ),
        tier2=Tier2Question(
            question_id="v2_mock_01",
            source="ai_generated",
            mutation_type="break_condition",
            prompt_latex=r"\text{Nếu đổi đề thành } \lim_{x \to 0} \frac{\cos x - x}{x^3} \text{ thì có dùng được L'Hôpital không?}",
            expected_answer_sympy="oo",
            verify_type="limit",
            sympy_precheck_status="passed",
            fallback_reason=None,
        ),
    )
    return ApiResponse(ok=True, data=data)


@app.post(
    "/v1/viva/evaluate",
    response_model=ApiResponse[VivaEvaluateData],
    dependencies=[Depends(verify_api_key)],
)
def viva_evaluate(payload: VivaEvaluateRequest):
    weight_map = {1: 1.0, 2: 1.5, 3: 1.5}
    evidence_map = {1: "viva_tier1", 2: "variant_tier2", 3: "variant_tier3"}
    trigger_t3 = False
    reason = None

    if payload.tier == 2 and payload.session_elapsed_sec < 480:
        if payload.prior_tier1_verdict in ("pass", "fail", "partial"):
            trigger_t3 = payload.prior_tier1_verdict != "pass"
            reason = "contradiction_or_borderline" if trigger_t3 else None

    data = VivaEvaluateData(
        session_id=payload.session_id,
        tier=payload.tier,
        question_id=payload.question_id,
        skill_ids=payload.skill_ids,
        evidence_type=evidence_map[payload.tier],
        recommended_weight=weight_map[payload.tier],
        sympy_status="verified_correct" if payload.tier >= 2 else "unverifiable",
        rubric_score=0.8,
        normalized_score=0.8,
        verdict="pass",
        feedback_for_student="Giải thích đúng trọng tâm điều kiện áp dụng.",
        detected_gap_tag=None,
        should_trigger_tier3=trigger_t3,
        tier3_reason_code=reason,
    )
    return ApiResponse(ok=True, data=data)