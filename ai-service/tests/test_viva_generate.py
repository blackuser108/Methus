import question_bank
from errors import ai_timeout
from fakes import FakeGemini, viva_out
from sympy_verifier import check_answer


def _gen_body(**kw):
    body = {
        "session_id": "22222222-2222-4222-8222-222222222222",
        "submission_id": "11111111-1111-4111-8111-111111111111",
        "question_id": "33333333-3333-4333-8333-333333333333",
        "subject": "calculus_1",
        "skill_ids": ["calc1.limit.lhopital_condition"],
        "problem_latex": r"\lim_{x \to 0} \frac{\sin x - x}{x^3}",
        "confirmed_steps": [
            {
                "step_id": "s1",
                "order": 1,
                "latex": r"\lim_{x \to 0} \frac{\sin x - x}{x^3} \text{ dạng } \frac{0}{0}",
                "sympy_candidate": None,
                "confidence": 0.95,
            },
            {
                "step_id": "s2",
                "order": 2,
                "latex": r"= \lim_{x \to 0} \frac{\cos x - 1}{3x^2} = -\frac{1}{6}",
                "sympy_candidate": "-1/6",
                "confidence": 0.9,
            },
        ],
        "verify_status": "verified_correct",
    }
    body.update(kw)
    return body


def test_verified_bank_items_all_pass_sympy():
    assert len(question_bank.BANK) >= 10
    for item in question_bank.BANK:
        chk = check_answer(None, item["expected_answer_sympy"], item["verify_type"], item["problem_spec"])
        assert chk.status == "verified_correct", (item["key"], chk.note, chk.parse_error)


def test_viva_generate_ai_passes_sympy_precheck(client, headers, use_gemini):
    use_gemini(FakeGemini(viva=viva_out(expected="oo")))
    r = client.post("/v1/viva/generate", json=_gen_body(), headers=headers)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["tier1"]["source"] == "ai_generated"
    assert d["tier1"]["target_step_id"] == "s2"
    assert abs(sum(c["max_score"] for c in d["tier1"]["rubric"]) - 1.0) < 1e-3
    assert d["tier2"]["source"] == "ai_generated"
    assert d["tier2"]["sympy_precheck_status"] == "passed"
    assert d["tier2"]["fallback_reason"] is None


def test_viva_generate_tier2_fallback_on_unparseable_ai_answer(client, headers, use_gemini):
    use_gemini(FakeGemini(viva=viva_out(expected="không tồn tại giới hạn này")))
    r = client.post("/v1/viva/generate", json=_gen_body(), headers=headers)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["tier2"]["source"] == "verified_bank_fallback"
    assert d["tier2"]["sympy_precheck_status"] == "passed"
    assert d["tier2"]["fallback_reason"] == "sympy_precheck_unverifiable"
    assert d["tier2"]["bank_item_id"].startswith("calc1.bank.limit.")


def test_viva_generate_tier2_fallback_on_wrong_ai_answer(client, headers, use_gemini):
    use_gemini(FakeGemini(viva=viva_out(expected="1/6")))
    r = client.post("/v1/viva/generate", json=_gen_body(), headers=headers)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["tier2"]["source"] == "verified_bank_fallback"
    assert d["tier2"]["fallback_reason"] == "sympy_precheck_mismatch"


def test_viva_generate_fallback_when_gemini_fails(client, headers, use_gemini):
    use_gemini(FakeGemini(raise_exc=ai_timeout()))
    r = client.post("/v1/viva/generate", json=_gen_body(), headers=headers)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["tier1"]["source"] == "template_fallback"
    assert d["tier2"]["source"] == "verified_bank_fallback"
    assert d["tier2"]["fallback_reason"] == "gemini_ai_upstream_timeout"
