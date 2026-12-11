"""A05 tests: SymPy subprocess timeout isolation, non-blocking recovery, and output clarity."""

import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError

import pytest

from fastapi.testclient import TestClient

import app as vercel_app
import sympy_runner
from fakes import FakeGemini, grade_out


# A genuinely slow symbolic integration that exceeds a short timeout (~0.35s) in SymPy
# while passing our safe parser guards (bounded tree, valid symbols).
HEAVY_EXPR = "sin(x**3 + x) / (x**4 + x**2 + 1)"


def test_ac5_heavy_sympy_timeout_kills_worker_and_does_not_block_next_requests(headers, monkeypatch):
    monkeypatch.setenv("SYMPY_ISOLATION", "process")
    monkeypatch.setenv("PYTHONIOENCODING", "cp1252")
    client = TestClient(vercel_app.app, raise_server_exceptions=False)

    # 1. Warm up worker and record its OS PID.
    warm = client.post("/v1/verify/sympy", headers=headers, json={
        "submission_id": "a05-warm", "subject": "calculus_1", "verify_type": "limit",
        "problem_spec": {"expr": "(sin(x) - x)/x**3", "variable": "x", "point": "0"},
        "expected_answer": "-1/6", "student_final_answer": "-0.1666667", "confirmed_steps": [],
    })
    assert warm.status_code == 200 and warm.json()["data"]["overall_status"] == "verified_correct"
    pid_before = sympy_runner.last_worker_pid()
    assert pid_before is not None

    # 2. Trigger 5 consecutive heavy timeouts (> pool size 2 & old thread pool size 4).
    monkeypatch.setenv("SYMPY_TIMEOUT_SEC", "0.25")
    for idx in range(5):
        t0 = time.perf_counter()
        r = client.post("/v1/verify/sympy", headers=headers, json={
            "submission_id": f"a05-heavy-{idx}", "subject": "calculus_1", "verify_type": "integral",
            "problem_spec": {"expr": HEAVY_EXPR, "variable": "x"},
            "expected_answer": "", "student_final_answer": "x", "confirmed_steps": [],
        })
        elapsed = time.perf_counter() - t0
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True and body["error"] is None
        d = body["data"]
        assert d["overall_status"] == "unverifiable"
        assert d["is_final_equivalent"] is None
        assert d["parse_error"] == "SymPy timeout"
        assert elapsed < 3.0, f"Timed-out request #{idx} hung for {elapsed:.2f}s"

    # 3. Restore normal timeout and prove the very next request is fast and uses a fresh worker PID.
    monkeypatch.setenv("SYMPY_TIMEOUT_SEC", "6.0")
    t0 = time.perf_counter()
    after = client.post("/v1/verify/sympy", headers=headers, json={
        "submission_id": "a05-after", "subject": "calculus_1", "verify_type": "limit",
        "problem_spec": {"expr": "(sin(x) - x)/x**3", "variable": "x", "point": "0"},
        "expected_answer": "-1/6", "student_final_answer": "-1/6", "confirmed_steps": [],
    })
    recovery_sec = time.perf_counter() - t0
    assert after.status_code == 200 and after.json()["data"]["overall_status"] == "verified_correct"
    assert recovery_sec < 3.0, f"Subsequent request blocked for {recovery_sec:.2f}s"
    assert sympy_runner.last_worker_pid() != pid_before


def test_waiters_obey_deadlines_and_can_fill_a_discarded_slot():
    sympy_runner.shutdown_workers()
    first = sympy_runner._acquire_worker(time.monotonic() + 3)
    second = sympy_runner._acquire_worker(time.monotonic() + 3)
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            with pytest.raises(TimeoutError):
                pool.submit(sympy_runner._acquire_worker, time.monotonic() + 0.1).result(timeout=1)
            waiting = pool.submit(sympy_runner._acquire_worker, time.monotonic() + 3)
            sympy_runner._discard_slot(first)
            replacement = waiting.result(timeout=2)
            assert replacement is not first and replacement.alive()
            sympy_runner._release_worker(replacement)
    finally:
        sympy_runner.shutdown_workers()


def test_ac5_thread_isolation_mode_fallback_works(headers, monkeypatch):
    monkeypatch.setenv("SYMPY_ISOLATION", "thread")
    client = TestClient(vercel_app.app, raise_server_exceptions=False)
    r = client.post("/v1/verify/sympy", headers=headers, json={
        "submission_id": "a05-thread", "subject": "linear_algebra", "verify_type": "condition",
        "problem_spec": {"variable": "m", "condition": "m^2 - 4 != 0"},
        "expected_answer": "m != -2 và m != 2", "student_final_answer": r"m \in \mathbb{R} \setminus \{-2, 2\}",
        "confirmed_steps": [],
    })
    assert r.status_code == 200
    assert r.json()["data"]["overall_status"] == "verified_correct"


def test_ac6_meta_and_fallback_clarity(client, headers, use_gemini):
    r_meta = client.get("/v1/meta", headers=headers)
    assert r_meta.status_code == 200
    meta = r_meta.json()["data"]
    assert meta["sympy_isolation_mode"] in ("process", "thread")
    assert "condition" in meta["supported_verify_types"]

    # When Gemini is unavailable, /v1/viva/generate explicitly flags fallback sources & reason
    use_gemini(None)
    r_gen = client.post("/v1/viva/generate", headers=headers, json={
        "session_id": "s-meta", "submission_id": "sub-meta", "question_id": "q-meta",
        "subject": "linear_algebra", "skill_ids": ["la.condition"],
        "problem_latex": r"\text{Tìm } m \text{ để ma trận khả nghịch}",
        "confirmed_steps": [{"step_id": "s1", "order": 1, "latex": "m^2 - 4 != 0"}],
        "verify_status": "verified_correct",
    })
    assert r_gen.status_code == 200
    gen = r_gen.json()["data"]
    assert gen["tier1"]["source"] == "template_fallback"
    assert gen["tier2"]["source"] == "verified_bank_fallback"
    assert gen["tier2"]["fallback_reason"] == "gemini_not_configured"
    assert gen["tier2"]["verify_type"] == "condition"

    # Unverifiable evaluation always keeps normalized_score=None (never 0)
    use_gemini(FakeGemini(grade=grade_out(score=0.8)))
    r_blank = client.post("/v1/viva/evaluate", headers=headers, json={
        "session_id": "s-meta", "tier": 1, "question_id": "q-meta",
        "subject": "linear_algebra", "skill_ids": ["la.condition"],
        "prompt_text": "Giải thích điều kiện", "student_answer_text": "",
    })
    assert r_blank.status_code == 200
    ev = r_blank.json()["data"]
    assert ev["verdict"] == "unverifiable" and ev["normalized_score"] is None
