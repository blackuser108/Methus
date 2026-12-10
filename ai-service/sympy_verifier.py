"""Safe SymPy verification for Calculus 1 (limit / derivative / integral).

Linear algebra requests are routed to ``linear_algebra`` and share the parser below.

Design rules
------------
* NEVER call ``eval``/``sympify`` on raw user text. Input is first normalised and
  checked against a strict character + identifier whitelist, then parsed with
  ``parse_expr`` using an empty ``__builtins__`` and a whitelist namespace.
* Heavy calculus helpers (diff/integrate/limit) are mapped to their *unevaluated*
  classes; evaluation (``doit``) happens later under a time limit.
* Anything we cannot parse or decide returns ``unverifiable`` -- never an
  exception to the API layer, never "0 points".
"""

from __future__ import annotations

import re
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import dataclass, field
from typing import Any, Optional

import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    function_exponentiation,
    implicit_application,
    implicit_multiplication,
    parse_expr,
    standard_transformations,
)

from config import get_settings


class UnsafeExpressionError(ValueError):
    """Input contains forbidden tokens (dunder, eval, attribute access, ...)."""


class ExpressionParseError(ValueError):
    """Input is not a parseable math expression (e.g. a sentence)."""


class UndecidableError(ValueError):
    """SymPy could not decide equivalence."""


LINEAR_ALGEBRA_TYPES = ("matrix_op", "determinant", "rank", "linear_system", "subspace_basis", "condition")

MAX_EXPR_LEN = 500
MAX_TREE_NODES = 600
MAX_NUMERIC_EXPONENT = 200

_ALLOWED_CHARS = re.compile(r"^[0-9A-Za-z_+\-*/^().,=\s]*$")
_IDENT = re.compile(r"[A-Za-z_][A-Za-z_0-9]*")
_LONG_NUMBER = re.compile(r"\d{31,}")
_FORBIDDEN_SUBSTR = ("__", "lambda", "import", "eval", "exec", "open", "getattr", "globals", "locals")
_ATTRIBUTE_ACCESS = re.compile(r"\.\s*[A-Za-z_]")

_UNICODE_MAP = {
    "−": "-", "–": "-", "×": "*", "·": "*", "⋅": "*", "÷": "/", "π": "pi",
    "∞": "oo", "²": "**2", "³": "**3", "，": ",", "\u00a0": " ",
}

_SYMBOL_NAMES = ["x", "y", "z", "t", "u", "v", "w", "s", "r", "a", "b", "c", "d", "h", "k", "m", "n", "p", "q",
                 "x1", "x2", "x3", "x4", "x5", "x6", "t1", "t2", "t3"]
SYMBOLS: dict[str, sp.Symbol] = {name: sp.Symbol(name, real=True) for name in _SYMBOL_NAMES}
_CONST_NAMES = ["C", "C1", "C2", "K"]
SYMBOLS.update({name: sp.Symbol(name, real=True) for name in _CONST_NAMES})
INTEGRATION_CONSTANTS = {SYMBOLS[n] for n in _CONST_NAMES} | {SYMBOLS["c"]}

_FUNCS: dict[str, Any] = {
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "cot": sp.cot, "sec": sp.sec, "csc": sp.csc,
    "asin": sp.asin, "acos": sp.acos, "atan": sp.atan, "acot": sp.acot,
    "arcsin": sp.asin, "arccos": sp.acos, "arctan": sp.atan, "arccot": sp.acot,
    "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh,
    "exp": sp.exp, "log": sp.log, "ln": sp.log, "sqrt": sp.sqrt, "Abs": sp.Abs, "abs": sp.Abs,
    # unevaluated calculus objects (evaluated later under timeout)
    "Limit": sp.Limit, "limit": sp.Limit, "Derivative": sp.Derivative, "diff": sp.Derivative,
    "Integral": sp.Integral, "integrate": sp.Integral, "Rational": sp.Rational,
    "pi": sp.pi, "E": sp.E, "e": sp.E, "oo": sp.oo, "inf": sp.oo, "infinity": sp.oo, "Infinity": sp.oo,
}
_LOCALS: dict[str, Any] = {**SYMBOLS, **_FUNCS}
_ALLOWED_IDENTS = frozenset(_LOCALS)
_GLOBALS: dict[str, Any] = {
    "__builtins__": {},
    "Integer": sp.Integer, "Float": sp.Float, "Rational": sp.Rational, "Symbol": sp.Symbol,
    "Add": sp.Add, "Mul": sp.Mul, "Pow": sp.Pow,
}
_TRANSFORMS = standard_transformations + (
    implicit_multiplication, implicit_application, function_exponentiation, convert_xor,
)

