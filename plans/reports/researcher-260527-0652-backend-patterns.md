# Backend Implementation Patterns: AI English Learning Platform
**Researcher Report** | 2026-05-27 0652 UTC

---

## 1. FastAPI + Async SQLAlchemy 2.x

**Recommended Pattern:** Use `async_sessionmaker` with `AsyncSession`, configured with `expire_on_commit=False` to avoid implicit lazy-loads post-commit.

**Key points:**
- Each concurrent request/task must own its `AsyncSession`—not thread-safe for sharing
- Prevent implicit I/O with eager loading: use `selectinload()` for relationships
- Set `lazy="raise"` on models to catch hidden loads during dev
- Use `AsyncAttrs` mixin (SQLAlchemy 2.0.13+) for explicit relationship loading: `await obj.awaitable_attrs.rel_name`

**Startup Pattern:** Create engine + session factory in FastAPI lifespan event:
```python
@app.lifespan
async def lifespan(app):
    global async_session
    engine = create_async_engine(DATABASE_URL, echo=False)
    async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    yield
    await engine.dispose()
```

**Dependency Injection:**
```python
async def get_db() -> AsyncSession:
    async with async_session() as session:
        yield session

@app.get("/students/{id}")
async def get_student(id: int, db: Annotated[AsyncSession, Depends(get_db)]):
    # DB session auto-cleaned up after endpoint exits
    result = await db.execute(select(Student).filter_by(id=id))
    return result.scalar_one_or_none()
```

---

## 2. Cognito JWT Validation

**Recommended Pattern:** Fetch and cache JWKS at startup; validate on every request.

**Startup (in lifespan):**
```python
import jwt
from jwt.algorithms import RSAAlgorithm

JWKS_URL = f"https://cognito-idp.{REGION}.amazonaws.com/{USER_POOL_ID}/.well-known/jwks.json"
jwks_cache = None

async def cache_jwks():
    global jwks_cache
    async with httpx.AsyncClient() as client:
        response = await client.get(JWKS_URL)
        jwks_cache = response.json()

@app.lifespan
async def lifespan(app):
    await cache_jwks()  # Fetch once at startup
    yield
```

**Per-request validation (dependency):**
```python
async def get_current_student(
    request: Request,
) -> StudentClaims:
    auth = request.headers.get("Authorization")
    if not auth or not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing token")
    
    token = auth[7:]
    try:
        # Decode header to get kid
        headers = jwt.get_unverified_header(token)
        kid = headers["kid"]
        
        # Find key in cached JWKS
        public_key = None
        for key in jwks_cache["keys"]:
            if key["kid"] == kid:
                public_key = RSAAlgorithm.from_jwk(json.dumps(key))
                break
        
        if not public_key:
            raise HTTPException(status_code=401, detail="Key not found")
        
        # Verify
        payload = jwt.decode(
            token,
            public_key,
            algorithms=["RS256"],
            audience=CLIENT_ID,
            issuer=f"https://cognito-idp.{REGION}.amazonaws.com/{USER_POOL_ID}",
            options={"verify_exp": True}
        )
        
        return StudentClaims(sub=payload["sub"], email=payload["email"])
    
    except jwt.InvalidTokenError as e:
        raise HTTPException(status_code=401, detail=str(e))
```

---

## 3. NovaSonic Bidirectional Streaming via Bedrock Converse API

**Key gotcha:** Use `aws_sdk_bedrock_runtime` (Smithy), NOT boto3's `bedrock-runtime`. They have different streaming APIs.

