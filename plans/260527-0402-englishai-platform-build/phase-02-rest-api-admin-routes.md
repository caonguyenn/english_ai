---
phase: 2
title: "REST API + Admin Routes"
status: complete
priority: P1
effort: 14h
blockedBy: [phase-01]
blocks: [phase-03, phase-04]
owner: backend/app/api/*, backend/app/schemas/*, backend/app/services/*
completed: 2026-05-27
---

# Phase 2: REST API + Admin Routes

## Context Links

- [CLAUDE.md](../../CLAUDE.md) — API reference table, level-up logic
- [Backend Research](../reports/researcher-260527-0652-backend-patterns.md) — Celery pattern, level-up service
- [Phase 1](./phase-01-db-backend-foundation.md) — models, dependencies, config

## Overview

Implement all REST endpoints per CLAUDE.md API reference + admin routes. Create Pydantic v2 schemas, service classes, and route handlers. After this phase, the full REST API is functional and testable via curl/Postman.

## Key Insights

- Services raise domain exceptions; routes catch and raise `HTTPException`
- `POST /auth/register` creates student row from JWT claims (idempotent)
- Level-up validation: min sessions + min avg score + cooldown check across ALL `level_audit_log`
- Admin routes use `require_admin` dependency (Cognito groups claim)
- Playground XP cap: check today's total before awarding

## Requirements

### Functional
- All routes from CLAUDE.md API reference table
- Admin routes: list/search students, view/edit student, view sessions + audit log
- `POST /auth/register` — idempotent student creation
- `POST /auth/confirm-placement` — sets module + placement_completed_at
- Session lifecycle: create → patch (end) → scores
- Level-up validation with cooldown

### Non-Functional
- Response time < 200ms for CRUD
- Proper HTTP status codes (201 for create, 404 for not found, 403 for forbidden)
- Pagination on list endpoints (offset + limit, default 20)

## Architecture

```
backend/app/
├── api/
│   └── v1/
│       ├── router.py              (aggregates all sub-routers)
│       └── routes/
│           ├── auth.py            (register, me, confirm-placement)
│           ├── students.py        (CRUD, progress, audit-log, history)
│           ├── sessions.py        (create, patch, scores, get)
│           ├── modules.py         (list, get, classes)
│           ├── playground.py      (topics list)
│           └── admin.py           (students list/search/edit, sessions, audit)
├── schemas/
│   ├── auth.py
│   ├── student.py
│   ├── session.py
│   ├── module.py
│   └── admin.py
└── services/
    ├── student_service.py
    ├── session_service.py
    ├── level_up_service.py
    └── module_service.py
```

### Data Flow

```
Request → FastAPI route handler
  → Depends(get_current_student) validates token, fetches student
  → calls service method with db session
  → service queries/mutates DB via SQLAlchemy
  → returns Pydantic schema
  → route returns JSONResponse

Admin flow:
Request → Depends(require_admin) checks cognito:groups
  → route handler calls service
  → returns admin-specific schemas
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `backend/app/api/__init__.py` | |
| `backend/app/api/v1/__init__.py` | |
| `backend/app/api/v1/router.py` | Aggregate router |
| `backend/app/api/v1/routes/__init__.py` | |
| `backend/app/api/v1/routes/auth.py` | Auth endpoints |
| `backend/app/api/v1/routes/students.py` | Student CRUD |
| `backend/app/api/v1/routes/sessions.py` | Session endpoints |
| `backend/app/api/v1/routes/modules.py` | Module + class endpoints |
| `backend/app/api/v1/routes/playground.py` | Playground topics |
| `backend/app/api/v1/routes/admin.py` | Admin endpoints |
| `backend/app/schemas/__init__.py` | |
| `backend/app/schemas/auth.py` | Auth schemas |
| `backend/app/schemas/student.py` | Student schemas |
| `backend/app/schemas/session.py` | Session schemas |
| `backend/app/schemas/module.py` | Module schemas |
| `backend/app/schemas/admin.py` | Admin-specific schemas |
| `backend/app/services/__init__.py` | |
| `backend/app/services/student_service.py` | Student business logic |
| `backend/app/services/session_service.py` | Session + XP logic |
| `backend/app/services/level_up_service.py` | Level-up validation |
| `backend/app/services/module_service.py` | Module queries |

### Modify
| Path | Reason |
|------|--------|
| `backend/app/main.py` | Include v1 router |

## Implementation Steps

### Step 1: Pydantic Schemas

**`schemas/auth.py`:**
```python
from pydantic import BaseModel
from datetime import datetime

class StudentProfile(BaseModel):
    id: int
    cognito_sub: str
    name: str | None
    email: str
    current_module_id: int | None
    placement_band: float | None
    xp_total: int
    placement_completed_at: datetime | None
    placement_required: bool  # computed: placement_completed_at is None

    class Config:
        from_attributes = True

class ConfirmPlacementRequest(BaseModel):
    module_id: int
    placement_band: float
```

**`schemas/student.py`:**
```python
class StudentUpdate(BaseModel):
    name: str | None = None

class StudentProgress(BaseModel):
    xp_total: int
    current_module_id: int | None
    current_module_title: str | None
    xp_in_module: int
    xp_threshold: int
    weak_areas: list[str]

class AuditLogEntry(BaseModel):
    id: int
    from_module_title: str
    to_module_title: str
    reason_text: str
    evidence_json: dict
    created_at: datetime
```

**`schemas/session.py`:**
```python
class SessionCreate(BaseModel):
    session_type: str  # class | playground | placement
    class_id: int | None = None
    topic_id: int | None = None

MAX_TRANSCRIPT_SIZE = 1_048_576  # 1MB — Red Team Fix #11

class SessionPatch(BaseModel):
    ended_at: datetime | None = None
    transcript_json: dict | None = None  # size validated in route handler
    summary_json: dict | None = None
    xp_awarded: int | None = None

class SkillScoreCreate(BaseModel):
    skill: str  # speaking | listening | grammar | pronunciation
    score: int  # 0-100
    notes: str | None = None

class SessionResponse(BaseModel):
    id: int
    student_id: int
    class_id: int | None
    topic_id: int | None
    session_type: str
    started_at: datetime
    ended_at: datetime | None
    xp_awarded: int | None
    class Config:
        from_attributes = True
```

**`schemas/module.py`:**
```python
class ModuleResponse(BaseModel):
    id: int
    band_min: float
    band_max: float
    title: str
    description: str
    xp_threshold: int
    order_index: int
    class Config:
        from_attributes = True

class ClassResponse(BaseModel):
    id: int
    module_id: int
    title: str
    skill_type: str
    description: str
    xp_reward: int
    order_index: int
    completed: bool = False
    class Config:
        from_attributes = True
```

### Step 2: Services

**`services/student_service.py`:**
```python
class StudentService:
    @staticmethod
    async def get_by_cognito_sub(db: AsyncSession, sub: str) -> Student | None:
        result = await db.execute(select(Student).where(Student.cognito_sub == sub))
        return result.scalar_one_or_none()

    @staticmethod
    async def create_from_token(db: AsyncSession, sub: str, email: str, name: str | None) -> Student:
        student = Student(cognito_sub=sub, email=email, name=name, xp_total=0)
        db.add(student)
        await db.commit()
        await db.refresh(student)
        return student

    @staticmethod
    async def get_progress(db: AsyncSession, student: Student) -> dict:
        # Query enrollment for current module, aggregate skill_scores for weak areas
        ...

    @staticmethod
    async def get_history(db: AsyncSession, student_id: int, limit: int = 20, offset: int = 0):
        # Recent sessions with pagination
        ...
```

**`services/session_service.py`:**
```python
class SessionService:
    @staticmethod
    async def create(db: AsyncSession, student_id: int, data: SessionCreate) -> Session:
        session = Session(
            student_id=student_id,
            class_id=data.class_id,
            topic_id=data.topic_id,
            session_type=data.session_type,
            started_at=datetime.utcnow(),
        )
        db.add(session)
        await db.commit()
        await db.refresh(session)
        return session

    @staticmethod
    async def end_session(db: AsyncSession, session_id: int, data: SessionPatch) -> Session:
        # Update session, enforce playground XP cap
        ...

    @staticmethod
    async def check_playground_xp_cap(db: AsyncSession, student_id: int) -> int:
        """Returns remaining XP available today for playground.
        Red Team Fix #8: must be called inside a SELECT FOR UPDATE transaction to prevent race condition.
        Caller MUST lock the student row before calling this.
        """
        # Caller does: await db.execute(select(Student).where(Student.id == student_id).with_for_update())
        # Query today's playground sessions, sum xp_awarded
        # If student.current_module_id is None (pre-placement): return 0 — Red Team Fix (null module guard)
        # Compare against (current_module.xp_threshold * PLAYGROUND_XP_DAILY_CAP_PCT / 100)
        ...

    @staticmethod
    async def add_skill_score(db: AsyncSession, session_id: int, data: SkillScoreCreate) -> SkillScore:
        score = SkillScore(
            session_id=session_id,
            skill=data.skill,
            score=data.score,
            notes=data.notes,
            recorded_at=datetime.utcnow(),
        )
        db.add(score)
        await db.commit()
        return score
```

**`services/level_up_service.py`:**
```python
class LevelUpService:
    @staticmethod
    async def validate_and_execute(
        db: AsyncSession,
        student: Student,
        session_id: int,
        reason: str,
        evidence: dict,
    ) -> dict:
        """
        Validates:
        1. >= LEVELUP_MIN_SESSIONS sessions in current module
        2. avg skill score >= LEVELUP_MIN_AVG_SCORE across last N sessions
        3. No level-up in last LEVELUP_COOLDOWN_HOURS (check ENTIRE level_audit_log)
        
        Returns: {"approved": bool, "reason": str}
        """
        # Check min sessions
        session_count = await db.execute(
            select(func.count(Session.id))
            .where(Session.student_id == student.id)
            .where(Session.class_id.in_(
                select(Class.id).where(Class.module_id == student.current_module_id)
            ))
        )
        if session_count.scalar() < settings.LEVELUP_MIN_SESSIONS:
            return {"approved": False, "reason": "Not enough sessions"}

        # Check avg score
        # ...

        # Check cooldown — query ALL level_audit_log for student, not just current module
        last_levelup = await db.execute(
            select(LevelAuditLog)
            .where(LevelAuditLog.student_id == student.id)
            .order_by(LevelAuditLog.created_at.desc())
            .limit(1)
        )
        # Compare created_at against LEVELUP_COOLDOWN_HOURS
        # ...

        # If approved: create audit log, update student.current_module_id
        # ...
```

### Step 3: Routes

**`routes/auth.py`:**
```python
router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/register", response_model=StudentProfile, status_code=201)
async def register(
    db: AsyncSession = Depends(get_db),
    claims: dict = Depends(get_token_claims),  # Red Team Fix #6 — no raw verify_token call
):
    """Create student row after Cognito confirmSignUp. Idempotent."""
    existing = await StudentService.get_by_cognito_sub(db, claims["sub"])
    if existing:
        return existing
    try:
        student = await StudentService.create_from_token(
            db, sub=claims["sub"], email=claims["email"], name=claims.get("name")
        )
    except IntegrityError:
        # Race condition: two simultaneous register calls — re-fetch. Red Team Fix #4
        await db.rollback()
        student = await StudentService.get_by_cognito_sub(db, claims["sub"])
    return student

@router.get("/me", response_model=StudentProfile)
async def get_me(student: Student = Depends(get_current_student)):
    """Pure read — no side effects."""
    return student

@router.post("/confirm-placement")
async def confirm_placement(
    body: ConfirmPlacementRequest,
    current: Student = Depends(get_current_student),
    db: AsyncSession = Depends(get_db),
):
    # Red Team Fix #1: re-fetch student in THIS session to avoid detached instance bug
    student = await db.get(Student, current.id)
    if not student:
        raise HTTPException(404, "Student not found")
    # Red Team Fix #5: idempotency guard — prevent self-promotion by calling twice
    if student.placement_completed_at is not None:
        raise HTTPException(409, "Placement already completed")
    # Validate inputs
    module = await db.get(Module, body.module_id)
    if not module:
        raise HTTPException(404, "Module not found")
    if not (0.0 <= body.placement_band <= 9.0):
        raise HTTPException(422, "placement_band must be 0.0–9.0")
    student.current_module_id = body.module_id
    student.placement_band = body.placement_band
    student.placement_completed_at = datetime.utcnow()
    await db.commit()
    return {"status": "ok"}
```

**`routes/admin.py`:**
```python
router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])

@router.get("/students")
async def list_students(
    q: str | None = None,  # search by name or email
    module_id: int | None = None,
    band_min: float | None = None,
    band_max: float | None = None,
    limit: int = Query(default=20, ge=1, le=100),  # Red Team Fix #12 — cap at 100
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    """List + search students. Paginated. Max 100 per page."""
    query = select(Student)
    if q:
        query = query.where(
            (Student.name.ilike(f"%{q}%")) | (Student.email.ilike(f"%{q}%"))
        )
    if module_id:
        query = query.where(Student.current_module_id == module_id)
    if band_min is not None:
        query = query.where(Student.placement_band >= band_min)
    if band_max is not None:
        query = query.where(Student.placement_band <= band_max)
    
    query = query.offset(offset).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()

@router.get("/students/{student_id}")
async def get_student(student_id: int, db: AsyncSession = Depends(get_db)):
    ...

@router.put("/students/{student_id}")
async def edit_student(student_id: int, body: AdminStudentEdit, db: AsyncSession = Depends(get_db)):
    """Admin can edit XP, module, placement band. Red Team Fix #13."""
    student = await db.get(Student, student_id)
    if not student:
        raise HTTPException(404, "Student not found")
    if body.xp_total is not None:
        if body.xp_total < 0:
            raise HTTPException(422, "xp_total must be >= 0")
        student.xp_total = body.xp_total
    if body.current_module_id is not None:
        module = await db.get(Module, body.current_module_id)
        if not module:
            raise HTTPException(404, "Module not found")
        # Write audit log for admin-initiated module change
        from app.db.models.level_audit_log import LevelAuditLog
        db.add(LevelAuditLog(
            student_id=student.id,
            from_module_id=student.current_module_id,
            to_module_id=body.current_module_id,
            reason_text=f"Admin override by {admin_payload.get('sub')}",
        ))
        student.current_module_id = body.current_module_id
    if body.placement_band is not None:
        if not (0.0 <= body.placement_band <= 9.0):
            raise HTTPException(422, "placement_band must be 0.0–9.0")
        student.placement_band = body.placement_band
    await db.commit()
    return student

@router.get("/students/{student_id}/sessions")
async def get_student_sessions(student_id: int, limit: int = 20, offset: int = 0, db: AsyncSession = Depends(get_db)):
    """Session history with transcripts + skill scores."""
    ...

@router.get("/students/{student_id}/audit-log")
async def get_student_audit_log(student_id: int, db: AsyncSession = Depends(get_db)):
    ...
```

### Step 4: Router Aggregation
```python
# backend/app/api/v1/router.py
from fastapi import APIRouter
from app.api.v1.routes import auth, students, sessions, modules, playground, admin

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(students.router)
api_router.include_router(sessions.router)
api_router.include_router(modules.router)
api_router.include_router(playground.router)
api_router.include_router(admin.router)
```

### Step 5: Wire into main.py
```python
# Add to backend/app/main.py
from app.api.v1.router import api_router
app.include_router(api_router)
```

## Todo List

- [x] Create all schema files (auth, student, session, module, admin)
- [x] Create `student_service.py`
- [x] Create `session_service.py` with playground XP cap
- [x] Create `level_up_service.py` with full validation
- [x] Create `module_service.py`
- [x] Create `routes/auth.py` (register, me, confirm-placement)
- [x] Create `routes/students.py` (get, update, progress, audit-log, history)
- [x] Create `routes/sessions.py` (create, patch, scores, get)
  - [x] `PATCH /sessions/{id}`: verify `session.student_id == current_student.id` (Red Team Fix #11)
  - [x] `PATCH /sessions/{id}`: check `len(json.dumps(data.transcript_json)) <= MAX_TRANSCRIPT_SIZE` before saving
  - [x] `POST /sessions/{id}/scores`: verify session ownership same way
- [x] Add `POST /sessions/{id}/level-up` internal endpoint (Red Team Fix #9)
  - [x] Protected by `X-Internal-Secret` header shared with WS server (env var `WS_INTERNAL_SECRET`)
  - [x] Schema: `LevelUpRequest(reason: str, evidence: dict, student_sub: str)`
  - [x] Calls `LevelUpService.validate_and_execute` — same validation as NovaSonic tool
  - [x] NOT accessible via public API (not in OpenAPI, guarded by secret header)
- [x] Create `routes/modules.py` (list, get, classes)
- [x] Create `routes/playground.py` (topics)
- [x] Create `routes/admin.py` (all admin endpoints)
- [x] Create `router.py` aggregation
- [x] Wire router into `main.py`
- [x] Test all endpoints via curl

## Success Criteria

- `POST /auth/register` creates student row; second call returns same row
- `GET /auth/me` returns profile with `placement_required: true` for new users
- `POST /auth/confirm-placement` sets module and band
- `GET /modules` returns 7 modules with progress overlay
- `POST /sessions` creates session; `PATCH /sessions/{id}` ends it
- `POST /sessions/{id}/scores` records skill score
- `GET /admin/students?q=john` returns filtered results (requires admin token)
- `PUT /admin/students/{id}` updates XP/module (requires admin token)
- Non-admin gets 403 on admin routes

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| N+1 queries on list endpoints | Medium | Medium | Use `selectinload()` for relationships, test with `echo=True` |
| Playground XP cap race condition | Low | High | **Fixed:** `SELECT FOR UPDATE` on student row inside `end_session` before awarding XP. See `check_playground_xp_cap` docstring. |
| Admin search SQL injection | Low | High | SQLAlchemy parameterizes all queries by default |

## Security Considerations

- All student routes require `get_current_student` — students can only access own data
- Admin routes behind `require_admin` — checks `cognito:groups` claim
- `PUT /admin/students/{id}` validates field constraints (XP >= 0, valid module_id)
- No raw SQL — all queries via SQLAlchemy ORM
- Input validation via Pydantic v2 (automatic)

## Next Steps

- Phase 3 (WS) and Phase 4 (Frontend Auth) can start in parallel after this phase
- Phase 6 adds Celery task dispatch to `PATCH /sessions/{id}`