_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="sympy")


# --------------------------------------------------------------------------- parsing
_SIMPLE_LATEX_FUNCS = ("arcsin", "arccos", "arctan", "sin", "cos", "tan", "cot", "sinh", "cosh", "tanh", "exp", "ln", "log")
_VN_DECIMAL = re.compile(r"^\s*[+-]?\d+,\d+\s*$")


def _latex_scalar_to_expr(s: str) -> str:
    s = s.replace("$", " ")
    s = re.sub(r"\\(?:left|right|displaystyle|quad|qquad|,|;|!|:)(?![A-Za-z])", " ", s)
    s = re.sub(r"\\[dt]frac", r"\\frac", s)
    s = re.sub(r"\\frac\s*(\d)\s*(\d)", r"((\1)/(\2))", s)
    for _ in range(6):
        new = re.sub(r"\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", r"((\1)/(\2))", s)
        new = re.sub(r"\\sqrt\s*\{([^{}]*)\}", r"sqrt(\1)", new)
        new = re.sub(r"\^\s*\{([^{}]*)\}", r"**(\1)", new)
        if new == s:
            break
        s = new
    s = re.sub(r"\\(?:cdot|times)(?![A-Za-z])", "*", s)
    s = re.sub(r"\\infty(?![A-Za-z])", "oo", s)
    s = re.sub(r"\\pi(?![A-Za-z])", "pi", s)
    for fn in _SIMPLE_LATEX_FUNCS:
        s = re.sub(rf"\\{fn}(?![A-Za-z])", fn, s)
    return s


def _normalise(text: str) -> str:
    s = text.strip()
    if "\\" in s or "$" in s:
        s = _latex_scalar_to_expr(s)
    for k, v in _UNICODE_MAP.items():
        s = s.replace(k, v)
    if _VN_DECIMAL.match(s):
        s = s.replace(",", ".")
    s = s.replace("==", "=")
    return s


def _guard(text: str) -> str:
    if text is None:
        raise ExpressionParseError("Biểu thức rỗng")
    s = _normalise(str(text))
    if not s:
        raise ExpressionParseError("Biểu thức rỗng")
    if len(s) > MAX_EXPR_LEN:
        raise ExpressionParseError("Biểu thức quá dài")
    low = s.lower()
    if any(tok in low for tok in _FORBIDDEN_SUBSTR) or _ATTRIBUTE_ACCESS.search(s):
        raise UnsafeExpressionError("Biểu thức chứa token bị cấm")
    if not _ALLOWED_CHARS.match(s):
        raise ExpressionParseError("Không phải biểu thức toán (có thể là lập luận bằng lời)")
    if _LONG_NUMBER.search(s):
        raise ExpressionParseError("Số quá lớn")
    for ident in _IDENT.findall(s):
        if ident not in _ALLOWED_IDENTS:
            raise ExpressionParseError(f"Ký hiệu không được hỗ trợ: '{ident}'")
    return s


def _check_tree(expr: sp.Basic) -> None:
    nodes = 0
    for node in sp.preorder_traversal(expr):
        nodes += 1
        if nodes > MAX_TREE_NODES:
            raise ExpressionParseError("Biểu thức quá phức tạp")
        if isinstance(node, sp.Pow):
            base, ex = node.args
            if ex.is_Number and abs(ex) > MAX_NUMERIC_EXPONENT:
                raise ExpressionParseError("Số mũ quá lớn")
            if isinstance(ex, sp.Pow) and ex.args[0].is_Number and ex.args[1].is_Number:
                raise ExpressionParseError("Lũy thừa lồng nhau không được hỗ trợ")