**Pattern:** Tools are registered once per conversation, then model calls them as needed:
```python
import asyncio
from aws_sdk_bedrock_runtime import BedrockRuntimeClient

tools = [
    {
        "toolSpec": {
            "name": "record_skill_score",
            "description": "Record skill score for a practice skill",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "skill": {"type": "string", "enum": ["speaking", "listening", "grammar", "pronunciation"]},
                        "score": {"type": "integer", "minimum": 0, "maximum": 100},
                        "notes": {"type": "string"}
                    },
                    "required": ["skill", "score"]
                }
            }
        }
    },
    # trigger_level_up similarly
]

async def converse_stream_with_tools(messages, system_prompt):
    client = BedrockRuntimeClient()
    response = await client.converse_stream(
        modelId="amazon.nova-sonic-v1:0",
        messages=messages,
        system=[{"text": system_prompt}],
        toolConfig={"tools": tools}
    )
    
    async for event in response['stream']:
        if 'contentBlockDelta' in event:
            # Text or tool-use delta
            ...
        elif 'contentBlockStop' in event:
            # Tool call completed
            ...
```

**Audio streaming (WebSocket):** Binary frames = PCM, JSON frames = control events. Client sends 16-bit PCM 16kHz mono; server responds with 24kHz mono.

---

## 4. WebSocket Auth in FastAPI

**Pattern:** Validate Bearer token from header (not URL query param):
```python
async def get_token_from_ws_header(websocket: WebSocket) -> str:
    """Extract and validate Bearer token from WebSocket Authorization header."""
    auth = None
    for name, value in websocket.headers:
        if name.lower() == "authorization":
            auth = value
            break
    
    if not auth or not auth.startswith("Bearer "):
        await websocket.close(code=1008, reason="Invalid token")
        raise WebSocketException(code=1008)
    
    return auth[7:]

@app.websocket("/ws/session")
async def websocket_session(websocket: WebSocket):
    token = await get_token_from_ws_header(websocket)
    
    try:
        student = await get_current_student_from_token(token)  # reuse Cognito logic
    except HTTPException:
        await websocket.close(code=1008, reason="Unauthorized")
        return
    
    await websocket.accept()
    # Session handling...
```

**Critical:** Close immediately on auth failure before accepting—do NOT accept then close.

---

## 5. Celery + FastAPI Pattern

**Setup:**
```python
# backend/app/tasks/celery_app.py
from celery import Celery
from app.core.config import settings

celery_app = Celery("english_ai")
celery_app.conf.broker_url = settings.REDIS_URL
celery_app.conf.result_backend = settings.REDIS_URL

# backend/app/tasks/summarize.py
@celery_app.task(bind=True)
async def summarize_session(self, session_id: int):
    """Post-session transcript summarization."""
    async with async_session() as db:
        session = await db.get(Session, session_id)
        # Summarize, call Bedrock if needed
        return {"summary": "..."}
```

**Fire from REST endpoint:**
```python
@app.patch("/sessions/{id}")
async def end_session(id: int, db: Annotated[AsyncSession, Depends(get_db)]):
    session = await db.get(Session, id)
    session.ended_at = datetime.utcnow()
    await db.commit()
    
    # Fire async task (non-blocking)
    summarize_session.delay(id)
    return {"status": "session ended, summary queued"}
```

**Worker:** Run separately: `celery -A app.tasks.celery_app worker --loglevel=info`

---

## Production Gotchas

1. **JWKS refresh:** If `kid` not in cache, fetch fresh JWKS—don't fail
2. **WS token in header:** Never put Bearer token in URL (gets logged by proxies)
3. **Audio format validation:** Reject WS clients immediately if audio ≠ 16-bit PCM 16kHz mono
4. **Level-up cooldown:** Query all `level_audit_log` for student, not just current module
5. **Playground XP cap:** Enforce daily cap per-student before awarding XP in `session_service.py`
6. **Raw transcript in prompt:** Never inject `transcript_json` directly—always use `summary_json`
7. **Bedrock tool calls:** Register tools once per session; handle tool results in the message loop

---

## Unresolved Questions

- Does Bedrock Converse API support concurrent bidirectional streaming (client & server sending audio simultaneously)?
- Recommended JWKS cache TTL? (AWS docs suggest 24h periodic refresh)
- For WS sessions, should skill scores be recorded immediately or batched until session end?
