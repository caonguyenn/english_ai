---
phase: 1
title: "DB + Backend Foundation"
status: complete
priority: P1
effort: 12h
blockedBy: []
blocks: [phase-02]
owner: backend/app/core/*, backend/app/db/*, alembic.ini, docker-compose.yml, backend/scripts/seed.py
completed: 2026-05-27
---

# Phase 1: DB + Backend Foundation

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — DB schema, env vars, directory structure
- [Backend Research](../reports/researcher-260527-0652-backend-patterns.md) — async SQLAlchemy + Cognito patterns
- [Brainstorm](../reports/brainstorm-260527-0310-implementation-roadmap.md) — registration flow decision

## Overview

Stand up the backend skeleton: docker infrastructure, database models, migrations, seed data, Cognito JWKS validation, and core dependencies. After this phase, `GET /health` responds and the DB is seeded.

## Key Insights

- Use `async_sessionmaker` with `expire_on_commit=False` to prevent implicit lazy-loads
- JWKS fetched once at startup via `httpx.AsyncClient`, cached globally
- `get_current_student` dependency extracts `cognito_sub` from JWT, queries student row
- `require_admin` checks `cognito:groups` claim — no DB column needed
- Set `lazy="raise"` on models during development to catch hidden loads

## Requirements

### Functional
- PostgreSQL 16 + Redis 7 via docker-compose
- All DB models per CLAUDE.md schema
- Alembic initial migration
- Seed script: 7 modules x 4 classes + 10 playground topics
- Cognito JWKS cached at startup
- `GET /health` endpoint (public)

### Non-Functional
- Async everywhere — zero blocking I/O
- Type hints on every function
- Pydantic-settings for all config

## Architecture

```
docker-compose.yml
    ├── postgres:16 (port 5432)
    └── redis:7 (port 6379)

backend/
├── pyproject.toml + requirements.txt
├── alembic.ini
├── scripts/seed.py
└── app/
    ├── main.py          (FastAPI app factory + lifespan)
    ├── core/
    │   ├── config.py    (pydantic-settings)
    │   ├── cognito.py   (JWKS fetch + verify)
    │   ├── dependencies.py (get_current_student, require_admin)
    │   ├── exceptions.py
    │   └── logging.py
    └── db/
        ├── session.py   (async engine + sessionmaker)
        ├── base.py      (DeclarativeBase)
        ├── models/
        │   ├── __init__.py
        │   ├── student.py
        │   ├── module.py
        │   ├── session.py
        │   ├── level_audit.py
        │   └── playground_topic.py
        └── migrations/
            ├── env.py
            └── versions/
```

## Data Flow

```
Startup:
  app.main.lifespan() →
    1. create_async_engine(DATABASE_URL)
    2. async_sessionmaker(engine, expire_on_commit=False)
    3. httpx GET JWKS_URL → cache in app.state.jwks

Per-request auth:
  Authorization header → extract Bearer token →
    decode header (kid) → find key in cached JWKS →
    jwt.decode(token, public_key, RS256, audience, issuer) →
    return StudentClaims(sub, email, groups)
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `docker-compose.yml` | Postgres + Redis |
| `backend/pyproject.toml` | Project metadata + deps |
| `backend/requirements.txt` | Pinned deps |
| `backend/alembic.ini` | Alembic config |
| `backend/app/__init__.py` | Package init |
| `backend/app/main.py` | FastAPI factory + lifespan + `/health` |
| `backend/app/core/__init__.py` | |
| `backend/app/core/config.py` | Settings class |
| `backend/app/core/cognito.py` | JWKS fetch + token verify |
| `backend/app/core/dependencies.py` | get_current_student, require_admin, get_db |
| `backend/app/core/exceptions.py` | Domain exceptions |
| `backend/app/core/logging.py` | Structured logging config |
| `backend/app/db/__init__.py` | |
| `backend/app/db/session.py` | Engine + session factory |
| `backend/app/db/base.py` | DeclarativeBase |
| `backend/app/db/models/__init__.py` | Import all models |
| `backend/app/db/models/student.py` | Student model |
| `backend/app/db/models/module.py` | Module, Class, Enrollment |
| `backend/app/db/models/session.py` | Session, SkillScore |
| `backend/app/db/models/level_audit.py` | LevelAuditLog |
| `backend/app/db/models/playground_topic.py` | PlaygroundTopic |
| `backend/app/db/migrations/env.py` | Alembic env |
| `backend/scripts/__init__.py` | |
| `backend/scripts/seed.py` | Seed modules + classes + topics |

### Modify
| Path | Reason |
|------|--------|
| `.env.example` | Add all env vars from CLAUDE.md |

### Delete
None.

## Implementation Steps

### Step 1: Docker Compose
```yaml
# docker-compose.yml
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_USER: englishai
      POSTGRES_PASSWORD: password
      POSTGRES_DB: englishai
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

volumes:
  pgdata:
```

### Step 2: Python Project Setup
```toml
# backend/pyproject.toml
[project]
name = "englishai-backend"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = [
    "fastapi>=0.115",
    "uvicorn[standard]>=0.30",
    "sqlalchemy[asyncio]>=2.0.30",
    "asyncpg>=0.29",
    "alembic>=1.13",
    "pydantic>=2.7",
    "pydantic-settings>=2.3",
    "python-jose[cryptography]>=3.3",
    "httpx>=0.27",
    "redis>=5.0",
    "celery>=5.4",
]
```

### Step 3: Config (pydantic-settings)
```python
# backend/app/core/config.py
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    DATABASE_URL: str
    REDIS_URL: str = "redis://localhost:6379/0"
    AWS_REGION: str = "us-east-1"
    COGNITO_USER_POOL_ID: str
    COGNITO_APP_CLIENT_ID: str
    COGNITO_REGION: str = "us-east-1"
    BEDROCK_MODEL_ID: str = "amazon.nova-sonic-v1:0"
    ENVIRONMENT: str = "development"
    REST_PORT: int = 8000
    WS_PORT: int = 8080
    LOG_LEVEL: str = "INFO"
    LEVELUP_MIN_SESSIONS: int = 5
    LEVELUP_MIN_AVG_SCORE: int = 70
    LEVELUP_COOLDOWN_HOURS: int = 24
    PLAYGROUND_XP_DAILY_CAP_PCT: int = 60

    class Config:
        env_file = ".env"

settings = Settings()
```

### Step 4: DB Session
```python
# backend/app/db/session.py
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from app.core.config import settings

engine = create_async_engine(settings.DATABASE_URL, echo=False)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
```

### Step 5: Models (exact fields from CLAUDE.md)

**Student:**
```python
# Fields: id, cognito_sub (UNIQUE), name, email, current_module_id (FK), 
#          placement_band, xp_total, placement_completed_at, created_at
```

**Module:**
```python
# Fields: id, band_min (Float), band_max (Float), title, description, 
#          xp_threshold (Int), order_index (Int)
```

**Class:**
```python
# Fields: id, module_id (FK), title, skill_type (Enum: speaking|listening|grammar|pronunciation),
#          description, system_prompt_addendum (Text), xp_reward (Int), order_index (Int)
```

**Enrollment:**
```python
# Composite PK: (student_id, module_id)
# Fields: student_id (FK), module_id (FK), xp_earned (Int), started_at, completed_at
```

**Session:**
```python
# Fields: id, student_id (FK), class_id (FK, nullable), topic_id (FK, nullable),
#          session_type (Enum: class|playground|placement), started_at, ended_at,
#          transcript_json (JSON), summary_json (JSON), xp_awarded (Int)
```

**SkillScore:**
```python
# Fields: id, session_id (FK), skill (Enum), score (0-100), notes (Text), recorded_at
```

**LevelAuditLog:**
```python
# Fields: id, student_id (FK), from_module_id (FK), to_module_id (FK),
#          session_id (FK), reason_text, evidence_json (JSON), created_at
```

**PlaygroundTopic:**
```python
# Fields: id, slug (UNIQUE), title, description, difficulty_band
```

### Step 6: Cognito JWKS
```python
# backend/app/core/cognito.py
import httpx
from jose import jwt, JWTError
from app.core.config import settings

JWKS_URL = f"https://cognito-idp.{settings.COGNITO_REGION}.amazonaws.com/{settings.COGNITO_USER_POOL_ID}/.well-known/jwks.json"
ISSUER = f"https://cognito-idp.{settings.COGNITO_REGION}.amazonaws.com/{settings.COGNITO_USER_POOL_ID}"

_jwks_cache: dict | None = None

async def fetch_jwks():
    """Fetch JWKS with retry + dev fallback. Red Team Fix #3."""
    global _jwks_cache
    import asyncio, logging
    for attempt in range(3):
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(JWKS_URL)
                resp.raise_for_status()
                _jwks_cache = resp.json()
                return
        except Exception as e:
            if attempt == 2:
                if settings.ENVIRONMENT == "development":
                    logging.warning("JWKS fetch failed in dev mode — auth disabled")
                    return  # allow server to start in dev without Cognito
                raise
            await asyncio.sleep(2 ** attempt)

async def refresh_jwks_background():
    """Refresh JWKS every 24h to handle Cognito key rotation. Red Team Fix #3."""
    import asyncio
    while True:
        await asyncio.sleep(86400)
        try:
            await fetch_jwks()
        except Exception:
            pass  # keep stale cache rather than crash

def verify_token(token: str) -> dict:
    """Verify Cognito JWT. Returns payload dict. Raises on failure.
    
    Dev bypass (Validation Session 1): when ENVIRONMENT=development and _jwks_cache is None
    (Cognito not configured), return a mock payload so local dev works without Cognito.
    """
    if not _jwks_cache:
        if settings.ENVIRONMENT == "development":
            # Dev bypass: decode without verification so local dev works without Cognito
            # NEVER allow this in production — _jwks_cache will always be set after startup
            try:
                return jwt.decode(token, None, algorithms=["RS256"], options={"verify_signature": False, "verify_exp": False})
            except Exception:
                raise HTTPException(401, "Invalid token format")
        raise RuntimeError("JWKS not cached")

    payload = jwt.decode(
        token,
        _jwks_cache,
        algorithms=["RS256"],
        audience=settings.COGNITO_APP_CLIENT_ID,
        issuer=ISSUER,
        options={"verify_at_hash": False, "verify_exp": True},  # explicit expiry check
    )
    return payload
```

<!-- Updated: Validation Session 1 - dev bypass decodes token without signature verification when ENVIRONMENT=development and JWKS not loaded -->

### Step 7: Dependencies
```python
# backend/app/core/dependencies.py
from fastapi import Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.session import async_session
from app.core.cognito import verify_token
from app.db.models.student import Student
from sqlalchemy import select

async def get_db():
    async with async_session() as session:
        yield session

async def get_current_student(request: Request, db: AsyncSession = Depends(get_db)) -> Student:
    auth = request.headers.get("Authorization")
    if not auth or not auth.startswith("Bearer "):
        raise HTTPException(401, "Missing or invalid Authorization header")
    token = auth[7:]
    try:
        payload = verify_token(token)
    except Exception:
        raise HTTPException(401, "Invalid token")
    
    sub = payload["sub"]
    result = await db.execute(select(Student).where(Student.cognito_sub == sub))
    student = result.scalar_one_or_none()
    if not student:
        raise HTTPException(404, "Student not found")
    return student

async def get_token_claims(request: Request) -> dict:
    """Token-only dependency — no DB lookup. For routes where student row may not exist yet (e.g. register). Red Team Fix #6."""
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "Missing or invalid Authorization header")
    try:
        return verify_token(auth[7:])
    except Exception:
        raise HTTPException(401, "Invalid token")

async def require_admin(request: Request):
    auth = request.headers.get("Authorization")
    if not auth or not auth.startswith("Bearer "):
        raise HTTPException(401, "Missing token")
    try:
        payload = verify_token(auth[7:])
    except Exception:
        raise HTTPException(401, "Invalid token")
    groups = payload.get("cognito:groups", [])
    if "admin" not in groups:
        raise HTTPException(403, "Admin access required")
    return payload
```

### Step 8: App Factory + Lifespan
```python
# backend/app/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.core.cognito import fetch_jwks
from app.db.session import engine

@asynccontextmanager
async def lifespan(app: FastAPI):
    await fetch_jwks()
    # Start background JWKS refresh for key rotation (Red Team Fix #3)
    import asyncio
    from app.core.cognito import refresh_jwks_background
    task = asyncio.create_task(refresh_jwks_background())
    yield
    task.cancel()
    await engine.dispose()

app = FastAPI(title="EnglishAI", lifespan=lifespan)

@app.get("/health")
async def health():
    return {"status": "ok"}
```

### Step 9: Alembic Setup
- `alembic init backend/app/db/migrations`
- Configure `alembic.ini` with `sqlalchemy.url` from env
- Configure `env.py` to use async engine + import all models from `backend/app/db/models/__init__.py`
- Generate initial migration: `alembic revision --autogenerate -m "initial"`

### Step 10: Seed Script
```python
# backend/scripts/seed.py
# Insert 7 modules (per CLAUDE.md table), 28 classes (4 per module), 10 playground topics
# Use async session, check for existing data before inserting (idempotent)
```

Modules seed data:
| order_index | band_min | band_max | title | xp_threshold |
|---|---|---|---|---|
| 1 | 2.0 | 3.0 | Beginner Foundations | 500 |
| 2 | 3.0 | 4.0 | Elementary Communicator | 600 |
| 3 | 4.0 | 5.0 | Pre-Intermediate | 700 |
| 4 | 5.0 | 6.0 | Intermediate Fluency | 800 |
| 5 | 6.0 | 7.0 | Upper Intermediate | 900 |
| 6 | 7.0 | 8.0 | Advanced Expression | 1000 |
| 7 | 8.0 | 9.0 | Expert Precision | 1200 |

Each module gets 4 classes: speaking (80 XP), listening (80 XP), grammar (70 XP), pronunciation (70 XP).

Playground topics: `nature-environment`, `family-relationships`, `travel-places`, `technology-science`, `food-culture`, `current-events`, `health-wellbeing`, `sports-hobbies`, `work-career`, `animals-wildlife`

## Todo List

- [x] Create `docker-compose.yml`
- [x] Create `backend/pyproject.toml` + `requirements.txt`
- [x] Create `backend/app/core/config.py`
- [x] Create `backend/app/db/session.py`
- [x] Create `backend/app/db/base.py`
- [x] Create all model files (student, module, session, level_audit, playground_topic)
- [x] Create `backend/app/core/cognito.py`
- [x] Create `backend/app/core/dependencies.py`
- [x] Create `backend/app/core/exceptions.py`
- [x] Create `backend/app/main.py` with lifespan + `/health`
- [x] Configure Alembic (alembic.ini + env.py)
- [x] Generate initial migration
- [x] Create `backend/scripts/seed.py`
- [x] Run `docker-compose up -d` + `alembic upgrade head` + `seed.py`
- [x] Verify `GET /health` returns 200

## Success Criteria

- `docker-compose up -d` starts Postgres + Redis
- `alembic upgrade head` creates all tables
- `python scripts/seed.py` inserts 7 modules, 28 classes, 10 topics
- `GET http://localhost:8000/health` returns `{"status": "ok"}`
- All models have proper relationships and constraints
- JWKS fetches successfully at startup (or gracefully handles missing Cognito config in dev)

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Cognito JWKS unreachable at startup | Low | High | Graceful fallback in dev mode (skip JWKS if ENVIRONMENT=development) |
| asyncpg connection pool exhaustion | Low | Medium | Set pool_size=5, max_overflow=10 in engine config |
| Alembic autogenerate misses constraints | Medium | Low | Manually review generated migration before applying |

## Security Considerations

- No passwords stored — Cognito owns all credentials
- JWKS cached at startup — never per-request
- `get_current_student` validates token on every protected endpoint
- Database credentials only in `.env` (never committed)

## Next Steps

- Phase 2 builds all REST routes on top of this foundation
- Phase 2 creates schemas/ and services/ directories
