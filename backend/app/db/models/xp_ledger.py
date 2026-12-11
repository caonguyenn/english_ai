"""XP ledger for idempotent, auditable XP awards."""
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from uuid import UUID

from app.db.base import Base, UUIDPrimaryKey


class XpLedger(UUIDPrimaryKey, Base):
    """Idempotent XP event log. UNIQUE(source_type, source_id) prevents double-awards.

    source_type examples: "class_complete", "grammar_correct", "word_unlock"
    source_id: session_id, exercise_id, word_unlock_id as string
    """
    __tablename__ = "xp_ledger"
    __table_args__ = (UniqueConstraint("source_type", "source_id", name="uq_xp_ledger_source"),)

    student_id: Mapped[UUID] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True, nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
