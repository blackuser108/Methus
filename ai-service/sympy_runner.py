"""Isolated subprocess worker for SymPy verification (A05).

Design goals
------------
* Hard-kill timed-out SymPy computations via OS process termination (proc.kill()),
  so heavy expressions never linger in background threads or wedge subsequent requests.
* Zero /dev/shm requirement (uses plain stdin/stdout JSON lines) -> works identically on
  Windows dev machines, Linux/Docker/Cloud Run, and Vercel Python Serverless.
* Warm persistent worker pool (max 2 processes) so normal requests pay zero spawn cost;
  only timed-out workers are killed and lazily replaced on the next request.
* Safe fallback to thread mode if SYMPY_ISOLATION=thread or if a restricted sandbox raises OSError.
"""

from __future__ import annotations

import atexit
import json
import logging
import os
import queue
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import asdict, is_dataclass
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("methus.sympy_runner")

_AI_DIR = Path(__file__).resolve().parent
_WORKER_POOL_SIZE = 2
_IDLE_WORKERS: list[_SubprocessWorker] = []
_POOL_READY = threading.Condition()
_CREATED_SLOTS = 0
_THREAD_FALLBACK = ThreadPoolExecutor(max_workers=4, thread_name_prefix="sympy-fallback")

# Whitelisted callables that the isolated worker process is allowed to invoke.
_TASK_KEYS: dict[tuple[str, str], str] = {
    ("sympy_verifier", "_check_answer_impl"): "calc_check",
    ("sympy_verifier", "_verify_impl"): "calc_verify",
    ("linear_algebra", "check"): "la_check",
    ("linear_algebra", "verify"): "la_verify",
    ("linear_algebra", "is_parseable"): "la_parseable",
}


class _SubprocessWorker:
    """Single warm Python subprocess speaking newline-delimited JSON over stdio."""

    def __init__(self) -> None:
        env = {
            **os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8",
            "METHUS_DISABLE_DOTENV": "1",
        }
        self.proc = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--worker"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            cwd=str(_AI_DIR),
            env=env,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        self.pid = self.proc.pid
        self._out_q: queue.Queue[str | None] = queue.Queue()
        self._reader = threading.Thread(target=self._pump_stdout, daemon=True)
        self._reader.start()

    def _pump_stdout(self) -> None:
        assert self.proc.stdout is not None
        try:
            for line in self.proc.stdout:
                self._out_q.put(line)
        except Exception:
            pass
        finally:
            self._out_q.put(None)

    def alive(self) -> bool:
        return self.proc.poll() is None

    def call(self, task: str, args: list[Any], timeout: float) -> dict[str, Any]:
        if not self.alive() or self.proc.stdin is None:
            raise RuntimeError("SymPy worker is not running")
        payload = json.dumps({"task": task, "args": args}, ensure_ascii=False)
        try:
            self.proc.stdin.write(payload + "\n")
            self.proc.stdin.flush()
        except OSError as exc:
            self.kill()
            raise RuntimeError(f"SymPy worker write failed: {type(exc).__name__}") from None
        try:
            raw = self._out_q.get(timeout=timeout)
        except queue.Empty:
            self.kill()
            raise FutureTimeout("SymPy worker timed out and was terminated") from None
        if raw is None:
            self.kill()
            raise RuntimeError("SymPy worker exited unexpectedly")
        return json.loads(raw)

    def kill(self) -> None:
        try:
            if self.proc.poll() is None:
                self.proc.kill()
                self.proc.wait(timeout=2.0)
        except Exception:
            pass
        for stream in (self.proc.stdin, self.proc.stdout):
            if stream is not None:
                try:
                    stream.close()
                except Exception:
                    pass


_LAST_WORKER_PID: int | None = None
_ACTIVE_WORKERS: set[_SubprocessWorker] = set()


def last_worker_pid() -> int | None:
    """Return PID of the most recently used worker (useful in diagnostics/tests)."""
    return _LAST_WORKER_PID


def _acquire_worker(deadline: float) -> _SubprocessWorker:
    global _CREATED_SLOTS
    while True:
        with _POOL_READY:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise FutureTimeout("Timed out waiting for a SymPy worker")
            if _IDLE_WORKERS:
                worker = _IDLE_WORKERS.pop()
            elif _CREATED_SLOTS < _WORKER_POOL_SIZE:
                _CREATED_SLOTS += 1
                break
            else:
                _POOL_READY.wait(remaining)
                continue
        if worker.alive():
            return worker
        _discard_slot(worker)

    try:
        worker = _SubprocessWorker()
    except Exception:
        with _POOL_READY:
            _CREATED_SLOTS -= 1
            _POOL_READY.notify()
        raise
    with _POOL_READY:
        _ACTIVE_WORKERS.add(worker)
    return worker


