"""Build the configured AuthProvider (and enforce the dev_local startup guard)."""

from __future__ import annotations

from app.auth.accounts import AccountsAuthProvider
from app.auth.base import AuthProvider
from app.auth.dev_local import DevLocalAuthProvider, assert_dev_local_allowed, warn_dev_local_active
from app.auth.session_store import SqlSessionStore
from app.config import Settings


def build_auth_provider(settings: Settings) -> AuthProvider:
    assert_dev_local_allowed(settings)
    if settings.auth_mode == "dev_local":
        warn_dev_local_active()
        return DevLocalAuthProvider()
    return AccountsAuthProvider(store=SqlSessionStore())
