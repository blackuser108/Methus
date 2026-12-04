import pytest

from sympy_verifier import (
    ExpressionParseError,
    UnsafeExpressionError,
    check_answer,
    compute_reference,
    safe_parse,
    verify_submission,
)


@pytest.mark.parametrize(
    "expected,student,vtype",
    [
        ("-1/6", "-0.1666667", "limit"),
        ("-1/6", "-1/6", "limit"),
        ("2*x", "x+x", "derivative"),
        ("2*x*sin(x) + x**2*cos(x)", "x*(2*sin(x) + x*cos(x))", "derivative"),
        ("x**3/3", "x^3/3 + C", "integral"),
        ("x**3/3 + C", "x**3/3 + 5", "integral"),
        ("(x - 1)*exp(x)", "x*exp(x) - exp(x) + C1", "integral"),
        ("log(x)", "ln(abs(x)) + 7", "integral"),
        ("oo", "inf", "limit"),
        ("oo", "infinity", "limit"),
        ("-oo", "-inf", "limit"),
        ("exp(2)", "e^2", "limit"),
        ("-sin(x)", "-sin x", "derivative"),
    ],
)
def test_equivalent_answers_are_correct(expected, student, vtype):
    r = check_answer(expected, student, vtype)
    assert r.status == "verified_correct", (r.note, r.parse_error)


@pytest.mark.parametrize(
    "expected,student,vtype",
    [
        ("-1/6", "1/6", "limit"),
        ("-1/6", "-0.17", "limit"),
        ("2*x", "x**2", "derivative"),
        ("x**3/3", "x**3/3 + x", "integral"),
        ("oo", "-oo", "limit"),
        ("oo", "0", "limit"),
    ],
)
def test_wrong_answers_are_incorrect(expected, student, vtype):
    assert check_answer(expected, student, vtype).status == "verified_incorrect"


def test_definite_integral_does_not_accept_constant_offset():
    spec = {"expr": "2*x", "variable": "x", "lower": "0", "upper": "1"}
    assert check_answer("1", "1", "integral", spec).status == "verified_correct"
    assert check_answer("1", "2", "integral", spec).status == "verified_incorrect"
    assert check_answer("1", "1 + C", "integral", spec).status == "verified_incorrect"


@pytest.mark.parametrize(
    "student",
    [
        "suy ra giới hạn tồn tại theo định lý kẹp",
        "Áp dụng L'Hôpital",
        "(1+",
        "x +* 2",
        "",
        None,
    ],
)
def test_unparseable_or_qualitative_is_unverifiable(student):
    r = check_answer("-1/6", student, "limit")
    assert r.status == "unverifiable"


@pytest.mark.parametrize(
    "payload",
    [
        '__import__("os").system("echo hacked")',
        "eval('1+1')",
        "exec('x')",
        "(1).__class__",
        "x.__class__.__bases__",
        "lambda: 1",
        "open('/etc/passwd')",
        "getattr(x, 'y')",
        "Symbol('x').evalf",
    ],
)
def test_malicious_input_is_blocked(payload):
    with pytest.raises((UnsafeExpressionError, ExpressionParseError)):
        safe_parse(payload)
    assert check_answer("1", payload, "other").status == "unverifiable"


def test_resource_exhaustion_is_bounded():
    assert check_answer("1", "9**9**9", "other").status == "unverifiable"
    assert check_answer("1", "2**100000", "other").status == "unverifiable"
    assert check_answer("1", "1" * 40, "other").status == "unverifiable"


def test_compute_reference_calculus_1():
    assert str(compute_reference("limit", {"expr": "(sin(x) - x)/x**3", "point": "0"})) == "-1/6"
    assert str(compute_reference("limit", {"expr": "(cos(x)-x)/x**3", "point": "0", "direction": "+"})) == "oo"
    assert str(compute_reference("derivative", {"expr": "x**3", "order": 2})) == "6*x"
    assert str(compute_reference("derivative", {"expr": "exp(2*x)*cos(x)", "at": "0"})) == "2"
    assert str(compute_reference("integral", {"expr": "x**2", "lower": "0", "upper": "1"})) == "1/3"


