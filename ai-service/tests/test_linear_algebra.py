"""A03: linear algebra answer checking (cases taken from exam 501 unless noted)."""

import time

import pytest

from sympy_verifier import check_answer, verify_submission

OK, BAD, UNK = "verified_correct", "verified_incorrect", "unverifiable"

AXB = {"expr": "A**-1*C*B**-1",
       "matrices": {"A": [[2, 1], [1, 1]], "B": [[1, 2], [0, 1]], "C": [[3, 7], [2, 5]]}}
KER = {"kind": "kernel", "matrix": [[1, 0, 1], [0, 2, 0], [1, 0, 1]]}
IMG = {**KER, "kind": "image"}


def system(m):
    return {"matrix": [[m, 1, 1], [1, m, 1], [1, 1, m]], "rhs": [1, m, m * m], "variables": ["x", "y", "z"]}


# ---------------------------------------------------------------- AC1 matrices
@pytest.mark.parametrize("student,status", [
    ("[[1,0],[1,1]]", OK),
    ("Matrix([[1, 0], [1, 1]])", OK),
    ("X = [[2/2, 0], [1.0, 1]]", OK),
    ("[(1,0);(1,1)]", OK),
    ("[1,0;1,1]", OK),
    (r"X=\begin{pmatrix}1&0\\ \frac{2}{2}&1\end{pmatrix}", OK),
    ("[[1,1],[0,1]]", BAD),
    ("[[1,0,0],[1,1,0]]", BAD),
    ("[[1,0],[1]]", UNK),
    ("X = A^-1 C B^-1", UNK),
])
@pytest.mark.parametrize("expected", ["[[1,0],[1,1]]", ""])
def test_matrix_answer(student, status, expected):
    r = check_answer(expected, student, "matrix_op", AXB)
    assert r.status == status, (r.note, r.parse_error)


def test_matrix_decimal_tolerance():
    assert check_answer("[[1/3, 0]]", "[[0.3333333, 0]]", "matrix_op").status == OK
    assert check_answer("[[1/3, 0]]", "[[0.34, 0]]", "matrix_op").status == BAD


@pytest.mark.parametrize("spec", [
    {"expr": "A**-1", "matrices": {"A": [[1, 2], [2, 4]]}},  # singular
    {"expr": "A*B", "matrices": {"A": [[1, 2]], "B": [[1, 2]]}},  # shapes do not match
    {"expr": "__import__('os')", "matrices": {"A": [[1]]}},
    {"expr": "A**99", "matrices": {"A": [[1]]}},
    {"expr": "A", "matrices": {"A": "oops"}},
])
def test_bad_matrix_spec_is_unverifiable(spec):
    assert check_answer(None, "[[1]]", "matrix_op", spec).status == UNK


# ---------------------------------------------------------------- AC2 determinant, rank
@pytest.mark.parametrize("student,status", [
    ("m^2-3m+2", OK), ("(m-1)(m-2)", OK), ("det A = (m-1)*(m-2)", OK), ("(m-1)(m+2)", BAD), ("m != 1", UNK),
])
def test_determinant(student, status):
    spec = {"matrix": [[1, 1, 1], [1, 2, 4], [1, "m", "m**2"]]}
    assert check_answer("(m-1)(m-2)", student, "determinant", spec).status == status
    assert check_answer(None, student, "determinant", spec).status == status


@pytest.mark.parametrize("student,status", [("3", OK), ("r(A) = 3", OK), ("4", BAD), ("hạng lớn nhất", UNK)])
def test_rank(student, status):
    spec = {"matrix": [[(i + j) ** 2 for j in range(1, 5)] for i in range(1, 5)]}
    assert check_answer(None, student, "rank", spec).status == status


