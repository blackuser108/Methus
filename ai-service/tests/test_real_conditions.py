import pytest

import question_bank


@pytest.mark.parametrize(("answer", "status"), [
    (r"m \in \mathbb{R} \setminus \{-2, 2\}", "verified_correct"),
    ("m != -2 và m != 2", "verified_correct"),
    ("m² - 4 ≠ 0", "verified_correct"),
    ("m != 2", "verified_incorrect"),
    ("m ≠ -2 hoặc m ≠ 2", "verified_incorrect"),
    ("n != 2", "unverifiable"),
    ("(2m-4)/(2m-4) = 1", "unverifiable"),
])
def test_real_parameter_condition(client, headers, answer, status):
    result = client.post("/v1/verify/sympy", headers=headers, json={
        "submission_id": "condition", "question_id": "q1", "subject": "linear_algebra",
        "problem_latex": "Tìm điều kiện để ma trận khả nghịch", "verify_type": "condition",
        "problem_spec": {"variable": "m", "condition": "m^2-4 != 0"},
        "expected_answer": "m != 2 and m != -2", "student_final_answer": answer, "confirmed_steps": [],
    })
    assert result.status_code == 200, result.text
    data = result.json()["data"]
    assert data["overall_status"] == status


def test_condition_bank_works_in_viva_without_gemini(client, headers, use_gemini):
    use_gemini(None)
    generated = client.post("/v1/viva/generate", headers=headers, json={
        "session_id": "s1", "submission_id": "a1", "question_id": "q1", "subject": "linear_algebra",
        "skill_ids": [], "problem_latex": "Tìm điều kiện để ma trận khả nghịch", "confirmed_steps": [],
        "verify_status": "unverifiable", "verify_type": "condition",
    })
    assert generated.status_code == 200, generated.text
    tier2 = generated.json()["data"]["tier2"]
    assert tier2["verify_type"] == "condition"
    item = question_bank.get_item(tier2["question_id"])
    answer = "m ∈ {0,1}" if item["key"].endswith("002") else "m ∈ ℝ \\ {-2,2}"
    evaluated = client.post("/v1/viva/evaluate", headers=headers, json={
        "session_id": "s1", "tier": 2, "question_id": tier2["question_id"], "subject": "linear_algebra",
        "skill_ids": [], "prompt_text": tier2["prompt_latex"], "student_answer_text": answer,
        "prior_tier1_verdict": "fail",
    })
    assert evaluated.status_code == 200, evaluated.text
    data = evaluated.json()["data"]
    assert data["sympy_status"] == "verified_correct"
    assert data["should_trigger_tier3"] and data["tier3_question"]["verify_type"] == "condition"
    assert data["tier3_question"]["question_id"] != tier2["question_id"]


def test_interval_boundaries_match_conjunction(client, headers):
    data = {
        "submission_id": "interval", "question_id": "q1", "subject": "linear_algebra",
        "problem_latex": "Điều kiện của tham số", "verify_type": "condition",
        "problem_spec": {"variable": "m"}, "expected_answer": "-1 < m <= 2", "confirmed_steps": [],
    }
    for answer, correct in [(r"m \in \left(-1;2\right]", True), ("m ∈ [-1;2]", False)]:
        result = client.post("/v1/verify/sympy", headers=headers, json={**data, "student_final_answer": answer})
        assert result.status_code == 200, result.text
        assert result.json()["data"]["is_final_equivalent"] is correct
