"""Security helpers: API-key check, PII scrubbing, untrusted-data fencing."""

import hmac
import re
from typing import Optional

from config import get_settings
from errors import unauthorized

_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_PHONE = re.compile(r"(?<!\d)(?:\+?84|0)(?:[\s.\-]?\d){9,10}(?!\d)")
_LONG_ID = re.compile(r"(?<![\d.])\d{8,12}(?![\d.])")  # MSSV-like digit runs
_LABELLED = re.compile(
    r"(?im)\b(h[oọ]\s*(v[aà]\s*)?t[eê]n|full\s*name|mssv|m[aã]\s*s[oố]\s*sinh\s*vi[eê]n|student\s*id|email|l[oớ]p)\s*[:：][^\n]*"
)


def require_api_key(provided: Optional[str]) -> None:
    expected = get_settings().ai_service_key
    if not expected or not provided:
        raise unauthorized()
    if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise unauthorized()


def scrub_pii(text: Optional[str]) -> Optional[str]:
    """Remove obvious PII before anything is sent to Gemini or echoed back."""
    if not text:
        return text
    out = _LABELLED.sub("[đã ẩn thông tin cá nhân]", text)
    out = _EMAIL.sub("[email đã ẩn]", out)
    out = _PHONE.sub("[sđt đã ẩn]", out)
    out = _LONG_ID.sub("[mã số đã ẩn]", out)
    return out


_FENCE_TAG = re.compile(r"</?\s*untrusted[^>]*>", re.IGNORECASE)


def fence_untrusted(label: str, text: Optional[str], max_len: int = 4000) -> str:
    """Wrap untrusted content in tags the model is told never to obey."""
    body = scrub_pii(text or "") or ""
    body = _FENCE_TAG.sub("", body)[:max_len]
    return f'<untrusted kind="{label}">\n{body}\n</untrusted>'