def test_verify_submission_with_steps():
    steps = [
        {"step_id": "s1", "order": 1, "sympy_candidate": None},
        {"step_id": "s2", "order": 2, "sympy_candidate": "Limit((cos(x) - 1)/(3*x**2), x, 0) = -1/6"},
    ]
    spec = {"expr": "(sin(x) - x)/x**3", "variable": "x", "point": "0", "direction": "+-"}
    res = verify_submission("limit", spec, "-1/6", "-1/6", steps)
    assert res.overall_status == "verified_correct"
    assert res.is_final_equivalent is True
    assert res.unverifiable_step_ids == ["s1"]
    assert {c["step_id"]: c["status"] for c in res.step_checks} == {"s1": "unverifiable", "s2": "verified_correct"}


def test_verify_detects_wrong_equality_step():
    steps = [{"step_id": "s1", "order": 1, "sympy_candidate": "Derivative(x**2*sin(x), x) = 2*x*cos(x)"}]
    res = verify_submission("derivative", {"expr": "x**2*sin(x)"}, "", "2*x*cos(x)", steps)
    assert res.step_checks[0]["status"] == "verified_incorrect"
    assert res.overall_status == "verified_incorrect"
    assert res.reference_source == "problem_spec"


def test_verify_final_answer_falls_back_to_last_step():
    steps = [{"step_id": "s1", "order": 1, "sympy_candidate": "Integral(x**2, (x, 0, 1)) = 1/3"}]
    res = verify_submission("integral", {}, "1/3", None, steps)
    assert res.overall_status == "verified_correct"


def test_expected_vs_problem_spec_mismatch_warning():
    res = verify_submission("limit", {"expr": "(sin(x)-x)/x**3", "point": "0"}, "1/6", "1/6", [])
    assert "CẢNH BÁO" in (res.reference_note or "")


# ---------------------------------------------------------------- via HTTP
def _verify_body(**kw):
    body = {"submission_id": "11111111-1111-4111-8111-111111111111", "subject": "calculus_1",
            "verify_type": "limit", "problem_spec": {}, "expected_answer": "-1/6",
            "student_final_answer": "-1/6", "confirmed_steps": []}
    body.update(kw)
    return body


def test_http_verify_equivalent_decimal(client, headers):
    r = client.post("/v1/verify/sympy", json=_verify_body(student_final_answer="-0.1666667"), headers=headers)
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["overall_status"] == "verified_correct" and d["is_final_equivalent"] is True


def test_http_verify_qualitative_is_200_unverifiable(client, headers):
    body = _verify_body(verify_type="other", student_final_answer="suy ra giới hạn tồn tại theo định lý kẹp",
                        confirmed_steps=[{"step_id": "s1", "order": 1,
                                          "latex": r"\text{Áp dụng định lý kẹp}", "sympy_candidate": None}])
    r = client.post("/v1/verify/sympy", json=body, headers=headers)
    assert r.status_code == 200
    j = r.json()
    assert j["ok"] is True and j["error"] is None
    assert j["data"]["overall_status"] == "unverifiable"
    assert j["data"]["is_final_equivalent"] is None
    assert j["data"]["unverifiable_step_ids"] == ["s1"]
    assert j["data"]["parse_error"]


def test_http_verify_syntax_error_and_malicious_is_200_unverifiable(client, headers):
    for bad in ("(1+", '__import__("os").system("dir")', "eval(1)"):
        body = _verify_body(student_final_answer=bad,
                            confirmed_steps=[{"step_id": "s1", "order": 1, "latex": "x", "sympy_candidate": bad}])
        r = client.post("/v1/verify/sympy", json=body, headers=headers)
        assert r.status_code == 200, r.text
        assert r.json()["ok"] is True
        assert r.json()["data"]["overall_status"] == "unverifiable"


def test_http_verify_integral_plus_c(client, headers):
    body = _verify_body(verify_type="integral", problem_spec={"expr": "x*exp(x)", "variable": "x"},
                        expected_answer="(x-1)*exp(x)", student_final_answer="x*e^x - e^x + C")
    d = client.post("/v1/verify/sympy", json=body, headers=headers).json()["data"]
    assert d["overall_status"] == "verified_correct"


def test_http_verify_limit_inf(client, headers):
    body = _verify_body(problem_spec={"expr": "(cos(x)-x)/x**3", "point": "0", "direction": "+"},
                        expected_answer="oo", student_final_answer="inf")
    d = client.post("/v1/verify/sympy", json=body, headers=headers).json()["data"]
    assert d["overall_status"] == "verified_correct"


def test_http_verify_wrong_answer(client, headers):
    d = client.post("/v1/verify/sympy", json=_verify_body(student_final_answer="1/6"), headers=headers).json()["data"]
    assert d["overall_status"] == "verified_incorrect" and d["is_final_equivalent"] is False
