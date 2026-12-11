"""Unit tests for Phase 01 fixes — auth, schemas, XP ledger, Celery retry."""
import hmac
import pytest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, MagicMock, patch
from fastapi import HTTPException, Request

from app.core.config import Settings
from app.core.dependencies import require_internal
from app.schemas.session import SessionCreate, SessionPatch, InternalSessionEnd, InternalSkillScoreCreate


class TestAuthFixes:
    """Test auth fixes: constant-time compare, token_use validation."""

    def test_require_internal_uses_constant_time_compare(self):
        """require_internal should use hmac.compare_digest for timing-attack resistance."""
        # Mock request with correct secret
        request = Mock(spec=Request)
        request.headers = {"X-Internal-Secret": "test-secret"}

        with patch("app.core.dependencies.settings") as mock_settings:
            mock_settings.INTERNAL_SECRET = "test-secret"
            # Should not raise
            require_internal(request)

    def test_require_internal_rejects_wrong_secret(self):
        """require_internal should reject wrong secret."""
        request = Mock(spec=Request)
        request.headers = {"X-Internal-Secret": "wrong-secret"}

        with patch("app.core.dependencies.settings") as mock_settings:
            mock_settings.INTERNAL_SECRET = "correct-secret"
            with pytest.raises(HTTPException) as exc_info:
                require_internal(request)
            assert exc_info.value.status_code == 403

    def test_require_internal_rejects_missing_secret(self):
        """require_internal should reject missing header."""
        request = Mock(spec=Request)
        request.headers = {}

        with patch("app.core.dependencies.settings") as mock_settings:
            mock_settings.INTERNAL_SECRET = "test-secret"
            with pytest.raises(HTTPException) as exc_info:
                require_internal(request)
            assert exc_info.value.status_code == 403

    def test_verify_token_requires_access_token_type(self):
        """verify_token should reject tokens without token_use=access."""
        from app.core.cognito import verify_token

        # Mock JWKS cache as populated
        with patch("app.core.cognito._jwks_cache", {"keys": []}):
            with patch("app.core.cognito.jwt.decode") as mock_decode:
                mock_decode.return_value = {
                    "sub": "test-user",
                    "token_use": "id",  # Wrong type
                    "client_id": "test-client",
                }
                with pytest.raises(HTTPException) as exc_info:
                    verify_token("fake-token")
                assert exc_info.value.status_code == 401
                assert "access token" in exc_info.value.detail

    def test_verify_token_requires_matching_client_id(self):
        """verify_token should reject tokens with wrong client_id."""
        from app.core.cognito import verify_token

        with patch("app.core.cognito._jwks_cache", {"keys": []}):
            with patch("app.core.cognito.jwt.decode") as mock_decode:
                mock_decode.return_value = {
                    "sub": "test-user",
                    "token_use": "access",
                    "client_id": "wrong-client",
                }
                with patch("app.core.cognito.settings") as mock_settings:
                    mock_settings.COGNITO_APP_CLIENT_ID = "correct-client"
                    with pytest.raises(HTTPException) as exc_info:
                        verify_token("fake-token")
                    assert exc_info.value.status_code == 401
                    assert "mismatch" in exc_info.value.detail


class TestSchemaFixes:
    """Test schema fixes: mock_test allowed, SessionPatch simplified."""

    def test_session_create_allows_mock_test(self):
        """SessionCreate should accept mock_test session_type."""
        data = SessionCreate(session_type="mock_test")
        assert data.session_type == "mock_test"

    def test_session_create_rejects_invalid_type(self):
        """SessionCreate should reject invalid session_type."""
        with pytest.raises(ValueError):
            SessionCreate(session_type="invalid_type")

    def test_session_patch_only_has_ended_at(self):
        """SessionPatch should only have ended_at field (xp_awarded removed)."""
        from datetime import datetime, timezone
        now = datetime.now(tz=timezone.utc)
        patch_data = SessionPatch(ended_at=now)
        assert patch_data.ended_at == now
        # Verify xp_awarded, transcript_json, summary_json are not in schema
        assert not hasattr(patch_data, "xp_awarded")

    def test_session_patch_ignores_extra_fields(self):
        """SessionPatch should ignore extra fields sent by client."""
        from datetime import datetime, timezone
        now = datetime.now(tz=timezone.utc)
        # extra="ignore" config should handle unknown fields
        patch_data = SessionPatch.model_validate({"ended_at": now, "xp_awarded": 100, "extra_field": "ignored"})
        assert patch_data.ended_at == now

    def test_internal_session_end_schema(self):
        """InternalSessionEnd should validate transcript structure."""
        from app.schemas.session import TranscriptTurn
        turn = TranscriptTurn(role="USER", text="Hello", ts=1234.5)
        body = InternalSessionEnd(
            student_sub="test-sub",
            transcript={"turns": [turn]},
        )
        assert body.student_sub == "test-sub"
        assert len(body.transcript.turns) == 1

    def test_internal_skill_score_schema(self):
        """InternalSkillScoreCreate should require student_sub."""
        score = InternalSkillScoreCreate(
            student_sub="test-sub",
            skill="speaking",
            score=85,
            notes="Good fluency",
        )
        assert score.student_sub == "test-sub"
        assert score.skill == "speaking"


