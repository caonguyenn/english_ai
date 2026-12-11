---
phase: 6
title: "Integration + Celery"
status: complete
priority: P1
effort: 10h
blockedBy: [phase-03, phase-05, phase-05b]
blocks: [phase-07]
owner: frontend/src/services/websocket.ts, backend/app/tasks/*, ws/app/services/prompt-builder.py
completed: 2026-05-27
---

# Phase 6: Integration + Celery

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — NovaSonic tools, prompt variables, level-up model, Celery pattern
- [Backend Research](../reports/researcher-260527-0652-backend-patterns.md) — Celery + FastAPI, tool processing
- [Phase 3](./phase-03-websocket-server.md) — WS server, BedrockStreamManager, tool handler
- [Phase 5](./phase-05-frontend-student-pages.md) — session pages expecting WS wiring

## Overview

Wire everything together: frontend session pages connect to WS server via `websocket.ts` service, WS server fetches real student context for NovaSonic prompts, tool handler persists scores via REST API, level-up events propagate to frontend, and Celery handles post-session transcript summarization.

## Key Insights

- `websocket.ts` wraps existing `useWebSocket` hook with session lifecycle (start, audio routing, events, end)
- `prompt_builder.py` fetches student + module + last 3 summaries from REST API
- Tool handler calls REST to persist `skill_scores` and validate `trigger_level_up`
- Level-up approved → WS sends JSON event `{"event": {"levelUp": {...}}}` → frontend shows overlay
- Celery: fire `summarize_session.delay(session_id)` on `PATCH /sessions/{id}` (session end)
- Sync fallback: if Celery not running, summarize inline (development mode)
- Playground XP cap enforced in `session_service.py` when awarding XP

## Requirements

### Functional
- Frontend session pages stream audio bidirectionally via WebSocket
- System prompt includes student name, module info, last 3 summaries, weakness tags
- `record_skill_score` tool persists to DB via REST API
- `trigger_level_up` tool validates via `level_up_service` → creates audit log on success
- Level-up event sent to frontend via WS → triggers overlay
- Post-session Celery task summarizes transcript → stores `summary_json`
- Playground XP daily cap enforced

### Non-Functional
- Audio latency < 100ms end-to-end (frontend → WS → Bedrock → WS → frontend)
- Celery task completes within 30s
- Graceful degradation if Celery worker not running

## Architecture

```
Frontend Session Page
    ↓ (WebSocket connect → first msg: {"type":"auth","token":"..."})
    ↓ then binary PCM / JSON control frames
WS Server (:8080)
    ├── auth.py validates first-message token
    ├── prompt_builder.py fetches context from REST API
    ├── bedrock_stream.py manages NovaSonic session
    └── tool_handler.py
            ├── record_skill_score → POST /sessions/{id}/scores (REST)
            └── trigger_level_up → calls level_up_service logic
                    ├── approved → audit log + update student + WS event to frontend
                    └── rejected → return reason to NovaSonic

Backend REST (:8000)
    ├── PATCH /sessions/{id} → fires Celery task
    └── Celery Worker
            └── summarize_session(session_id)
                    → reads transcript_json
                    → generates summary (Bedrock text model or simple extraction)
                    → stores summary_json
```

### Data Flow: Complete Session Lifecycle

```
1. Frontend: user clicks "Start Class"
   → POST /sessions { session_type: "class", class_id: 5 }
   → receives { id: 42, ... }
   → sessionStore.setSession(42, "class", 5)

2. Frontend: websocket.ts connects
   → WS ws://localhost:8080/ws/session?type=class&ref_id=5
   → ws.onopen: send {"type":"auth","token":"<AccessToken>"} as first message

3. WS Server: accepts connection → validates first-message token
   → prompt_builder.py:
     → GET /auth/me (internal, using student token) → student context
     → GET /modules/{module_id} → module info
     → GET /students/{id}/history?limit=3 → last 3 sessions → extract summary_json
     → GET /students/{id}/progress → weakness tags
   → builds full system prompt
   → initializes BedrockStreamManager with prompt + tools

4. During session:
   → frontend captures PCM audio → binary WS frame → Bedrock
   → Bedrock responds: audio output → WS JSON event → frontend plays audio
   → Bedrock responds: text output → WS JSON event → frontend shows transcript
   → Bedrock calls tool:
     → record_skill_score: tool_handler → POST /sessions/42/scores
     → trigger_level_up: tool_handler → validate → approve/reject

5. Level-up approved:
   → level_up_service creates audit log, updates student
   → WS sends: {"event": {"levelUp": {"from_module": "...", "to_module": "...", "band": 5.0}}}
   → frontend shows LevelUpOverlay

6. Session end (user clicks exit or NovaSonic ends):
   → frontend: PATCH /sessions/42 { ended_at, transcript_json, xp_awarded }
   → backend: awards XP (checks playground cap if applicable)
   → backend: fires summarize_session.delay(42)
   → frontend: shows SessionSummary modal
   → WS connection closes
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `frontend/src/services/websocket.ts` | Session WS lifecycle manager |
| `backend/app/tasks/__init__.py` | |
| `backend/app/tasks/celery_app.py` | Celery configuration |
| `backend/app/tasks/summarize.py` | Post-session summarization task |

### Modify
| Path | Reason |
|------|--------|
| `ws/app/services/prompt-builder.py` | Replace placeholder with real context fetching |
| `ws/app/services/tool-handler.py` | Wire to REST API for persistence |
| `frontend/src/pages/modules/ClassRoom.tsx` | Connect to websocket.ts (import + use) |
| `frontend/src/pages/playground/PlaygroundSession.tsx` | Connect to websocket.ts |
| `frontend/src/pages/PlacementSession.tsx` | Connect to websocket.ts |
| `backend/app/api/v1/routes/sessions.py` | Add Celery task dispatch on PATCH |

### Keep (read-only reference)
| Path | Notes |
|------|-------|
| `frontend/src/hooks/useWebSocket.ts` | websocket.ts builds on top of this |
| `frontend/src/hooks/useAudioCapture.ts` | Used by session pages |
| `frontend/src/hooks/useAudioPlayback.ts` | Used by session pages |

## Implementation Steps

### Step 1: Frontend WebSocket Service

```typescript
// frontend/src/services/websocket.ts
import { useWebSocket } from '../hooks/useWebSocket';
import { useSessionStore } from '../store/sessionStore';
import { useAuthStore } from '../store/authStore';

const WS_BASE_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:8080';

export interface SessionWebSocketConfig {
  sessionType: 'class' | 'playground' | 'placement';
  refId: number | null;
  onAudioOutput: (audioBytes: ArrayBuffer) => void;
  onTextOutput: (text: string, role: 'USER' | 'ASSISTANT') => void;
  onToolResult: (toolName: string, result: unknown) => void;
  onLevelUp: (data: { from_module: string; to_module: string; band: number }) => void;
  onConnectionStatus: (status: string) => void;
  onError: (error: string) => void;
}

export class SessionWebSocket {
  private ws: WebSocket | null = null;
  private config: SessionWebSocketConfig;

  constructor(config: SessionWebSocketConfig) {
    this.config = config;
  }

  connect(): void {
    const token = useAuthStore.getState().accessToken;
    if (!token) throw new Error('Not authenticated');

    const params = new URLSearchParams({
      type: this.config.sessionType,
      ...(this.config.refId && { ref_id: String(this.config.refId) }),
    });

    this.ws = new WebSocket(`${WS_BASE_URL}/ws/session?${params}`);
    // NOTE: WebSocket API doesn't support custom headers in browser.
    // Use protocol-based token passing or first-message auth.
    // Alternative: pass token as subprotocol or first JSON message.
    
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = this.handleMessage.bind(this);
    this.ws.onclose = this.handleClose.bind(this);
    this.ws.onerror = () => this.config.onError('Connection error');
  }

  sendAudio(pcmData: ArrayBuffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(pcmData);
    }
  }

  close(): void {
    if (this.ws) {
      this.ws.send('close');
      this.ws.close();
      this.ws = null;
    }
  }

  private handleMessage(event: MessageEvent): void {
    if (event.data instanceof ArrayBuffer) {
      // Binary = audio output (if server sends binary)
      this.config.onAudioOutput(event.data);
      return;
    }

    const data = JSON.parse(event.data);
    if (!data.event) return;

    const evt = data.event;

    if (evt.connectionStatus) {
      this.config.onConnectionStatus(evt.connectionStatus.status);
    } else if (evt.audioOutput) {
      // Base64 encoded audio
      const audioBytes = Uint8Array.from(atob(evt.audioOutput.content), c => c.charCodeAt(0));
      this.config.onAudioOutput(audioBytes.buffer);
    } else if (evt.textOutput) {
      this.config.onTextOutput(evt.textOutput.content, evt.textOutput.role);
    } else if (evt.levelUp) {
      this.config.onLevelUp(evt.levelUp);
    } else if (evt.toolResult) {
      this.config.onToolResult(evt.toolResult.toolName, evt.toolResult.result);
    }
  }

  private handleClose(): void {
    this.ws = null;
  }
}
```

**Browser WS Auth Note:** Browser WebSocket API doesn't support custom headers. Solutions:
1. Pass token as first JSON message after connect (server validates before accepting Bedrock stream)
2. Pass token as query param (against CLAUDE.md rules — tokens in URLs get logged)
3. Use subprotocol field: `new WebSocket(url, [token])` — server reads from `Sec-WebSocket-Protocol`

**Chosen approach:** First-message auth pattern (standardized shape):
```typescript
// After ws.onopen — send BEFORE any audio:
// session_id REQUIRED — WS server uses it to route skill scores (Red Team Fix #2)
this.ws.send(JSON.stringify({ type: "auth", token: accessToken, session_id: sessionId }));
```

Server handles in `authenticate_websocket()` (ws/app/auth.py, implemented in Phase 3):
```python
# Expects: {"type": "auth", "token": "<AccessToken>", "session_id": 42}
# Returns payload dict on success (payload["_session_id"] = session_id), closes 1008 on failure
```

### Step 2: Complete Prompt Builder

```python
# ws/app/services/prompt-builder.py
import httpx
from ws.app.config import settings

REST_BASE = f"http://localhost:{settings.REST_PORT}"

async def build_system_prompt(session_type: str, ref_id: int | None, token: str) -> str:
    """Build full NovaSonic system prompt with real student context.
    
    Fetches from REST API using the student's token.
    """
    headers = {"Authorization": f"Bearer {token}"}
    
    # Red Team Fix #10: parallelize independent calls, add timeout
    async with httpx.AsyncClient(base_url=REST_BASE, timeout=3.0) as client:
        # Fetch profile, progress, history in parallel
        me_task = client.get("/auth/me", headers=headers)
        # (progress + history need student.id — fetch profile first, then parallelize)
        me_resp = await me_task
        me_resp.raise_for_status()
        student = me_resp.json()

        progress_resp, history_resp = await asyncio.gather(
            client.get(f"/students/{student['id']}/progress", headers=headers),
            client.get(f"/students/{student['id']}/history?limit=3", headers=headers),
        )
        progress = progress_resp.json() if progress_resp.status_code == 200 else {}
        history_data = history_resp.json() if history_resp.status_code == 200 else []
        summaries = [s["summary_json"] for s in history_data if s.get("summary_json")]
        
        # Fetch module + class info in parallel
        module_info = ""
        class_info = ""
        mod_task = (
            client.get(f"/modules/{student['current_module_id']}", headers=headers)
            if student.get("current_module_id") else None
        )
        class_task = (
            client.get(f"/classes/{ref_id}", headers=headers)
            if session_type == "class" and ref_id else None
        )
        tasks = [t for t in [mod_task, class_task] if t is not None]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        idx = 0
        if mod_task:
            mod_resp = results[idx]; idx += 1
            if not isinstance(mod_resp, Exception) and mod_resp.status_code == 200:
                module = mod_resp.json()
                module_info = (
                    f"Student is in module: {module['title']} "
                    f"(IELTS band {module['band_min']}-{module['band_max']}). "
                )
        if class_task:
            class_resp = results[idx]
            if not isinstance(class_resp, Exception) and class_resp.status_code == 200:
                cls = class_resp.json()
                class_info = (
                    f"This is a {cls['skill_type']} class: {cls['title']}. "
                    f"{cls.get('description', '')} "
                    f"{cls.get('system_prompt_addendum', '')}"
                )
    
    # Assemble prompt
    base_prompt = (
        f"You are an expert English teacher. The student's name is {student.get('name', 'there')}. "
        f"Their total XP is {student.get('xp_total', 0)}. "
        f"{module_info}"
    )
    
    # Add weakness context
    weak_areas = progress.get("weak_areas", [])
    if weak_areas:
        base_prompt += f"Focus areas for improvement: {', '.join(weak_areas)}. "
    
    # Add recent session context (condensed summaries, NEVER raw transcripts)
    # Red Team Fix #11: bracket summary text to prevent prompt injection
    if summaries:
        base_prompt += "Recent session summaries (for context continuity): "
        for i, summary in enumerate(summaries[:3], 1):
            if isinstance(summary, dict):
                summary_text = str(summary.get('summary', ''))[:500]  # hard cap 500 chars
                base_prompt += f"[Session {i} summary]: {summary_text} [end summary] "
    
    # Session-type specific instructions
    if session_type == "placement":
        base_prompt += (
            "You are conducting an English placement assessment. "
            "Ask 6-8 questions of increasing difficulty. "
            "Cover: basic conversation, describing experiences, opinions on abstract topics, complex argumentation. "
            "Do NOT tell the student their score during the assessment. "
            "At the end, use record_skill_score for each skill area assessed."
        )
    elif session_type == "playground":
        base_prompt += (
            "This is a free conversation session. Let the student lead. "
            "Gently correct mistakes. Keep it natural and encouraging."
        )
    elif session_type == "class":
        base_prompt += class_info
    
    # Tool usage instructions
    base_prompt += (
        " Use record_skill_score at session end for each skill practiced. "
        "Use trigger_level_up ONLY if confident student has mastered the module "
        "(requires high scores across multiple sessions)."
    )
    
    # Output format
    base_prompt += (
        " Keep responses concise and spoken-friendly: short sentences, no bullet points, no markdown."
    )
    
    return base_prompt
```

### Step 3: Wire Tool Handler to REST

```python
# ws/app/services/tool-handler.py (updated)
import httpx
from ws.app.config import settings

REST_BASE = f"http://localhost:{settings.REST_PORT}"

class ToolHandler:
    def __init__(self, token: str, session_id: int | None = None):
        # Red Team Fix #14: Cognito access tokens expire in 1hr.
        # For MVP: sessions are expected < 60min. Implement token refresh in a future phase.
        # Mitigation: enforce max session duration of 45min on WS server (close with event after 45min idle).
        # The WS server should reject/close sessions after 50min and instruct frontend to reconnect.
        self.token = token
        self.session_id = session_id  # passed from auth first-message (Red Team Fix #2)
        self.recorded_scores: list[dict] = []
    
    async def process_tool(self, tool_name: str, tool_input: dict) -> dict:
        if tool_name == "record_skill_score":
            return await self._record_skill_score(tool_input)
        elif tool_name == "trigger_level_up":
            return await self._trigger_level_up(tool_input)
        return {"error": f"Unknown tool: {tool_name}"}
    
    async def _record_skill_score(self, input_data: dict) -> dict:
        """Persist skill score via REST API."""
        if not self.session_id:
            return {"error": "No active session"}
        
        headers = {"Authorization": f"Bearer {self.token}"}
        async with httpx.AsyncClient(base_url=REST_BASE) as client:
            resp = await client.post(
                f"/sessions/{self.session_id}/scores",
                json={
                    "skill": input_data["skill"],
                    "score": input_data["score"],
                    "notes": input_data.get("notes", ""),
                },
                headers=headers,
            )
            if resp.status_code == 200:
                self.recorded_scores.append(input_data)
                return {"status": "recorded", "skill": input_data["skill"], "score": input_data["score"]}
            return {"error": f"Failed to record: {resp.text}"}
    
    async def _trigger_level_up(self, input_data: dict) -> dict:
        """Validate level-up via backend service call."""
        if not self.session_id:
            return {"error": "No active session"}
        
        # Validation Session 1 decision: use X-Internal-Secret header
        # Secret shared between WS server and backend REST (env var WS_INTERNAL_SECRET)
        internal_headers = {"X-Internal-Secret": settings.WS_INTERNAL_SECRET}
        async with httpx.AsyncClient(base_url=REST_BASE) as client:
            resp = await client.post(
                f"/sessions/{self.session_id}/level-up",
                json={
                    "reason": input_data["reason"],
                    "evidence": input_data["evidence"],
                },
                headers=internal_headers,
            )
            result = resp.json()
            return result  # {"approved": bool, "reason": str, ...}
```

### Step 4: Level-Up Event to Frontend

In WS session handler, after tool result for `trigger_level_up`:
```python
# In session_ws.py, tool handling section:
if tool_name == "trigger_level_up":
    result = await tool_handler.process_tool(tool_name, tool_input)
    if result.get("approved"):
        # Send level-up event to frontend
        await websocket.send_json({
            "event": {
                "levelUp": {
                    "from_module": result["from_module"],
                    "to_module": result["to_module"],
                    "band": result["new_band"],
                }
            }
        })
```

### Step 5: Celery Setup

```python
# backend/app/tasks/celery_app.py
from celery import Celery
from app.core.config import settings

celery_app = Celery("english_ai")
celery_app.conf.broker_url = settings.REDIS_URL
celery_app.conf.result_backend = settings.REDIS_URL
celery_app.conf.task_serializer = "json"
celery_app.conf.result_serializer = "json"
celery_app.conf.accept_content = ["json"]
```

```python
# backend/app/tasks/summarize.py
from app.tasks.celery_app import celery_app
from app.db.session import async_session
from app.db.models.session import Session
from sqlalchemy import select
import asyncio

@celery_app.task(bind=True, max_retries=3)
def summarize_session(self, session_id: int):
    """Summarize session transcript. Stores condensed summary_json.
    Red Team Fix #7: use synchronous SQLAlchemy — avoid asyncio.run() + async engine conflict.
    Celery prefork workers don't share event loops with the FastAPI server.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.core.config import settings
    # Sync engine for Celery — separate from the async engine used by FastAPI
    sync_url = settings.DATABASE_URL.replace("+asyncpg", "")
    sync_engine = create_engine(sync_url)
    SyncSession = sessionmaker(sync_engine)

    with SyncSession() as db:
        from app.db.models.session import Session as SessionModel
        session = db.get(SessionModel, session_id)
        if not session or not session.transcript_json:
            return
        transcript = session.transcript_json
        summary = _extract_summary(transcript)
        session.summary_json = summary
        db.commit()

def _extract_summary(transcript: dict) -> dict:
    """MVP summarization: extract last N turns, key corrections, topics covered.
    
    Phase 7+ could call Bedrock text model for richer summaries.
    """
    turns = transcript.get("turns", [])
    
    # Extract AI corrections (turns where AI references a mistake)
    # Extract topics discussed
    # Extract student's main points
    
    summary = {
        "summary": f"Session with {len(turns)} exchanges.",
        "topics_covered": [],
        "corrections_made": [],
        "student_strengths": [],
        "areas_to_improve": [],
    }
    
    # Simple heuristic extraction
    for turn in turns[-10:]:  # Last 10 turns for recency
        if turn.get("role") == "ASSISTANT" and "correct" in turn.get("text", "").lower():
            summary["corrections_made"].append(turn["text"][:100])
    
    return summary
```

### Step 6: Wire Celery to Session PATCH

```python
# In backend/app/api/v1/routes/sessions.py (add to existing PATCH handler)
from app.tasks.summarize import summarize_session
from app.core.config import settings

@router.patch("/{session_id}")
async def end_session(session_id: int, body: SessionPatch, ...):
    session = await session_service.end_session(db, session_id, body)
    
    # Fire summarization task
    if session.transcript_json:
        try:
            summarize_session.delay(session_id)
        except Exception:
            # Celery not running — summarize inline (dev mode)
            if settings.ENVIRONMENT == "development":
                await _summarize(session_id)
    
    return session
```

### Step 7: Playground XP Cap Enforcement

```python
# In backend/app/services/session_service.py (enhance end_session)
async def end_session(self, db: AsyncSession, session_id: int, data: SessionPatch) -> Session:
    session = await db.get(Session, session_id)
    
    # Enforce playground XP cap
    if session.session_type == "playground" and data.xp_awarded:
        remaining = await self.check_playground_xp_cap(db, session.student_id)
        if data.xp_awarded > remaining:
            data.xp_awarded = remaining  # Cap it
    
    # Apply updates
    if data.ended_at:
        session.ended_at = data.ended_at
    if data.transcript_json:
        session.transcript_json = data.transcript_json
    if data.xp_awarded is not None:
        session.xp_awarded = data.xp_awarded
        # Update student total XP
        student = await db.get(Student, session.student_id)
        student.xp_total += data.xp_awarded
    
    await db.commit()
    return session
```

### Step 8: Wire Session Pages to WebSocket

```typescript
// In ClassRoom.tsx (and similar for PlaygroundSession, PlacementSession):
import { SessionWebSocket } from '../../services/websocket';
import { useAudioCapture } from '../../hooks/useAudioCapture';
import { useAudioPlayback } from '../../hooks/useAudioPlayback';

// On mount (after session created):
const ws = new SessionWebSocket({
  sessionType: 'class',
  refId: classId,
  onAudioOutput: (audio) => playback.schedule(audio),
  onTextOutput: (text, role) => addTranscriptEntry(text, role),
  onLevelUp: (data) => setShowLevelUp(data),
  onToolResult: (name, result) => { /* update UI if needed */ },
  onConnectionStatus: (status) => setConnectionStatus(status),
  onError: (err) => setError(err),
});
ws.connect();

