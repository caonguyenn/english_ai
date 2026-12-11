"""Session business logic — create, end, XP cap, skill scores."""
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.models.module import Class, Module
from app.db.models.session import Session, SessionType, SkillScore
from app.db.models.student import Student
from app.schemas.session import SessionCreate, SessionPatch, SkillScoreCreate


class SessionService:
    @staticmethod
    async def create(db: AsyncSession, student_id: UUID, data: SessionCreate) -> Session:
        session = Session(
            student_id=student_id,
            class_id=data.class_id,
            topic_id=data.topic_id,
            session_type=SessionType(data.session_type),
            started_at=datetime.now(tz=timezone.utc),
        )
        db.add(session)
        await db.commit()
        await db.refresh(session)
        return session

    @staticmethod
    async def get(db: AsyncSession, session_id: UUID) -> Session | None:
        return await db.get(Session, session_id)

    @staticmethod
    async def end_session(
        db: AsyncSession, session: Session, data: SessionPatch
    ) -> Session:
        """Legacy end_session for client PATCH. Now deprecated; WS owns session end."""
        # SessionPatch only has ended_at field now (xp_awarded removed per C2 fix)
        # This is kept for backward compatibility but does minimal work
        return session


    @staticmethod
    async def complete_class_session(
        db: AsyncSession, session: Session
    ) -> dict:
        """Award class XP and mark a class session complete. Idempotent via XP ledger.

        The XP amount comes from the class definition (xp_reward) — never from the
        AI model. Re-calling is idempotent via XP ledger constraint.

        Returns: {"completed": bool, "xp_awarded": int, "class_title": str}
        """
        if session.class_id is None:
            return {"completed": False, "xp_awarded": 0, "class_title": ""}

        cls = await db.get(Class, session.class_id)
        if cls is None:
            return {"completed": False, "xp_awarded": 0, "class_title": ""}

        # Award XP via ledger (idempotent)
        from app.services.xp_ledger_service import award_xp_async
        xp_awarded = await award_xp_async(
            db,
            student_id=session.student_id,
            source_type="class_complete",
            source_id=str(session.id),
            amount=cls.xp_reward,
        )

        # Update session record
        if xp_awarded > 0:
            session.xp_awarded = cls.xp_reward
        if session.ended_at is None:
            session.ended_at = datetime.now(tz=timezone.utc)
        await db.commit()
        await db.refresh(session)

        # Phase 3: Update streak + check achievements (non-fatal)
        if xp_awarded > 0:
            try:
                from app.services import streak_service, achievement_service
                await streak_service.touch(db, session.student_id)
                await achievement_service.evaluate(db, session.student_id)
                await db.commit()
            except Exception as exc:
                import logging
                logging.getLogger(__name__).error("gamification hooks failed (non-fatal): %s", exc)

        return {
            "completed": True,
            "xp_awarded": xp_awarded if xp_awarded > 0 else session.xp_awarded,
            "class_title": cls.title,
        }

    @staticmethod
    async def add_skill_score(
        db: AsyncSession, session_id: UUID, data: SkillScoreCreate
    ) -> SkillScore:
        score = SkillScore(
            session_id=session_id,
            skill=data.skill,
            score=data.score,
            notes=data.notes,
            recorded_at=datetime.now(tz=timezone.utc),
        )
        db.add(score)
        await db.commit()
        await db.refresh(score)
        return score
