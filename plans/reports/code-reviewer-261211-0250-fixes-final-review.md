# Code Review — Critical/High fixes change set (final adversarial pass)

Scope: `git diff` (backend, ws, frontend/src) + untracked new files. Plan: `plans/261211-0205-review-fixes-critical-high/` (C-A..C-G).
Checks run: backend `pytest tests/unit -q` → 46 passed · ws `pytest tests -q` → 9 passed · frontend `npx tsc --noEmit -p .` → 0 errors.
Tests are green, but no test calls the new `/sessions/{id}/end` handler, and C1 below makes that route fail on every request.

## Critical

**C1. `POST /sessions/{id}/end` (C-A) returns 500 on every call, so the whole post-session pipeline is dead.**
`backend/app/api/v1/routes/sessions.py:89` calls `body.transcript.model_dump()`. `InternalSessionEnd.transcript` is typed `dict[str, list[TranscriptTurn]]` (`schemas/session.py`), so pydantic gives back a plain `dict`. Verified: `AttributeError: 'dict' object has no attribute 'model_dump'`. Lines 94/103 would also fail later, because the turns are `TranscriptTurn` objects, not dicts (`t.get`).
What happens: the ws `finally` posts the transcript, gets a 500 and logs it. The transcript is never stored, `ended_at` is never set (except for class sessions that hit `complete_class`), and Celery never runs. Analysis, mock-test result, memories, grammar, vocab and word unlocks all stay "pending" forever. Non-class sessions never end, which also skews the level-up session count.
Fix: `transcript_dict = body.model_dump()["transcript"]`, or type the field as `class Transcript(BaseModel): turns: list[TranscriptTurn]` and use `body.transcript.model_dump()`. Add a unit test that runs the handler with a mocked db.

## High

**H1. Placement no longer reaches the dashboard: confirm-placement always returns 409.**
`backend/app/services/level_up_service.py:78` now sets `student.placement_completed_at` inside `handle_placement`, which runs when NovaSonic calls `trigger_level_up`. The frontend overlay then calls `POST /auth/confirm-placement` (`frontend/src/pages/PlacementSession.tsx:181`). That route returns 409 "Placement already completed" (`backend/app/api/v1/routes/auth.py:123`). The catch at `PlacementSession.tsx:185` only resets the button, so the user is stuck on the overlay and the profile still says `placement_required=true`. Only a manual page reload gets them out.
Fix: either remove line 78 (keep the guard at :30, and let confirm set completed_at as C-G says), or make confirm return 200 when the latest placement audit's module already equals `current_module_id`. Option 1 is the smallest.

