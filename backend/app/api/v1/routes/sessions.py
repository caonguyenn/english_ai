"""Session lifecycle routes — create, patch, scores, level-up."""
import json
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_student, get_db, require_internal
from app.db.models.session import Session
from app.db.models.student import Student
from app.schemas.session import (
    ClassCompleteRequest,
    InternalSessionEnd,
    InternalSkillScoreCreate,
    LevelUpRequest,
    MAX_TRANSCRIPT_SIZE,
    SessionCreate,
    SessionPatch,
    SessionResponse,
    SkillScoreCreate,
)
from app.services.level_up_service import LevelUpService
from app.services.session_service import SessionService
from app.services.student_service import StudentService

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.post("", response_model=SessionResponse, status_code=201)
async def create_session(
    body: SessionCreate,
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
) -> SessionResponse:
    if body.session_type == "placement" and current.placement_completed_at is not None:
        raise HTTPException(status_code=409, detail="Placement already completed")
    session = await SessionService.create(db, student_id=current.id, data=body)
    return SessionResponse.model_validate(session)


@router.get("/{session_id}", response_model=SessionResponse)
async def get_session(
    session_id: UUID,
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
) -> SessionResponse:
    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != current.id:
        raise HTTPException(status_code=403, detail="Access denied")
    return SessionResponse.model_validate(session)


@router.post(
    "/{session_id}/end",
    include_in_schema=False,
    dependencies=[Depends(require_internal)],
    response_model=SessionResponse,
)
async def end_session(
    session_id: UUID,
    body: InternalSessionEnd,
    db: AsyncSession = Depends(get_db),
) -> SessionResponse:
    """Internal endpoint: WS posts transcript after session close.

    Per C-A contract: idempotent (no-op if transcript already set), sets ended_at
    (server time) if null, stores transcript (≤1 MB, truncates oldest turns), enqueues
    Celery if ≥1 USER turn else sets analysis_status=unavailable.
    """
    from datetime import datetime, timezone
    from starlette.concurrency import run_in_threadpool

    student = await StudentService.get_by_cognito_sub(db, body.student_sub)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != student.id:
        raise HTTPException(status_code=403, detail="Session does not belong to student")

    # Idempotent: if transcript already set, return as-is
    if session.transcript_json is not None:
        return SessionResponse.model_validate(session)

    # Truncate transcript if > 1MB
    transcript_dict = body.transcript.model_dump()
    transcript_json_str = json.dumps(transcript_dict)
    if len(transcript_json_str.encode("utf-8")) > MAX_TRANSCRIPT_SIZE:
        turns = transcript_dict.get("turns", [])
        while turns and len(json.dumps(transcript_dict).encode("utf-8")) > MAX_TRANSCRIPT_SIZE:
            turns.pop(0)  # Remove oldest turn
        transcript_dict["turns"] = turns

    session.transcript_json = transcript_dict
    if session.ended_at is None:
        session.ended_at = datetime.now(tz=timezone.utc)

    # Determine analysis status and enqueue if applicable
    turns = transcript_dict.get("turns", [])
    user_turns = [t for t in turns if t.get("role") == "USER"]
    if len(user_turns) >= 1:
        session.analysis_status = "pending"
        await db.commit()
        await db.refresh(session)

        # Enqueue Celery in threadpool (best-effort)
        try:
            from app.tasks.summarize import summarize_session
            await run_in_threadpool(summarize_session.delay, str(session_id))
        except Exception as exc:
            import logging
            logging.getLogger(__name__).error("Failed to enqueue Celery task: %s", exc)
    else:
        session.analysis_status = "unavailable"
        await db.commit()
        await db.refresh(session)

    return SessionResponse.model_validate(session)


@router.patch("/{session_id}", response_model=SessionResponse)
async def patch_session(
    session_id: UUID,
    body: SessionPatch,
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
) -> SessionResponse:
    """Legacy client PATCH — now a no-op for ended sessions (idempotent).

    WS owns session end via POST /sessions/{id}/end. This endpoint kept for
    compatibility but does nothing if session already ended.
    """
    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != current.id:
        raise HTTPException(status_code=403, detail="Access denied")

    # If already ended, return as-is (idempotent)
    if session.ended_at is not None:
        return SessionResponse.model_validate(session)

    # Mark ended if requested (server time)
    if body.ended_at is not None:
        from datetime import datetime, timezone
        session.ended_at = datetime.now(tz=timezone.utc)
        await db.commit()
        await db.refresh(session)

    return SessionResponse.model_validate(session)