# ---------------------------------------------------------------- AC3 linear systems
@pytest.mark.parametrize("m,student,status", [
    (2, "(-3/4, 1/4, 9/4)", OK),
    (2, "x=-3/4, y=1/4, z=9/4", OK),
    (2, "z = 9/4; x = -0.75; y = 0.25", OK),
    (2, "(−0,75; 0,25; 2,25)", OK),
    (2, "(z, x, y) = (9/4, -3/4, 1/4)", OK),
    (2, r"\begin{cases}x=-\frac{3}{4}\\y=\frac14\\z=\dfrac{9}{4}\end{cases}", OK),
    (2, "S = {(-3/4, 1/4, 9/4)}", OK),
    (2, "(1/4, -3/4, 9/4)", BAD),
    (2, "vô nghiệm", BAD),
    (2, "vô số nghiệm", BAD),
    (2, "x = -3/4", UNK),
    (1, "x=1-s-t, y=s, z=t", OK),
    (1, "(a, b, 1-a-b)", OK),
    (1, "x = 1 - y - z", OK),
    (1, "x = 1 - y - z, y, z tùy ý", OK),
    (1, "{(1-2s-t, 2s, t) | s, t ∈ R}", OK),
    (1, "x = 1-s-t, y = s, z = t, s, t ∈ R", OK),
    (1, "x=1-t, y=t, z=0", BAD),
    (1, "(1, 0, 0)", BAD),
    (1, "vô số nghiệm", UNK),
    (1, "(t**2, 1-t**2, 0)", UNK),
    (-2, "vô nghiệm", OK),
    (-2, "Hệ phương trình vô nghiệm.", OK),
    (-2, "EmptySet", OK),
    (-2, r"\varnothing", OK),
    (-2, "(1, 1, 1)", BAD),
    (-2, "em nghĩ không phải vô nghiệm", UNK),
])
def test_linear_system(m, student, status):
    r = check_answer(None, student, "linear_system", system(m))
    assert r.status == status, (r.note, r.parse_error, r.canonical_student)


def test_linear_system_from_expected_text_only():
    assert check_answer("x=1, y=2", "y=2, x=1", "linear_system").status == OK
    assert check_answer("x=1, y=2", "(1, 2)", "linear_system").status == OK
    assert check_answer("x=1, y=2", "(2, 1)", "linear_system").status == BAD
    assert check_answer("x1=1-t, x2=t", "x_1 = s, x_2 = 1-s", "linear_system").status == OK
    # 'm' is a problem parameter, not a free unknown: never guess
    assert check_answer("x=m, y=1-m", "x=1-m, y=m", "linear_system").status == UNK


def test_system_with_symbolic_parameter_is_unverifiable():
    spec = {"matrix": [["m", 1], [1, "m"]], "rhs": [1, 1], "variables": ["x", "y"]}
    assert check_answer(None, "(1, 0)", "linear_system", spec).status == UNK


# ---------------------------------------------------------------- AC4 bases are not unique
@pytest.mark.parametrize("spec,expected,student,status", [
    (KER, "{(1,0,-1)}", "{(-2,0,2)}", OK),
    (KER, "{(1,0,-1)}", "(1;0;-1)", OK),
    (KER, "{(1,0,-1)}", "{(1,0,1)}", BAD),
    (KER, "{(1,0,-1)}", "{(t,0,-t)}", UNK),
    (IMG, "{(1,0,1),(0,1,0)}", "{(1,1,1),(1,-1,1)}", OK),
    (IMG, "{(1,0,1),(0,1,0)}", r"\left\{\begin{pmatrix}1\\0\\1\end{pmatrix},\begin{pmatrix}0\\2\\0\end{pmatrix}\right\}", OK),
    (IMG, "{(1,0,1),(0,1,0)}", "{(1,0,1),(2,0,2)}", BAD),
    (IMG, "{(1,0,1),(0,1,0)}", "{(1,0,1)}", BAD),
    (IMG, "{(1,0,1),(0,1,0)}", "{(1,0),(0,1)}", BAD),
])
def test_basis(spec, expected, student, status):
    for exp, sp in ((expected, None), (None, spec), (expected, spec)):
        r = check_answer(exp, student, "subspace_basis", sp)
        assert r.status == status, (exp, r.note, r.parse_error)


# ---------------------------------------------------------------- AC5 data shape used by the L03 package
@pytest.mark.parametrize("spec,answer,wrong", [
    ({"kind": "matrix_rank", "matrix": [[1, 3], [2, 6]]}, "1", "2"),
    ({"kind": "linear_system", "matrix": [[1, 1], [1, -1]], "rhs": [3, 1], "variables": ["x", "y"]}, "x=2, y=1", "x=1, y=2"),
])
def test_l03_spec_shape_with_verify_type_other(spec, answer, wrong):
    for vtype in ("other", "rank" if spec["kind"] == "matrix_rank" else "linear_system"):
        res = verify_submission(vtype, spec, answer, answer, [], subject="linear_algebra")
        assert res.overall_status == OK and "khớp" in res.reference_note
        assert verify_submission(vtype, spec, answer, wrong, [], subject="linear_algebra").overall_status == BAD


