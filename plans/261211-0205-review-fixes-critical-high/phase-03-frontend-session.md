# Phase 03 — Frontend Session / Audio Path

**Owns ONLY:** `frontend/src/services/websocket.ts`, `frontend/src/hooks/{useAudioPlayback,useAudioCapture,useWebSocket}.ts`, `frontend/src/pages/PlacementSession.tsx`, `frontend/src/pages/playground/PlaygroundSession.tsx`, `frontend/src/components/session/stages/SpeakingStage.tsx`, `frontend/src/pages/mock-test/MockTestSession.tsx`, `frontend/src/components/mock-test/**`, audio worklet/util files under `frontend/src/utils/` or `public/` used by capture.
Do NOT edit `api.ts`, `types.ts`, `authStore.ts`, `useAuth.ts` (Phase 04 owns them) — use existing exports.
Contracts: `plan.md` (C-D, C-G, "WS owns session end"). Evidence: `plans/reports/code-reviewer-261211-0205-ws-audio-review.md` (H1, M4, M5) + `...-frontend-review.md` (H4, H7, M3).

## Tasks
1. **H2 mic gate vs playback (pending diff — rework):**
   - `useAudioPlayback` exposes `isPlaying(): boolean` (`ctx.currentTime < nextPlayAt + 0.3`) and closes its AudioContext on unmount.
   - In all 4 pages, send mic audio only when `!aiSpeakingRef.current && !isPlaying()`.
   - `websocket.ts`: release the gate on `contentEnd` only when that content block's type was AUDIO (track the type from contentStart); keep the 800ms timer + completionEnd.
   - On a textOutput interrupted marker, call a new `onInterrupted` config callback → pages call `clearQueue()`.
2. **C1 / WS owns end:**
   - Remove session-end `api.patch('/sessions/{id}', {ended_at…})` calls from the 4 pages; closing the WS ends the session server-side.
   - Keep `PATCH /sessions/{id}/stage` calls.
   - PlacementSession: after confirm-placement succeeds, refetch `/auth/me` and `setProfile` (fixes stale `placement_required` redirect loop). Stop sending client-chosen module/band (backend ignores; send `{}`).
3. **H14 orphan WS:** in each page's create-session effect, add a `cancelled` flag set in cleanup; after each await, bail (and close anything created) if cancelled. Same guard for startCapture vs stopCapture.
4. **M5 close surfaced:** `websocket.ts` `onclose` → `config.onConnectionStatus('closed')` (unless closed intentionally). Pages show an "ended / connection lost" state instead of a silent session.
5. **H12 cue card:**
   - `websocket.ts` handles `event.cueCard` → `onCueCard?.(data: CueCardEvent)` (type already exists).
   - MockTestSession shows CueCard + PrepTimer from it, and mutes mic sending during prep.
   - `detectPart`: run on finalized assistant messages, move forward only.
6. Delete dead `hooks/useWebSocket.ts` if nothing imports it (verify with grep).

## Verify
`cd frontend && npx tsc --noEmit -p .` → 0 errors. `npx vite build --outDir /tmp/ea-build-check` succeeds (don't write into frontend/dist).

## Don'ts
No new deps. GSAP only for animation (gsap.context cleanup). Minimal diff per page — no big refactor into shared hooks.