def _release_worker(worker: _SubprocessWorker) -> None:
    if worker.alive():
        with _POOL_READY:
            if worker in _ACTIVE_WORKERS:
                _IDLE_WORKERS.append(worker)
                _POOL_READY.notify()
            return
    _discard_slot(worker)


def _discard_slot(worker: _SubprocessWorker) -> None:
    global _CREATED_SLOTS
    worker.kill()
    with _POOL_READY:
        if worker in _ACTIVE_WORKERS:
            _ACTIVE_WORKERS.discard(worker)
            _CREATED_SLOTS -= 1
            _POOL_READY.notify()


def shutdown_workers() -> None:
    """Terminate all idle/active SymPy worker subprocesses cleanly."""
    global _CREATED_SLOTS
    with _POOL_READY:
        workers = list(_ACTIVE_WORKERS)
        _IDLE_WORKERS.clear()
        _ACTIVE_WORKERS.clear()
        _CREATED_SLOTS = 0
        _POOL_READY.notify_all()
    for worker in workers:
        worker.kill()


atexit.register(shutdown_workers)


def _reconstruct(task: str, value: Any) -> Any:
    if task in ("calc_check", "la_check"):
        from sympy_verifier import AnswerCheck

        return AnswerCheck(**value)
    if task in ("calc_verify", "la_verify"):
        from sympy_verifier import VerifyResult

        return VerifyResult(**value)
    return value


def run_isolated(fn: Callable[..., Any], args: tuple[Any, ...], kwargs: dict[str, Any],
                 timeout: float, mode: str = "process") -> Any:
    """Run a SymPy task with strict wall-clock timeout and hard OS process kill."""
    global _LAST_WORKER_PID
    task = _TASK_KEYS.get((getattr(fn, "__module__", ""), getattr(fn, "__name__", "")))
    if mode != "process" or task is None or kwargs:
        fut = _THREAD_FALLBACK.submit(fn, *args, **kwargs)
        return fut.result(timeout=timeout)

    deadline = time.monotonic() + timeout
    try:
        worker = _acquire_worker(deadline)
    except OSError as exc:
        log.warning("Subprocess isolation unavailable (%s); falling back to thread pool", type(exc).__name__)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise FutureTimeout("Timed out starting a SymPy worker") from None
        fut = _THREAD_FALLBACK.submit(fn, *args, **kwargs)
        return fut.result(timeout=remaining)

    _LAST_WORKER_PID = worker.pid
    try:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise FutureTimeout("Timed out starting a SymPy worker")
        resp = worker.call(task, list(args), remaining)
    except FutureTimeout:
        _discard_slot(worker)
        raise
    except Exception:
        _discard_slot(worker)
        raise
    else:
        _release_worker(worker)

    if not resp.get("ok"):
        raise RuntimeError(resp.get("error") or "SymPy worker error")
    return _reconstruct(task, resp.get("value"))


# --------------------------------------------------------------------------- worker entrypoint
def _dispatch_in_worker(task: str, args: list[Any]) -> Any:
    import linear_algebra
    import sympy_verifier

    dispatch = {
        "calc_check": sympy_verifier._check_answer_impl,
        "calc_verify": sympy_verifier._verify_impl,
        "la_check": linear_algebra.check,
        "la_verify": linear_algebra.verify,
        "la_parseable": linear_algebra.is_parseable,
    }
    fn = dispatch[task]
    out = fn(*args)
    return asdict(out) if is_dataclass(out) else out


def _worker_main() -> int:
    if str(_AI_DIR) not in sys.path:
        sys.path.insert(0, str(_AI_DIR))
    # Pre-import SymPy & modules once per worker lifetime so calls stay fast (~ms).
    import linear_algebra  # noqa: F401
    import sympy_verifier  # noqa: F401

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            value = _dispatch_in_worker(req["task"], req["args"])
            reply = {"ok": True, "value": value}
        except Exception as exc:
            reply = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    if "--worker" in sys.argv:
        raise SystemExit(_worker_main())
