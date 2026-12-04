"""Reusable fake Gemini client for tests (no network)."""

from gemini_client import (
    CriterionAward,
    GradeOut,
    OcrOut,
    OcrStepOut,
    RubricOut,
    SpecOut,
    Tier1Out,
    Tier2Out,
    VivaOut,
)


class FakeGemini:
    model = "fake-gemini"

    def __init__(self, ocr=None, viva=None, grade=None, raise_exc=None):
        self.ocr = ocr
        self.viva = viva
        self.grade = grade
        self.raise_exc = raise_exc
        self.calls = []

    def _maybe_raise(self):
        if self.raise_exc is not None:
            raise self.raise_exc

    def parse_solution_image(self, image_bytes, mime, problem_latex):
        self.calls.append(("ocr", problem_latex))
        self._maybe_raise()
        return self.ocr

    def generate_viva(self, problem_latex, steps, verify_status, topic, skill_ids):
        self.calls.append(("viva", topic))
        self._maybe_raise()
        return self.viva

    def grade_answer(self, tier, prompt_text, rubric, student_answer, expected, verify_type):
        self.calls.append(("grade", student_answer))
        self._maybe_raise()
        return self.grade


def ocr_ok(low_conf=False, bad_candidate=False):
    return OcrOut(
        image_quality="ok",
        steps=[
            OcrStepOut(latex=r"\lim_{x\to0}\frac{\sin x - x}{x^3}\ \text{dạng}\ \frac00",
                       sympy_candidate=None, text_note="Họ tên: Nguyễn Văn A - xác định dạng 0/0",
                       confidence=0.95),
            OcrStepOut(latex=r"=\lim_{x\to0}\frac{\cos x-1}{3x^2}=-\frac16",
                       sympy_candidate="sinh vien viet mo" if bad_candidate else "Limit((cos(x)-1)/(3*x**2), x, 0) = -1/6",
                       text_note="L'Hôpital", confidence=0.6 if low_conf else 0.93),
        ],
        final_answer_latex=r"-\frac16",
        final_answer_sympy="-1/6",
    )


def viva_out(expected="oo", spec=None, verify_type="limit"):
    spec = spec or {"expr": "(cos(x) - x)/x**3", "variable": "x", "point": "0", "direction": "+"}
    return VivaOut(
        tier1=Tier1Out(
            target_step_id="s2", question_type="condition_check",
            prompt_text="Trước khi dùng L'Hôpital ở bước 2, cần kiểm tra điều kiện gì?",
            rubric=[RubricOut(description="Nêu dạng 0/0", max_score=1),
                    RubricOut(description="Nêu điều kiện khả vi", max_score=1)],
        ),
        tier2=Tier2Out(
            mutation_type="break_condition",
            prompt_latex=r"\text{Tính } \lim_{x\to0^+}\frac{\cos x - x}{x^3}",
            verify_type=verify_type, problem_spec=SpecOut(**spec), expected_answer_sympy=expected,
        ),
    )


def grade_out(score=0.9, extracted=None, feedback="Tốt.", gap=None, injection=False, awards=None):
    return GradeOut(
        awards=[CriterionAward(criterion_id=k, awarded=v) for k, v in (awards or {}).items()],
        overall_rubric_score=score, student_final_answer_sympy=extracted,
        feedback_for_student=feedback, detected_gap_tag=gap, injection_suspected=injection,
    )
