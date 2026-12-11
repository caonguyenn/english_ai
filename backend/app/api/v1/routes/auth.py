"""Auth routes — register, me, confirm-placement."""
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_student, get_db, get_token_claims
from app.db.models.module import Module
from app.db.models.student import Student
from app.schemas.auth import ConfirmPlacementRequest, StudentProfile
from app.services.student_service import StudentService

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=StudentProfile, status_code=201)
async def register(
    db: AsyncSession = Depends(get_db),
    claims: dict[str, Any] = Depends(get_token_claims),
) -> StudentProfile:
    """Create student row from Cognito JWT claims. Idempotent — safe to call multiple times."""
    existing = await StudentService.get_by_cognito_sub(db, claims["sub"])
    if existing:
        return StudentProfile.model_validate(existing)

    try:
        student = await StudentService.create_from_token(
            db,
            sub=claims["sub"],
            email=claims.get("email", ""),
            name=claims.get("name"),
        )
    except IntegrityError:
        # Race condition: two simultaneous register calls — re-fetch
        await db.rollback()
        student = await StudentService.get_by_cognito_sub(db, claims["sub"])
        if not student:
            raise HTTPException(status_code=500, detail="Registration failed")

    return StudentProfile.model_validate(student)


@router.get("/me", response_model=StudentProfile)
async def get_me(
    current: Student = Depends(get_current_student),
) -> StudentProfile:
    """Return authenticated student profile. No side effects."""
    return StudentProfile.model_validate(current)


@router.post("/confirm-placement", status_code=200)
async def confirm_placement(
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Confirm placement — module and band derived from latest placement audit row.

    Per C-G contract: body fields ignored; idempotent once placed; 409 if no placement audit.
    """
    from sqlalchemy import select, desc
    from app.db.models.level_audit import LevelAuditLog

    student = await db.get(Student, current.id)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    if student.placement_completed_at is not None:
        # handle_placement (WS tool) already applied the result — confirm is an idempotent ack.
        return {"status": "ok"}

    # Find latest audit row produced by a PLACEMENT session (not a regular level-up)
    from app.db.models.session import Session as SessionModel, SessionType
    audit_result = await db.execute(
        select(LevelAuditLog)
        .join(SessionModel, SessionModel.id == LevelAuditLog.session_id)
        .where(
            LevelAuditLog.student_id == student.id,
            SessionModel.session_type == SessionType.placement,
        )
        .order_by(desc(LevelAuditLog.created_at))
        .limit(1)
    )
    audit = audit_result.scalar_one_or_none()
    if not audit or audit.to_module_id is None:
        raise HTTPException(status_code=409, detail="No placement audit found")

    # Derive module and band from audit
    student.current_module_id = audit.to_module_id
    # Band is in evidence_json.placement_band
    placement_band = audit.evidence_json.get("placement_band", 3.0) if audit.evidence_json else 3.0
    student.placement_band = float(placement_band)
    student.placement_completed_at = datetime.now(tz=timezone.utc)
    await db.commit()

    return {"status": "ok"}
