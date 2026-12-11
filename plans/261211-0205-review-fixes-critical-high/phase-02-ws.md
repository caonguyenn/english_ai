# Phase 02 — WS Server (Nova Sonic)

**Owns:** `ws/**` only. Contracts: `plan.md` (C-A, C-B, C-C, C-D). Evidence: `plans/reports/code-reviewer-261211-0205-ws-audio-review.md`.
Priority: Critical. Status: pending. Note: uncommitted half-duplex diff exists in `session_ws.py` + `bedrock_stream.py` — rework it, don't blindly revert.

## Tasks
1. **C1 transcript:** accumulate turns from `textOutput`: USER text, and ASSISTANT text from the FINAL generation stage only (skip SPECULATIVE duplicates and `{"interrupted": true}` markers). `ts` = ms since session start. In the route's `finally`, call C-A exactly once (internal secret, 10s timeout, log failure). Must survive stream rotation (task 4).
2. **C3 auth fail-open:**
   - `ENVIRONMENT` default `"production"`.
   - Non-development: refuse startup if JWKS fetch fails, or `INTERNAL_SECRET` empty / `change-me-in-production`.
   - Unsigned decode only when `ENVIRONMENT == "development"`.
   - Verify `token_use == "access"` and `client_id` (skip in dev bypass).
3. **H6/M1 session validation:** at connect, apply C-C before opening Bedrock; reject (send error event, close) on mismatch.
4. **H4 stream rotation (feature #4):**
   - Nova Sonic caps a connection at ~8 min. Rotate at `SESSION_ROTATE_SECONDS` (setting, default 450), at a turn boundary: when the assistant isn't speaking, or force after +60s.
   - New stream gets the same system prompt plus condensed history: last N turns as text content blocks with USER/ASSISTANT roles before the audio content. Check the Bedrock event protocol already used in `bedrock_stream.py`.
   - Tool handler, transcript and client socket persist across rotation. The client sees no disconnect.
5. **H5 close():** always cancel tasks + close the input stream; idempotent via separate `_closed` flag.
6. **H3 keepalive:**
   - Track `last_client_audio_ts` when client binary audio arrives.
   - Keepalive sends 100ms silence only when no client audio for >0.3s; no `assistant_speaking` gating.
   - Remove the now-unneeded `_last_audio_ts` / route access to the private attribute. Keep the `assistant_speaking` flag only if something else still uses it.
7. **C-B scores:** `_record_skill_score` → internal secret + `student_sub` in body. Accept numeric floats that are whole numbers (e.g. 85.0).
8. **C-D cue card (H12):** register tool `show_cue_card` in the mock_test tool config only. Instruct its use in the Part 2 prompt (`prompt_mock_test.py` / tool instructions). Handler forwards the event via a callback (like `on_level_up`) → route sends the JSON frame. Return `{"status":"shown"}` to NovaSonic.
9. **M7 log flood / swallowed errors:** `_forward_responses` logs exceptions (not bare pass); stop per-chunk error spam once the stream is dead.
10. Fix stale docs: route docstring (`session_id: 42`, `type` options incl. mock_test), tool_handler header (false timeout claim).

## Verify
`cd ws && /home/caonguyen/english_ai/.venv/bin/python -m compileall -q app main.py`; add a unit test file `ws/tests/test_transcript_and_tools.py` (pytest) for: transcript accumulation (SPECULATIVE skipped, interrupted skipped), score float handling, cue-card handler gating to mock_test, keepalive gating logic (pure function). Run it.

## Don'ts
No DB imports. Don't touch `backend/`, `frontend/`, `.env`. No blocking I/O.