# ---------------------------------------------------------------- AC6 + steps
def test_equations_in_steps_are_not_treated_as_false_identities():
    steps = [
        {"step_id": "s1", "order": 1, "sympy_candidate": "2*x + y = 7"},
        {"step_id": "s2", "order": 2, "sympy_candidate": "4*(7-9) - 9*(5-9) + 16*(5-7) = -4"},
        {"step_id": "s3", "order": 3, "sympy_candidate": "2 + 2 = 5"},
        {"step_id": "s4", "order": 4, "sympy_candidate": "x=3, y=1"},
    ]
    spec = {"matrix": [[2, 1], [1, -1]], "rhs": [7, 2], "variables": ["x", "y"]}
    res = verify_submission("linear_system", spec, "", None, steps, subject="linear_algebra")
    assert [c["status"] for c in res.step_checks] == [UNK, OK, BAD, OK]
    assert res.overall_status == OK


def test_user_edited_latex_wins_over_stale_ocr_candidate():
    step = {"step_id": "s1", "order": 1, "latex": r"X=\begin{pmatrix}1&0\\1&1\end{pmatrix}",
            "sympy_candidate": "[[7,0],[1,1]]", "was_edited_by_user": True}
    assert verify_submission("matrix_op", AXB, "", None, [step]).overall_status == OK
    step["latex"] = "em sửa lại bằng lời"
    assert verify_submission("matrix_op", AXB, "", None, [step]).overall_status == UNK


@pytest.mark.parametrize("student", ["f không đơn ánh vì f(0)=f(3)", "{1+i, 2-i}", "", None, "[[", "((((", "]", "x=,", "="])
@pytest.mark.parametrize("vtype", ["matrix_op", "determinant", "rank", "linear_system", "subspace_basis", "other"])
def test_out_of_scope_is_unverifiable_never_wrong(student, vtype):
    exp = {"matrix_op": "[[1]]", "linear_system": "x=1", "subspace_basis": "{(1,0)}"}.get(vtype, "1")
    r = check_answer(exp, student, vtype, subject="linear_algebra")
    assert r.status == UNK and (r.parse_error or r.note)


def test_http_linear_algebra(client, headers):
    body = {"submission_id": "s", "subject": "linear_algebra", "verify_type": "subspace_basis", "problem_spec": KER,
            "expected_answer": "", "student_final_answer": "{(-2,0,2)}"}
    d = client.post("/v1/verify/sympy", json=body, headers=headers).json()["data"]
    assert d["overall_status"] == OK and d["reference_source"] == "problem_spec"
    for bad in ("chứng minh bằng lời", "[[1,2],[3]]", "__import__('os')"):
        r = client.post("/v1/verify/sympy", json={**body, "student_final_answer": bad}, headers=headers)
        assert r.status_code == 200 and r.json()["data"]["overall_status"] == UNK
        assert r.json()["data"]["parse_error"]


# ---------------------------------------------------------------- AC10 safety
@pytest.mark.parametrize("payload", [
    "[[__import__('os').system('dir'), 1]]", "x=eval('1')", "{(lambda: 1, 0)}", "[[9**9**9, 1]]",
    "[" * 400 + "]" * 400, "[[" + ",".join(["1"] * 200) + "]]", "(" * 700, "[[" + "1" * 40 + "]]",
    "[[Integral(exp(x**2), (x, 0, 1))]]", "x=" + "y, y=x" * 50,
])
def test_malicious_or_huge_input(payload):
    t0 = time.perf_counter()
    for vtype in ("matrix_op", "linear_system", "subspace_basis", "determinant"):
        assert check_answer("[[1]]" if vtype == "matrix_op" else "x=1" if vtype == "linear_system" else "1",
                            payload, vtype).status == UNK
    assert time.perf_counter() - t0 < 6


def test_huge_spec_is_unverifiable():
    big = [[1] * 50 for _ in range(50)]
    assert check_answer(None, "1", "determinant", {"matrix": big}).status == UNK
