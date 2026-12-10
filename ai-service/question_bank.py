"""Question bank for Calculus 1 and Linear Algebra (Tier 2 fallback / Tier 3 follow-up).

Every item in ``BANK`` carries a ``problem_spec`` so SymPy can re-derive its answer. The test
suite asserts that each ``expected_answer_sympy`` equals SymPy's own result, so the
bank is "pre-verified" by construction. ``TWO_VARIABLE`` items cannot be proven by SymPy:
they are graded by rubric only and are served with ``sympy_precheck_status="skipped"``.
"""

import hashlib
import uuid
from typing import Any, Optional

from q03_viva_questions import QUESTIONS as Q03_QUESTIONS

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

_MATRIX_HINT = "Nhập ma trận theo hàng, ví dụ [[1,0],[0,1]]"
_SYSTEM_HINT = "Ví dụ: x=1, y=2; có tham số: x=1-t, y=t; hoặc: vô nghiệm"
_BASIS_HINT = "Nhập các vectơ, ví dụ {(1,0,1),(0,1,0)}"

_RAW_LINEAR_ALGEBRA: list[dict[str, Any]] = [
    # ---------------- matrix operations
    {"key": "la.bank.matrix_op.001", "topic": "matrix_op", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Tìm ma trận } X \text{ thỏa mãn } \begin{pmatrix}1&1\\0&1\end{pmatrix}X=\begin{pmatrix}3&1\\1&2\end{pmatrix}.",
     "problem_spec": {"expr": "A**-1*B", "matrices": {"A": [[1, 1], [0, 1]], "B": [[3, 1], [1, 2]]}},
     "expected_answer_sympy": "[[2,-1],[1,2]]", "answer_format_hint": _MATRIX_HINT},
    {"key": "la.bank.matrix_op.002", "topic": "matrix_op", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Cho } A=\begin{pmatrix}1&2\\0&1\end{pmatrix},\ B=\begin{pmatrix}1&0\\3&1\end{pmatrix}. \text{ Tính } AB-BA.",
     "problem_spec": {"expr": "A*B-B*A", "matrices": {"A": [[1, 2], [0, 1]], "B": [[1, 0], [3, 1]]}},
     "expected_answer_sympy": "[[6,0],[0,-6]]", "answer_format_hint": _MATRIX_HINT},
    # ---------------- determinants
    {"key": "la.bank.determinant.001", "topic": "determinant", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính định thức } \begin{vmatrix}1&2&0\\0&1&3\\2&0&1\end{vmatrix}.",
     "problem_spec": {"matrix": [[1, 2, 0], [0, 1, 3], [2, 0, 1]]},
     "expected_answer_sympy": "13", "answer_format_hint": "Nhập một số"},
    {"key": "la.bank.determinant.002", "topic": "determinant", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Tính định thức của } \begin{pmatrix}m&1\\4&m\end{pmatrix} \text{ theo } m. \text{ Khi nào ma trận không khả nghịch?}",
     "problem_spec": {"matrix": [["m", 1], [4, "m"]]},
     "expected_answer_sympy": "m**2 - 4", "answer_format_hint": "Ô đáp số chỉ nhập định thức theo m"},
    # ---------------- conditions on a real parameter
    {"key": "la.bank.condition.001", "topic": "condition", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Với những giá trị thực nào của }m\text{ thì ma trận }\begin{pmatrix}m-2&1\\0&m+2\end{pmatrix}\text{ khả nghịch?}",
     "problem_spec": {"variable": "m", "condition": "m^2 - 4 != 0"},
     "expected_answer_sympy": "m != -2 and m != 2", "answer_format_hint": "Nhập điều kiện của m"},
    {"key": "la.bank.condition.002", "topic": "condition", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Với những giá trị thực nào của }m\text{ thì ma trận }\begin{pmatrix}m&3\\0&m-1\end{pmatrix}\text{ không khả nghịch?}",
     "problem_spec": {"variable": "m", "condition": "m*(m-1) = 0"},
     "expected_answer_sympy": "m = 0 or m = 1", "answer_format_hint": "Nhập điều kiện của m"},
    # ---------------- rank
    {"key": "la.bank.rank.001", "topic": "rank", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tìm hạng của } \begin{pmatrix}1&2&3\\2&4&6\\1&0&1\end{pmatrix}.",
     "problem_spec": {"matrix": [[1, 2, 3], [2, 4, 6], [1, 0, 1]]},
     "expected_answer_sympy": "2", "answer_format_hint": "Nhập một số nguyên"},
    {"key": "la.bank.rank.002", "topic": "rank", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Ma trận } \begin{pmatrix}1&1&1\\1&2&3\\1&4&9\end{pmatrix} \text{ có hạng bằng bao nhiêu? Các hàng có độc lập tuyến tính không?}",
     "problem_spec": {"matrix": [[1, 1, 1], [1, 2, 3], [1, 4, 9]]},
     "expected_answer_sympy": "3", "answer_format_hint": "Ô đáp số chỉ nhập hạng"},
    # ---------------- linear systems
    {"key": "la.bank.linear_system.001", "topic": "linear_system", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Giải hệ } \begin{cases}x+2y=3\\2x+4y=7\end{cases}",
     "problem_spec": {"matrix": [[1, 2], [2, 4]], "rhs": [3, 7], "variables": ["x", "y"]},
     "expected_answer_sympy": "vô nghiệm", "answer_format_hint": _SYSTEM_HINT},
    {"key": "la.bank.linear_system.002", "topic": "linear_system", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Giải hệ } \begin{cases}x+y+z=2\\x-y+z=0\end{cases}",
     "problem_spec": {"matrix": [[1, 1, 1], [1, -1, 1]], "rhs": [2, 0], "variables": ["x", "y", "z"]},
     "expected_answer_sympy": "x=1-t, y=1, z=t", "answer_format_hint": _SYSTEM_HINT},
    # ---------------- bases of subspaces
    {"key": "la.bank.subspace_basis.001", "topic": "subspace_basis", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tìm một cơ sở của } \operatorname{Ker} f \text{ với } f(x,y,z)=(x+y,\ y+z).",
     "problem_spec": {"kind": "kernel", "matrix": [[1, 1, 0], [0, 1, 1]]},
     "expected_answer_sympy": "{(1,-1,1)}", "answer_format_hint": _BASIS_HINT},
    {"key": "la.bank.subspace_basis.002", "topic": "subspace_basis", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Tìm một cơ sở của không gian sinh bởi } (1,2,1),\ (2,4,2),\ (0,1,1).",
     "problem_spec": {"kind": "span", "vectors": [[1, 2, 1], [2, 4, 2], [0, 1, 1]]},
     "expected_answer_sympy": "{(1,2,1),(0,1,1)}", "answer_format_hint": _BASIS_HINT},
]

