"""Application settings, loaded from environment variables and the repo-root `.env`.

Real environment variables always win over `.env` values.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# apps/api/src/app/config.py -> repo root is 4 levels above this file's directory.
REPO_ROOT = Path(__file__).resolve().parents[4]

AppEnv = Literal["development", "test", "staging", "production"]
AuthMode = Literal["dev_local", "accounts"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ---- App ----
    app_env: AppEnv = "development"
    auth_mode: AuthMode = "dev_local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # ---- Data stores ----
    database_url: str = "postgresql+asyncpg://rp:rp_dev_password@127.0.0.1:5432/rewards"
    test_database_url: str = "postgresql+asyncpg://rp:rp_dev_password@127.0.0.1:5432/rewards_test"
    redis_url: str = "redis://127.0.0.1:6379/0"

    # ---- Email protection ----
    email_enc_master_key: SecretStr | None = None
    email_enc_key_version: int = Field(default=1, ge=1)
    # Older master keys kept for decryption during key rotation: "1:<key>,2:<key>".
    email_enc_previous_keys: SecretStr | None = None
    email_index_key: SecretStr | None = None

    # ---- Sessions ----
    session_secret: SecretStr | None = None
    session_ttl_days: int = Field(default=30, ge=1, le=365)
    verify_email_ttl_hours: int = Field(default=24, ge=1, le=168)
    reset_password_ttl_minutes: int = Field(default=60, ge=5, le=1440)

    # ---- Moderation ----
    # Open merchant-coding reports from this many people (same merchant, card and
    # category) flag the group as "surfaced" at the top of the admin queue.
    merchant_report_threshold: int = Field(default=3, ge=1, le=100)

    # ---- Web app (links in emails) ----
    web_base_url: str = "http://localhost:3000"

    # ---- HTTP ----
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000"]
    )
    max_request_bytes: int = Field(default=1_048_576, ge=1024)

    # ---- Mail ----
    mail_host: str = "127.0.0.1"
    mail_port: int = 1025
    mail_username: str = ""
    mail_password: SecretStr = SecretStr("")
    mail_use_tls: bool = False
    mail_from: str = "Rewards Planner <no-reply@rewards-planner.local>"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [o.strip().rstrip("/") for o in value.split(",") if o.strip()]
        return value

    @property
    def is_production_like(self) -> bool:
        return self.app_env in ("staging", "production")


@lru_cache
def get_settings() -> Settings:
    return Settings()