def _parse_one(s: str) -> sp.Expr:
    try:
        raw = parse_expr(s, local_dict=dict(_LOCALS), global_dict=dict(_GLOBALS),
                         transformations=_TRANSFORMS, evaluate=False)
    except Exception as exc:  # SyntaxError, TypeError, TokenError ...
        raise ExpressionParseError(f"Lỗi cú pháp biểu thức: {type(exc).__name__}") from None
    if not isinstance(raw, sp.Expr):
        raise ExpressionParseError("Kết quả parse không phải biểu thức đại số")
    _check_tree(raw)
    try:  # safe re-parse with evaluation now that tree is bounded
        expr = parse_expr(s, local_dict=dict(_LOCALS), global_dict=dict(_GLOBALS),
                          transformations=_TRANSFORMS, evaluate=True)
    except Exception as exc:
        raise ExpressionParseError(f"Lỗi cú pháp biểu thức: {type(exc).__name__}") from None
    if not isinstance(expr, sp.Expr):
        raise ExpressionParseError("Kết quả parse không phải biểu thức đại số")
    return expr


def safe_parse(text: str) -> sp.Expr:
    """Parse a single expression (no '=')."""
    s = _guard(text)
    if "=" in s:
        raise ExpressionParseError("Biểu thức chứa dấu '='")
    return _parse_one(s)


def safe_parse_chain(text: str) -> list[sp.Expr]:
    """Parse 'A = B = C' into [A, B, C]. Empty sides are dropped (e.g. leading '=')."""
    s = _guard(text)
    parts = [p.strip() for p in s.split("=") if p.strip()]
    if not parts:
        raise ExpressionParseError("Biểu thức rỗng")
    return [_parse_one(p) for p in parts]


def is_parseable(text: Optional[str], subject: Optional[str] = None) -> bool:
    if not text:
        return False
    if subject == "linear_algebra":
        from linear_algebra import is_parseable as structured
        try:
            if _run_with_timeout(structured, text):
                return True
        except Exception:
            return False
    try:
        safe_parse_chain(text)
        return True
    except (ExpressionParseError, UnsafeExpressionError):
        return False


# --------------------------------------------------------------------------- math core
def _evaluate(expr: sp.Expr) -> sp.Expr:
    out = expr.doit()
    if out.has(sp.Limit, sp.Integral, sp.Derivative):
        raise UndecidableError("SymPy không tính được dạng đóng của biểu thức")
    return out


def _strip_constants(expr: sp.Expr) -> sp.Expr:
    return expr.subs({c: 0 for c in INTEGRATION_CONSTANTS if c in expr.free_symbols})


_SAMPLE_POINTS = [0.37, 0.81, 1.23, 1.77, 2.41, 3.1]


def _sample_values(expr: sp.Expr) -> list[complex]:
    syms = sorted(expr.free_symbols, key=lambda s_: s_.name)
    values: list[complex] = []
    for base in _SAMPLE_POINTS:
        subs = {sym: sp.Float(base + 0.13 * j) for j, sym in enumerate(syms)}
        try:
            val = complex(sp.N(expr.subs(subs), 15))
        except (TypeError, ValueError, ZeroDivisionError):
            continue
        if val != val or abs(val) == float("inf"):  # nan / inf
            continue
        values.append(val)
    return values


def _numeric_zero(expr: sp.Expr) -> Optional[bool]:
    values = _sample_values(expr)
    if len(values) < 3:
        return None
    return all(abs(v_) <= 1e-7 for v_ in values)


def _numeric_constant(expr: sp.Expr) -> Optional[bool]:
    values = _sample_values(expr)
    if len(values) < 3:
        return None
    return all(abs(v_ - values[0]) <= 1e-7 * max(1.0, abs(values[0])) for v_ in values)


