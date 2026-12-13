"""Pydantic v2 schemas for the Methus AI Service (contract A01, extended in A02).

All A01 fields are preserved. A02 only ADDS optional fields so Next.js code written
against A01 keeps working.
"""

from typing import Any, Generic, Literal, Optional, TypeVar

from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")

SubjectCode = Literal["calculus_1", "linear_algebra"]
SectionType = Literal["mcq", "true_false", "written"]
BankScope = Literal["shared", "assigned"]
VivaStrategy = Literal[
    "diagnose_mistake",
    "probe_key_step",
    "similar_variant",
    "counterexample_or_boundary",
    "probe_ocr_step_gap",
]
VerifyType = Literal[
    "limit",
    "derivative",
    "integral",
    "matrix_op",
    "determinant",
    "rank",
    "linear_system",
    "subspace_basis",
    "condition",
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
    "INVALID_REQUEST",
    "NOT_FOUND",
    "OCR_IMAGE_BLURRY",
    "OCR_NO_MATH_FOUND",
    "IMAGE_FETCH_FAILED",
    "AI_UPSTREAM_TIMEOUT",
    "AI_RATE_LIMITED",
    "AI_UPSTREAM_ERROR",
    "AI_NOT_CONFIGURED",
    "INTERNAL_ERROR",
]
FallbackAction = Literal[
    "retry",
    "ask_retake_or_manual_edit",
    "use_verified_bank",
    "mark_unverifiable",
    "fix_request",
    "contact_admin",
]

# Recommended evidence weights (Long's mastery model consumes these).
RECOMMENDED_WEIGHTS: dict[str, float] = {
    "viva_tier1": 1.0,
    "variant_tier2": 1.5,
    "variant_tier3": 1.5,
    "rubric_explanation": 0.3,
}
TIER3_SESSION_LIMIT_SEC = 480


class _Req(BaseModel):
    # Unknown fields (e.g. accidental PII like student_name/email) are dropped,
    # never stored and never forwarded to Gemini.
    model_config = ConfigDict(extra="ignore", str_max_length=20000)


class ApiError(BaseModel):
    code: ErrorCode
    message: str
    retryable: bool = True
    fallback_action: FallbackAction


class ApiResponse(BaseModel, Generic[T]):
    ok: bool
    data: Optional[T] = None
    error: Optional[ApiError] = None


class MathStep(_Req):
    step_id: str = Field(max_length=64)
    order: int
    latex: str = Field(max_length=4000)
    sympy_candidate: Optional[str] = Field(default=None, max_length=1000)
    text_note: Optional[str] = Field(default=None, max_length=1000)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    needs_user_check: bool = False
    was_edited_by_user: bool = False


# ---------------------------------------------------------------- OCR
class OcrParseRequest(_Req):
    submission_id: str = Field(max_length=64)
    question_id: str = Field(max_length=64)
    subject: SubjectCode
    problem_latex: str = Field(max_length=4000)
    image_url: str = Field(max_length=4096)


class OcrParseData(BaseModel):
    submission_id: str
    ocr_status: OcrStatus
    quality_warning: Optional[str] = None
    steps: list[MathStep] = Field(default_factory=list)
    final_answer_latex: Optional[str] = None
    final_answer_sympy: Optional[str] = None
    # A02 additions
    overall_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    model: Optional[str] = None
    # A04 additions (backward compatible)
    needs_manual_confirm: bool = False
    final_answer_needs_check: bool = False


# ---------------------------------------------------------------- SymPy verify
class SympyVerifyRequest(_Req):
    submission_id: str = Field(max_length=64)
    subject: SubjectCode
    verify_type: VerifyType
    # limit:      {"expr", "variable", "point", "direction": "+-"|"+"|"-"}
    # derivative: {"expr", "variable", "order"?: 1, "at"?: point}
    # integral:   {"expr", "variable", "lower"?, "upper"?}  (no bounds => indefinite, +C allowed)
    # linear algebra: see CONTRACT.md section 4
    problem_spec: dict[str, Any] = Field(default_factory=dict)
    expected_answer: str = Field(default="", max_length=1000)
    student_final_answer: Optional[str] = Field(default=None, max_length=2000)
    confirmed_steps: list[MathStep] = Field(default_factory=list, max_length=60)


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
    # A02 additions
    reference_source: Optional[Literal["expected_answer", "problem_spec"]] = None
    reference_note: Optional[str] = None


# ---------------------------------------------------------------- Viva generate
class RubricCriterion(BaseModel):
    criterion_id: str = Field(max_length=32)
    description: str = Field(max_length=500)
    max_score: float = Field(ge=0.0, le=1.0)


class Tier1Question(BaseModel):
    question_id: str
    target_step_id: Optional[str] = None
    question_type: Literal["condition_check", "step_justification", "error_spot"]
    prompt_text: str
    rubric: list[RubricCriterion]
    # A02 addition
    source: Literal["ai_generated", "template_fallback"] = "ai_generated"


class Tier2Question(BaseModel):
    question_id: str
    source: Literal["ai_generated", "verified_bank_fallback"]
    mutation_type: Literal["break_condition", "change_assumption", "reverse_problem"]
    prompt_latex: str
    expected_answer_sympy: Optional[str] = None
    verify_type: VerifyType
    sympy_precheck_status: Literal["passed", "failed", "skipped"]
    fallback_reason: Optional[str] = None
    # A02 additions
    problem_spec: Optional[dict[str, Any]] = None
    bank_item_id: Optional[str] = None
    answer_format_hint: Optional[str] = None


