"""Orchestrate weakness queries, exercise creation, and grading."""
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.grammar import GrammarExercise, StudentGrammarWeakness
from app.db.models.student import Student
from app.services.grammar.decision_engine import pick_category
from app.services.grammar.exercise_generator import generate


async def list_weaknesses(db: AsyncSession, student_id: UUID) -> list[StudentGrammarWeakness]:
    """Return weaknesses ordered by priority (severity × frequency desc)."""
    result = await db.execute(
        select(StudentGrammarWeakness)
        .where(StudentGrammarWeakness.student_id == student_id)
        .order_by(
            desc(StudentGrammarWeakness.severity * StudentGrammarWeakness.frequency)
        )
    )
    return list(result.scalars().all())


async def create_exercise(db: AsyncSession, student_id: UUID, band: float | None) -> GrammarExercise | None:
    """Select top category, generate exercise via threadpool, persist, return (without answer key)."""
    from starlette.concurrency import run_in_threadpool

    category = await pick_category(db, student_id)
    if category is None:
        return None

    # Generate exercise in threadpool to avoid blocking event loop
    payload = await run_in_threadpool(generate, category, band)
    exercise = GrammarExercise(
        student_id=student_id,
        category=category,
        question_json=payload.model_dump(),  # stores answer key server-side
    )
    db.add(exercise)
    await db.commit()
    await db.refresh(exercise)
    return exercise


async def grade_answer(
    db: AsyncSession, exercise: GrammarExercise, selected: str, student: Student
) -> dict:
    """Grade the answer, award XP on correct (idempotent via conditional UPDATE), return result."""
    from sqlalchemy import update
    from app.services.xp_ledger_service import award_xp_async

    # Validate selected is a valid option
    options = exercise.question_json.get("options", [])
    if selected.upper() not in [opt.upper() for opt in options]:
        from fastapi import HTTPException
        raise HTTPException(status_code=422, detail="Invalid answer option")

    correct_option = exercise.question_json["answer"]
    is_correct = selected.upper() == correct_option.upper()

    # Conditional UPDATE: only if answered_correctly IS NULL
    result = await db.execute(
        update(GrammarExercise)
        .where(
            GrammarExercise.id == exercise.id,
            GrammarExercise.answered_correctly.is_(None),
        )
        .values(
            answered_correctly=is_correct,
            answered_at=datetime.now(tz=timezone.utc),
        )
        .returning(GrammarExercise.id)
    )
    updated_row = result.scalar_one_or_none()

    if not updated_row:
        # Already answered — return existing result
        await db.refresh(exercise)
        return {
            "correct": exercise.answered_correctly,
            "correct_option": correct_option,
            "explanation": exercise.question_json.get("explanation", ""),
            "xp_awarded": 0,
        }

    # Award XP via ledger if correct
    xp_awarded = 0
    if is_correct:
        from app.core.config import settings
        base_xp = settings.GRAMMAR_BASE_XP
        multiplier = settings.RECOMMENDED_XP_MULTIPLIER
        xp_amount = int(base_xp * multiplier)
        xp_awarded = await award_xp_async(
            db,
            student_id=student.id,
            source_type="grammar_correct",
            source_id=str(exercise.id),
            amount=xp_amount,
        )

    await db.commit()
    await db.refresh(exercise)

    return {
        "correct": is_correct,
        "correct_option": correct_option,
        "explanation": exercise.question_json.get("explanation", ""),
        "xp_awarded": xp_awarded,
    }
