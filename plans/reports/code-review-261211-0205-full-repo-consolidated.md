# Full-Repo Code Review — Consolidated (2026-12-11)

Sources: `code-reviewer-261211-0205-{backend,ws-audio,frontend}-review.md` (same dir).
Checks: backend unit 24/24 pass · integration 3 errors (no DB) · `tsc --noEmit` 0 errors · ws compileall ok · no ESLint config, no FE tests.
Verified by lead (code read): C1, C2, C3, H-grammar-race, mock_test 422, Celery double-retry.

## Critical (fix first)
| # | Issue | Where | Fix |
|---|---|---|---|
| C1 | Transcript never sent → whole Celery pipeline (analysis, memory, grammar, vocab, unlocks, mock result) never runs | FE session pages PATCH only `ended_at`; `sessions.py:81` gates on transcript | ws/ builds transcript from textOutput, ends session via internal endpoint in `finally` |
| C2 | Client sets XP: `SessionPatch.xp_awarded` unbounded, re-PATCH adds again, playground cap bypassable | `schemas/session.py:29`, `session_service.py:45-61` | drop field, server-side XP only, 409 if already ended |
| C3 | Auth fails open: `ENVIRONMENT` defaults `development` (backend+ws) → unsigned/expired JWT accepted, forge any sub/admin; internal secret plain `!=` + default value in `.env` | `config.py:29`, `cognito.py:80-92`, `dependencies.py:69`, ws `auth.py` | default prod + explicit bypass flag, `hmac.compare_digest`, refuse default secret outside dev |

## High
- H1 Mock test sessions 422 — `mock_test` missing from `SessionCreate` allowed set (`schemas/session.py:19`). Phase 7 dead.
- H2 Pending half-duplex diff: mic gate opens on network events, ignores playback queue → echo/self-barge-in; TEXT contentEnd flickers gate. **Verdict: fix-first.**
- H3 Pending diff: keepalive splices 100ms zeros into live user speech every 0.4s (~25% of audio). Fix: send silence only when no client audio >300ms.
- H4 Nova Sonic ~8-min connection limit unhandled; mock test ~11-14 min → always cut off.
- H5 `BedrockStreamManager.close()` early-returns after Bedrock ends stream → leaks tasks/stream.
- H6 Level-up/placement driven by client: scores POST unlimited by student token; confirm-placement trusts client module_id; placement repeatable; ws session_id not ownership-checked.
- H7 XP races: `grade_answer` read-then-write (+ FE no in-flight guard) → farm XP; same pattern word unlocks, complete_class; absolute xp_total writes lose updates.
- H8 Celery: nested `self.retry` caught by outer `except` → duplicate retries; re-runs double-count profile/grammar/vocab; no savepoints so one DB error loses whole analysis.
- H9 Sync Bedrock `converse()` (120s timeout) in async grammar route → freezes REST server.
- H10 FE: no token refresh → logout at 60 min / F5 mid-lesson; session never ended.
- H11 FE: analysis polling unbounded, no failed state, `isError` never checked; SessionSummary never polls.
- H12 FE: IELTS cue card/prep timer never shown (no event emitted).
- H13 FE: React Query cache not cleared on logout → next user sees prior user's data.
- H14 FE: unmount before `POST /sessions` resolves → orphan WS + Bedrock stream (all 4 session pages).

## Medium (selected)
- Cognito `token_use`/`client_id` not checked (backend + ws) — any pool client / ID tokens accepted.
- No inbound audio frame size/rate limits; unbounded queue; no session cap (Bedrock cost DoS).
- Prompt injection via unbounded memory values / name / client-writable `summary_json`.
- Ended sessions re-PATCHable; streak UTC-only and only touched when XP>0.
- ClassRoom blank when grammar but no vocab; stale profile after placement/level-up → redirect loop/409.
- WS close never surfaced to UI; errors swallowed (`except: pass`), log flood.
- Prod CORS empty list, not configurable. `frontend/dist` + sourcemaps tracked in git.
- ~1.1K lines dead FE code (TranscriptPanel, AIOrb, useWebSocket, WordUnlockBadge...); 18 files bypass `api.ts`; `Promise<any>` helpers.

## Doc drift (CLAUDE.md)
- `infra/lambda/post_confirmation.py` doesn't exist — students created via `POST /auth/register`.
- WS auth is first-message (browser can't set WS headers) — CLAUDE.md says header.
- HttpOnly refresh cookie not implemented. Missing routes in API table. 5 skill types not 4.

## Feature improvements
1. ws/ owns session end + transcript (fixes C1, C2, M re-PATCH).
2. XP ledger w/ unique source key + atomic increments.
3. Analysis status pending/ready/failed + bounded polling.
4. Nova Sonic stream rotation ~7.5 min w/ condensed history.
5. UI for word unlocks + AI memories (components/API already exist).

## Unresolved
- Any deployed env running `ENVIRONMENT=development`? (C3 live takeover if so)
- Placement repeatable by design? Playground XP meant to exist?
- Refresh-cookie design still intended?
- 8-min Nova Sonic limit current for deployed model?
