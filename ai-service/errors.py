"""Standardised service errors -> {ok:false, data:null, error:{...}} envelope."""

from typing import Optional


class ServiceError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        http_status: int = 500,
        retryable: bool = False,
        fallback_action: str = "retry",
        internal_detail: Optional[str] = None,
    ):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status
        self.retryable = retryable
        self.fallback_action = fallback_action
        self.internal_detail = internal_detail  # logged only, never returned

    def to_envelope(self) -> dict:
        return {
            "ok": False,
            "data": None,
            "error": {
                "code": self.code,
                "message": self.message,
                "retryable": self.retryable,
                "fallback_action": self.fallback_action,
            },
        }


def unauthorized() -> ServiceError:
    return ServiceError(
        "UNAUTHORIZED",
        "Thiếu hoặc sai X-AI-Service-Key.",
        http_status=401,
        retryable=False,
        fallback_action="contact_admin",
    )


def ocr_blurry(detail: Optional[str] = None) -> ServiceError:
    return ServiceError(
        "OCR_IMAGE_BLURRY",
        detail or "Ảnh quá mờ hoặc thiếu sáng, chưa đọc rõ công thức. Hãy chụp lại hoặc gõ tay lời giải.",
        http_status=422,
        retryable=True,
        fallback_action="ask_retake_or_manual_edit",
    )


def ocr_no_math(detail: Optional[str] = None) -> ServiceError:
    return ServiceError(
        "OCR_NO_MATH_FOUND",
        detail or "Không tìm thấy bài toán/lời giải trong ảnh. Hãy chụp đúng phần bài làm hoặc gõ tay.",
        http_status=422,
        retryable=True,
        fallback_action="ask_retake_or_manual_edit",
    )


def image_fetch_failed(reason: str) -> ServiceError:
    return ServiceError(
        "IMAGE_FETCH_FAILED",
        f"Không tải được ảnh từ image_url: {reason}. Hãy tạo lại Signed URL rồi thử lại.",
        http_status=422,
        retryable=True,
        fallback_action="retry",
    )


def ai_timeout() -> ServiceError:
    return ServiceError(
        "AI_UPSTREAM_TIMEOUT",
        "Dịch vụ AI phản hồi quá thời gian chờ, vui lòng thử lại.",
        http_status=504,
        retryable=True,
        fallback_action="retry",
    )


def ai_rate_limited() -> ServiceError:
    return ServiceError(
        "AI_RATE_LIMITED",
        "Dịch vụ AI đang quá tải (rate limit), vui lòng thử lại sau ít giây.",
        http_status=429,
        retryable=True,
        fallback_action="retry",
    )


def ai_upstream_error(detail: Optional[str] = None) -> ServiceError:
    return ServiceError(
        "AI_UPSTREAM_ERROR",
        "Dịch vụ AI trả lỗi không mong đợi, vui lòng thử lại.",
        http_status=502,
        retryable=True,
        fallback_action="retry",
        internal_detail=detail,
    )


def ai_not_configured() -> ServiceError:
    return ServiceError(
        "AI_NOT_CONFIGURED",
        "AI Service chưa được cấu hình GEMINI_API_KEY.",
        http_status=503,
        retryable=False,
        fallback_action="contact_admin",
    )
