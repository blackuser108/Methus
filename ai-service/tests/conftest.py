import os
import sys
from pathlib import Path

# Isolate tests from the developer's real .env / keys.
os.environ["METHUS_DISABLE_DOTENV"] = "1"
os.environ["AI_SERVICE_KEY"] = "test-key"
os.environ["GEMINI_API_KEY"] = ""
os.environ["GEMINI_API_KEYS"] = ""
os.environ["GROQ_API_KEY"] = ""
os.environ["GROQ_API_KEYS"] = ""
os.environ.pop("APP_ENV", None)

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402

HEADERS = {"X-AI-Service-Key": "test-key"}


@pytest.fixture
def client():
    return TestClient(main.app, raise_server_exceptions=False)


@pytest.fixture
def headers():
    return dict(HEADERS)


@pytest.fixture
def use_gemini(monkeypatch):
    """Install a fake Gemini client into main.get_gemini."""

    def _install(fake):
        monkeypatch.setattr(main, "get_gemini", lambda: fake)
        return fake

    return _install


def assert_error_envelope(resp, status: int, code: str):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert body["ok"] is False
    assert body["data"] is None
    err = body["error"]
    assert err["code"] == code
    assert set(err) == {"code", "message", "retryable", "fallback_action"}
    assert isinstance(err["message"], str) and err["message"]
    return err
