"""CSRF protection for cookie-authenticated requests (double-submit token).

At login the API sets a readable `rp_csrf` cookie next to the HttpOnly session cookie.
Every state-changing request that authenticates with the session COOKIE must echo that
value in the `X-CSRF-Token` header. Bearer-token requests (mobile) are exempt: browsers
never attach an Authorization header on their own. SameSite=Lax cookies already block
most cross-site posts; this is the second layer.
"""

from __future__ import annotations

import hmac

from starlette.requests import HTTPConnection

from app.auth.accounts import SESSION_COOKIE, SESSION_COOKIE_SECURE

CSRF_COOKIE = "rp_csrf"
CSRF_HEADER = "x-csrf-token"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def csrf_ok(connection: HTTPConnection, method: str) -> bool:
    """True unless this is a cookie-authenticated unsafe request without a matching token."""
    if method.upper() in SAFE_METHODS:
        return True
    if connection.headers.get("authorization", "").lower().startswith("bearer "):
        return True
    has_session_cookie = SESSION_COOKIE in connection.cookies or (
        SESSION_COOKIE_SECURE in connection.cookies
    )
    if not has_session_cookie:
        return True
    cookie = connection.cookies.get(CSRF_COOKIE, "")
    header = connection.headers.get(CSRF_HEADER, "")
    return bool(cookie) and hmac.compare_digest(cookie, header)