def equivalent(reference: sp.Expr, candidate: sp.Expr, var: Optional[sp.Symbol] = None,
               allow_constant: bool = False) -> bool:
    """Mathematical equivalence. Raises UndecidableError when SymPy can't decide."""
    a = _evaluate(reference)
    b = _evaluate(candidate)
    if allow_constant:
        a, b = _strip_constants(a), _strip_constants(b)

    inf_atoms = (sp.oo, -sp.oo, sp.zoo, sp.nan)
    if a.has(*inf_atoms) or b.has(*inf_atoms):
        return sp.simplify(a) == sp.simplify(b)

    diff = sp.simplify(a - b)
    if diff == 0:
        return True

    if allow_constant and var is not None and var in a.free_symbols:
        # indefinite integral: accept answers differing by a constant (+C)
        if var not in diff.free_symbols:
            return True
        if sp.simplify(sp.diff(diff, var)) == 0:
            return True
        const = _numeric_constant(diff)
        if const is None:
            raise UndecidableError("Không kiểm được hằng số tích phân")
        return const

    free = diff.free_symbols
    if not free:
        if a.free_symbols or not (a.has(sp.Float) or b.has(sp.Float)):
            return False
        try:
            val = complex(sp.N(diff, 20))
            scale = max(1.0, abs(complex(sp.N(a, 20))))
        except (TypeError, ValueError):
            raise UndecidableError("Không đánh giá số được") from None
        return abs(val) <= 1e-6 * scale

    num = _numeric_zero(diff)
    if num is None:
        raise UndecidableError("Không kiểm được bằng lấy mẫu số")
    return num


def _spec_symbol(spec: dict[str, Any]) -> sp.Symbol:
    name = str(spec.get("variable") or "x").strip()
    if name not in SYMBOLS:
        raise ExpressionParseError(f"Biến không hỗ trợ: {name}")
    return SYMBOLS[name]


def compute_reference(verify_type: str, spec: Optional[dict[str, Any]]) -> Optional[sp.Expr]:
    """Compute the true answer from problem_spec. Returns None when spec is absent."""
    if not spec or not spec.get("expr"):
        return None
    var = _spec_symbol(spec)
    f = safe_parse(str(spec["expr"]))
    if verify_type == "limit":
        point = safe_parse(str(spec.get("point", "0")))
        direction = str(spec.get("direction", "+-")).strip() or "+-"
        if direction not in {"+", "-", "+-"}:
            raise ExpressionParseError("direction phải là '+', '-' hoặc '+-'")
        try:
            if point in (sp.oo, -sp.oo):
                return sp.limit(f, var, point)
            return sp.limit(f, var, point, dir=direction)
        except ValueError:
            raise UndecidableError("Giới hạn hai phía không tồn tại (hai giới hạn một phía khác nhau)") from None
    if verify_type == "derivative":
        try:
            order = int(spec.get("order", 1) or 1)
        except (TypeError, ValueError, OverflowError):
            raise ExpressionParseError("Cấp đạo hàm không hợp lệ") from None
        if not 1 <= order <= 6:
            raise ExpressionParseError("Cấp đạo hàm không hợp lệ")
        out = sp.diff(f, var, order)
        if spec.get("at") not in (None, ""):
            out = out.subs(var, safe_parse(str(spec["at"])))
        return sp.simplify(out)
    if verify_type == "integral":
        lower, upper = spec.get("lower"), spec.get("upper")
        if lower not in (None, "") and upper not in (None, ""):
            out = sp.integrate(f, (var, safe_parse(str(lower)), safe_parse(str(upper))))
        else:
            out = sp.integrate(f, var)
        if out.has(sp.Integral):
            raise UndecidableError("SymPy không tìm được nguyên hàm dạng đóng")
        return sp.simplify(out)
    return None


def _is_indefinite(verify_type: str, spec: Optional[dict[str, Any]]) -> bool:
    if verify_type != "integral":
        return False
    spec = spec or {}
    return spec.get("lower") in (None, "") or spec.get("upper") in (None, "")


def _guess_var(spec: Optional[dict[str, Any]], *exprs: Optional[sp.Expr]) -> sp.Symbol:
    variable = (spec or {}).get("variable")
    if isinstance(variable, str) and variable in SYMBOLS:
        return SYMBOLS[variable]
    for e in exprs:
        if e is None:
            continue
        free = sorted(e.free_symbols - INTEGRATION_CONSTANTS, key=lambda s_: s_.name)
        if len(free) == 1:
            return free[0]
    return SYMBOLS["x"]