class VivaGenerateRequest(_Req):
    session_id: str = Field(max_length=64)
    submission_id: str = Field(max_length=64)
    question_id: str = Field(max_length=64)
    subject: SubjectCode
    skill_ids: list[str] = Field(max_length=20)
    problem_latex: str = Field(max_length=4000)
    confirmed_steps: list[MathStep] = Field(max_length=60)
    verify_status: VerifyStatus
    # A02 optional hints (inferred from skill_ids / problem_latex when absent)
    verify_type: Optional[VerifyType] = None
    problem_spec: Optional[dict[str, Any]] = None
    # Section-specific viva extensions (optional, backward compatible)
    section_type: Optional[SectionType] = None
    viva_strategy: Optional[str] = Field(default=None, max_length=64)
    ocr_solution_text: Optional[str] = Field(default=None, max_length=8000)
    sympy_diagnostics: Optional[dict[str, Any]] = None
    wrong_sub_items: list[str] = Field(default_factory=list, max_length=10)


class VivaGenerateData(BaseModel):
    session_id: str
    submission_id: str
    skill_ids: list[str]
    tier1: Tier1Question
    tier2: Tier2Question


# ---------------------------------------------------------------- Viva evaluate
class VivaEvaluateRequest(_Req):
    session_id: str = Field(max_length=64)
    tier: Literal[1, 2, 3]
    question_id: str = Field(max_length=64)
    subject: SubjectCode
    skill_ids: list[str] = Field(max_length=20)
    prompt_text: str = Field(max_length=4000)
    student_answer_text: str = Field(max_length=4000)
    student_answer_sympy: Optional[str] = Field(default=None, max_length=1000)
    expected_answer_sympy: Optional[str] = Field(default=None, max_length=1000)
    verify_type: Optional[VerifyType] = None
    rubric: list[RubricCriterion] = Field(default_factory=list)
    prior_tier1_verdict: Optional[Verdict] = None
    session_elapsed_sec: int = Field(default=0, ge=0)
    # Section-specific viva extensions (optional, backward compatible)
    section_type: Optional[SectionType] = None
    viva_strategy: Optional[str] = Field(default=None, max_length=64)
    ocr_solution_text: Optional[str] = Field(default=None, max_length=8000)
    sympy_diagnostics: Optional[dict[str, Any]] = None
    wrong_sub_items: list[str] = Field(default_factory=list, max_length=10)


class EvidenceItem(BaseModel):
    evidence_type: EvidenceType
    weight: float
    score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    status: Literal["scored", "unverifiable", "not_applicable"]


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
    # A02 additions
    evidence_breakdown: list[EvidenceItem] = Field(default_factory=list)
    tier3_question: Optional[Tier2Question] = None
    grader: Literal["sympy+gemini", "sympy_only", "gemini_only", "none"] = "none"


# ---------------------------------------------------------------- Viva orchestrate
class VivaOrchestrateItem(_Req):
    item_id: str = Field(max_length=64)
    code: Optional[str] = Field(default=None, max_length=64)
    topic: Optional[str] = Field(default=None, max_length=128)
    is_focus: bool = False
    student_correct: Optional[bool] = None
    student_skipped: bool = False
    sympy_status: Optional[str] = Field(default=None, max_length=32)
    step_gaps: list[str] = Field(default_factory=list, max_length=20)
    historical_wrong_rate: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    skill_count: int = Field(default=1, ge=0, le=50)
    wrong_sub_items: list[str] = Field(default_factory=list, max_length=10)


class VivaOrchestrateRequest(_Req):
    section_type: SectionType
    bank_scope: BankScope
    serious_sample_count: int = Field(default=0, ge=0)
    max_extra_questions: int = Field(default=3, ge=0, le=3)
    items: list[VivaOrchestrateItem] = Field(default_factory=list, max_length=100)


class OrchestratedVivaItem(BaseModel):
    item_id: str
    mandatory: bool
    reason: str
    strategy: VivaStrategy
    rationale_vi: str


class VivaOrchestrateResponse(BaseModel):
    section_type: SectionType
    stats_eligible: bool
    stats_used: bool
    mandatory_count: int
    extra_count: int
    selected_items: list[OrchestratedVivaItem] = Field(default_factory=list)
    orchestrator_mode: Literal["gemini_hybrid", "deterministic_fallback"]


# ---------------------------------------------------------------- Essay SymPy grader
class EssayGradeSympyRequest(_Req):
    subject: SubjectCode
    question_text: str = Field(max_length=4000)
    expected_answer_sympy: str = Field(default="", max_length=1000)
    rubric_steps: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    student_solution_text: str = Field(max_length=12000)
    max_points: float = Field(gt=0.0, le=100.0)
    verify_type: Optional[VerifyType] = None
    problem_spec: Optional[dict[str, Any]] = None


class EssayGradeSympyResponse(BaseModel):
    suggested_score: float = Field(ge=0.0)
    max_points: float = Field(gt=0.0)
    understanding_pct: int = Field(ge=0, le=100)
    sympy_verdict: VerifyStatus
    step_checks: list[StepCheckResult] = Field(default_factory=list)
    step_gaps: list[str] = Field(default_factory=list)
    feedback_vi: str
    recommended_viva_prompt: str
    extracted_final_sympy: Optional[str] = None
    grader_mode: Literal["sympy+gemini", "sympy_deterministic"] = "sympy_deterministic"
