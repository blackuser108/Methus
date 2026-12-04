import main
from conftest import assert_error_envelope
from errors import image_fetch_failed
from fakes import FakeGemini, ocr_ok
from gemini_client import OcrOut


def _ocr_body(**kw):
    body = {
        "submission_id": "11111111-1111-4111-8111-111111111111",
        "question_id": "33333333-3333-4333-8333-333333333333",
        "subject": "calculus_1",
        "problem_latex": r"\lim_{x \to 0} \frac{\sin x - x}{x^3}",
        "image_url": "https://example.supabase.co/storage/v1/object/sign/sub/demo.png?token=abc",
    }
    body.update(kw)
    return body


def test_ocr_parse_ok_and_scrubs_pii(client, headers, use_gemini, monkeypatch):
    monkeypatch.setattr(main, "fetch_image", lambda url: (b"\x89PNG\r\n\x1a\nfake", "image/png"))
    use_gemini(FakeGemini(ocr=ocr_ok(low_conf=True)))
    r = client.post("/v1/ocr/parse", json=_ocr_body(), headers=headers)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["ocr_status"] == "ok"
    assert len(d["steps"]) == 2
    assert d["steps"][0]["needs_user_check"] is False
    assert d["steps"][1]["needs_user_check"] is True
    assert "Nguyễn Văn A" not in (d["steps"][0]["text_note"] or "")
    assert d["quality_warning"] is not None


def test_ocr_blurry_returns_422_envelope(client, headers, use_gemini, monkeypatch):
    monkeypatch.setattr(main, "fetch_image", lambda url: (b"\x89PNG\r\n\x1a\nfake", "image/png"))
    use_gemini(FakeGemini(ocr=OcrOut(image_quality="blurry", steps=[])))
    err = assert_error_envelope(client.post("/v1/ocr/parse", json=_ocr_body(), headers=headers), 422, "OCR_IMAGE_BLURRY")
    assert err["fallback_action"] == "ask_retake_or_manual_edit"


def test_ocr_no_math_returns_422_envelope(client, headers, use_gemini, monkeypatch):
    monkeypatch.setattr(main, "fetch_image", lambda url: (b"\x89PNG\r\n\x1a\nfake", "image/png"))
    use_gemini(FakeGemini(ocr=OcrOut(image_quality="no_math", steps=[])))
    err = assert_error_envelope(client.post("/v1/ocr/parse", json=_ocr_body(), headers=headers), 422, "OCR_NO_MATH_FOUND")
    assert err["fallback_action"] == "ask_retake_or_manual_edit"


def test_ocr_image_fetch_failed_envelope(client, headers, use_gemini, monkeypatch):
    monkeypatch.setattr(main, "fetch_image", lambda url: (_ for _ in ()).throw(image_fetch_failed("HTTP 403")))
    use_gemini(FakeGemini(ocr=ocr_ok()))
    err = assert_error_envelope(client.post("/v1/ocr/parse", json=_ocr_body(), headers=headers), 422, "IMAGE_FETCH_FAILED")
    assert err["retryable"] is True


def test_ocr_blocks_http_and_private_host(client, headers, use_gemini):
    use_gemini(FakeGemini(ocr=ocr_ok()))
    r1 = client.post("/v1/ocr/parse", json=_ocr_body(image_url="http://example.com/a.png"), headers=headers)
    assert_error_envelope(r1, 422, "IMAGE_FETCH_FAILED")
    r2 = client.post("/v1/ocr/parse", json=_ocr_body(image_url="https://127.0.0.1/a.png"), headers=headers)
    assert_error_envelope(r2, 422, "IMAGE_FETCH_FAILED")
