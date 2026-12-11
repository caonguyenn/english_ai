# Phase 01 — Backend (REST + Celery)

**Owns:** `backend/**` only. Contracts: `plan.md` (C-A, C-B, C-E, C-F, C-G). Evidence: `plans/reports/code-reviewer-261211-0205-backend-review.md`.
Priority: Critical. Status: pending.

## Tasks
1. **C1/H3 transcript → pipeline:** add internal `POST /sessions/{id}/end` per C-A. Celery enqueue via `run_in_threadpool(summarize_session.delay, ...)`, wrapped in try/except (log, not silent).
2. **C2 client XP:** `SessionPatch` → only `ended_at` (value ignored; server time used; extra keys ignored). Remove `xp_awarded`/`transcript_json`/`summary_json` from student PATCH. Already-ended → 200 return as-is (no re-enqueue). Delete playground cap code that becomes dead (and its config only if unused elsewhere).
3. **C3 auth fail-open:**
   - `ENVIRONMENT` default `"production"`.
   - Startup in non-development: hard-fail if JWKS fetch fails, or `INTERNAL_SECRET` empty / `change-me-in-production`.
   - Unsigned-decode bypass only when `ENVIRONMENT == "development"` exactly. `dev_login` route 404 outside development.
   - `require_internal`: `hmac.compare_digest`.
   - `verify_token`: require `token_use == "access"` and `client_id == COGNITO_APP_CLIENT_ID` (skip in dev bypass).
4. **H1 mock_test:** add to `SessionCreate` allowed set.
5. **H6 trust:**
   - Scores per C-B (internal-only, upsert UNIQUE(session_id, skill)).
   - Internal level-up: verify session belongs to student and is not ended; placement branch only if session_type is placement.
   - `handle_placement`: reject if `placement_completed_at` set.
   - Confirm-placement + create placement per C-G.
   - Level-up session-count check counts only sessions that have ≥1 skill score.
6. **XP ledger (feature #2) + H7 races:**
   - New model `XpLedger` (`xp_ledger`: id, student_id FK, source_type str(32), source_id str(64), amount int, created_at, UNIQUE(source_type, source_id)).
   - One async helper + one sync helper (Celery) e.g. `app/services/xp_ledger_service.py`: `INSERT … ON CONFLICT DO NOTHING RETURNING` then `UPDATE students SET xp_total = xp_total + :n`; return awarded amount (0 on dup).
   - Use it in `grade_answer` (plus conditional `UPDATE … WHERE answered_correctly IS NULL RETURNING`; validate `selected` ∈ options), `complete_class_session`, word-unlock `detect_and_award`. Remove absolute `xp_total = … + …` read-modify-writes.
7. **Analysis status (feature #3):** `sessions.analysis_status` String(16) nullable. Celery sets `ready` on success and `failed` on non-retriable error or retries exhausted. Routes return per C-E (fallback: no row + status null + ended → `unavailable`).
8. **H8 Celery:**
   - Re-raise `celery.exceptions.Retry` before the outer `except Exception`.
   - Each non-fatal step in `db.begin_nested()`.
   - Skip the whole run if `analysis_status == "ready"` (re-run idempotency).
   - Retry on `botocore.exceptions.ClientError` throttling too.
9. **H9 blocking I/O:** grammar exercise generation `converse()` via `run_in_threadpool`.
10. **CORS:** `CORS_ORIGINS: list[str]` setting (default `["http://localhost:5173"]`), used in all envs.
11. **Refresh cookie per C-F:** boto3 `cognito-idp` `initiate_auth(REFRESH_TOKEN_AUTH)` in threadpool; logout best-effort `revoke_token`.
12. **Migration:** one hand-written alembic revision after head `aaa41ea09e9f`: xp_ledger table, sessions.analysis_status, dedupe skill_scores (keep latest per session+skill) then add unique constraint. Update `db/models/__init__.py`.

## Tests (unit, no DB available — use mocks/AsyncMock where needed)
- `require_internal` compare + default-secret startup guard.
- `verify_token` dev bypass gated on ENVIRONMENT; token_use/client_id rejection.
- `SessionCreate` accepts mock_test; `SessionPatch` ignores xp_awarded.
- Celery: `Retry` not double-scheduled (mock `self.retry`).
- Ledger helper SQL emits ON CONFLICT (compile statement) — or a light behavioural test with mocked session.

## Verify
`cd backend && /home/caonguyen/english_ai/.venv/bin/python -m pytest tests/unit -q` all green; `python -c "import ast,pathlib;[ast.parse(p.read_text()) for p in pathlib.Path('app').rglob('*.py')]"`; `python -c "import app.main"` with ENVIRONMENT=development.

## Don'ts
No DB connection to `bio-postgres` (another project). Don't touch `ws/`, `frontend/`, `.env`. Keep files <200 lines where practical (split sessions routes if you add the end route and it overflows).
