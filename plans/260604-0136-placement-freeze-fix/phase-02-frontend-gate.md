# Phase 02 — Frontend Gate: Timeout Safety Net + Event Release

**Priority:** Critical · **Status:** pending · **Depends on:** none (independent of Phase 01)

## Context
- `frontend/src/services/websocket.ts` — `SessionWebSocket.handleMessage`, the ONLY place
  `onAiSpeakingChange` is fired. All 4 pages delegate here:
  - `pages/PlacementSession.tsx:91`, `pages/playground/PlaygroundSession.tsx:82`,
    `pages/mock-test/MockTestSession.tsx:75`, `components/session/stages/SpeakingStage.tsx:69`
- **No per-page edits** — fixing this class fixes all 4 flows.

## Problem Recap
`websocket.ts:148` fires `onAiSpeakingChange(true)` on every `audioOutput`; fires `(false)`
ONLY on `completionEnd` (line 161). `completionEnd` doesn't arrive per turn → gate latches →
pages drop 100% of mic frames forever.

## Changes — `websocket.ts`

### 1. Add timer field + helper (Approach B)
On the class:
```ts
private aiSpeakingTimer: ReturnType<typeof setTimeout> | null = null;
private static readonly AI_SILENCE_MS = 800;
```
Helper that centralizes the gate (idempotent set + timeout re-arm):
```ts
private setAiSpeaking(speaking: boolean): void {
  if (this.aiSpeakingTimer) {
    clearTimeout(this.aiSpeakingTimer);
    this.aiSpeakingTimer = null;
  }
  this.config.onAiSpeakingChange?.(speaking);
  if (speaking) {
    // Safety net: if no further audio arrives, force-release the gate.
    this.aiSpeakingTimer = setTimeout(() => {
      this.aiSpeakingTimer = null;
      this.config.onAiSpeakingChange?.(false);
    }, SessionWebSocket.AI_SILENCE_MS);
  }
}
```

### 2. Route audioOutput + completionEnd through helper
```ts
} else if (evt['audioOutput']) {
  this.setAiSpeaking(true);          // was: onAiSpeakingChange?.(true) — now re-arms timer
  // ... existing base64 decode + onAudioOutput unchanged ...
} else if (evt['completionEnd']) {
  this.setAiSpeaking(false);         // was: onAiSpeakingChange?.(false)
}
```

### 3. Event release on end-of-turn contentEnd (Approach A, guarded)
In the existing `contentEnd` branch (line ~144), add an AUDIO-only release. Current handler
calls `onContentEnd()` (closes transcript bubble) — keep that. The `contentEnd` event carries
no role on the FE, so guard on the role tracked at the last contentStart:
```ts
} else if (evt['contentEnd']) {
  this.config.onContentEnd();
  // End of an assistant spoken turn → release gate immediately (low-latency layer).
  // Guarded by currentRole so a USER/TOOL contentEnd never opens the gate mid-AI-speech.
  if (this.currentRole === 'ASSISTANT') {
    this.setAiSpeaking(false);
  }
}
```
> If this proves too eager (e.g. ASSISTANT TEXT contentEnd fires before audio finishes), the
> 800ms timer is the real guarantee and this line can be dropped. Keep it for latency; verify
> in Phase 03.

### 4. Cleanup on close()
Clear the timer in `close()` to avoid a late release firing after disconnect:
```ts
if (this.aiSpeakingTimer) { clearTimeout(this.aiSpeakingTimer); this.aiSpeakingTimer = null; }
```

## Compile Check
```bash
cd frontend && npx tsc --noEmit
```

## Todo
- [ ] Add `aiSpeakingTimer` field + `AI_SILENCE_MS` const
- [ ] Add `setAiSpeaking()` helper
- [ ] Route audioOutput + completionEnd through helper
- [ ] Guarded ASSISTANT contentEnd release
- [ ] Clear timer in `close()`
- [ ] `tsc --noEmit` clean

## Success Criteria
- `onAiSpeakingChange(false)` always fires ≤800ms after last audioOutput, even with no terminal event.
- No mid-sentence release (continuous audioOutput keeps re-arming the timer).
- All 4 pages resume mic capture without code changes.

## Risk
- 800ms tail latency before mic reopens — acceptable for turn-based tutoring; tune down only if
  Phase 03 shows it feels sluggish AND no false releases appear.