_RAW_TWO_VARIABLE: list[dict[str, Any]] = [
    {"key": "calc1.review.limit2.001", "mutation_type": "break_condition",
     "prompt_latex": r"\text{Giới hạn } \lim_{(x,y)\to(0,0)}\frac{xy}{x^2+y^2} \text{ có tồn tại không? Giải thích.}",
     "rubric": [("Chọn hai đường cùng tiến về gốc cho hai giá trị khác nhau, ví dụ y=0 cho 0 và y=x cho 1/2", 0.6),
                ("Kết luận giới hạn không tồn tại vì giá trị phụ thuộc đường tiến", 0.4)]},
    {"key": "calc1.review.limit2.002", "mutation_type": "change_assumption",
     "prompt_latex": r"\text{Tính } \lim_{(x,y)\to(0,0)}\frac{x^2y}{x^2+y^2} \text{ và giải thích vì sao kết quả đúng với mọi đường tiến về gốc.}",
     "rubric": [("Đánh giá đúng trên toàn lân cận thủng, ví dụ |x^2 y/(x^2+y^2)| <= |y|, hoặc dùng tọa độ cực với chặn không phụ thuộc góc", 0.6),
                ("Kết luận giới hạn bằng 0 bằng nguyên lý kẹp, không chỉ thử vài đường", 0.4)]},
    {"key": "calc1.review.limit2.003", "mutation_type": "reverse_problem",
     "prompt_latex": r"\text{Một bạn thấy } f(x,y) \text{ tiến về } 0 \text{ dọc theo mọi đường thẳng qua gốc rồi kết luận } \lim_{(x,y)\to(0,0)}f(x,y)=0. \text{ Kết luận này có chắc đúng không? Xét } f=\frac{x^2y}{x^4+y^2}.",
     "rubric": [("Nêu rằng các đường thẳng không bao quát mọi cách tiến về gốc nên kết luận chưa đủ căn cứ", 0.5),
                ("Dùng đường y=x^2 cho giá trị 1/2, khác 0, để bác bỏ", 0.5)]},
]


