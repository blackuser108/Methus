"""Download submission images from (Supabase) signed URLs with SSRF protection."""

import ipaddress
import socket
from urllib.parse import urlparse

import httpx

from config import get_settings
from errors import image_fetch_failed

_MAGIC = [
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
]


def sniff_mime(data: bytes) -> str | None:
    for magic, mime in _MAGIC:
        if data.startswith(magic):
            return mime
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:12] in (b"ftypheic", b"ftypheix", b"ftypmif1", b"ftyphevc"):
        return "image/heic"
    return None


def _host_allowed(host: str, allowed: tuple[str, ...]) -> bool:
    if not allowed:
        return True
    host = host.lower()
    for pattern in allowed:
        if pattern.startswith("*."):
            if host.endswith(pattern[1:]) or host == pattern[2:]:
                return True
        elif host == pattern:
            return True
    return False


def _assert_public_host(host: str) -> None:
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        raise image_fetch_failed("không phân giải được tên miền") from None
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise image_fetch_failed("địa chỉ ảnh trỏ tới mạng nội bộ (bị chặn)")


def fetch_image(url: str) -> tuple[bytes, str]:
    s = get_settings()
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http") or not parsed.hostname:
        raise image_fetch_failed("image_url không hợp lệ")
    if parsed.scheme == "http" and not s.allow_http_image_urls:
        raise image_fetch_failed("chỉ chấp nhận https")
    if not _host_allowed(parsed.hostname, s.image_allowed_hosts):
        raise image_fetch_failed("tên miền ảnh không nằm trong danh sách cho phép")
    if not s.allow_private_image_hosts:
        _assert_public_host(parsed.hostname)

    try:
        with httpx.Client(timeout=s.image_fetch_timeout_sec, follow_redirects=False) as client:
            with client.stream("GET", url) as resp:
                if resp.status_code != 200:
                    raise image_fetch_failed(f"máy chủ ảnh trả HTTP {resp.status_code} (URL có thể đã hết hạn)")
                buf = bytearray()
                for chunk in resp.iter_bytes():
                    buf += chunk
                    if len(buf) > s.image_max_bytes:
                        raise image_fetch_failed("ảnh vượt quá dung lượng cho phép")
    except httpx.TimeoutException:
        raise image_fetch_failed("hết thời gian tải ảnh") from None
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise image_fetch_failed(f"lỗi mạng ({type(exc).__name__})") from None

    data = bytes(buf)
    if not data:
        raise image_fetch_failed("ảnh rỗng")
    mime = sniff_mime(data)
    if mime is None:
        raise image_fetch_failed("tệp tải về không phải ảnh hỗ trợ (png/jpeg/webp/heic/gif)")
    return data, mime