def _canon(expr: Optional[sp.Expr]) -> Optional[str]:
    if expr is None:
        return None
    try:
        return sp.sstr(sp.simplify(expr.doit()))
    except Exception:
        return sp.sstr(expr)


# --------------------------------------------------------------------------- answer check
@dataclass
class AnswerCheck:
    status: str  # verified_correct | verified_incorrect | unverifiable
    note: str
    canonical_expected: Optional[str] = None
    canonical_student: Optional[str] = None
    parse_error: Optional[str] = None


def _run_with_timeout(fn, *args, **kwargs):
    timeout = get_settings().sympy_timeout_sec
    fut = _EXECUTOR.submit(fn, *args, **kwargs)
    return fut.result(timeout=timeout)


def _check_answer_impl(expected: Optional[str], student: Optional[str], verify_type: str,
                       spec: Optional[dict[str, Any]]) -> AnswerCheck:
    ref = None
    ref_err = None
    if expected:
        try:
            ref = safe_parse(expected)
        except (ExpressionParseError, UnsafeExpressionError) as exc:
            ref_err = str(exc)
    computed = None
    try:
        computed = compute_reference(verify_type, spec)
    except (ExpressionParseError, UnsafeExpressionError, UndecidableError) as exc:
        ref_err = ref_err or str(exc)
    if ref is None:
        ref = computed
    elif computed is not None:
        try:
            same = equivalent(computed, ref, var=_guess_var(spec, computed),
                              allow_constant=_is_indefinite(verify_type, spec))
        except Exception:
            same = True
        if not same:
            msg = "CẢNH BÁO: expected_answer KHÁC kết quả SymPy tính từ problem_spec, cần giảng viên rà soát"
            return AnswerCheck("unverifiable", "Đáp án mẫu mâu thuẫn với đặc tả đề, cần giảng viên rà soát",
                               canonical_expected=_canon(ref), parse_error=msg)
    if ref is None:
        return AnswerCheck("unverifiable", "Không có đáp án chuẩn kiểm được bằng SymPy",
                           parse_error=ref_err or "Thiếu đáp án chuẩn")
    return _compare_student_answer(ref, student, verify_type, spec)


def _compare_student_answer(ref: sp.Expr, student: Optional[str], verify_type: str,
                            spec: Optional[dict[str, Any]]) -> AnswerCheck:
    if not student:
        return AnswerCheck("unverifiable", "Không có đáp số dạng biểu thức để kiểm",
                           canonical_expected=_canon(ref), parse_error="Thiếu đáp số của sinh viên")
    try:
        parts = safe_parse_chain(student)
        stu = parts[-1]
    except UnsafeExpressionError as exc:
        return AnswerCheck("unverifiable", "Đầu vào bị chặn vì chứa token không an toàn",
                           canonical_expected=_canon(ref), parse_error=str(exc))
    except ExpressionParseError as exc:
        return AnswerCheck("unverifiable", "Không chuyển được sang biểu thức SymPy, đánh dấu chưa xác minh",
                           canonical_expected=_canon(ref), parse_error=str(exc))
    var = _guess_var(spec, ref, stu)
    try:
        ok = equivalent(ref, stu, var=var, allow_constant=_is_indefinite(verify_type, spec))
    except UndecidableError as exc:
        return AnswerCheck("unverifiable", "SymPy không quyết định được tính tương đương",
                           canonical_expected=_canon(ref), canonical_student=_canon(stu), parse_error=str(exc))
    except Exception as exc:  # any SymPy internal failure -> unverifiable, never 500
        return AnswerCheck("unverifiable", "SymPy gặp lỗi nội bộ khi so sánh",
                           canonical_expected=_canon(ref), canonical_student=_canon(stu),
                           parse_error=type(exc).__name__)
    return AnswerCheck(
        "verified_correct" if ok else "verified_incorrect",
        "Tương đương toán học với đáp án chuẩn" if ok else "Không tương đương với đáp án chuẩn",
        canonical_expected=_canon(ref), canonical_student=_canon(stu),
    )