@router.post(
    "/{session_id}/scores",
    status_code=201,
    include_in_schema=False,
    dependencies=[Depends(require_internal)],
)
async def add_skill_score(
    session_id: UUID,
    body: InternalSkillScoreCreate,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Internal endpoint: WS posts skill scores via internal secret.

    Upserts on UNIQUE(session_id, skill) — latest wins.
    """
    student = await StudentService.get_by_cognito_sub(db, body.student_sub)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != student.id:
        raise HTTPException(status_code=403, detail="Session does not belong to student")

    # Upsert score (latest wins on conflict)
    from app.db.models.session import SkillScore
    from sqlalchemy.dialects.postgresql import insert
    from datetime import datetime, timezone

    stmt = insert(SkillScore).values(
        session_id=session_id,
        skill=body.skill,
        score=body.score,
        notes=body.notes,
        recorded_at=datetime.now(tz=timezone.utc),
    )
    stmt = stmt.on_conflict_do_update(
        constraint="uq_skill_scores_session_skill",
        set_={"score": body.score, "notes": body.notes, "recorded_at": datetime.now(tz=timezone.utc)},
    )
    result = await db.execute(stmt)
    await db.commit()

    return {"session_id": str(session_id), "skill": body.skill, "score": body.score}


@router.post(
    "/{session_id}/level-up",
    include_in_schema=False,  # not exposed in public OpenAPI
    dependencies=[Depends(require_internal)],
)
async def trigger_level_up(
    session_id: UUID,
    body: LevelUpRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Internal endpoint called by WS server after NovaSonic triggers level-up tool.

    Red Team Fix #9: protected by X-Internal-Secret header (require_internal dependency).
    Student identified by student_sub in body — NOT by auth token.
    """
    from app.db.models.module import Module

    student = await StudentService.get_by_cognito_sub(db, body.student_sub)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    # Session must exist, belong to this student, and still be live (applies to both branches)
    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != student.id:
        raise HTTPException(status_code=403, detail="Session does not belong to student")
    if session.ended_at is not None:
        raise HTTPException(status_code=409, detail="Session already ended")

    if session.session_type.value == "placement":
        # Placement bypasses session-count and score validation
        result = await LevelUpService.handle_placement(
            db,
            student=student,
            session_id=session_id,
            reason=body.reason,
            evidence=body.evidence,
        )
        return result

    # --- Regular (class/playground) level-up ---
    from_module_id = student.current_module_id

    result = await LevelUpService.validate_and_execute(
        db,
        student=student,
        session_id=session_id,
        reason=body.reason,
        evidence=body.evidence,
    )

    # Enrich approved result with module titles and band for the WS → frontend event
    if result.get("approved"):
        from_module = await db.get(Module, from_module_id) if from_module_id else None
        new_module_id = result.get("new_module_id")
        to_module = await db.get(Module, new_module_id) if new_module_id else None
        result["from_module"] = from_module.title if from_module else ""
        result["to_module"] = to_module.title if to_module else ""
        result["new_band"] = to_module.band_min if to_module else 0

    return result


@router.patch("/{session_id}/stage")
async def patch_session_stage(
    session_id: UUID,
    body: dict[str, Any],
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update the current lesson stage for a session (1-4). Ownership-checked."""
    from app.services.lesson_stage_service import set_stage

    raw_stage = body.get("stage", 1)
    try:
        stage = int(raw_stage)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="stage must be an integer 1-4")

    session = await db.get(Session, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != current.id:
        raise HTTPException(status_code=403, detail="Access denied")

    await set_stage(db, session, stage)
    await db.commit()
    return {"stage": session.current_stage}


@router.post(
    "/{session_id}/complete",
    include_in_schema=False,  # internal endpoint, not in public OpenAPI
    dependencies=[Depends(require_internal)],
)
async def complete_class(
    session_id: UUID,
    body: ClassCompleteRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Internal endpoint called by WS server when NovaSonic completes a class.

    Awards the class's defined XP (server-decided, never model-decided) and marks
    the session ended. Idempotent. Student identified by student_sub, not auth token.
    """
    student = await StudentService.get_by_cognito_sub(db, body.student_sub)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    session = await SessionService.get(db, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.student_id != student.id:
        raise HTTPException(status_code=403, detail="Session does not belong to student")
    if session.session_type.value != "class":
        raise HTTPException(status_code=400, detail="Not a class session")

    result = await SessionService.complete_class_session(db, session)
    result["reason"] = body.reason
    return result
