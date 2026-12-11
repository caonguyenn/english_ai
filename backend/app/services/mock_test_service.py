"""Assemble mock test result from analysis_results + mock_test_results metadata."""
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.learning import AnalysisResult
from app.db.models.mock_test import MockTestResult
from app.db.models.session import Session
from app.schemas.mock_test import MockTestResultOut


async def get_mock_result(db: AsyncSession, session_id: UUID) -> MockTestResultOut:
    """Read analysis_results for this session and map to IELTS criterion names.

    Per C-E contract: returns status from session.analysis_status.
    """
    # Fetch session for analysis_status
    session = await db.get(Session, session_id)
    if not session:
        return MockTestResultOut(session_id=session_id, status="pending")

    # Per C-E contract: return status from session.analysis_status
    if session.analysis_status == "failed":
        return MockTestResultOut(session_id=session_id, status="failed")
    elif session.analysis_status == "unavailable":
        return MockTestResultOut(session_id=session_id, status="unavailable")
    elif session.analysis_status == "pending":
        return MockTestResultOut(session_id=session_id, status="pending")
    elif session.analysis_status != "ready":
        # analysis_status is None — check if ended without transcript
        if session.ended_at and not session.transcript_json:
            return MockTestResultOut(session_id=session_id, status="unavailable")
        return MockTestResultOut(session_id=session_id, status="pending")

    # Parallel lookups for analysis and mock metadata
    analysis_row = await db.execute(
        select(AnalysisResult).where(AnalysisResult.session_id == session_id)
    )
    analysis = analysis_row.scalar_one_or_none()

    meta_row = await db.execute(
        select(MockTestResult).where(MockTestResult.session_id == session_id)
    )
    meta = meta_row.scalar_one_or_none()

    if not analysis:
        return MockTestResultOut(session_id=session_id, status="pending")

    band_raw: dict = analysis.band_estimate or {}

    return MockTestResultOut(
        session_id=session_id,
        status="ready",
        band_overall=band_raw.get("overall"),
        # Phase 1 field names → IELTS Speaking criterion names
        fluency_coherence=band_raw.get("fluency"),
        lexical_resource=band_raw.get("vocabulary"),
        grammatical_range_accuracy=band_raw.get("grammar"),
        pronunciation=None,  # deferred — requires separate audio analysis
        parts_completed=meta.parts_completed if meta else None,
        cue_card_topic=meta.cue_card_topic if meta else None,
        premium=True,
    )
