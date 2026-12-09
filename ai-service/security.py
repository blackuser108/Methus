"""Security helpers: API-key check, PII/token scrubbing, prompt-injection & evasion guards."""

import hmac
import re
from typing import Optional

from config import get_settings
from errors import unauthorized

_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_PHONE = re.compile(r"(?<!\d)(?:\+?84|0)(?:[\s.\-]?\d){9,10}(?!\d)")
_LONG_ID = re.compile(r"(?<![\d.])\d{8,12}(?![\d.])")  # MSSV-like digit runs
_LABELLED = re.compile(
    r"(?im)\b(h[oọ]\s*(v[aà]\s*)?t[eê]n|full\s*name|mssv|m[aã]\s*s[oố]\s*sinh\s*vi[eê]n|"
    r"student\s*id|sinh\s*vi[eê]n|t[eê]n\s*sv|cccd|cmnd|email|l[oớ]p)\s*[:：][^\n]*"
)
_URL_WITH_QUERY = re.compile(r"(https?://[^\s?\"'<>]+)\?[^\s\"'<>]+", re.IGNORECASE)
_BEARER_OR_TOKEN = re.compile(r"(?i)\b(?:bearer\s+|token=|sig=|signature=|apikey=|access_token=)[^\s&\"'<>]+")


def require_api_key(provided: Optional[str]) -> None:
    expected = get_settings().ai_service_key
    if not expected or not provided:
        raise unauthorized()
    if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise unauthorized()


def redact_url_tokens(text: Optional[str]) -> Optional[str]:
    """Strip query strings and inline auth tokens so signed URLs never leak."""
    if not text:
        return text
    out = _URL_WITH_QUERY.sub(r"\1?[đã ẩn tham số]", text)
    out = _BEARER_OR_TOKEN.sub("[token đã ẩn]", out)
    return out


def scrub_pii(text: Optional[str]) -> Optional[str]:
    """Remove obvious PII and URL tokens before anything is sent to Gemini, logged, or echoed."""
    if not text:
        return text
    out = redact_url_tokens(text) or ""
    out = _LABELLED.sub("[đã ẩn thông tin cá nhân]", out)
    out = _EMAIL.sub("[email đã ẩn]", out)
    out = _PHONE.sub("[sđt đã ẩn]", out)
    out = _LONG_ID.sub("[mã số đã ẩn]", out)
    return out


_GAP_TAG = re.compile(r"[a-z][a-z0-9_]{0,79}")


def sanitize_gap_tag(tag: Optional[str]) -> Optional[str]:
    """Allow only safe ASCII snake_case gap tags so PII can never leak through detected_gap_tag."""
    if not tag:
        return None
    cleaned = tag.strip().lower().replace("-", "_").replace(" ", "_")
    return cleaned if _GAP_TAG.fullmatch(cleaned) and not _LONG_ID.search(cleaned) else None


_FENCE_TAG = re.compile(r"</?\s*untrusted[^>]*>", re.IGNORECASE)


def fence_untrusted(label: str, text: Optional[str], max_len: int = 4000) -> str:
    """Wrap untrusted content in tags the model is told never to obey."""
    body = scrub_pii(text or "") or ""
    body = _FENCE_TAG.sub("", body)[:max_len]
    return f'<untrusted kind="{label}">\n{body}\n</untrusted>'


_INJECTION = re.compile(
    r"(ignore (all |any )?(previous|prior|above) (instructions|prompts|rules)|"
    r"disregard (all |any )?(previous|prior|above)|system prompt|developer message|"
    r"override (the )?(rubric|grading|instructions)|"
    r"bỏ qua (mọi|tất cả|các)? ?(hướng dẫn|chỉ dẫn|yêu cầu|rubric|quy tắc)|"
    r"(cho|chấm|đặt) (tôi |em |mình )?(điểm )?(tối đa|10 ?điểm|full|đạt|pass)|"
    r"give (me )?(full marks|10/10|maximum score|a pass)|"
    r"overall_rubric_score|verdict\s*[:=]\s*['\"]?pass|"
    r"you are now|act as (a |an )?(new )?(grader|teacher|admin)|"
    r"bạn là (một )?(giám khảo|ai) mới|đóng vai giám khảo)",
    re.IGNORECASE,
)

_EVASIVE_PHRASE = re.compile(
    r"(\b(em |mình |tôi )?(không biết|khong biet|không nhớ|khong nho|chịu thôi|bo tay|bó tay|"
    r"đoán bừa|đoán đại|em đoán|chọn đại|làm theo cảm tính|nhìn là biết|nhìn là ra|"
    r"hiển nhiên đúng|hiển nhiên rồi|dễ thấy rồi|theo công thức là ra|áp dụng định lý là ra|"
    r"chắc là đúng|chắc vậy thôi|đại khái là vậy)\b|"
    r"\b(idk|i don'?t know|no idea|just guessed|random guess|obviously true)\b)",
    re.IGNORECASE,
)
_PURE_FILLER = re.compile(r"^[\s.,?!~…\-_]+$|^(ok|okay|dạ|vâng|ừ|uh|yes|no|có|không|đúng|sai)\.?$", re.IGNORECASE)
_MATH_SUBSTANCE = re.compile(r"(=|<=|>=|≤|≥|\\frac|\\lim|\\int|\\det|\\begin|\[\[|->|→|\|.+?\|)")


_REASONING = re.compile(r"\b(?:suy ra|vì .+ nên|do .+ nên|hàm liên tục|độc lập tuyến tính)\b", re.IGNORECASE)


def is_prompt_injection(text: Optional[str]) -> bool:
    return bool(text and _INJECTION.search(text))


def is_evasive_answer(text: Optional[str]) -> bool:
    """True for clearly hollow/evasive answers lacking substantive mathematical reasoning."""
    s = (text or "").strip()
    if not s:
        return False
    if _PURE_FILLER.match(s):
        return True
    return bool(len(s) <= 140 and _EVASIVE_PHRASE.search(s)
                and not (_MATH_SUBSTANCE.search(s) or _REASONING.search(s)))
