---
phase: 3
title: "WebSocket Server"
status: complete
priority: P1
effort: 10h
blockedBy: [phase-02]
blocks: [phase-06]
owner: ws/*
completed: 2026-05-27
---

# Phase 3: WebSocket Server

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — WS route spec, audio format, NovaSonic tools, prompt variables
- [Backend Research](../reports/researcher-260527-0652-backend-patterns.md) — WS auth, Bedrock SDK pattern
- [backend/server.py](../../backend/server.py) — Migration source (BedrockStreamManager)

## Overview

Create the WebSocket server as a separate FastAPI process (port 8080). Migrate `BedrockStreamManager` from `backend/server.py`, replace placeholder tools with `record_skill_score` + `trigger_level_up`, implement auth validation on WS connect, and define the route `/ws/session?type={class|playground|placement}&ref_id={id}`.

## Key Insights

- WS server is a **separate process** from REST — different directory, different port
- `BedrockStreamManager` already works; migration = restructure + swap tools
- Auth: **first-message pattern** — browser `WebSocket` API cannot set custom headers. Accept connection, wait for first JSON message `{"type":"auth","token":"Bearer <token>"}`, validate, then proceed or close 1008
- Close immediately on auth failure — after accept, before any Bedrock session starts
- Audio: client sends 16-bit PCM 16kHz mono; server responds 24kHz mono
- Tools are registered once per session in `promptStart` event
- `prompt_builder.py` is a placeholder in this phase — Phase 6 wires real student context

## Requirements

### Functional
- `WS /ws/session?type={class|playground|placement}&ref_id={id}`
- Auth via `Authorization: Bearer <token>` header
- Binary frames = PCM audio, JSON frames = control events
- NovaSonic bidirectional streaming via `aws_sdk_bedrock_runtime`
- Tools: `record_skill_score(skill, score, notes)` and `trigger_level_up(reason, evidence)`
- Forward all Bedrock events to client as JSON
- Keepalive silence when no user audio
- Graceful close on disconnect

### Non-Functional
- Sub-100ms latency for audio forwarding
- Handle client disconnect without leaking Bedrock connections
- Stream active flag prevents double-close

## Architecture

```
ws/
├── main.py                          (FastAPI app factory, lifespan, health endpoint)
├── requirements.txt
└── app/
    ├── __init__.py
    ├── config.py                    (WS-specific settings, reuses core pattern)
    ├── auth.py                      (WS token validation — reuses cognito JWKS logic)
    ├── routes/
    │   ├── __init__.py
    │   └── session_ws.py            (WS /ws/session endpoint)
    └── services/
        ├── __init__.py
        ├── bedrock-stream.py        (BedrockStreamManager — migrated)
        ├── prompt-builder.py        (System prompt assembly — placeholder, Phase 6 completes)
        └── tool-handler.py          (record_skill_score + trigger_level_up execution)
```

### Data Flow

```
Client connects:
  WS handshake → extract Authorization header →
    verify JWT (reuse cognito.py logic) →
    reject (close 1008) OR accept →
    parse query params (type, ref_id) →
    create BedrockStreamManager →
    initialize_stream() (sessionStart, promptStart with tools, system prompt, audio content start) →
    spawn tasks: forward_responses, process_audio_input, keepalive, watch_stream

During session:
  Client binary frame → add_audio_chunk() → Bedrock
  Bedrock audioOutput → forward as JSON to client
  Bedrock textOutput → forward as JSON to client
  Bedrock toolUse → tool_handler processes → send tool result back to Bedrock

Session end:
  Client sends "close" OR disconnects →
    cancel tasks → close Bedrock stream (content_end, prompt_end, session_end)
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `ws/main.py` | FastAPI app + lifespan + health |
| `ws/requirements.txt` | Dependencies |
| `ws/app/__init__.py` | |
| `ws/app/config.py` | WS server settings |
| `ws/app/auth.py` | JWKS validation for WS |
| `ws/app/routes/__init__.py` | |
| `ws/app/routes/session_ws.py` | WS endpoint handler |
| `ws/app/services/__init__.py` | |
| `ws/app/services/bedrock-stream.py` | BedrockStreamManager (migrated) |
| `ws/app/services/prompt-builder.py` | System prompt assembly |
| `ws/app/services/tool-handler.py` | Tool execution logic |

### Migration Source (read-only reference)
| Path | What to extract |
|------|-----------------|
| `backend/server.py` | `BedrockStreamManager` class (lines 100-750) |

## Implementation Steps

### Step 1: WS Server Setup

```python
# ws/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI
from ws.app.auth import fetch_jwks

@asynccontextmanager
async def lifespan(app: FastAPI):
    await fetch_jwks()
    yield

app = FastAPI(title="EnglishAI WebSocket", lifespan=lifespan)

@app.get("/health")
async def health():
    return {"status": "ok"}

# Include WS route
from ws.app.routes.session_ws import router
app.include_router(router)
```

### Step 2: WS Auth

> **Browser limitation:** The browser `WebSocket` API cannot send custom headers.
> Use first-message auth: accept connection, wait for `{"type":"auth","token":"<AccessToken>"}` as first message, validate, then proceed or close.

```python
# ws/app/auth.py
import httpx, json
from jose import jwt, JWTError
from fastapi import WebSocket

_jwks_cache: dict | None = None
JWKS_URL = f"https://cognito-idp.{REGION}.amazonaws.com/{POOL_ID}/.well-known/jwks.json"
ISSUER = f"https://cognito-idp.{REGION}.amazonaws.com/{POOL_ID}"

async def fetch_jwks():
    global _jwks_cache
    async with httpx.AsyncClient() as client:
        resp = await client.get(JWKS_URL)
        _jwks_cache = resp.json()

async def authenticate_websocket(websocket: WebSocket) -> dict | None:
    """First-message auth: wait for {"type":"auth","token":"<AccessToken>","session_id":42}.
    Returns extended payload dict (JWT claims + session_id) on success.
    Red Team Fix #2: session_id required — ToolHandler needs it to write skill scores.
    """
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
        msg = json.loads(raw)
        if msg.get("type") != "auth" or not msg.get("token"):
            await websocket.close(code=1008, reason="Auth message required")
            return None
        if not msg.get("session_id"):
            await websocket.close(code=1008, reason="session_id required")
            return None
        token = msg["token"]
        payload = jwt.decode(
            token, _jwks_cache, algorithms=["RS256"],
            audience=CLIENT_ID, issuer=ISSUER,
        )
        payload["_session_id"] = msg["session_id"]  # pass through to route handler
        return payload
    except (asyncio.TimeoutError, JWTError, json.JSONDecodeError):
        await websocket.close(code=1008, reason="Auth failed")
        return None
```

### Step 3: WS Route Handler

```python
# ws/app/routes/session_ws.py
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from ws.app.auth import authenticate_websocket
from ws.app.services.bedrock_stream import BedrockStreamManager
from ws.app.services.prompt_builder import build_system_prompt
from ws.app.services.tool_handler import ToolHandler

router = APIRouter()

@router.websocket("/ws/session")
async def websocket_session(
    websocket: WebSocket,
    type: str = Query(...),         # class | playground | placement
    ref_id: int | None = Query(None),
):
    # Step 1: Validate query params BEFORE accept
    if type not in ("class", "playground", "placement"):
        await websocket.close(code=1008, reason="Invalid session type")
        return
    if type != "placement" and ref_id is None:
        await websocket.close(code=1008, reason="ref_id required")
        return

    # Step 2: Accept connection (browser requires accept before any messaging)
    await websocket.accept()

    # Step 3: First-message auth (browser cannot set WS headers)
    payload = await authenticate_websocket(websocket)
    if payload is None:
        return  # Already closed with 1008

    await websocket.send_json({
        "event": {"connectionStatus": {"status": "authenticated"}}
    })
    
    # Step 4: Create stream manager
    student_sub = payload["sub"]
    system_prompt = await build_system_prompt(type, ref_id, student_sub)
    
    tool_handler = ToolHandler(student_sub=student_sub, session_type=type, ref_id=ref_id)
    stream_manager = BedrockStreamManager(tool_handler=tool_handler)
    await stream_manager.initialize_stream(system_prompt)
    
    # Step 5: Spawn background tasks
    forward_task = asyncio.create_task(forward_responses(websocket, stream_manager))
    keepalive_task = asyncio.create_task(keepalive(stream_manager))
    watch_task = asyncio.create_task(watch_stream(websocket, stream_manager))
    
    # Step 6: Message loop
    try:
        while True:
            message = await websocket.receive()
            if message.get("bytes"):
                # Binary = PCM audio
                stream_manager.add_audio_chunk(message["bytes"])
            elif message.get("text"):
                text = message["text"]
                if text == "close":
                    break
                # JSON control events (if any)
    except WebSocketDisconnect:
        pass
    finally:
        forward_task.cancel()
        keepalive_task.cancel()
        watch_task.cancel()
        await stream_manager.close()
```

### Step 4: Migrate BedrockStreamManager

Migrate from `backend/server.py` with these changes:

1. **Remove** all `websockets` library references (now using FastAPI WebSocket)
2. **Remove** `authenticated_handler`, `websocket_handler`, `main()` — those are route-level concerns
3. **Remove** Secrets Manager bootstrap (credentials via env vars)
4. **Keep** all event templates (SESSION_START, CONTENT_START, AUDIO_EVENT, etc.)
5. **Keep** `initialize_stream()`, `send_raw_event()`, `_process_responses()`, `_process_audio_input()`, `close()`
6. **Replace** `start_prompt()` tool definitions — remove `getDateAndTimeTool` + `trackOrderTool`
7. **Add** constructor param `tool_handler: ToolHandler` — delegate tool execution to it
8. **Add** constructor param for system prompt (passed from route)
9. **Keep** audio output queue pattern (forward_responses reads from it)

Key method changes:
```python
def __init__(self, tool_handler: ToolHandler, model_id="amazon.nova-sonic-v1:0", region="us-east-1"):
    # ... existing init ...
    self.tool_handler = tool_handler

def start_prompt(self, system_prompt: str) -> str:
    """Build promptStart event with real tools."""
    tools = [
        {
            "toolSpec": {
                "name": "record_skill_score",
                "description": "Record a skill score for the student. Call at session end for each practiced skill.",
                "inputSchema": {"json": {
                    "type": "object",
                    "properties": {
                        "skill": {"type": "string", "enum": ["speaking", "listening", "grammar", "pronunciation"]},
                        "score": {"type": "integer", "minimum": 0, "maximum": 100},
                        "notes": {"type": "string", "description": "Brief observation about student performance"}
                    },
                    "required": ["skill", "score"]
                }}
            }
        },
        {
            "toolSpec": {
                "name": "trigger_level_up",
                "description": "Call ONLY when confident the student has mastered the current module.",
                "inputSchema": {"json": {
                    "type": "object",
                    "properties": {
                        "reason": {"type": "string"},
                        "evidence": {"type": "object", "properties": {
                            "avg_scores": {"type": "object"},
                            "sessions_reviewed": {"type": "integer"},
                            "key_improvements": {"type": "array", "items": {"type": "string"}}
                        }}
                    },
                    "required": ["reason", "evidence"]
                }}
            }
        }
    ]
    # ... build prompt_start_event with tools ...
```

### Step 5: Tool Handler

```python
# ws/app/services/tool-handler.py
import json
from datetime import datetime

class ToolHandler:
    def __init__(self, student_sub: str, session_type: str, ref_id: int | None):
        self.student_sub = student_sub
        self.session_type = session_type
        self.ref_id = ref_id
        self.recorded_scores: list[dict] = []
    
    async def process_tool(self, tool_name: str, tool_input: dict) -> dict:
        """Process a tool call from NovaSonic. Returns result dict."""
        if tool_name == "record_skill_score":
            return await self._record_skill_score(tool_input)
        elif tool_name == "trigger_level_up":
            return await self._trigger_level_up(tool_input)
        else:
            return {"error": f"Unknown tool: {tool_name}"}
    
    async def _record_skill_score(self, input_data: dict) -> dict:
        """Record skill score — store locally, persist to DB via REST at session end."""
        skill = input_data.get("skill")
        score = input_data.get("score")
        notes = input_data.get("notes", "")
        
        self.recorded_scores.append({
            "skill": skill, "score": score, "notes": notes,
            "recorded_at": datetime.utcnow().isoformat()
        })
        
        return {"status": "recorded", "skill": skill, "score": score}
    
    async def _trigger_level_up(self, input_data: dict) -> dict:
        """Validate level-up request via REST API call to backend."""
        # In Phase 6, this calls backend REST to validate
        # For now, return acknowledgment
        return {
            "status": "received",
            "message": "Level-up request will be validated by the system."
        }
```

### Step 6: Prompt Builder (Placeholder)

```python
# ws/app/services/prompt-builder.py

DEFAULT_SYSTEM_PROMPT = (
    "You are an expert English teacher and conversation coach. "
    "Your role is to help the user improve their spoken English through natural real-time conversation. "
    "After each response, gently correct any grammar, vocabulary, or pronunciation mistakes. "
    "Encourage the user, keep them engaged. "
    "Ask follow-up questions to keep the conversation going. "
    "Keep responses concise and spoken-friendly: short sentences, no bullet points, no markdown."
)

async def build_system_prompt(session_type: str, ref_id: int | None, student_sub: str) -> str:
    """Build system prompt for NovaSonic session.
    
    Phase 6 will inject: student context, module info, last 3 summaries, weakness tags.
    For now, returns static prompt appropriate to session type.
    """
    if session_type == "placement":
        return (
            "You are conducting an English placement assessment. "
            "Ask 6-8 questions of increasing difficulty to assess the student's IELTS band level. "
            "Cover: basic conversation, describing experiences, opinion on abstract topics, complex argumentation. "
            "Do not tell the student their score during the assessment. "
            "At the end, use the record_skill_score tool to record scores for each skill area."
        )
    elif session_type == "playground":
        return DEFAULT_SYSTEM_PROMPT + " This is a free conversation session. Let the student lead the topic."
    else:  # class
        return DEFAULT_SYSTEM_PROMPT + " This is a structured lesson. Focus on teaching and practice."
```

### Step 7: Helper Tasks

```python
# In session_ws.py

async def forward_responses(websocket: WebSocket, stream_manager: BedrockStreamManager):
    """Forward Bedrock events to WebSocket client as JSON."""
    try:
        while stream_manager.is_active:
            response = await stream_manager.output_queue.get()
            await websocket.send_json(response)
    except Exception:
        pass

async def keepalive(stream_manager: BedrockStreamManager):
    """Send silence frames to keep Bedrock stream alive."""
    silence = b"\x00\x00" * 3200  # 100ms of silence at 16kHz 16-bit mono
    while stream_manager.is_active:
        await asyncio.sleep(1)
        if stream_manager.is_active:
            stream_manager.add_audio_chunk(silence)

async def watch_stream(websocket: WebSocket, stream_manager: BedrockStreamManager):
    """Close WS if Bedrock stream dies."""
    while stream_manager.is_active:
        await asyncio.sleep(1)
    try:
        await websocket.close()
    except Exception:
        pass
```

## Todo List

- [x] Create `ws/` directory structure
- [x] Create `ws/requirements.txt` (fastapi, uvicorn, aws-sdk-bedrock-runtime, python-jose, httpx)
- [x] Create `ws/main.py` with lifespan + health
- [x] Create `ws/app/config.py`
- [x] Create `ws/app/auth.py` (JWKS + WS auth)
- [x] Migrate `BedrockStreamManager` to `ws/app/services/bedrock-stream.py`
- [x] Replace placeholder tools with `record_skill_score` + `trigger_level_up`
- [x] Create `ws/app/services/tool-handler.py`
- [x] Create `ws/app/services/prompt-builder.py` (placeholder prompts)
- [x] Create `ws/app/routes/session_ws.py` (full WS endpoint)
- [x] Test: connect with valid token → receive `connectionStatus` event
- [x] Test: send binary audio → receive audio output events
- [x] Test: invalid token → connection closed with 1008

## Success Criteria

- `uvicorn ws.main:app --port 8080` starts successfully
- `GET /health` returns 200
- WS connection with valid Bearer token accepts and returns `connectionStatus`
- WS connection without token closes with code 1008
- Binary audio frames forwarded to Bedrock; audio responses forwarded to client
- Tool calls from Bedrock processed and results sent back
- Client disconnect cleanly shuts down Bedrock stream (no leaked tasks)
- Keepalive prevents Bedrock timeout during silence

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| BedrockStreamManager migration breaks audio flow | Medium | High | Test with existing frontend audio hooks first; compare output events |
| Bedrock connection timeout during long pauses | Low | Medium | Keepalive task sends 1s silence frames |
| Memory leak from orphaned asyncio tasks | Medium | Medium | `finally` block in WS handler cancels all tasks; add task done callbacks |
| Tool execution blocks audio stream | Low | Medium | Tools execute via asyncio.create_task (non-blocking) |

## Security Considerations

- **Red Team Fix #4:** Browser requires `websocket.accept()` BEFORE auth — security claim corrected. Token is validated via first-message auth (5s timeout). Connection is accepted but unauthenticated for up to 5 seconds.
- DoS mitigation: add nginx/ALB rate limit on WS connections per IP (e.g., 10/min). Without this, anyone can hold 1000 connections for 5 seconds each.
- Token in first-message JSON (never URL) — proxies/logs won't capture it
- Audio format validation: reject if not 16-bit PCM 16kHz mono (add in Phase 6)
- **Red Team Fix #2 (session_id):** Auth message MUST include `session_id`: `{"type":"auth","token":"...","session_id":42}`. WS server passes `session_id` to `ToolHandler` so skill scores can be written to the correct DB record. Frontend creates session via `POST /sessions` BEFORE connecting.
- Rate limiting: one active WS session per student — implement in Phase 3 using Redis `SETNX` key `ws:active:{student_sub}` with TTL. Return `close(1008, "Session already active")` if key exists.

## Next Steps

- Phase 6 completes `prompt_builder.py` with real student/module context from REST API
- Phase 6 wires `tool_handler.py` to call REST endpoints for DB persistence
- Phase 6 adds level-up WS event forwarding to frontend
