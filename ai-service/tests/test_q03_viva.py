import pytest

import viva_logic
from question_bank import REVIEWED_Q03_TOPICS, get_item


@pytest.mark.parametrize("subject,topic", [
    (subject, topic) for subject, topics in REVIEWED_Q03_TOPICS.items() for topic in sorted(topics)
])
def test_q03_variant_and_followup_are_distinct_and_have_a_rubric(client, headers, use_gemini, subject, topic):
    use_gemini(None)
    common = {"subject": subject, "skill_ids": [f"q03.{topic}"], "session_id": "q03"}
    answer = client.post("/v1/viva/generate", headers=headers, json={
        **common, "submission_id": "submission", "question_id": "exam",
        "problem_latex": "Đề đã có rubric riêng.", "confirmed_steps": [], "verify_status": "verified_correct",
    })
    assert answer.status_code == 200
    variant = answer.json()["data"]["tier2"]
    assert variant["bank_item_id"].startswith(f"q03.review.{topic}.")
    assert variant["fallback_reason"] == "q03_reviewed_topic"
    assert variant["expected_answer_sympy"] is None
    assert get_item(variant["question_id"])["rubric"][0]["max_score"] == 1

    evaluation = {
        **common, "tier": 2, "question_id": variant["question_id"], "prompt_text": variant["prompt_latex"],
        "student_answer_text": "", "verify_type": "other", "prior_tier1_verdict": "pass",
    }
    answer = client.post("/v1/viva/evaluate", headers=headers, json=evaluation)
    assert answer.status_code == 200
    followup = answer.json()["data"]["tier3_question"]
    assert followup["bank_item_id"].startswith(f"q03.review.{topic}.")
    assert followup["question_id"] != variant["question_id"]
    assert followup["prompt_latex"] != variant["prompt_latex"]


def test_hint_is_scoped_to_the_correct_subject():
    assert viva_logic.infer_topic(None, ["q03.complex"], "Tính đạo hàm", "calculus_1") == "derivative"
    assert viva_logic.infer_topic(None, ["q03.domain"], "Tính định thức", "linear_algebra") == "determinant"
    assert viva_logic.infer_topic(None, ["la.condition"], "Tìm m để A khả nghịch", "linear_algebra") == "condition"