**H2. Reloading a protected page lands on /auth/login even when the refresh succeeds.**
`frontend/src/store/authStore.ts:41` starts with `isLoading: false`. On the first render, `ProtectedRoute` sees no token and renders `<Navigate to="/auth/login">` (child effects run before App's `initialize` effect). Then `isLoading` flips, `App.tsx` unmounts `BrowserRouter`, and when the refresh succeeds the router remounts on `/auth/login`. `LoginPage` has no "already authenticated" redirect, so a logged-in user sees the login form. The same happens for `/admin` through `AdminRoute`. This defeats feature C-F, which is meant to keep users logged in across a reload.
Fix: start with `isLoading: true`. `initialize` already sets it to false in `finally` on both paths.

**H3. Stream rotation can silently end the session.**
`ws/app/services/bedrock_stream.py:160`: `_send` now sets `self._is_active = False` on any send exception. During `_open_rotated_stream`, a send can hit the old, already-closed input stream: either an audio chunk already in flight in `_process_audio_input` (it passed the `_rotating` check at :170 before the flag was set; keepalive enqueues silence every 0.3s), or a tool result from `_execute_tool`. That flips `_is_active` to False. Every later `_send` in `_open_rotated_stream` then no-ops because of the `not self._is_active` guard. The new stream never gets SESSION_START or the prompt, "rotated successfully" is still logged, and `_watch_stream` closes the client socket.
Tool results sent after rotation use the new `prompt_name` with an old `toolUseId`, which Bedrock will likely reject (same outcome).
Fix:
- While `_rotating` is set, have `_send` skip flipping `_is_active`.
- Set `self._is_active = True` again after assigning the new stream.
- Serialize stream sends with an `asyncio.Lock`, or wait for `pending_tool_tasks` to drain before rotating.

**H4. Forced rotation can run past Nova Sonic's 8-minute connection cap.**
`bedrock_stream.py:184-189` with `SESSION_ROTATE_SECONDS=450` (`ws/app/config.py:15`): there is up to 10s of poll lag, then up to a 60s wait while the assistant is speaking, so rotation can happen at ~520s, past the 480s cap. If Bedrock ends the stream first, `_process_responses`' finally (:282) deactivates the session (stream is current, not rotating).
Fix: default to 360-400s, or force rotation at `min(450+60, 470)`.

## Medium

**M1. `GET /sessions/{id}/analysis` returns "pending" forever for `analysis_status="unavailable"` (breaks C-E).**
`backend/app/api/v1/routes/feedback.py:78`: the `else` branch covers both `None` and `"unavailable"`. It only returns unavailable when `not session.transcript_json`, but the end route stores `{"turns": [...]}`, which is truthy. FeedbackStage and SessionSummary then spin until the poll cap. `mock_test_service` handles this case correctly.
Fix: add `elif session.analysis_status == "unavailable": return AnalysisOut(..., status="unavailable")`.

**M2. The C-G guard on POST /sessions for placement is not implemented.**
`backend/app/api/v1/routes/sessions.py:31` creates any type with no `placement_completed_at` check. A placed student can still open a placement session and run a full Bedrock conversation; `handle_placement` rejects it only at the end.
Fix: in `create_session`, `if body.session_type == "placement" and current.placement_completed_at: raise HTTPException(409)`.

**M3. The internal level-up route does not check ownership or that the session is still open on the regular path (H6 task).**
`sessions.py:225-243`: `validate_and_execute` never checks `session.student_id == student.id`, `ended_at is None`, or that the session exists. Placement checks were added, but this path was missed. Today the impact is limited to holders of the internal secret.
Fix: reuse the 404/403 checks from `complete_class` before branching.

**M4. `confirm-placement` takes the latest audit row of any kind.**
`auth.py:126-131` has no filter on the placement session. It only works because no other rows can exist before placement. If H1 is fixed by removing line 78, multiple placement `trigger_level_up` calls each add a row; the latest wins, which is acceptable.
Fix: join to `Session.session_type == placement`, or filter `from_module_id IS NULL` plus the placement session.

**M5. MockTestSession: part detection never fires (stale closure).**
`frontend/src/pages/mock-test/MockTestSession.tsx:83`: `onContentEnd` is created inside the mount-only effect, so `messages` (always `[]`) and `currentPart` (always 1) are frozen. `finalizeCurrentMessage()` also does not update `messages` synchronously. The part stepper stays on Part 1. In addition, `/Part 2/i` would match the intro sentence "Part 1, Part 2, Part 3".
Fix: keep messages and part in refs (`messagesRef`, `currentPartRef`), or run `detectPart` in a `useEffect([messages])` over the last finalized ASSISTANT message, moving forward only.

**M6. MockTestSession: the mic is not muted during the prep timer (stale closure).**
`MockTestSession.tsx:145`: the `prepPhase` check is captured when the mic is toggled, and `useAudioCapture` stores `onChunk` once (`onChunkRef.current = onChunk`). The mic is always on before the cue card arrives, so the closure keeps `prepPhase=null` and audio keeps streaming during prep.
Fix: add `prepPhaseRef`, sync it in an effect, and check `prepPhaseRef.current !== 'prep'`.

**M7. Celery: if retries run out on the outer path, `analysis_status` stays "pending" forever.**
`backend/app/tasks/summarize.py:90`: a DB or other error outside the inner try re-raises once retries are exhausted and never writes `failed`, contrary to plan task 7. The frontend polls up to the cap.
Fix: before `raise`, open a short new session that sets `analysis_status='failed'` (best-effort, in try/except).

**M8. A session that never reaches the WS `try` block is never ended.**
`ws/app/routes/session_ws.py:145-162` (C-C reject), `:227-230` (Bedrock init failure), and auth failure all return before the `finally` that calls `_send_transcript`. The frontend no longer PATCHes `ended_at`, so these rows keep `ended_at=null` forever. The mock result page shows "pending" until the cap.
Fix: call `_send_transcript(session_id, sub, [])` on the post-auth failure paths, or have the frontend PATCH `ended_at` only when it receives `closed` before `authenticated`.

## Low

**L1. MockTestResult: the `isError` branch cannot be reached when the first fetch fails.**
`frontend/src/pages/mock-test/MockTestResult.tsx:69`: `if (isLoading || !data)` comes before `:79`, so a 404/500 with no data shows the loading spinner forever.
Also, once the 40-poll cap is hit with status still `pending`, FeedbackStage, MockTestResult and SessionSummary keep showing the pending spinner instead of the "taking longer" message.
Fix: check `isError` first; derive `capped = status==='pending' && dataUpdateCount>=40`.

**L2. The `SkillScore` model does not declare `uq_skill_scores_session_skill`.**
`backend/app/db/models/session.py` has no `__table_args__`. The next `alembic revision --autogenerate` will emit a drop for the constraint, and `on_conflict_do_update(constraint=...)` at `sessions.py` would then fail.
Fix: add `__table_args__ = (UniqueConstraint("session_id","skill", name="uq_skill_scores_session_skill"),)`.

**L3. ws: `session_id` from the auth message is put into REST paths without validation.**
`ws/app/routes/session_ws.py:140` (`/sessions/{session_id}`) and `_send_transcript`. A value like `"<uuid>?x="` or `"../.."` changes the target path. The backend's `student_sub` ownership checks limit the impact, but the input is untrusted.
Fix: `uuid.UUID(session_id)` in `authenticate_websocket`, and close with 1008 on failure.

**L4. The last ASSISTANT turn can be lost at close.**
`bedrock_stream.close()` never calls `_commit_assistant_text()`, so a FINAL text block still in progress when the client disconnects is dropped. Interrupted turns also discard all their text (`_current_assistant_text = ""`), not just the marker.
Fix: call `self._commit_assistant_text()` at the start of `close()`.

**L5. `CORS_ORIGINS` is `list[str]`, so pydantic-settings needs JSON in `.env`.**
`backend/app/core/config.py`: `CORS_ORIGINS=https://app.example.com` (not JSON) crashes startup. Also, opening the frontend on `127.0.0.1:5173` is now blocked by CORS (it was `*` in dev before).
Fix: document the format, or add a validator that splits on commas.

**L6. The timer refresh is not single-flight.**
`authStore.ts:27` (timer) calls `refreshAccessToken()` directly, outside `refreshPromise`. It can race the 401 interceptor's refresh. This is harmless unless Cognito refresh-token rotation is enabled.

## Contract seam check (C-A..C-G)

- **C-A:** ws payload, path, header and `ts` match the backend schema. The backend handler crashes (C1).
- **C-B:** ws body `{student_sub, skill, score:int, notes}`, header and 201 all match. Upsert needs the migration.
- **C-C:** ws reads `session_type/class_id/topic_id/ended_at`; `SessionResponse` provides all four, and `session_type` serializes as `"class"` (verified).
- **C-D:** tool is registered for mock_test only; event shape `{"event":{"cueCard":{topic,bullets}}}` matches `websocket.ts`.
- **C-E:** mock-result is correct; analysis mishandles "unavailable" (M1).
- **C-F:** paths, cookie flags (HttpOnly, Lax, Path `/api/v1/auth`, Secure unless development), `withCredentials`, explicit CORS origins and `/auth/*` excluded from the retry all match. The 401 → `clear cookie` response is returned explicitly, so its headers survive.
- **C-G:** frontend sends `{}`. Backend is broken by H1; the POST /sessions guard is missing (M2).
- **Stale callers:** no remaining frontend callers of `/scores`, PATCH `ended_at`/`xp_awarded`, or the old confirm body. Dev-login (ENVIRONMENT=development, placeholder pool, so JWKS is empty) still works through backend and ws.

## Positive
XP ledger is done properly: `ON CONFLICT DO NOTHING RETURNING`, an in-SQL increment, and the caller owns the commit. The grammar and word-unlock conditional UPDATEs are race-safe. Celery `Retry` is re-raised correctly and the non-fatal steps run in savepoints. The `hmac.compare_digest` checks and startup secret guards are correct in both services. `close()` in ws is idempotent and the `finally` always finalizes once the session is running.

## Unresolved questions
1. Nova Sonic history injection: does the new stream require the history to start with a USER turn, and are there per-message/total size limits? Merged turns can be long. I could not confirm this from the docs (the page did not render).
2. Is the API deployed same-site with the frontend in production? A Lax cookie is not sent on cross-site XHR to `/auth/refresh`.
3. Intended owner of `placement_completed_at`: handle_placement or confirm-placement? This decides the fix for H1.