def _is_linear_algebra(verify_type: str, subject: Optional[str]) -> bool:
    return subject == "linear_algebra" or verify_type in LINEAR_ALGEBRA_TYPES


def check_answer(expected: Optional[str], student: Optional[str], verify_type: str = "other",
                 spec: Optional[dict[str, Any]] = None, subject: Optional[str] = None) -> AnswerCheck:
    impl = _check_answer_impl
    if _is_linear_algebra(verify_type, subject):
        from linear_algebra import check as impl
    try:
        return _run_with_timeout(impl, expected, student, verify_type, spec)
    except FutureTimeout:
        return AnswerCheck("unverifiable", "SymPy vượt quá thời gian cho phép", parse_error="SymPy timeout")
    except Exception as exc:
        return AnswerCheck("unverifiable", "SymPy gặp lỗi nội bộ", parse_error=type(exc).__name__)


# --------------------------------------------------------------------------- full verify
@dataclass
class VerifyResult:
    overall_status: str
    is_final_equivalent: Optional[bool]
    canonical_expected: Optional[str]
    canonical_student: Optional[str]
    parse_error: Optional[str]
    step_checks: list[dict] = field(default_factory=list)
    unverifiable_step_ids: list[str] = field(default_factory=list)
    reference_source: Optional[str] = None
    reference_note: Optional[str] = None
    execution_ms: int = 0


def _step_candidate(step: dict) -> Optional[str]:
    field = "latex" if step.get("was_edited_by_user") else "sympy_candidate"
    return (step.get(field) or "").strip() or None


def _check_step(step: dict, ref: Optional[sp.Expr], is_last: bool, var: sp.Symbol, allow_c: bool) -> dict:
    sid = step["step_id"]
    cand = _step_candidate(step)
    if not cand or not str(cand).strip():
        return {"step_id": sid, "status": "unverifiable",
                "note": "Bước giải thích bằng lời, bỏ qua kiểm SymPy"}
    try:
        parts = safe_parse_chain(str(cand))
    except UnsafeExpressionError:
        return {"step_id": sid, "status": "unverifiable", "note": "Biểu thức bị chặn vì chứa token không an toàn"}
    except ExpressionParseError:
        return {"step_id": sid, "status": "unverifiable",
                "note": "Không chuyển được sang biểu thức SymPy, đánh dấu chưa xác minh"}
    try:
        if len(parts) >= 2:
            for left, right in zip(parts, parts[1:]):
                if not equivalent(left, right, var=var, allow_constant=allow_c):
                    return {"step_id": sid, "status": "verified_incorrect",
                            "note": f"Biến đổi không đúng: {sp.sstr(left)} ≠ {sp.sstr(right)}"}
            if ref is not None and is_last and not equivalent(ref, parts[-1], var=var, allow_constant=allow_c):
                return {"step_id": sid, "status": "verified_incorrect",
                        "note": "Các vế bằng nhau nhưng kết quả cuối không khớp đáp số chuẩn"}
            return {"step_id": sid, "status": "verified_correct", "note": "Các vế của đẳng thức bằng nhau"}
        if ref is None:
            return {"step_id": sid, "status": "unverifiable", "note": "Không có đáp án chuẩn để đối chiếu"}
        if equivalent(ref, parts[0], var=var, allow_constant=allow_c):
            return {"step_id": sid, "status": "verified_correct", "note": "Khớp đáp số chuẩn"}
        if is_last:
            return {"step_id": sid, "status": "verified_incorrect", "note": "Không khớp đáp số chuẩn"}
        return {"step_id": sid, "status": "unverifiable",
                "note": "Biểu thức trung gian; cần dạng 'A = B' để kiểm từng bước"}
    except UndecidableError as exc:
        return {"step_id": sid, "status": "unverifiable", "note": f"SymPy không quyết định được: {exc}"}
    except Exception as exc:
        return {"step_id": sid, "status": "unverifiable", "note": f"SymPy lỗi nội bộ: {type(exc).__name__}"}


