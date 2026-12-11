# Review Fixes — Critical + High + Feature Adds

Source review: `plans/reports/code-review-261211-0205-full-repo-consolidated.md` (+ 3 detailed reports beside it).
Status: done (pending runtime verification on real DB/AWS) · Mode: autonomous · 4 parallel agents, strict file ownership.

## Phases
| Phase | Owner dir | File | Status |
|---|---|---|---|
| 01 Backend | `backend/**` | [phase-01-backend.md](phase-01-backend.md) | done |
| 02 WS server | `ws/**` | [phase-02-ws.md](phase-02-ws.md) | done |
| 03 FE session/audio | see phase file | [phase-03-frontend-session.md](phase-03-frontend-session.md) | done |
| 04 FE app/auth/data | see phase file | [phase-04-frontend-app.md](phase-04-frontend-app.md) | done |

## Decisions (defaults chosen by lead; user may override)
- **WS owns session end.** Frontend stops PATCHing `ended_at`; WS posts transcript to an internal endpoint in its `finally`.
- **No client-supplied XP.** Playground earns no XP from the client (it never did in practice). All XP via ledger.
- **Placement is one-time.** Module derived server-side from the placement audit row.
- **`ENVIRONMENT` defaults to `production`** in backend + ws. Dev bypass only when `.env` explicitly says `development` (current local `.env` does → local dev unaffected).
- **Refresh token → HttpOnly cookie** (per CLAUDE.md), via backend `/auth/session|refresh|logout`.

## Shared Contracts (all agents MUST match exactly)

### C-A  Internal end-session (ws → backend)
`POST /api/v1/sessions/{id}/end` · header `X-Internal-Secret` · body:
```json
{"student_sub": "str", "transcript": {"turns": [{"role": "USER|ASSISTANT", "text": "str", "ts": 12345.0}]}}
```
`ts` = ms since session start (float). Backend: ownership check; idempotent (if `transcript_json` already set → 200 no-op); sets `ended_at` (server time) if null; stores transcript (≤1 MB, else truncate oldest turns); if ≥1 USER turn → `analysis_status="pending"` + enqueue Celery, else `"unavailable"`. Returns `SessionResponse`.

### C-B  Skill scores now internal-only (ws → backend)
`POST /api/v1/sessions/{id}/scores` · header `X-Internal-Secret` (student Bearer no longer accepted) · body `{"student_sub","skill","score","notes"}`. Upsert on UNIQUE(session_id, skill) (latest wins).

### C-C  WS connect validation (ws → backend, existing route)
`GET /api/v1/sessions/{id}` with student Bearer → WS rejects unless 200, `session_type == ?type`, `class_id`/`topic_id == ?ref_id` (class/playground), `ended_at is null`.

### C-D  Cue card event (ws → frontend)
Mock-test-only NovaSonic tool `show_cue_card(topic: str, bullets: list[str])`. WS sends
`{"event": {"cueCard": {"topic": "str", "bullets": ["str"]}}}` (matches existing `CueCardEvent` type).

### C-E  Analysis status (backend → frontend)
`GET /sessions/{id}/analysis` and `GET /sessions/{id}/mock-result`: `status: "pending" | "ready" | "failed" | "unavailable"`. Frontend stops polling on anything except `pending`.

### C-F  Refresh cookie auth (frontend ↔ backend)
- `POST /api/v1/auth/session` body `{"refresh_token": str}` → sets HttpOnly cookie `ea_refresh` (SameSite=Lax, Path=`/api/v1/auth`, Secure unless development, Max-Age 30d) → 204.
- `POST /api/v1/auth/refresh` (no Bearer; cookie) → `{"access_token": str, "expires_in": int}`; 401 + clear cookie on missing/invalid.
- `POST /api/v1/auth/logout` → clears cookie (best-effort Cognito `revoke_token`) → 204.
- Frontend calls these with `withCredentials: true`. CORS: explicit origins from new `CORS_ORIGINS` setting (default `["http://localhost:5173"]`), never `*` with credentials.

### C-G  Placement
`POST /auth/confirm-placement`: body fields ignored; module + band from latest placement `level_audit_log` row; 409 if none or already placed. `POST /sessions` type=placement → 409 if `placement_completed_at` set.

## Out of scope (Medium/Low, deferred)
Inbound audio rate limits, prompt-injection hardening, streak timezone, dead-code purge, a11y, `frontend/dist` untracking, file-size splits.
