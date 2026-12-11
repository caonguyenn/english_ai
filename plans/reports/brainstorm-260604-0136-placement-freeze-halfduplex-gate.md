# Placement Freeze — Half-Duplex Gate Latch

## Problem
Placement (and all live-speech sessions) freeze after AI asks ONE question. AI audio plays, then the session is dead — student speech never reaches Nova, no Q2.

## Root Cause
Mic gate release depends on a single event (`completionEnd`) that is **not guaranteed per conversational turn**. When it doesn't fire after a turn, both ends latch shut on the same flag:

- **Frontend** `websocket.ts:147-163` — `audioOutput` → `aiSpeaking=true`; release ONLY on `completionEnd`. While true, `PlacementSession.tsx:163-166` drops 100% of mic frames.
- **Server** `bedrock_stream.py:181-184` — `audioOutput` → `assistant_speaking=true`; reset ONLY on `completionEnd`. Keepalive `session_ws.py:43-49` stops feeding silence while true → Nova receives zero audio input after Q1 → waits forever.

Stuck flag on BOTH ends → hard freeze. Matches Phase-0 journal's untested-flag warning (`260529-0540`).

Affects all 4 flows that copy the pattern: PlacementSession, MockTestSession, PlaygroundSession, SpeakingStage.

## Decision (user-approved)
- **Approach A + B safety net**, scope = **all session types**.
- No live logs available → timeout (B) is the *primary* guarantee; event release (A) is the low-latency layer on top.

## Fix Design

### B — Timeout release (primary, both ends)
AI audio chunks arrive near-continuously while speaking (24kHz, sub-100ms gaps). A no-audio gap > ~800ms reliably = end of turn, with no mid-sentence false release.

- **Frontend (`websocket.ts`)**: on each `audioOutput`, set speaking=true AND (re)arm an 800ms timer; timer fire → speaking=false. Any real event release cancels/short-circuits it.
- **Server (`bedrock_stream.py`)**: stamp `_last_audio_ts = time.monotonic()` on each `audioOutput`. Keepalive treats `assistant_speaking` as effectively false when `now - _last_audio_ts > 0.8s`, so silence resumes even if no terminal event arrives. (`time.monotonic()` is fine here — sandbox restriction applies only to Workflow scripts, not the WS server.)

### A — Event release (low-latency layer, additive)
Keep existing `completionEnd` release (fires immediately when it does arrive). Additionally release on a `contentEnd` that carries an end-of-turn `stopReason` (e.g. `END_TURN`) — guarded so a TEXT-block `contentEnd` can never release mid-speech (this was the original Phase-0 bug). If neither event matches in this SDK build, B still guarantees release.

### Single source of truth
Gate logic lives in `websocket.ts` (client) + `bedrock_stream.py` (server). All 4 pages already delegate via `onAiSpeakingChange` → fixing the shared layer fixes every flow with no per-page edits.

## Files
- `frontend/src/services/websocket.ts` — add timer + guarded event release
- `ws/app/services/bedrock_stream.py` — add `_last_audio_ts`, stamp on audioOutput
- `ws/app/routes/session_ws.py` — keepalive staleness guard
- (no per-page changes needed)

## Tuning
- Timeout: 800ms (const). Lower = snappier mic, higher false-release risk; 800 is safe vs 24kHz chunk cadence + network jitter.

## Success Criteria
- Placement runs full 6-question sequence without freezing.
- Mic reopens < ~1s after AI stops speaking each turn.
- No mid-sentence mic reopen (no false release).
- Same verified for MockTest, Playground, class SpeakingStage.

## Risks
- 800ms tail latency before mic reopens (acceptable for turn-based tutoring).
- If Nova streams audio with a >800ms intra-turn gap, premature release possible — mitigated: real `audioOutput` resumption re-closes gate immediately.

## Open Questions
- Exact `contentEnd`/`stopReason` shape unconfirmed (no logs) → A built defensively; capture one session's event stream later to tighten A and possibly drop the timeout.
