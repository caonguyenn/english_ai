# Phase 03 — Manual Verification (All Session Types)

**Priority:** High · **Status:** pending · **Depends on:** Phase 01 + Phase 02

## Why Manual
The bug is a real-time audio turn-taking timing issue with live NovaSonic. No unit test can
reproduce Bedrock's per-turn event cadence faithfully. Verify against the running stack.

## Setup
```bash
docker compose up -d            # postgres + redis + backend(8000) + ws(8080) + celery + frontend(5173)
docker compose logs -f ws       # watch gate behavior in a second terminal
```

## Test Matrix

### T1 — Placement (primary repro)
1. Log in → Placement Assessment.
2. Click mic, answer Q1, stop speaking.
3. **PASS:** AI asks Q2 within ~1-2s; mic frames flow again. Complete all 6 questions → band result.
4. **FAIL (old bug):** session frozen after Q1, no Q2.

### T2 — Playground (`PlaygroundSession.tsx`)
Start any topic → hold a 3+ turn back-and-forth. PASS: every turn alternates cleanly.

### T3 — Mock Test (`MockTestSession.tsx`)
Start mock test → answer across the 3-part IELTS script. PASS: examiner advances each part.

### T4 — Class SpeakingStage (`SpeakingStage.tsx`)
Enter a class with a Stage-3 speaking step → multi-turn exchange. PASS: turns alternate.

## What to Watch in Logs
- WS log: silence resumes after each AI turn (keepalive staleness guard firing) — no long gaps.
- No premature gate release mid-AI-speech (would show as garbled/cut user audio reaching Nova,
  or AI interrupting itself).
- Browser console: `onAiSpeakingChange(false)` fires per turn (add a temp `console.debug` if needed, remove after).

## Edge Checks
- [ ] Tool call mid-session (e.g. placement `trigger_level_up`) does NOT open gate early.
- [ ] Barge-in (user talks over AI) still interrupts correctly.
- [ ] Closing the session mid-AI-speech leaves no dangling timer (no late state update warning in console).

## Todo
- [ ] T1 Placement full 6-Q run
- [ ] T2 Playground multi-turn
- [ ] T3 Mock Test 3 parts
- [ ] T4 SpeakingStage multi-turn
- [ ] Edge: tool call / barge-in / clean close
- [ ] Remove any temp debug logs

## Success Criteria
All four flows complete multi-turn conversations with no freeze and no mid-sentence mic reopen.

## If It Still Freezes
- Confirm Phase 01 keepalive guard is live (`docker compose logs ws` shows silence post-turn).
- Confirm Phase 02 timer fires (browser console).
- Lower `AI_SILENCE_MS` / `_GATE_STALE_S` only if false-negative on release; raise if false release.
- Capture one session's raw WS event stream → tighten Approach A `contentEnd`/`stopReason` match
  (the deferred follow-up from the brainstorm report).
