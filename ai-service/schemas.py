from typing import Any, Generic, Literal, Optional, TypeVar
from pydantic import BaseModel, Field

T = TypeVar("T")

SubjectCode = Literal["calculus_1", "linear_algebra"]
VerifyType = Literal[
    "limit",
    "derivative",
    "integral",
    "matrix_op",
    "determinant",
    "rank",
    "linear_system",
    "other",
]
VerifyStatus = Literal["verified_correct", "verified_incorrect", "unverifiable"]
OcrStatus = Literal["ok", "retake_required", "failed"]
Verdict = Literal["pass", "partial", "fail", "unverifiable"]
EvidenceType = Literal[
    "mcq",
    "sympy_answer",
    "viva_tier1",
    "rubric_explanation",
    "variant_tier2",
    "variant_tier3",
]
ErrorCode = Literal[
    "UNAUTHORIZED",
    "OCR_IMAGE_BLURRY",
    "OCR_NO_MATH_FOUND",
    "IMAGE_FETCH_FAILED",
    "AI_UPSTREAM_TIMEOUT",
    "AI_RATE_LIMITED",
    "INTERNAL_ERROR",
]


class ApiError(BaseModel):
    code: ErrorCode
    message: str
    retryable: bool = True
    fallback_action: Literal[
        "retry",
        "ask_retake_or_manual_edit",
        "use_verified_bank",
        "mark_unverifiable",
    ]


class ApiResponse(BaseModel, Generic[T]):
    ok: bool
    data: Optional[T] = None
    error: Optional[ApiError] = None


class MathStep(BaseModel):
    step_id: str
    order: int
    latex: str
    sympy_candidate: Optional[str] = None
    text_note: Optional[str] = None
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    needs_user_check: bool = False
    was_edited_by_user: bool = False


class OcrParseRequest(BaseModel):
    submission_id: str
    question_id: str
    subject: SubjectCode
    problem_latex: str
    image_url: str


class OcrParseData(BaseModel):
    submission_id: str
    ocr_status: OcrStatus
    quality_warning: Optional[str] = None
    steps: list[MathStep] = Field(default_factory=list)
    final_answer_latex: Optional[str] = None
    final_answer_sympy: Optional[str] = None


class SympyVerifyRequest(BaseModel):
    submission_id: str
    subject: SubjectCode
    verify_type: VerifyType
    problem_spec: dict[str, Any] = Field(default_factory=dict)
    expected_answer: str
    student_final_answer: Optional[str] = None
    confirmed_steps: list[MathStep] = Field(default_factory=list)


class StepCheckResult(BaseModel):
    step_id: str
    status: VerifyStatus
    note: str


class SympyVerifyData(BaseModel):
    submission_id: str
    overall_status: VerifyStatus
    is_final_equivalent: Optional[bool] = None
    canonical_expected: Optional[str] = None
    canonical_student: Optional[str] = None
    parse_error: Optional[str] = None
    step_checks: list[StepCheckResult] = Field(default_factory=list)
    unverifiable_step_ids: list[str] = Field(default_factory=list)
    execution_ms: int = 0


class RubricCriterion(BaseModel):
    criterion_id: str
    description: str
    max_score: float


class Tier1Question(BaseModel):
    question_id: str
    target_step_id: Optional[str] = None
    question_type: Literal["condition_check", "step_justification", "error_spot"]
    prompt_text: str
    rubric: list[RubricCriterion]


class Tier2Question(BaseModel):
    question_id: str
    source: Literal["ai_generated", "verified_bank_fallback"]
    mutation_type: Literal["break_condition", "change_assumption", "reverse_problem"]
    prompt_latex: str
    expected_answer_sympy: Optional[str] = None
    verify_type: VerifyType
    sympy_precheck_status: Literal["passed", "failed", "skipped"]
    fallback_reason: Optional[str] = None


class VivaGenerateRequest(BaseModel):
    session_id: str
    submission_id: str
    question_id: str
    subject: SubjectCode
    skill_ids: list[str]
    problem_latex: str
    confirmed_steps: list[MathStep]
    verify_status: VerifyStatus


class VivaGenerateData(BaseModel):
    session_id: str
    submission_id: str
    skill_ids: list[str]
    tier1: Tier1Question
    tier2: Tier2Question


class VivaEvaluateRequest(BaseModel):
    session_id: str
    tier: Literal[1, 2, 3]
    question_id: str
    subject: SubjectCode
    skill_ids: list[str]
    prompt_text: str
    student_answer_text: str
    student_answer_sympy: Optional[str] = None
    expected_answer_sympy: Optional[str] = None
    verify_type: Optional[VerifyType] = None
    rubric: list[RubricCriterion] = Field(default_factory=list)
    prior_tier1_verdict: Optional[Verdict] = None
    session_elapsed_sec: int = 0


class VivaEvaluateData(BaseModel):
    session_id: str
    tier: Literal[1, 2, 3]
    question_id: str
    skill_ids: list[str]
    evidence_type: EvidenceType
    recommended_weight: float
    sympy_status: VerifyStatus
    rubric_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    normalized_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    verdict: Verdict
    feedback_for_student: str
    detected_gap_tag: Optional[str] = None
    should_trigger_tier3: bool = False
    tier3_reason_code: Optional[str] = None