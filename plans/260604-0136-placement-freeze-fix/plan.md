---
title: "Placement Freeze Fix — Half-Duplex Gate Latch"
status: in-progress
blockedBy: []
blocks: []
created: 2026-06-04
---

# Placement Freeze Fix — Half-Duplex Gate Latch

## Problem
Live-speech sessions freeze after the AI asks ONE question. AI audio plays, then student
speech never reaches Nova → no follow-up question → dead session. Affects Placement,
MockTest, Playground, and class SpeakingStage.

## Root Cause (verified)
Mic gate release depends on `completionEnd`, which Nova does NOT emit per conversational
turn (only at whole-completion close). Both ends latch on the same stuck flag:
- **FE** `websocket.ts:147-163` — `audioOutput`→`aiSpeaking=true`; release ONLY on `completionEnd`.
  While true, every page drops 100% of mic frames.
- **Server** `bedrock_stream.py:181-184` — same flag; keepalive `session_ws.py:48` stops feeding
  silence while true → Nova gets zero input after Q1 → waits forever.

Full analysis: `plans/reports/brainstorm-260604-0136-placement-freeze-halfduplex-gate.md`

## Approved Approach
**A (event release) + B (silence-timeout safety net)**, both ends. No live logs available →
B is the *primary* guarantee, A is the low-latency layer. Scope = all 4 session types via the
shared layers only (every page delegates through `onAiSpeakingChange` — zero per-page edits).

## Key Design Points
- **Timeout = 800ms.** AI audio chunks arrive sub-100ms apart while speaking; an 800ms gap
  reliably means end-of-turn with no mid-sentence false release.
- **Single source of truth.** Gate logic stays in `websocket.ts` (client) + `bedrock_stream.py`
  / `session_ws.py` (server). The 4 pages are untouched.
- **A is additive & guarded.** Keep `completionEnd` release; ALSO release on an end-of-turn
  `contentEnd` (guarded so a TEXT-block contentEnd can't release mid-speech — the original
  Phase-0 bug). If neither matches in this SDK build, B still guarantees release.
- **Server restores demo behavior.** Original `backend/server.py` keepalive fed silence
  unconditionally and worked; the staleness guard re-creates that fallback while keeping barge-in.

## Phases
| # | Phase | File | Status |
|---|-------|------|--------|
| 1 | Server timeout safety net + event release | [phase-01-server-gate.md](phase-01-server-gate.md) | completed |
| 2 | Frontend timeout safety net + event release | [phase-02-frontend-gate.md](phase-02-frontend-gate.md) | completed |
| 3 | Manual verification (all 4 session types) | [phase-03-verify.md](phase-03-verify.md) | pending |

## Files Touched
- `ws/app/services/bedrock_stream.py` — `_last_audio_ts` stamp on audioOutput; guarded event reset
- `ws/app/routes/session_ws.py` — keepalive staleness guard
- `frontend/src/services/websocket.ts` — timeout timer + guarded event release

## Success Criteria
- Placement runs full 6-question sequence without freezing.
- Mic reopens < ~1s after AI stops each turn; no mid-sentence reopen.
- Verified for MockTest, Playground, SpeakingStage.

## Out of Scope
- Deleting legacy `backend/server.py` (separate cleanup commit).
- Tightening A by confirming exact `contentEnd`/`stopReason` shape (needs live logs — follow-up).
