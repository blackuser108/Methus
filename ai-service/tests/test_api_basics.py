def test_health_ok(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["data"]["service"] == "methus-ai"
    assert body["error"] is None


def test_missing_key_returns_401_envelope(client, assert_error=None):
    from conftest import assert_error_envelope

    r = client.post("/v1/verify/sympy", json={})
    err = assert_error_envelope(r, 401, "UNAUTHORIZED")
    assert err["retryable"] is False


def test_wrong_key_returns_401_envelope(client):
    from conftest import assert_error_envelope

    for path in ("/v1/ocr/parse", "/v1/verify/sympy", "/v1/viva/generate", "/v1/viva/evaluate"):
        r = client.post(path, json={}, headers={"X-AI-Service-Key": "wrong"})
        assert_error_envelope(r, 401, "UNAUTHORIZED")


def test_invalid_body_returns_422_envelope(client, headers):
    from conftest import assert_error_envelope

    r = client.post("/v1/verify/sympy", json={"submission_id": "x"}, headers=headers)
    err = assert_error_envelope(r, 422, "INVALID_REQUEST")
    assert err["fallback_action"] == "fix_request"


def test_unknown_route_envelope(client):
    from conftest import assert_error_envelope

    assert_error_envelope(client.get("/nope"), 404, "NOT_FOUND")


def test_production_without_key_rejects_everything(client, monkeypatch):
    from conftest import assert_error_envelope

    monkeypatch.delenv("AI_SERVICE_KEY", raising=False)
    monkeypatch.setenv("APP_ENV", "production")
    r = client.post("/v1/verify/sympy", json={}, headers={"X-AI-Service-Key": "dev-secret-key"})
    assert_error_envelope(r, 401, "UNAUTHORIZED")


def test_pii_fields_are_ignored_not_echoed(client, headers):
    body = {
        "submission_id": "sub-1", "subject": "calculus_1", "verify_type": "limit",
        "expected_answer": "-1/6", "student_final_answer": "-1/6",
        "student_name": "Nguyễn Văn A", "email": "a@student.edu.vn", "mssv": "20211234",
    }
    r = client.post("/v1/verify/sympy", json=body, headers=headers)
    assert r.status_code == 200
    text = r.text
    assert "Nguyễn" not in text and "a@student" not in text and "20211234" not in text