def _verify_impl(verify_type: str, spec: dict, expected: str, student_final: Optional[str],
                 steps: list[dict]) -> VerifyResult:
    ref = None
    ref_source = None
    ref_note = None
    ref_err = None
    if expected:
        try:
            ref = safe_parse(expected)
            ref_source = "expected_answer"
        except (ExpressionParseError, UnsafeExpressionError) as exc:
            ref_err = f"expected_answer: {exc}"
    computed = None
    try:
        computed = compute_reference(verify_type, spec)
    except (ExpressionParseError, UnsafeExpressionError, UndecidableError) as exc:
        ref_note = f"Không tính được đáp án từ problem_spec: {exc}"
    except Exception as exc:
        ref_note = f"Không tính được đáp án từ problem_spec: {type(exc).__name__}"
    ref_mismatch = False
    if ref is None and computed is not None:
        ref, ref_source = computed, "problem_spec"
    elif ref is not None and computed is not None:
        try:
            same = equivalent(computed, ref, var=_guess_var(spec, computed),
                              allow_constant=_is_indefinite(verify_type, spec))
            if same:
                ref_note = "expected_answer khớp kết quả SymPy tính từ problem_spec"
            else:
                ref_mismatch = True
                ref_note = "CẢNH BÁO: expected_answer KHÁC kết quả SymPy tính từ problem_spec, cần giảng viên rà soát"
        except Exception:
            ref_note = "Không đối chiếu được expected_answer với problem_spec"

    var = _guess_var(spec, ref)
    allow_c = _is_indefinite(verify_type, spec)
    ordered = sorted(steps, key=lambda s_: s_.get("order", 0))
    if ref_mismatch:
        checks = [{"step_id": s_["step_id"], "status": "unverifiable",
                   "note": "Đáp án mẫu mâu thuẫn với đặc tả đề, cần giảng viên rà soát"} for s_ in ordered]
        return VerifyResult("unverifiable", None, _canon(ref), None, ref_note,
                            checks, [s_["step_id"] for s_ in ordered], ref_source, ref_note)

    checks = [_check_step(s_, ref, i == len(ordered) - 1, var, allow_c) for i, s_ in enumerate(ordered)]
    unverifiable_ids = [c["step_id"] for c in checks if c["status"] == "unverifiable"]

    final_text = student_final
    if not final_text and ordered:
        final_text = _step_candidate(ordered[-1])

    if ref is None:
        return VerifyResult("unverifiable", None, None, None,
                            ref_err or ref_note or "Không có đáp án chuẩn kiểm được bằng SymPy",
                            checks, unverifiable_ids, None, ref_note)

    ans = _compare_student_answer(ref, final_text, verify_type, spec)
    is_eq = None
    if ans.status == "verified_correct":
        is_eq = True
    elif ans.status == "verified_incorrect":
        is_eq = False
    return VerifyResult(ans.status, is_eq, _canon(ref), ans.canonical_student, ans.parse_error,
                        checks, unverifiable_ids, ref_source, ref_note)


def verify_submission(verify_type: str, spec: Optional[dict], expected: str,
                      student_final: Optional[str], steps: list[dict],
                      subject: Optional[str] = None) -> VerifyResult:
    t0 = time.perf_counter()
    impl = _verify_impl
    if _is_linear_algebra(verify_type, subject):
        from linear_algebra import verify as impl
    try:
        res = _run_with_timeout(impl, verify_type, spec or {}, expected, student_final, steps)
    except FutureTimeout:
        res = VerifyResult("unverifiable", None, None, None, "SymPy timeout",
                           [{"step_id": s_["step_id"], "status": "unverifiable", "note": "SymPy timeout"} for s_ in steps],
                           [s_["step_id"] for s_ in steps])
    except Exception as exc:
        res = VerifyResult("unverifiable", None, None, None, f"SymPy internal error: {type(exc).__name__}",
                           [{"step_id": s_["step_id"], "status": "unverifiable", "note": "SymPy lỗi nội bộ"} for s_ in steps],
                           [s_["step_id"] for s_ in steps])
    res.execution_ms = int((time.perf_counter() - t0) * 1000)
    return res
