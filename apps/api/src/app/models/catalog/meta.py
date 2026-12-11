from __future__ import annotations

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin


class DataAttribution(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """One credited third-party source. Powers the "Data sources & credits" page.

    Seeded by `carddata seed` from card-data/upstream/manifest.json + ATTRIBUTION.md.
    """

    __tablename__ = "data_attributions"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    upstream_name: Mapped[str] = mapped_column(String(200))
    repo_url: Mapped[str] = mapped_column(String(500))
    copyright_holder: Mapped[str | None] = mapped_column(String(300))
    license: Mapped[str] = mapped_column(String(100))
    license_url: Mapped[str | None] = mapped_column(String(500))
    commit_sha: Mapped[str | None] = mapped_column(String(64))
    what_was_used: Mapped[str] = mapped_column(Text)
    modified: Mapped[bool] = mapped_column(default=True)
    notes: Mapped[str | None] = mapped_column(Text)
