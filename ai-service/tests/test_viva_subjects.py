"""A03: viva questions stay in the right subject and topic, whatever Gemini does."""

import logging

import httpx
import pytest

import question_bank
import viva_logic
from errors import ai_timeout
from fakes import FakeGemini, grade_out, ocr_ok, viva_out
from gemini_client import (
    LinearAlgebraSpecOut,
    LinearAlgebraTier2Out,
    LinearAlgebraVivaOut,
    NamedMatrix,
    RubricOut,
    Tier1Out,
)

LIM2 = r"\lim_{(x,y)\to(0,0)}\frac{x^2y^2}{x^2+y^2}"


def gen_body(subject="linear_algebra", problem=r"\text{Tìm hạng của ma trận } A", skills=(), **kw):
    return {"session_id": "s", "submission_id": "b", "question_id": "q", "subject": subject,
            "skill_ids": list(skills), "problem_latex": problem, "verify_status": "unverifiable",
            "confirmed_steps": [{"step_id": "s1", "order": 1, "latex": "r(A)=2", "sympy_candidate": "2"}], **kw}


def eval_body(**kw):
    return {"session_id": "s", "tier": 2, "question_id": "q", "subject": "linear_algebra", "skill_ids": [],
            "prompt_text": "Giải hệ", "student_answer_text": "x=1, y=2", "expected_answer_sympy": "x=1, y=2", **kw}


def la_viva(expected="[[3,4]]", prompt=r"\text{Tính } AB", tier1="Vì sao nhân được hai ma trận này?"):
    return LinearAlgebraVivaOut(
        tier1=Tier1Out(target_step_id="s1", question_type="condition_check", prompt_text=tier1,
                       rubric=[RubricOut(description="Số cột bằng số hàng", max_score=1)]),
        tier2=LinearAlgebraTier2Out(
            mutation_type="change_assumption", prompt_latex=prompt, verify_type="matrix_op",
            problem_spec=LinearAlgebraSpecOut(expr="A*B", matrices=[
                NamedMatrix(name="A", rows=[["1", "2"]]), NamedMatrix(name="B", rows=[["1", "0"], ["1", "2"]])]),
            expected_answer_sympy=expected))


@pytest.mark.parametrize("fake", [None, FakeGemini(raise_exc=ai_timeout()), FakeGemini(viva=viva_out())],
                         ids=["no-key", "gemini-error", "calculus-answer"])
@pytest.mark.parametrize("subject,problem,skills,prefix", [
    ("linear_algebra", r"\text{Tìm hạng của ma trận } A", [], "la.bank.rank."),
    ("linear_algebra", r"\text{Chứng minh } f \text{ là song ánh}", [], "la.bank."),
    ("linear_algebra", r"A=\begin{pmatrix}1&2\\2&4\end{pmatrix}", ["la.determinant.expand"], "la.bank.determinant."),
    ("calculus_1", LIM2, [], "calc1.review.limit2."),
    ("calculus_1", "Xét giới hạn sau", ["calc1.limit2.squeeze"], "calc1.review.limit2."),
    ("calculus_1", r"\lim_{\substack{x\to0\\y\to0}}\frac{xy}{x+y}", [], "calc1.review.limit2."),
])
def test_generate_stays_on_topic(client, headers, use_gemini, fake, subject, problem, skills, prefix):
    use_gemini(fake)
    for i in range(6):
        r = client.post("/v1/viva/generate", headers=headers,
                        json={**gen_body(subject, problem, skills), "session_id": f"s{i}"})
        d = r.json()["data"]
        assert d["tier2"]["bank_item_id"].startswith(prefix)
        assert d["tier1"]["source"] == "template_fallback" and "Hôpital" not in d["tier1"]["prompt_text"]
        assert d["tier2"]["sympy_precheck_status"] == ("skipped" if "limit2" in prefix else "passed")


def test_generate_linear_algebra_ai_question_is_prechecked(client, headers, use_gemini):
    body = gen_body(problem=r"\text{Tính tích ma trận } AB")
    for out, source, reason in [
        (la_viva(), "ai_generated", None),
        (la_viva(expected="[[3,5]]"), "verified_bank_fallback", "sympy_precheck_mismatch"),
        (la_viva(expected="nhân hàng với cột"), "verified_bank_fallback", "sympy_precheck_unverifiable"),
        (la_viva(prompt=r"\text{Tính } \int x dx"), "verified_bank_fallback", "topic_mismatch"),
    ]:
        use_gemini(FakeGemini(viva=out))
        t2 = client.post("/v1/viva/generate", json=body, headers=headers).json()["data"]["tier2"]
        assert (t2["source"], t2["fallback_reason"], t2["verify_type"]) == (source, reason, "matrix_op")