// Audio capture callback:
const { start, stop } = useAudioCapture({
  onAudioData: (pcm) => ws.sendAudio(pcm),
});

// On unmount/exit:
ws.close();
```

## Todo List

- [x] Create `frontend/src/services/websocket.ts`
- [x] Create `backend/app/tasks/celery_app.py`
- [x] Create `backend/app/tasks/summarize.py`
- [x] Update `ws/app/services/prompt-builder.py` (real context fetching)
- [x] Update `ws/app/services/tool-handler.py` (REST API persistence)
- [x] Add level-up WS event forwarding in session_ws.py
- [x] Add `POST /sessions/{id}/level-up` internal endpoint in REST (protected by `X-Internal-Secret` header, env var `WS_INTERNAL_SECRET`)
- [x] Add `WS_INTERNAL_SECRET` to `.env.example` and `ws/app/config.py` + `backend/app/core/config.py`
- [x] Wire Celery dispatch to `PATCH /sessions/{id}`
- [x] Add playground XP cap enforcement in session_service
- [x] Wire ClassRoom.tsx to websocket.ts
- [x] Wire PlaygroundSession.tsx to websocket.ts
- [x] Wire PlacementSession.tsx to websocket.ts
- [x] Handle browser WS auth (first-message pattern)
- [x] Test: full session flow (connect → audio → transcript → scores → end)
- [x] Test: level-up event triggers frontend overlay
- [x] Test: Celery task runs and stores summary_json
- [x] Test: playground XP cap enforced

## Success Criteria

- Student can have full voice conversation in ClassRoom/Playground/Placement
- Audio streams bidirectionally (student mic → WS → Bedrock → WS → student speaker)
- Transcript updates in real-time as Bedrock produces text
- Skill scores persist to DB when NovaSonic calls `record_skill_score`
- Level-up validation runs; approved → audit log + WS event → overlay
- Post-session: transcript saved, Celery summarizes, `summary_json` stored
- Playground XP capped per daily limit
- Next session's system prompt includes previous summaries (not raw transcripts)

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Browser WS API doesn't support custom headers | Certain | High | Use first-message auth pattern (Step 1 note) |
| Prompt builder REST calls add latency to session start | Medium | Medium | Cache student context at WS connect time; all calls are local (same machine) |
| Celery worker not running in dev → summarization fails silently | Medium | Low | Inline fallback in dev mode |
| Tool execution blocks Bedrock response stream | Low | High | Tools execute in asyncio.create_task (non-blocking, from Phase 3) |
| Level-up REST call fails mid-session | Low | Medium | Return error to NovaSonic; it continues teaching |

## Security Considerations

- WS auth validated on first message (token never in URL)
- Tool handler uses student's own token for REST calls (maintains authorization)
- Internal level-up endpoint protected by `X-Internal-Secret: {WS_INTERNAL_SECRET}` header (not student token); backend validates secret before processing
- Celery tasks run with service-level DB access (no user token needed)
- Raw transcript_json never exposed in system prompt — only summary_json

## Next Steps

- Phase 7 (Polish) applies design tokens and GSAP to the now-functional session UI
- Future: replace MVP summarization with Bedrock text model call
- Future: add audio format validation (reject non-16kHz PCM)
- Future: rate limit to one active WS session per student
