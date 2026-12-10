"""Linear algebra answer checking (A03): matrices, determinant, rank, linear systems, bases.

Text is first split into a *structure* (brackets, "x = ...", "vô nghiệm") by the small
parser below. Every leaf then goes through ``sympy_verifier.safe_parse``, so the same
whitelist protects this module. Anything ambiguous raises and becomes ``unverifiable``.

Answers that are not unique are compared as sets: two parametrisations of one solution
set are equal, and so are two bases of one subspace.
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass
from typing import Any, Optional, Union

import sympy as sp

from real_conditions import parse_condition, same_condition
from sympy_verifier import (
    LINEAR_ALGEBRA_TYPES,
    SYMBOLS,
    AnswerCheck,
    ExpressionParseError,
    UndecidableError,
    UnsafeExpressionError,
    VerifyResult,
    equivalent,
    safe_parse,
    safe_parse_chain,
)

_KIND_TO_TYPE = {
    "matrix_rank": "rank", "rank": "rank", "determinant": "determinant", "matrix_op": "matrix_op",
    "linear_system": "linear_system", "kernel": "subspace_basis", "image": "subspace_basis",
    "span": "subspace_basis", "condition": "condition",
}
MAX_TEXT = 1500
MAX_DIM = 6
MAX_DEPTH = 4
MAX_ITEMS = 40


class _Marker(str):
    pass


EMPTY = _Marker("EmptySet")
INFINITE = _Marker("vô số nghiệm")


@dataclass
class AffineSet:
    """Solution set {point + span(columns of directions)}."""

    point: sp.Matrix
    directions: sp.Matrix


Solution = Union[AffineSet, _Marker]

# --------------------------------------------------------------------------- text -> structure
_FULL_EMPTY = re.compile(r"(hệ )?(phương trình )?(đã cho )?vô nghiệm|no solution|emptyset|∅", re.I)
_FULL_INFINITE = re.compile(r"(hệ )?(phương trình )?(đã cho )?(có )?vô số nghiệm", re.I)
_NAME = r"[a-z]_?\d?"
_FREE = re.compile(
    rf"(?:^|[,;]|với)\s*({_NAME}(?:\s*[,;]\s*{_NAME})*)\s*(?:∈\s*[Rℝ]|thuộc\s*R|là\s+tùy ý|tùy ý|tuỳ ý|bất kỳ|bất kì)")
_OPEN, _CLOSE = "([{", ")]}"


def _latex_to_text(s: str) -> str:
    def cells(m: re.Match) -> str:
        rows = [r for r in re.split(r"\\\\", m.group(2)) if r.strip()]
        fixed = [[re.sub(r"(?<=\d),(?=\d)", ".", c.strip()) for c in r.split("&")] for r in rows]
        return "[" + ",".join("[" + ",".join(r) + "]" for r in fixed) + "]"

    s = re.sub(r"\\(?:left|right|displaystyle|quad|qquad|,|;|!|:)(?![A-Za-z])", " ", s)
    s = re.sub(r"\\text\s*\{([^{}]*)\}", r" \1 ", s)
    s = re.sub(r"\\[dt]frac", r"\\frac", s)
    s = re.sub(r"\\frac\s*(\d)\s*(\d)", r"((\1)/(\2))", s)
    s = re.sub(r"_\{(\w)\}", r"_\1", s)
    for _ in range(6):
        new = re.sub(r"\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", r"((\1)/(\2))", s)
        new = re.sub(r"\\sqrt\s*\{([^{}]*)\}", r"sqrt(\1)", new)
        new = re.sub(r"\^\s*\{([^{}]*)\}", r"**(\1)", new)
        if new == s:
            break
        s = new
    s = re.sub(r"\\begin\{([pb]?matrix)\}(.*?)\\end\{\1\}", cells, s, flags=re.S)
    s = re.sub(r"\\begin\{cases\}(.*?)\\end\{cases\}",
               lambda m: ";".join(p for p in re.split(r"\\\\", m.group(1)) if p.strip()).replace("&", ""), s, flags=re.S)
    s = re.sub(r"\\(?:cdot|times)(?![A-Za-z])", "*", s)
    s = re.sub(r"\\(?:varnothing|emptyset)(?![A-Za-z])", "EmptySet", s)
    s = re.sub(r"\\in(?![A-Za-z])", "∈", s)
    s = re.sub(r"\\mathbb\s*\{?R\}?", "R", s)
    s = re.sub(r"\\mid(?![A-Za-z])", "|", s)
    return s.replace(r"\{", "{").replace(r"\}", "}")


def _clean(text: Any) -> str:
    s = str(text or "").strip()
    if not s:
        raise ExpressionParseError("Biểu thức rỗng")
    if len(s) > MAX_TEXT:
        raise ExpressionParseError("Biểu thức quá dài")
    if "\\" in s or "$" in s:
        s = _latex_to_text(s.replace("$", " "))
    s = s.replace("−", "-").replace("–", "-").replace("==", "=")
    s = re.sub(r"\b([a-z])_(\d)\b", r"\1\2", s)
    s = re.sub(r"\bMatrix\s*\((.*)\)\s*$", r"\1", s, flags=re.S)
    s = re.sub(r"\s+và\s+", ", ", s)
    return s.strip().rstrip(".").strip()


def _split(s: str, seps: str) -> list[str]:
    """Split on separators outside every bracket. Raises when brackets do not balance."""
    parts, stack, start = [], [], 0
    for i, ch in enumerate(s):
        if ch in _OPEN:
            stack.append(ch)
        elif ch in _CLOSE:
            if not stack or _OPEN.index(stack.pop()) != _CLOSE.index(ch):
                raise ExpressionParseError("Ngoặc không khớp")
        elif not stack and ch in seps:
            parts.append(s[start:i])
            start = i + 1
    if stack:
        raise ExpressionParseError("Ngoặc không khớp")
    parts.append(s[start:])
    return [p.strip() for p in parts]


def _is_wrapped(s: str) -> bool:
    """True when the first bracket closes at the very end: '(1,2)' yes, '(m-1)(m-2)' no."""
    if len(s) < 2 or s[0] not in _OPEN or s[-1] not in _CLOSE:
        return False
    depth = 0
    for i, ch in enumerate(s):
        depth += (ch in _OPEN) - (ch in _CLOSE)
        if depth == 0:
            return i == len(s) - 1
    return False


def _leaf(s: str) -> sp.Expr:
    expr = safe_parse(s)
    if expr.has(sp.Limit, sp.Integral, sp.Derivative, sp.oo, -sp.oo, sp.zoo, sp.nan):
        raise ExpressionParseError("Phần tử không hợp lệ trong Đại số tuyến tính")
    return expr


def _elements(s: str) -> tuple[list[str], bool]:
    """Vietnamese notation separates with ';' and then allows a decimal comma: (0,75; 1)."""
    semi = [p for p in _split(s, ";") if p]
    if len(semi) > 1:
        return semi, True
    return [p for p in _split(s, ",") if p], False


def _structure(s: str, depth: int = 0) -> Any:
    """Return an Expr, or nested lists of Expr."""
    s = s.strip()
    if depth > MAX_DEPTH:
        raise ExpressionParseError("Lồng ngoặc quá sâu")
    if not _is_wrapped(s):
        return _leaf(s)
    items, semicolon = _elements(s[1:-1])
    if s[0] == "(" and len(items) < 2:
        return _leaf(s)
    if len(items) > MAX_ITEMS:
        raise ExpressionParseError("Quá nhiều phần tử")
    if semicolon and s[0] == "[" and any(len(_split(i, ",")) > 1 for i in items):
        return [[_leaf(c) for c in _split(i, ",")] for i in items]  # Matlab style [1,0;1,1]
    if semicolon:
        items = [i if _is_wrapped(i) else re.sub(r"(?<=\d),(?=\d)", ".", i) for i in items]
    return [_structure(i, depth + 1) for i in items]


def _last_value(text: Any) -> str:
    """'X = A^-1 C = [[..]]' -> '[[..]]'. Inequalities are not values."""
    s = _clean(text)
    if re.search(r"[<>≠≤≥!]", s):
        raise ExpressionParseError("Điều kiện hoặc bất đẳng thức chưa được hỗ trợ")
    if len(_split(s, ",;")) > 1:  # "r(A)=2, r(B)=3" is several answers, never judge only the last one
        raise ExpressionParseError("Có nhiều giá trị, cần một đáp số duy nhất")
    return _split(s, "=")[-1]


# --------------------------------------------------------------------------- structure -> math objects
def _is_flat(node: Any) -> bool:
    return isinstance(node, list) and bool(node) and all(isinstance(e, sp.Expr) for e in node)


def _matrix(node: Any) -> sp.Matrix:
    if _is_flat(node):
        node = [[e] for e in node]
    if not (isinstance(node, list) and node and all(_is_flat(r) for r in node)):
        raise ExpressionParseError("Không phải ma trận")
    if len({len(r) for r in node}) != 1:
        raise ExpressionParseError("Các hàng của ma trận không cùng số phần tử")
    if len(node) > MAX_DIM or len(node[0]) > MAX_DIM:
        raise ExpressionParseError("Ma trận quá lớn")
    return sp.Matrix(node)


def _rational(m: sp.Matrix) -> sp.Matrix:
    return m.applyfunc(lambda e: e.xreplace(
        {f: sp.nsimplify(f, rational=True, tolerance=1e-6) for f in e.atoms(sp.Float)}))


def _rank(m: sp.Matrix) -> int:
    return m.rank(simplify=True) if m.rows and m.cols else 0


def parse_matrix(text: Any) -> sp.Matrix:
    return _matrix(_structure(_last_value(text)))


def parse_basis(text: Any) -> sp.Matrix:
    """Vectors become the columns of the returned matrix."""
    vectors = [_split(p, "=")[-1] for p in _split(_clean(text), ",;") if p]
    if len(vectors) > 1 and all(_is_wrapped(v) for v in vectors):  # u=(1,0), v=(0,1)
        text = "{" + ",".join(vectors) + "}"
    node = _structure(re.sub(r"^\s*span\s*", "", _last_value(text), flags=re.I))
    if _is_flat(node):
        node = [node]
    if not isinstance(node, list) or not node:
        raise ExpressionParseError("Không phải hệ vectơ")
    vectors = []
    for v in node:
        if isinstance(v, list) and v and all(_is_flat(e) and len(e) == 1 for e in v):
            v = [e[0] for e in v]  # LaTeX column vector
        if not _is_flat(v):
            raise ExpressionParseError("Không phải hệ vectơ")
        vectors.append(v)
    m = _rational(_matrix(vectors)).T
    if m.free_symbols:
        raise ExpressionParseError("Đây là dạng tổng quát của không gian, chưa phải một cơ sở")
    if m.is_zero_matrix:
        raise ExpressionParseError("Vectơ 0 không lập thành cơ sở")
    return m


def _affine(values: list[sp.Expr]) -> AffineSet:
    vec = _rational(sp.Matrix(values))
    params = sorted(vec.free_symbols, key=lambda p: p.name)
    point = vec.subs({p: 0 for p in params})
    directions = sp.Matrix.hstack(sp.zeros(len(values), 0), *[vec.diff(p) for p in params])
    rest = vec - point - sum((directions[:, i] * p for i, p in enumerate(params)), sp.zeros(len(values), 1))
    if directions.free_symbols or not rest.applyfunc(sp.expand).is_zero_matrix:
        raise ExpressionParseError("Tập nghiệm không ở dạng tuyến tính theo tham số")
    return AffineSet(point, directions)


def _name(s: str) -> str:
    s = s.strip()
    if s not in SYMBOLS:
        raise ExpressionParseError(f"Ẩn không được hỗ trợ: '{s[:20]}'")
    return s


def parse_solution(text: Any, variables: Optional[list[str]] = None) -> tuple[Solution, list[str]]:
    """Return the solution set and the variable order that was used."""
    s = _clean(text)
    if _FULL_EMPTY.fullmatch(s):
        return EMPTY, variables or []
    if _FULL_INFINITE.fullmatch(s):
        return INFINITE, variables or []
    if re.search(r"[<>≠≤≥!]", s):
        raise ExpressionParseError("Điều kiện hoặc bất đẳng thức chưa được hỗ trợ")
    s = re.sub(r"\|[^|{}]*\}\s*$", "}", s)  # {(...) | t in R}
    declared_free: set[str] = set()

    def drop(m: re.Match) -> str:
        declared_free.update(n.strip().replace("_", "") for n in re.split("[,;]", m.group(1)))
        return ""

    s = _FREE.sub(drop, s).strip().strip(",;").strip()
    if not s:
        raise ExpressionParseError("Thiếu giá trị nghiệm")

    sides = _split(s, "=")
    if len(sides) == 2 and _is_wrapped(sides[0]):  # (z, x) = (1, 2)
        names, values = _elements(sides[0][1:-1])[0], _structure(sides[1])
        if not _is_flat(values) or len(names) != len(values):
            raise ExpressionParseError("Số ẩn và số giá trị không khớp")
        assigned = dict(zip(map(_name, names), values))
    elif len(sides) == 1 or (len(sides) == 2 and _is_wrapped(sides[1]) and len(_elements(sides[1][1:-1])[0]) > 0
                             and sides[0] not in SYMBOLS):
        node = _structure(sides[-1])
        if isinstance(node, list) and len(node) == 1 and isinstance(node[0], list):
            node = node[0]  # {(1, 2)}
        if isinstance(node, list) and all(_is_flat(e) and len(e) == 1 for e in node):
            node = [e[0] for e in node]  # column vector
        if not _is_flat(node) or len(node) > MAX_DIM:
            raise ExpressionParseError("Không đọc được tập nghiệm")
        if variables and len(variables) != len(node):
            raise ExpressionParseError("Số thành phần của nghiệm khác số ẩn")
        return _affine(node), variables or []
    else:
        parts, semicolon = _elements(s)
        if len(parts) > MAX_DIM:
            raise ExpressionParseError("Quá nhiều ẩn")
        assigned = {}
        for part in parts:
            eq = part.split("=")
            if len(eq) != 2 or eq[0].strip() in assigned:
                raise ExpressionParseError("Cần dạng 'x = ..., y = ...'")
            value = re.sub(r"(?<=\d),(?=\d)", ".", eq[1]) if semicolon else eq[1]
            assigned[_name(eq[0])] = _leaf(value)

    # Unassigned unknowns are free only when the answer uses or declares them.
    used = {p.name for e in assigned.values() for p in e.free_symbols}
    order = list(variables or sorted(assigned))
    if set(assigned) - set(order):
        raise ExpressionParseError("Nghiệm chứa ẩn không có trong đề")
    if [v for v in order if v not in assigned and v not in used | declared_free]:
        raise ExpressionParseError("Nghiệm còn thiếu ẩn")
    subs = {SYMBOLS[k]: v for k, v in assigned.items()}
    values = [assigned.get(v, SYMBOLS[v]) for v in order]
    for _ in order:  # x = 1 - y, y = 2 - z
        values = [sp.expand(v.subs(subs, simultaneous=True)) for v in values]
    if any(p.name in assigned for v in values for p in v.free_symbols):
        raise ExpressionParseError("Các ẩn được biểu diễn vòng qua nhau")
    return _affine(values), order


def is_parseable(text: Optional[str]) -> bool:
    for parse in (parse_solution, parse_basis, parse_matrix):
        try:
            parse(text)
            return True
        except Exception:
            continue
    return False


# --------------------------------------------------------------------------- problem_spec -> reference
def _spec_matrix(rows: Any) -> sp.Matrix:
    if not isinstance(rows, list) or not rows or len(rows) > MAX_DIM:
        raise ExpressionParseError("Ma trận trong problem_spec không hợp lệ hoặc quá lớn")
    if any(not isinstance(r, list) or len(r) > MAX_DIM for r in rows):
        raise ExpressionParseError("Ma trận trong problem_spec không hợp lệ hoặc quá lớn")
    return _rational(_matrix([[_leaf(str(c)) for c in r] for r in rows]))


def _eval_matrix_expr(text: str, matrices: dict[str, sp.Matrix]) -> Any:
    """Evaluate +, -, *, integer powers and T(A) over named matrices. I is the identity."""
    if len(text) > 200:
        raise ExpressionParseError("Biểu thức ma trận quá dài")
    size = next((m.rows for m in matrices.values() if m.is_square), None)
    names = {**({"I": sp.eye(size)} if size else {}), **matrices}

    def ev(n: ast.AST) -> Any:
        if isinstance(n, ast.Name) and n.id in names:
            return names[n.id]
        if isinstance(n, ast.Constant) and type(n.value) is int and abs(n.value) < 10**6:
            return sp.Integer(n.value)
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            return -ev(n.operand)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "T" and len(n.args) == 1:
            return ev(n.args[0]).T
        if isinstance(n, ast.BinOp):
            left, right = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Add):
                return left + right
            if isinstance(n.op, ast.Sub):
                return left - right
            if isinstance(n.op, ast.Mult):
                return left * right
            if isinstance(n.op, ast.Div) and right.is_Number:
                return left / right
            if isinstance(n.op, ast.Pow) and right.is_Integer and abs(right) <= 5:
                return left ** right
        raise ExpressionParseError("Biểu thức ma trận không được hỗ trợ")

    return ev(ast.parse(text.replace("^", "**"), mode="eval").body)


def _solve(spec: dict[str, Any]) -> Solution:
    a = _spec_matrix(spec.get("matrix"))
    b = _spec_matrix([[v] for v in spec.get("rhs") or []])
    if a.rows != b.rows:
        raise ExpressionParseError("Số phương trình và vế phải không khớp")
    if a.free_symbols or b.free_symbols:
        raise UndecidableError("Hệ còn tham số, cần thay giá trị cụ thể trước khi kiểm")
    if _rank(a) < _rank(a.row_join(b)):
        return EMPTY
    solution, params = a.gauss_jordan_solve(b)
    directions = sp.Matrix.hstack(sp.zeros(a.cols, 0), *a.nullspace())
    return AffineSet(solution.subs({p: 0 for p in params}), directions)


def compute_reference(vtype: str, spec: Optional[dict[str, Any]]) -> Any:
    """Compute the true answer from problem_spec. Returns None when it has no data."""
    if not spec:
        return None
    if vtype == "condition":
        return parse_condition(spec["condition"], spec) if "condition" in spec else None
    if vtype == "matrix_op":
        if not spec.get("expr") or not isinstance(spec.get("matrices"), dict):
            return None
        out = _eval_matrix_expr(str(spec["expr"]), {str(k): _spec_matrix(v) for k, v in spec["matrices"].items()})
        return out.applyfunc(sp.simplify) if isinstance(out, sp.MatrixBase) else out
    if vtype == "linear_system":
        return _solve(spec) if spec.get("matrix") else None
    if vtype == "subspace_basis" and spec.get("kind") == "span" and spec.get("vectors"):
        m = _spec_matrix(spec["vectors"]).T
    elif spec.get("matrix"):
        m = _spec_matrix(spec["matrix"])
    else:
        return None
    if vtype == "determinant":
        if not m.is_square or (m.free_symbols and m.rows > 4):
            raise ExpressionParseError("Không tính được định thức từ problem_spec")
        return sp.factor(m.det(method="berkowitz"))
    if m.free_symbols:
        raise UndecidableError("Ma trận còn tham số, cần thay giá trị cụ thể trước khi kiểm")
    if vtype == "rank":
        return sp.Integer(_rank(m))
    if vtype == "subspace_basis" and spec.get("kind") in ("kernel", "image", "span"):
        vectors = m.nullspace() if spec["kind"] == "kernel" else m.columnspace()
        if not vectors:
            raise UndecidableError("Không gian chỉ gồm vectơ 0, không có cơ sở khác rỗng")
        return sp.Matrix.hstack(*vectors)
    return None


# --------------------------------------------------------------------------- comparison
def _same_matrix(a: sp.Matrix, b: sp.Matrix) -> bool:
    if a.shape != b.shape and a.shape == b.shape[::-1] and 1 in a.shape:
        b = b.T  # row and column notation of one vector
    return a.shape == b.shape and all(equivalent(x, y) for x, y in zip(a, b))


def _same_span(a: sp.Matrix, b: sp.Matrix) -> bool:
    return a.rows == b.rows and _rank(a) == _rank(b) == _rank(a.row_join(b))


def _same_solution(ref: Solution, stu: Solution) -> bool:
    if stu is INFINITE:
        if isinstance(ref, AffineSet) and _rank(ref.directions):
            raise UndecidableError("Đúng là vô số nghiệm nhưng cần nêu tập nghiệm")
        return False
    if isinstance(ref, _Marker) or isinstance(stu, _Marker):
        return ref is stu
    if ref.point.rows != stu.point.rows:
        raise UndecidableError("Số thành phần của nghiệm khác số ẩn")
    if not _rank(ref.directions) and not _rank(stu.directions):
        return _same_matrix(ref.point, stu.point)
    return _same_span(ref.directions, stu.directions) and \
        _rank(ref.directions.row_join(stu.point - ref.point)) == _rank(ref.directions)


def _canon(value: Any, order: Optional[list[str]] = None) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, _Marker):
        return str(value)
    if isinstance(value, AffineSet):
        taken = set(order or [])
        free = [SYMBOLS[n] for n in ("t", "s", "u", "v", "w", "r", "p", "q", "k", "h", "a", "b") if n not in taken]
        basis = value.directions.columnspace()
        vec = sum((d * free[i] for i, d in enumerate(basis)), value.point)
        if order and len(order) == vec.rows:
            return ", ".join(f"{n}={sp.sstr(v)}" for n, v in zip(order, vec))
        return "(" + ", ".join(sp.sstr(v) for v in vec) + ")"
    if isinstance(value, sp.MatrixBase):
        return sp.sstr(value.tolist())
    return sp.sstr(value)


def _canon_basis(m: Optional[sp.Matrix]) -> Optional[str]:
    if m is None:
        return None
    return "{" + ", ".join("(" + ", ".join(sp.sstr(e) for e in m[:, i]) + ")" for i in range(m.cols)) + "}"


def resolve_type(verify_type: str, spec: Optional[dict[str, Any]], expected: Any = None) -> str:
    if verify_type in LINEAR_ALGEBRA_TYPES:
        return verify_type
    kind = _KIND_TO_TYPE.get(str((spec or {}).get("kind")))
    if kind:
        return kind
    text = str(expected or "").strip()
    if text.startswith(("[[", "Matrix")) or re.match(r"\\begin\{[pb]?matrix\}", text):
        return "matrix_op"
    if re.match(r"[a-z]_?\d?\s*=", text) or _FULL_EMPTY.fullmatch(text):
        return "linear_system"
    return "scalar"


class _Checker:
    """Parses and compares answers of one resolved type."""

    def __init__(self, vtype: str, spec: Optional[dict[str, Any]]):
        self.vtype = vtype
        self.spec = spec or {}
        names = (spec or {}).get("variables") if vtype == "linear_system" else None
        self.order: Optional[list[str]] = [_name(str(n)) for n in names] if names else None

    def parse(self, text: Any, is_expected: bool = False) -> Any:
        if self.vtype == "condition":
            return parse_condition(text, self.spec)
        if self.vtype == "linear_system":
            value, order = parse_solution(text, self.order)
            if is_expected:
                self.order = self.order or order or None
                if re.search(r"\bm\b", str(text)):
                    raise UndecidableError("Nghiệm còn phụ thuộc tham số m")
            return value
        if self.vtype == "subspace_basis":
            return parse_basis(text)
        node = _structure(_last_value(text))
        if isinstance(node, sp.Expr):
            return node
        if self.vtype == "matrix_op":
            return _matrix(node)
        raise ExpressionParseError("Cần một số hoặc một biểu thức")

    def same(self, ref: Any, stu: Any, student_text: str = "") -> bool:
        if self.vtype == "condition":
            return same_condition(ref, stu)
        if self.vtype == "linear_system":
            ok = _same_solution(ref, stu)
        elif self.vtype == "subspace_basis":
            ok = _rank(stu) == stu.cols and _same_span(ref, stu)
        elif isinstance(ref, sp.MatrixBase) != isinstance(stu, sp.MatrixBase):
            raise UndecidableError("Đáp án và câu trả lời khác loại (ma trận và số)")
        else:
            ok = _same_matrix(ref, stu) if isinstance(ref, sp.MatrixBase) else bool(equivalent(ref, stu))
            if not ok and stu.free_symbols - ref.free_symbols:  # "3 = r": a name, not a value
                raise UndecidableError("Đáp số còn chứa ký hiệu không có trong đáp án")
            return ok
        rounded = re.search(r"\d[.,]\d{4,}", student_text)
        if not ok and rounded and not (isinstance(stu, AffineSet) and not stu.directions.cols):
            raise UndecidableError("Số thập phân đã làm tròn, không đủ chính xác để kết luận")
        return ok

    def canon(self, value: Any) -> Optional[str]:
        return _canon_basis(value) if self.vtype == "subspace_basis" else _canon(value, self.order)


_EXPECTED_ERRORS = (ExpressionParseError, UnsafeExpressionError, UndecidableError)


def _why(exc: Exception) -> str:
    return str(exc) if isinstance(exc, _EXPECTED_ERRORS) else type(exc).__name__


def _reference(chk: _Checker, expected: Any, spec: Optional[dict[str, Any]]) -> tuple[Any, Optional[str], Optional[str], bool]:
    """Return (reference, source, note or error, mismatch). expected_answer vs spec mismatch -> unverifiable."""
    ref = computed = err = None
    try:
        computed = compute_reference(chk.vtype, spec)
    except Exception as exc:
        err = f"Không tính được đáp án từ problem_spec: {_why(exc)}"
    if str(expected or "").strip():
        try:
            ref = chk.parse(expected, is_expected=True)
        except Exception as exc:
            err = f"expected_answer: {_why(exc)}"
    if ref is None:
        return computed, "problem_spec" if computed is not None else None, err, False
    if computed is None:
        return ref, "expected_answer", err, False
    try:
        same = chk.same(computed, ref)
        if same:
            return ref, "expected_answer", "expected_answer khớp kết quả SymPy tính từ problem_spec", False
        return ref, "expected_answer", \
            "CẢNH BÁO: expected_answer KHÁC kết quả SymPy tính từ problem_spec, cần giảng viên rà soát", True
    except Exception:
        return ref, "expected_answer", "Không đối chiếu được expected_answer với problem_spec", False


def _compare(chk: _Checker, ref: Any, student: Any) -> AnswerCheck:
    canon_ref = chk.canon(ref)
    if not str(student or "").strip():
        return AnswerCheck("unverifiable", "Không có đáp số dạng biểu thức để kiểm", canon_ref,
                           parse_error="Thiếu đáp số của sinh viên")
    try:
        stu = chk.parse(student)
    except Exception as exc:
        return AnswerCheck("unverifiable", "Không đọc được đáp số, đánh dấu chưa xác minh", canon_ref,
                           parse_error=_why(exc))
    try:
        ok = chk.same(ref, stu, str(student))
    except Exception as exc:
        return AnswerCheck("unverifiable", "SymPy không quyết định được tính tương đương", canon_ref,
                           chk.canon(stu), _why(exc))
    return AnswerCheck("verified_correct" if ok else "verified_incorrect",
                       "Tương đương toán học với đáp án chuẩn" if ok else "Không tương đương với đáp án chuẩn",
                       canon_ref, chk.canon(stu))


def check(expected: Any, student: Any, verify_type: str, spec: Optional[dict[str, Any]]) -> AnswerCheck:
    chk = _Checker(resolve_type(verify_type, spec, expected), spec)
    ref, _, note, mismatch = _reference(chk, expected, spec)
    if ref is None:
        return AnswerCheck("unverifiable", "Không có đáp án chuẩn kiểm được bằng SymPy",
                           parse_error=note or "Thiếu đáp án chuẩn")
    if mismatch:
        return AnswerCheck("unverifiable", "Đáp án mẫu mâu thuẫn với đặc tả đề, cần giảng viên rà soát",
                           canonical_expected=chk.canon(ref), parse_error=note)
    return _compare(chk, ref, student)


# --------------------------------------------------------------------------- full submission
def _step_text(step: dict) -> Any:
    """After a manual edit the OCR candidate may be stale, so only the edited LaTeX counts."""
    return step.get("latex") if step.get("was_edited_by_user") else step.get("sympy_candidate")


def _check_step(step: dict, chk: _Checker, ref: Any, is_last: bool) -> dict:
    def result(status: str, note: str) -> dict:
        return {"step_id": step["step_id"], "status": status, "note": note}

    text = _step_text(step)
    if not str(text or "").strip():
        return result("unverifiable", "Bước giải thích bằng lời, bỏ qua kiểm SymPy")
    try:  # "A = B" is an identity only without unknowns; "2x + y = 7" is an equation
        parts = safe_parse_chain(str(text))
        if len(parts) > 1:
            same = all(equivalent(a, b) for a, b in zip(parts, parts[1:]))
            if same:
                return result("verified_correct", "Các vế của đẳng thức bằng nhau")
            if not any(p.free_symbols for p in parts):
                return result("verified_incorrect", "Các vế của đẳng thức không bằng nhau")
    except Exception:
        pass
    if is_last and ref is not None:
        ans = _compare(chk, ref, text)
        return result(ans.status, ans.note)
    return result("unverifiable", "Bước trung gian, chưa kiểm tự động")


def verify(verify_type: str, spec: dict, expected: str, student_final: Optional[str], steps: list[dict]) -> VerifyResult:
    chk = _Checker(resolve_type(verify_type, spec, expected), spec)
    ref, source, note, mismatch = _reference(chk, expected, spec)
    ordered = sorted(steps, key=lambda s: s.get("order", 0))
    if mismatch:
        checks = [{"step_id": s["step_id"], "status": "unverifiable",
                   "note": "Đáp án mẫu mâu thuẫn với đặc tả đề, cần giảng viên rà soát"} for s in ordered]
        return VerifyResult("unverifiable", None, chk.canon(ref), None, note,
                            checks, [s["step_id"] for s in ordered], source, note)
    checks = [_check_step(s, chk, ref, i == len(ordered) - 1) for i, s in enumerate(ordered)]
    ids = [c["step_id"] for c in checks if c["status"] == "unverifiable"]
    if ref is None:
        return VerifyResult("unverifiable", None, None, None, note or "Không có đáp án chuẩn kiểm được bằng SymPy",
                            checks, ids, None, note)
    ans = _compare(chk, ref, student_final or (_step_text(ordered[-1]) if ordered else None))
    equal = {"verified_correct": True, "verified_incorrect": False}.get(ans.status)
    return VerifyResult(ans.status, equal, ans.canonical_expected, ans.canonical_student, ans.parse_error,
                        checks, ids, source, note)
