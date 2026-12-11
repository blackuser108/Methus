"""Runtime configuration, read from environment on every call (test friendly)."""

import os
from dataclasses import dataclass
from pathlib import Path

_DOTENV_LOADED = False


def load_dotenv_once() -> None:
    """Load ai-service/.env for local dev. Never overrides real env vars."""
    global _DOTENV_LOADED
    if _DOTENV_LOADED or os.getenv("METHUS_DISABLE_DOTENV") == "1":
        return
    _DOTENV_LOADED = True
    env_path = Path(__file__).resolve().parent / ".env"
    if env_path.exists():
        try:
            from dotenv import load_dotenv

            load_dotenv(env_path, override=False)
        except ImportError:  # python-dotenv is optional at runtime
            pass


def _bool(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class Settings:
    app_env: str
    ai_service_key: str | None
    gemini_api_keys: tuple[str, ...]
    gemini_model: str
    gemini_timeout_sec: float
    image_max_bytes: int
    image_fetch_timeout_sec: float
    allow_http_image_urls: bool
    allow_private_image_hosts: bool
    image_allowed_hosts: tuple[str, ...]
    ocr_confidence_threshold: float
    sympy_timeout_sec: float
    sympy_isolation_mode: str

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


def get_settings() -> Settings:
    load_dotenv_once()
    keys: list[str] = []
    for raw in (os.getenv("GEMINI_API_KEY", ""), os.getenv("GEMINI_API_KEYS", "")):
        for k in raw.split(","):
            k = k.strip().strip('"').strip("'")
            if k and k not in keys:
                keys.append(k)

    app_env = os.getenv("APP_ENV", "development").strip().lower()
    service_key = os.getenv("AI_SERVICE_KEY") or None
    if service_key is None and app_env != "production":
        service_key = "dev-secret-key"  # local dev only; production MUST set AI_SERVICE_KEY

    hosts = tuple(
        h.strip().lower()
        for h in os.getenv("IMAGE_URL_ALLOWED_HOSTS", "").split(",")
        if h.strip()
    )
    return Settings(
        app_env=app_env,
        ai_service_key=service_key,
        gemini_api_keys=tuple(keys),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip(),
        gemini_timeout_sec=_float("GEMINI_TIMEOUT_SEC", 45.0),
        image_max_bytes=int(_float("IMAGE_MAX_BYTES", 8 * 1024 * 1024)),
        image_fetch_timeout_sec=_float("IMAGE_FETCH_TIMEOUT_SEC", 10.0),
        allow_http_image_urls=_bool("ALLOW_HTTP_IMAGE_URLS", False),
        allow_private_image_hosts=_bool("ALLOW_PRIVATE_IMAGE_HOSTS", False),
        image_allowed_hosts=hosts,
        ocr_confidence_threshold=_float("OCR_CONFIDENCE_THRESHOLD", 0.85),
        sympy_timeout_sec=_float("SYMPY_TIMEOUT_SEC", 6.0),
        sympy_isolation_mode=os.getenv("SYMPY_ISOLATION", "process").strip().lower() or "process",
    )