def test_one_variable_topics_are_unchanged():
    assert viva_logic.infer_topic(None, ["calc1.limit.lhopital_condition"]) == "limit"
    assert viva_logic.infer_topic(None, [], r"\lim_{x\to0}\frac{\sin x}{x}") == "limit"
    assert viva_logic.infer_topic("rank", [], "") is None
    assert {it["topic"] for it in question_bank.items_for_topic(None)} == set(question_bank.TOPICS)


@pytest.mark.parametrize("kw,prefix", [
    ({"verify_type": "linear_system"}, "la.bank.linear_system."),
    ({"verify_type": "other", "prompt_text": "Giải thích"}, "la.bank."),
    ({"subject": "calculus_1", "verify_type": "limit", "prompt_text": LIM2}, "calc1.review.limit2."),
    ({"subject": "calculus_1", "verify_type": "other", "prompt_text": "Giải thích",
      "question_id": question_bank.TWO_VARIABLE[0]["question_id"]}, "calc1.review.limit2."),
])
def test_tier3_stays_on_topic(client, headers, use_gemini, kw, prefix):
    use_gemini(FakeGemini(grade=grade_out(score=0.5, awards={"r1": 0.6})))
    body = eval_body(expected_answer_sympy=None, student_answer_text="Em nghĩ vậy", **kw)
    d = client.post("/v1/viva/evaluate", json=body, headers=headers).json()["data"]
    assert d["should_trigger_tier3"] is True
    assert d["tier3_question"]["bank_item_id"].startswith(prefix)
    assert d["tier3_question"]["question_id"] != body["question_id"]


@pytest.mark.parametrize("answer,status,verdict", [
    ("y=2, x=1", "verified_correct", "pass"), ("x=2, y=1", "verified_incorrect", "fail")])
def test_evaluate_linear_algebra_without_gemini(client, headers, use_gemini, answer, status, verdict):
    use_gemini(None)
    d = client.post("/v1/viva/evaluate", json=eval_body(student_answer_text=answer), headers=headers).json()["data"]
    assert (d["sympy_status"], d["verdict"], d["grader"]) == (status, verdict, "sympy_only")


def test_two_variable_item_is_graded_with_its_own_rubric(client, headers, use_gemini):
    item = question_bank.TWO_VARIABLE[0]
    use_gemini(FakeGemini(grade=grade_out(score=0.0, awards={"r1": 0.6, "r2": 0.4})))
    d = client.post("/v1/viva/evaluate", headers=headers, json=eval_body(
        subject="calculus_1", question_id=item["question_id"], prompt_text=item["prompt_latex"],
        expected_answer_sympy=None, student_answer_text="y=0 cho 0, y=x cho 1/2")).json()["data"]
    assert (d["rubric_score"], d["sympy_status"], d["grader"]) == (1.0, "unverifiable", "gemini_only")


def test_ocr_matrix_candidates_do_not_need_a_check(client, headers, use_gemini, monkeypatch):
    out = ocr_ok()
    out.steps[0].sympy_candidate, out.steps[1].sympy_candidate = "[[1,0],[1/2,1]]", "x=1-t, y=t"
    use_gemini(FakeGemini(ocr=out))
    monkeypatch.setattr("main.fetch_image", lambda url: (b"x", "image/png"))
    body = {"submission_id": "s", "question_id": "q", "subject": "linear_algebra", "problem_latex": "A",
            "image_url": "https://example.com/a.png"}
    steps = client.post("/v1/ocr/parse", json=body, headers=headers).json()["data"]["steps"]
    assert [s["needs_user_check"] for s in steps] == [False, False]


def test_signed_url_is_not_logged(client, headers, use_gemini, monkeypatch, caplog):
    real = httpx.Client
    monkeypatch.setattr("image_fetcher.httpx.Client", lambda **kw: real(
        transport=httpx.MockTransport(lambda req: httpx.Response(403)), **kw))
    monkeypatch.setattr("image_fetcher._assert_public_host", lambda host: None)
    use_gemini(FakeGemini())
    body = {"submission_id": "s", "question_id": "q", "subject": "linear_algebra", "problem_latex": "A",
            "image_url": "https://example.com/a.png?token=SECRET-TOKEN"}
    with caplog.at_level(logging.INFO):
        assert client.post("/v1/ocr/parse", json=body, headers=headers).status_code >= 400
    assert "SECRET-TOKEN" not in caplog.text
