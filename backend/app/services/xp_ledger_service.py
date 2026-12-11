"""XP ledger service: idempotent XP awards via INSERT ... ON CONFLICT DO NOTHING.

The ledger's UNIQUE(source_type, source_id) guarantees one award per source even under
concurrent requests. Helpers never commit or roll back — the caller owns the transaction,
so a duplicate award never discards the caller's other pending writes.
"""
from uuid import UUID

from sqlalchemy import Update, update
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session as SyncSession

from app.db.models.student import Student
from app.db.models.xp_ledger import XpLedger


def _ledger_insert(student_id: UUID, source_type: str, source_id: str, amount: int) -> Insert:
    return (
        insert(XpLedger)
        .values(student_id=student_id, source_type=source_type, source_id=source_id, amount=amount)
        .on_conflict_do_nothing(index_elements=["source_type", "source_id"])
        .returning(XpLedger.id)
    )


def _increment(student_id: UUID, amount: int) -> Update:
    # Atomic in-SQL increment — no read-modify-write, no lost updates
    return update(Student).where(Student.id == student_id).values(xp_total=Student.xp_total + amount)


async def award_xp_async(
    db: AsyncSession, student_id: UUID, source_type: str, source_id: str, amount: int
) -> int:
    """Award XP once per (source_type, source_id). Returns amount awarded (0 if duplicate)."""
    if amount <= 0:
        return 0
    inserted = await db.execute(_ledger_insert(student_id, source_type, source_id, amount))
    if inserted.scalar_one_or_none() is None:
        return 0
    await db.execute(_increment(student_id, amount))
    return amount


def award_xp_sync(
    db: SyncSession, student_id: UUID, source_type: str, source_id: str, amount: int
) -> int:
    """Sync variant for Celery. Same semantics as award_xp_async."""
    if amount <= 0:
        return 0
    inserted = db.execute(_ledger_insert(student_id, source_type, source_id, amount))
    if inserted.scalar_one_or_none() is None:
        return 0
    db.execute(_increment(student_id, amount))
    return amount