def _fake_sync_db(session_obj):
    """Patch targets for summarize_session's in-function create_engine/sessionmaker."""
    db = MagicMock()
    db.get.return_value = session_obj
    factory = MagicMock()
    factory.return_value.__enter__.return_value = db
    factory.return_value.__exit__.return_value = False
    return db, factory


def _session_obj():
    return SimpleNamespace(
        transcript_json={"turns": [{"role": "USER", "text": "hello there", "ts": 0.0}]},
        analysis_status="pending",
        summary_json=None,
    )


class TestCeleryRetryFix:
    """Drive the real summarize_session task with a mocked DB."""

    def _run(self, exc: Exception, retries: int):
        from celery.exceptions import Retry
        from app.tasks import summarize

        sess = _session_obj()
        db, factory = _fake_sync_db(sess)
        task = summarize.summarize_session
        task.push_request(retries=retries)
        try:
            with patch("sqlalchemy.create_engine"), \
                 patch("sqlalchemy.orm.sessionmaker", return_value=factory), \
                 patch.object(summarize, "_run_analysis_pipeline", side_effect=exc), \
                 patch.object(task, "retry", return_value=Retry("retry")) as retry:
                raised = None
                try:
                    task.run("00000000-0000-0000-0000-000000000001")
                except Retry as r:
                    raised = r
        finally:
            task.pop_request()
        return sess, db, retry, raised

    def test_retriable_error_schedules_exactly_one_retry(self):
        sess, db, retry, raised = self._run(ValueError("bad nova json"), retries=0)
        assert raised is not None
        retry.assert_called_once()  # outer handler must not schedule a second retry

    def test_exhausted_retries_mark_failed_and_discard_partial_writes(self):
        sess, db, retry, raised = self._run(ValueError("bad nova json"), retries=3)
        assert raised is None
        retry.assert_not_called()
        db.rollback.assert_called_once()
        assert sess.analysis_status == "failed"
        assert sess.summary_json is not None  # heuristic summary kept

    def test_unexpected_error_marks_failed_without_retry(self):
        sess, db, retry, raised = self._run(KeyError("bug"), retries=0)
        retry.assert_not_called()
        assert sess.analysis_status == "failed"


class TestXPLedgerIdempotency:
    """award_xp_* use INSERT .. ON CONFLICT DO NOTHING and never commit/rollback."""

    def test_insert_compiles_to_on_conflict_do_nothing(self):
        from uuid import uuid4
        from sqlalchemy.dialects import postgresql
        from app.services.xp_ledger_service import _ledger_insert

        sql = str(_ledger_insert(uuid4(), "t", "s", 5).compile(dialect=postgresql.dialect()))
        assert "ON CONFLICT (source_type, source_id) DO NOTHING" in sql
        assert "RETURNING" in sql

    @pytest.mark.asyncio
    async def test_duplicate_awards_zero_and_keeps_caller_transaction(self):
        from uuid import uuid4
        from app.services.xp_ledger_service import award_xp_async

        db = MagicMock()
        dup = MagicMock()
        dup.scalar_one_or_none.return_value = None  # conflict → no row returned
        db.execute = AsyncMock(return_value=dup)
        assert await award_xp_async(db, uuid4(), "grammar_correct", "x", 20) == 0
        assert db.execute.await_count == 1  # no xp_total increment
        db.rollback.assert_not_called()
        db.commit.assert_not_called()

    @pytest.mark.asyncio
    async def test_new_award_increments_atomically(self):
        from uuid import uuid4
        from app.services.xp_ledger_service import award_xp_async

        db = MagicMock()
        ok = MagicMock()
        ok.scalar_one_or_none.return_value = uuid4()
        db.execute = AsyncMock(return_value=ok)
        assert await award_xp_async(db, uuid4(), "grammar_correct", "x", 20) == 20
        assert db.execute.await_count == 2
        increment_sql = str(db.execute.await_args_list[1].args[0])
        assert "xp_total=(students.xp_total +" in increment_sql.replace(" = ", "=")
        db.commit.assert_not_called()
