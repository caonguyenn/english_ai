"""Drive the real internal POST /sessions/{id}/end handler (contract C-A) with a mocked DB."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest

from app.api.v1.routes import sessions as routes
from app.schemas.session import InternalSessionEnd


def _session(student_id, **kw):
    base = dict(
        id=uuid4(), student_id=student_id, class_id=None, topic_id=None, session_type="playground",
        started_at=__import__("datetime").datetime.now(), ended_at=None, xp_awarded=0,
        transcript_json=None, analysis_status=None,
    )
    base.update(kw)
    return SimpleNamespace(**base)


async def _call(turns, session=None):
    student = SimpleNamespace(id=uuid4())
    session = session or _session(student.id)
    db = MagicMock(commit=AsyncMock(), refresh=AsyncMock())
    body = InternalSessionEnd.model_validate({"student_sub": "sub", "transcript": {"turns": turns}})
    delay = MagicMock()
    with patch.object(routes.StudentService, "get_by_cognito_sub", AsyncMock(return_value=student)), \
         patch.object(routes.SessionService, "get", AsyncMock(return_value=session)), \
         patch("app.tasks.summarize.summarize_session.delay", delay):
        await routes.end_session(session.id, body, db)
    return session, delay


@pytest.mark.asyncio
async def test_end_with_user_turn_stores_transcript_and_enqueues():
    session, delay = await _call([
        {"role": "ASSISTANT", "text": "Hi", "ts": 0.0},
        {"role": "USER", "text": "Hello", "ts": 900.0},
    ])
    assert session.transcript_json["turns"][1] == {"role": "USER", "text": "Hello", "ts": 900.0}
    assert session.ended_at is not None
    assert session.analysis_status == "pending"
    delay.assert_called_once_with(str(session.id))


@pytest.mark.asyncio
async def test_end_without_user_turn_is_unavailable_and_not_enqueued():
    session, delay = await _call([])
    assert session.ended_at is not None
    assert session.analysis_status == "unavailable"
    delay.assert_not_called()


@pytest.mark.asyncio
async def test_end_is_idempotent_once_transcript_stored():
    stored = {"turns": [{"role": "USER", "text": "first", "ts": 0.0}]}
    pre = _session(uuid4(), transcript_json=stored, analysis_status="ready")
    # ownership must match the mocked student → rebuild with that id inside _call
    student = SimpleNamespace(id=pre.student_id)
    db = MagicMock(commit=AsyncMock(), refresh=AsyncMock())
    body = InternalSessionEnd.model_validate({"student_sub": "s", "transcript": {"turns": [
        {"role": "USER", "text": "second", "ts": 1.0}]}})
    delay = MagicMock()
    with patch.object(routes.StudentService, "get_by_cognito_sub", AsyncMock(return_value=student)), \
         patch.object(routes.SessionService, "get", AsyncMock(return_value=pre)), \
         patch("app.tasks.summarize.summarize_session.delay", delay):
        await routes.end_session(pre.id, body, db)
    assert pre.transcript_json is stored and pre.analysis_status == "ready"
    delay.assert_not_called()
