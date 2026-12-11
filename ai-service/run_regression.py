"""Single-command two-subject regression runner for Methus AI Service (A05).

Runs in one shot (100% offline, zero live Gemini calls):
1. Full pytest suite (Calculus 1 1-var & 2-var, Linear Algebra, 1-parameter `condition`,
   Q03 exams/variants, A04 Tier 3 / hard OCR / false-conclusion guards, A05 SymPy timeout isolation).
2. A04 offline dev-set evaluation (`eval_a04.py`).
3. Vercel entrypoint smoke check (`app.py`: /health, /v1/meta, /v1/verify/sympy).
4. Optional contract check against Long's `kiem-a02.py` if `../Methus-L03-Son.zip` exists locally.

Usage (from ai-service/):
    python run_regression.py
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parent


def _run_step(title: str, cmd: list[str], cwd: Path = ROOT) -> bool:
    print(f"\n=== {title} ===")
    res = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
    if res.stdout.strip():
        print(res.stdout.strip())
    if res.stderr.strip():
        print(res.stderr.strip())
    ok = res.returncode == 0
    print(f"[{('PASS' if ok else 'FAIL')}] {title} (exit={res.returncode})")
    return ok


def _check_vercel_entrypoint() -> bool:
    print("\n=== Vercel Entrypoint Smoke (ai-service/app.py) ===")
    env = {**os.environ, "METHUS_DISABLE_DOTENV": "1", "AI_SERVICE_KEY": "smoke-key"}
    code = (
        "import app; from fastapi.testclient import TestClient; "
        "c = TestClient(app.app); "
        "h = c.get('/health'); assert h.status_code == 200 and h.json()['ok'] is True; "
        "m = c.get('/v1/meta', headers={'X-AI-Service-Key': 'smoke-key'}); "
        "assert m.status_code == 200 and m.json()['data']['sympy_isolation_mode'] == 'process'; "
        "v = c.post('/v1/verify/sympy', headers={'X-AI-Service-Key': 'smoke-key'}, json={"
        "'submission_id':'smoke','subject':'linear_algebra','verify_type':'condition',"
        "'problem_spec':{'variable':'m','condition':'m^2-1!=0'},'expected_answer':'m!=-1 và m!=1',"
        "'student_final_answer':'m != 1 và m != -1','confirmed_steps':[]}); "
        "assert v.status_code == 200 and v.json()['data']['overall_status'] == 'verified_correct'; "
        "print('Vercel app.py smoke OK:', h.json()['version'], m.json()['data']['sympy_isolation_mode'])"
    )
    res = subprocess.run([sys.executable, "-c", code], cwd=str(ROOT), env=env, capture_output=True, text=True)
    if res.stdout.strip():
        print(res.stdout.strip())
    if res.stderr.strip():
        print(res.stderr.strip())
    ok = res.returncode == 0
    print(f"[{('PASS' if ok else 'FAIL')}] Vercel Entrypoint Smoke (exit={res.returncode})")
    return ok


def _check_l03_contract() -> bool:
    zip_path = REPO_ROOT / "Methus-L03-Son.zip"
    if not zip_path.exists():
        print("\n=== L03 Contract Check (kiem-a02.py) ===")
        print("[SKIP] Local Methus-L03-Son.zip not present on disk.")
        return True
    print("\n=== L03 Contract Check (kiem-a02.py) ===")
    with tempfile.TemporaryDirectory() as td:
        with zipfile.ZipFile(zip_path) as zf:
            for name in ("contract/kiem-a02.py", "contract/a02-cases.example.json"):
                zf.extract(name, td)
        script = Path(td) / "contract" / "kiem-a02.py"
        return _run_step("kiem-a02.py", [sys.executable, str(script), str(ROOT / "schemas.py")], cwd=REPO_ROOT)


def main() -> int:
    checks = [
        _run_step("Two-Subject Pytest Regression Suite", [sys.executable, "-m", "pytest", "-q"]),
        _run_step("A04 Offline Dev-Set Evaluation", [sys.executable, "eval_a04.py"]),
        _check_vercel_entrypoint(),
        _check_l03_contract(),
    ]
    all_ok = all(checks)
    print(f"\nOVERALL A05 REGRESSION: {'PASS' if all_ok else 'FAIL'}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