def _with_id(item: dict[str, Any], verify_type: str) -> dict[str, Any]:
    return {**item, "question_id": str(uuid.uuid5(_NS, item["key"])), "verify_type": verify_type}


TOPICS = ("limit", "derivative", "integral")
LINEAR_ALGEBRA_TOPICS = ("matrix_op", "determinant", "rank", "linear_system", "subspace_basis", "condition")

BANK: list[dict[str, Any]] = [_with_id(item, item["topic"]) for item in _RAW + _RAW_LINEAR_ALGEBRA]
TWO_VARIABLE: list[dict[str, Any]] = [
    {**_with_id(item, "other"), "topic": "limit2", "problem_spec": None, "expected_answer_sympy": None,
     "answer_format_hint": "Trả lời bằng lập luận ngắn",
     "rubric": [{"criterion_id": f"r{i}", "description": d, "max_score": m}
                for i, (d, m) in enumerate(item["rubric"], start=1)]}
    for item in _RAW_TWO_VARIABLE
]
REVIEWED_Q03_TOPICS = {
    "calculus_1": frozenset(("domain", "asymptote", "curve", "continuity", "improper_integral", "multivariable")),
    "linear_algebra": frozenset(("logic", "complex", "mapping")),
}
Q03 = [
    _with_id({
        "key": f"q03.review.{topic}.{index}",
        "topic": topic,
        "mutation_type": "change_assumption" if index == 1 else "reverse_problem",
        "prompt_latex": prompt,
        "problem_spec": None,
        "expected_answer_sympy": None,
        "answer_format_hint": "Nêu kết quả và giải thích bằng lập luận ngắn",
        "rubric": [{"criterion_id": "r1", "description": solution, "max_score": 1.0}],
    }, "other")
    for topic, questions in Q03_QUESTIONS.items()
    for index, (prompt, solution) in enumerate(questions, start=1)
]
_BY_ID = {it["question_id"]: it for it in BANK + TWO_VARIABLE + Q03}


def get_item(question_id: str) -> Optional[dict[str, Any]]:
    return _BY_ID.get(question_id)


def items_for_topic(topic: Optional[str]) -> list[dict[str, Any]]:
    """Unknown topics stay inside their subject: None means any one-variable calculus item."""
    if topic == "limit2":
        return list(TWO_VARIABLE)
    if topic in Q03_QUESTIONS:
        return [it for it in Q03 if it["topic"] == topic]
    if topic == "linear_algebra":
        return [it for it in BANK if it["topic"] in LINEAR_ALGEBRA_TOPICS]
    if topic in TOPICS + LINEAR_ALGEBRA_TOPICS:
        return [it for it in BANK if it["topic"] == topic]
    return [it for it in BANK if it["topic"] in TOPICS]


def select_item(topic: Optional[str], seed: str, exclude_question_ids: Optional[set[str]] = None,
                prefer_mutation: Optional[str] = None,
                exclude_prompts: Optional[set[str]] = None) -> Optional[dict[str, Any]]:
    """Deterministic (per seed) pick from the bank, excluding already-used items/prompts."""
    exclude_question_ids = exclude_question_ids or set()
    exclude_prompts = {p.strip() for p in (exclude_prompts or set()) if p and p.strip()}
    pool = items_for_topic(topic)
    filtered = [
        it for it in pool
        if it["question_id"] not in exclude_question_ids
        and it["prompt_latex"].strip() not in exclude_prompts
    ]
    if not filtered:
        return None
    pool = filtered
    if prefer_mutation:
        preferred = [it for it in pool if it["mutation_type"] == prefer_mutation]
        pool = preferred or pool
    idx = int(hashlib.sha256(seed.encode("utf-8")).hexdigest(), 16) % len(pool)
    return pool[idx]
