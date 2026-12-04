"""Verified Calculus 1 question bank (Tier 2 fallback / Tier 3 follow-up).

Every item carries a ``problem_spec`` so SymPy can re-derive its answer. The test
suite asserts that each ``expected_answer_sympy`` equals SymPy's own result, so the
bank is "pre-verified" by construction.
"""

import hashlib
import uuid
from typing import Any, Optional

_NS = uuid.UUID("6b1f3f0e-5c0c-4a4e-9f43-7d8f1f5d0a02")

_RAW: list[dict[str, Any]] = [
    # ---------------- limits
    {"key": "calc1.bank.limit.001", "topic": "limit", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Xét } \lim_{x \to 0^+} \frac{\cos x - x}{x^3}. \text{ Có áp dụng được quy tắc L'Hôpital không? Tính giới hạn.}",
     "problem_spec": {"expr": "(cos(x) - x)/x**3", "variable": "x", "point": "0", "direction": "+"},
     "expected_answer_sympy": "oo", "answer_format_hint": "Nhập giá trị giới hạn, ví dụ: oo, -oo, 1/2"},
    {"key": "calc1.bank.limit.002", "topic": "limit", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \lim_{x \to 0} \frac{\sin 3x}{x}.",
     "problem_spec": {"expr": "sin(3*x)/x", "variable": "x", "point": "0", "direction": "+-"},
     "expected_answer_sympy": "3", "answer_format_hint": "Nhập một số"},
    {"key": "calc1.bank.limit.003", "topic": "limit", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \lim_{x \to 0} \frac{e^x - 1 - x}{x^2}.",
     "problem_spec": {"expr": "(exp(x) - 1 - x)/x**2", "variable": "x", "point": "0", "direction": "+-"},
     "expected_answer_sympy": "1/2", "answer_format_hint": "Nhập một số, ví dụ 1/2"},
    {"key": "calc1.bank.limit.004", "topic": "limit", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \lim_{x \to 0} \frac{1 - \cos x}{x^2}.",
     "problem_spec": {"expr": "(1 - cos(x))/x**2", "variable": "x", "point": "0", "direction": "+-"},
     "expected_answer_sympy": "1/2", "answer_format_hint": "Nhập một số"},
    {"key": "calc1.bank.limit.005", "topic": "limit", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Tính } \lim_{x \to +\infty} \left(1 + \frac{2}{x}\right)^x.",
     "problem_spec": {"expr": "(1 + 2/x)**x", "variable": "x", "point": "oo"},
     "expected_answer_sympy": "exp(2)", "answer_format_hint": "Nhập biểu thức, ví dụ exp(2)"},
    # ---------------- derivatives
    {"key": "calc1.bank.derivative.001", "topic": "derivative", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính đạo hàm } \frac{d}{dx}\left(x^2 \sin x\right).",
     "problem_spec": {"expr": "x**2*sin(x)", "variable": "x", "order": 1},
     "expected_answer_sympy": "2*x*sin(x) + x**2*cos(x)", "answer_format_hint": "Nhập biểu thức theo x"},
    {"key": "calc1.bank.derivative.002", "topic": "derivative", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính đạo hàm } \frac{d}{dx}\ln(x^2 + 1).",
     "problem_spec": {"expr": "log(x**2 + 1)", "variable": "x", "order": 1},
     "expected_answer_sympy": "2*x/(x**2 + 1)", "answer_format_hint": "Nhập biểu thức theo x"},
    {"key": "calc1.bank.derivative.003", "topic": "derivative", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Cho } f(x) = e^{2x}\cos x. \text{ Tính } f'(0).",
     "problem_spec": {"expr": "exp(2*x)*cos(x)", "variable": "x", "order": 1, "at": "0"},
     "expected_answer_sympy": "2", "answer_format_hint": "Nhập một số"},
    {"key": "calc1.bank.derivative.004", "topic": "derivative", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Cho } f(x) = x^3 - 3x. \text{ Tính } f''(x).",
     "problem_spec": {"expr": "x**3 - 3*x", "variable": "x", "order": 2},
     "expected_answer_sympy": "6*x", "answer_format_hint": "Nhập biểu thức theo x"},
    # ---------------- integrals
    {"key": "calc1.bank.integral.001", "topic": "integral", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \int x e^x \, dx.",
     "problem_spec": {"expr": "x*exp(x)", "variable": "x"},
     "expected_answer_sympy": "(x - 1)*exp(x)", "answer_format_hint": "Nhập nguyên hàm theo x (có thể kèm + C)"},
    {"key": "calc1.bank.integral.002", "topic": "integral", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \int_0^1 x^2 \, dx.",
     "problem_spec": {"expr": "x**2", "variable": "x", "lower": "0", "upper": "1"},
     "expected_answer_sympy": "1/3", "answer_format_hint": "Nhập một số"},
    {"key": "calc1.bank.integral.003", "topic": "integral", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Tính } \int_0^{\pi} \sin x \, dx.",
     "problem_spec": {"expr": "sin(x)", "variable": "x", "lower": "0", "upper": "pi"},
     "expected_answer_sympy": "2", "answer_format_hint": "Nhập một số"},
    {"key": "calc1.bank.integral.004", "topic": "integral", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \int \frac{1}{x^2 + 1} \, dx.",
     "problem_spec": {"expr": "1/(x**2 + 1)", "variable": "x"},
     "expected_answer_sympy": "atan(x)", "answer_format_hint": "Nhập nguyên hàm theo x (có thể kèm + C)"},
    {"key": "calc1.bank.integral.005", "topic": "integral", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Tính } \int_1^{e} \frac{\ln x}{x} \, dx.",
     "problem_spec": {"expr": "log(x)/x", "variable": "x", "lower": "1", "upper": "E"},
     "expected_answer_sympy": "1/2", "answer_format_hint": "Nhập một số"},
]

BANK: list[dict[str, Any]] = [
    {**item, "question_id": str(uuid.uuid5(_NS, item["key"])), "verify_type": item["topic"]}
    for item in _RAW
]
TOPICS = ("limit", "derivative", "integral")


def items_for_topic(topic: str) -> list[dict[str, Any]]:
    return [it for it in BANK if it["topic"] == topic]


def select_item(topic: Optional[str], seed: str, exclude_question_ids: Optional[set[str]] = None,
                prefer_mutation: Optional[str] = None) -> dict[str, Any]:
    """Deterministic (per seed) pick from the bank, excluding already-used items."""
    exclude_question_ids = exclude_question_ids or set()
    pool = items_for_topic(topic) if topic in TOPICS else list(BANK)
    pool = [it for it in pool if it["question_id"] not in exclude_question_ids] or pool
    if prefer_mutation:
        preferred = [it for it in pool if it["mutation_type"] == prefer_mutation]
        pool = preferred or pool
    idx = int(hashlib.sha256(seed.encode("utf-8")).hexdigest(), 16) % len(pool)
    return pool[idx]
