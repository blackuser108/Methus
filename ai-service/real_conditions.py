"""Read bounded, one-parameter real-set answers for deterministic grading."""

import re
from typing import Any

import sympy as sp

from sympy_verifier import ExpressionParseError, SYMBOLS, UndecidableError, safe_parse


_LATEX = {"mathbb{R}": "R", "setminus": "\\", "in": "∈", "neq": "!=", "ne": "!=",
          "leq": "<=", "le": "<=", "geq": ">=", "ge": ">=", "land": "∧", "lor": "∨",
          "cup": "∨", "cap": "∧", "emptyset": "∅", "left": "", "right": ""}
_COMMAND = re.compile(r"\\(mathbb\{R\}|[a-zA-Z]+)")
_JOIN_OR = re.compile(r"\s*(?:∨|\b(?:or|hoặc)\b)\s*", re.I)
_JOIN_AND = re.compile(r"\s*(?:∧|\b(?:and|và)\b)\s*", re.I)
_COMPARISON = re.compile(r"(<=|>=|!=|=|<|>)")
_ORDER = {"<": sp.Lt, "<=": sp.Le, ">": sp.Gt, ">=": sp.Ge}


def _parameter(spec: dict[str, Any]) -> sp.Symbol:
    name = spec.get("variable", "m")
    if not isinstance(name, str) or name not in SYMBOLS:
        raise ExpressionParseError("Tên tham số không được hỗ trợ")
    return SYMBOLS[name]


def _exact_expr(text: str) -> sp.Expr:
    value = safe_parse(text)
    return value.xreplace({number: sp.Rational(str(number)) for number in value.atoms(sp.Float)})


def _finite(text: str) -> sp.Set:
    body = text[1:-1].strip()
    if not body:
        return sp.S.EmptySet
    items = body.split(";" if ";" in body else ",")
    if len(items) > 8:
        raise ExpressionParseError("Tập hợp có quá nhiều điểm")
    values = [_exact_expr(part.strip()) for part in items]
    if any(value.free_symbols or value.is_real is not True or value.is_finite is not True for value in values):
        raise ExpressionParseError("Các phần tử phải là số thực hữu hạn")
    return sp.FiniteSet(*values)


def _interval(text: str) -> sp.Set:
    body = text[1:-1]
    bounds = body.split(";" if ";" in body else ",")
    if len(bounds) != 2:
        raise ExpressionParseError("Khoảng phải có đúng hai cận")
    start, end = (_exact_expr(bound.strip()) for bound in bounds)
    if any(bound.free_symbols or bound.is_extended_real is not True for bound in (start, end)):
        raise ExpressionParseError("Cận khoảng phải là số thực hoặc vô cùng")
    return sp.Interval(start, end, left_open=text[0] == "(", right_open=text[-1] == ")")


def _comparison(left: str, op: str, right: str, var: sp.Symbol) -> sp.Set:
    # Variable denominators would need explicit domain tracking before simplification.
    for side in (left, right):
        mentions_var = re.search(rf"(?<![A-Za-z_]){re.escape(var.name)}(?![A-Za-z_0-9])", side)
        if mentions_var and ("/" in side or re.search(r"\\[dt]?frac", side)):
            raise ExpressionParseError("Điều kiện chứa phân thức theo tham số cần kiểm tra thủ công")
    a, b = _exact_expr(left), _exact_expr(right)
    if (a.free_symbols | b.free_symbols) - {var}:
        raise ExpressionParseError("Cần một điều kiện chỉ chứa tham số của đề bài")
    try:
        polynomial = sp.Poly(a - b, var, domain=sp.QQ)
    except (sp.PolynomialError, sp.CoercionFailed) as exc:
        raise ExpressionParseError("Chỉ hỗ trợ đa thức một tham số với hệ số hữu tỉ") from exc
    if polynomial.degree() > 4:
        raise ExpressionParseError("Bậc đa thức quá lớn để kiểm tự động")
    expression = polynomial.as_expr()
    if op in ("=", "!="):
        roots = sp.solveset(expression, var, domain=sp.S.Reals)
        if roots.has(sp.ConditionSet):
            raise UndecidableError("Chưa xác định được tập nghiệm thực")
        return roots if op == "=" else sp.S.Reals - roots
    inequality = _ORDER[op](expression, 0)
    if inequality in (sp.S.true, sp.S.false):
        return sp.S.Reals if inequality is sp.S.true else sp.S.EmptySet
    return sp.solve_univariate_inequality(inequality, var, relational=False)


def _clause(text: str, var: sp.Symbol) -> sp.Set:
    membership = "∈" in text
    if membership:
        name, text = (piece.strip() for piece in text.split("∈", 1))
        if name != var.name:
            raise ExpressionParseError("Tham số không khớp với đề bài")
    if text in ("R", "ℝ"):
        return sp.S.Reals
    if text == "∅":
        return sp.S.EmptySet
    complement = re.fullmatch(r"(?:R|ℝ)\s*\\\s*(\{[^{}]*\})", text)
    if complement:
        return sp.S.Reals - _finite(complement[1])
    if re.fullmatch(r"\{[^{}]*\}", text):
        return _finite(text)
    if membership:
        if text and text[0] in "([" and text[-1] in ")]":
            return _interval(text)
        raise ExpressionParseError("Tập hợp bên phải dấu ∈ chưa được hỗ trợ")
    parts = [part.strip() for part in _COMPARISON.split(text)]
    if len(parts) not in (3, 5) or not all(parts):
        raise ExpressionParseError("Cần bất đẳng thức, phương trình hoặc tập hợp tham số thực")
    return sp.Intersection(*(_comparison(parts[i - 1], parts[i], parts[i + 1], var)
                             for i in range(1, len(parts), 2)))


def parse_condition(text: Any, spec: dict[str, Any]) -> sp.Set:
    if not isinstance(text, str) or not text.strip() or len(text) > 220 or "%" in text:
        raise ExpressionParseError("Điều kiện rỗng hoặc vượt phạm vi kiểm tự động")
    normalized = _COMMAND.sub(lambda match: _LATEX.get(match[1], match[0]), text)
    for symbol, replacement in (("≤", "<="), ("≥", ">="), ("≠", "!="), ("==", "="),
                                ("∪", "∨"), ("∩", "∧"), (r"\{", "{"), (r"\}", "}"), ("$", "")):
        normalized = normalized.replace(symbol, replacement)
    alternatives = [_JOIN_AND.split(term) for term in _JOIN_OR.split(normalized.strip())]
    if sum(map(len, alternatives)) > 6:
        raise ExpressionParseError("Điều kiện có quá nhiều mệnh đề")
    var = _parameter(spec)
    return sp.Union(*(sp.Intersection(*(_clause(clause.strip(), var) for clause in group))
                      for group in alternatives))


def same_condition(reference: sp.Set, candidate: sp.Set) -> bool:
    different = sp.SymmetricDifference(reference, candidate).is_empty
    if different is None:
        raise UndecidableError("Chưa xác định được hai tập điều kiện có tương đương")
    return bool(different)
