# Phase 01 — Server Gate: Timeout Safety Net + Event Release

**Priority:** Critical · **Status:** pending

## Context
- `ws/app/services/bedrock_stream.py` — owns `assistant_speaking` flag
- `ws/app/routes/session_ws.py` — `_keepalive()` reads the flag to decide whether to feed silence
- Brainstorm report: `plans/reports/brainstorm-260604-0136-placement-freeze-halfduplex-gate.md`

## Problem Recap
Keepalive stops feeding silence while `assistant_speaking` is true. The flag is reset ONLY on
`completionEnd`, which doesn't fire per turn → silence never resumes → Nova starves after Q1.

## Changes

### 1. `bedrock_stream.py` — stamp last-audio time (Approach B)
Add `import time` (top of file) and in `__init__`:
```python
self.assistant_speaking = False
self._last_audio_ts: float = 0.0   # monotonic ts of last audioOutput chunk
```
> `time.monotonic()` is fine here — the sandbox restriction on `Date.now()`/`time` applies only
> to Workflow scripts, not the WS server process.

In `_handle_bytes`, on `audioOutput`:
```python
elif "audioOutput" in event:
    self.assistant_speaking = True
    self._last_audio_ts = time.monotonic()
```

### 2. `bedrock_stream.py` — guarded event release (Approach A, additive)
Keep the existing `completionEnd` reset. ALSO reset on an ASSISTANT AUDIO `contentEnd`
(end-of-turn). Guard so TEXT/TOOL contentEnd never flips it (original Phase-0 bug):
```python
elif "contentEnd" in event:
    ce = event["contentEnd"]
    # Only an assistant AUDIO content block ending = end of spoken turn.
    if ce.get("type") == "AUDIO":
        self.assistant_speaking = False
elif "completionEnd" in event:
    self.assistant_speaking = False
```
> NOTE current ordering: the existing `contentEnd`+`type==TOOL` branch (tool dispatch) must stay
> ABOVE this and keep its own behavior. Add the AUDIO check without disturbing tool dispatch.
> If `contentEnd` carries no `type` for audio in this SDK build, this branch simply no-ops and
> Approach B (below) still guarantees release.

### 3. `session_ws.py` — keepalive staleness guard (Approach B core)
Treat `assistant_speaking` as effectively false once audio has gone quiet >0.8s:
```python
import time
_GATE_STALE_S = 0.8

async def _keepalive(stream: BedrockStreamManager) -> None:
    silence = b"\x00\x00" * 3200  # 100 ms @ 16 kHz 16-bit mono
    while stream.is_active:
        await asyncio.sleep(1)
        if not stream.is_active:
            break
        quiet = (time.monotonic() - stream._last_audio_ts) > _GATE_STALE_S
        if not stream.assistant_speaking or quiet:
            stream.add_audio_chunk(silence)
```
> `_last_audio_ts` starts at 0.0 → `quiet` is true before the first AI audio, so silence flows
> from session start (correct — matches original demo behavior).

## Compile Check
```bash
cd ws && python -c "import app.services.bedrock_stream, app.routes.session_ws"
```

## Todo
- [ ] `import time` + `_last_audio_ts` init in bedrock_stream.py
- [ ] Stamp `_last_audio_ts` on audioOutput
- [ ] Guarded AUDIO contentEnd reset (keep TOOL branch intact, keep completionEnd reset)
- [ ] Keepalive staleness guard in session_ws.py
- [ ] Import-compile both modules

## Success Criteria
- After AI finishes a turn (no event OR event), silence resumes within ~1s.
- Tool-result contentEnd does NOT prematurely open the gate.
- Barge-in still works (textOutput interrupted → assistant_speaking=False unchanged).

## Risk
- If Nova streams a legit >0.8s intra-turn gap, silence resumes early — harmless (Nova ignores
  silence while it owns the turn; real audioOutput re-closes the gate next chunk).
