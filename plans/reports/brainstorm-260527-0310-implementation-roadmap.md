# Brainstorm Report: EnglishAI Implementation Roadmap

**Date:** 2026-05-27  
**Session type:** Implementation roadmap  
**Status:** Design agreed, plan deferred

---

## Problem Statement

EnglishAI platform is fully spec'd (CLAUDE.md, docs/FRONTEND.md, docs/architecture-specification.md) and has a working NovaSonic voice demo, but the production architecture doesn't exist yet:

- Frontend: 8 base components + 4 audio hooks (solid), but no pages, no auth, no Zustand store
- Backend: single `server.py` with a working `BedrockStreamManager` (placeholder tools), no REST structure
- WS server: missing — needs to be created as a separate process at port 8080
- DB: not provisioned
- Auth: Cognito User Pool ID + Client ID available; Bedrock access confirmed

---

## Constraints

- Solo developer, no hard deadline
- Local-first dev (Postgres + Redis via docker-compose)
- AWS: Cognito credentials in hand, Bedrock already proven working
- Goal: full production build (not MVP shortcut)

---

## Frontend Audit

### Keep as-is (production-quality code)
| File | Notes |
|---|---|
| `hooks/useAudioCapture.ts` | VAD (RMS threshold), AudioWorklet + ScriptProcessor fallback, full cleanup |
| `hooks/useAudioPlayback.ts` | Scheduled 24kHz playback, no drift |
| `hooks/useWebSocket.ts` | Binary/JSON separation, reconnect-safe |
| `hooks/useTranscript.ts` | Keep |
| `utils/audio.ts`, `utils/base64Audio.ts` | Keep |
| `public/worklets/audio-capture.worklet.js` | Keep |

### Audit before keeping (logic ok, styling needs FRONTEND.md tokens)
| File | Action |
|---|---|
| `components/WaveformVisualizer.tsx` | Reskin to design tokens, add GSAP animation |
| `components/MicButton.tsx` | Reskin |
| `components/StatusIndicator.tsx` | Reskin |
| `components/TranscriptPanel.tsx` | Reskin |
| `components/MessageBubble.tsx` | Reskin |
| `components/AIOrb.tsx` | Map to spec |
| `components/PronunciationPanel.tsx` | Map to spec |
| `components/TopicSidebar.tsx` | Map to spec |

### Build from scratch
- All pages (Login, Dashboard, Classroom, Playground, Profile, PlacementSession)
- `store/authStore.ts` + `store/sessionStore.ts` (Zustand)
- `services/api.ts` (axios + Cognito Bearer interceptor)
- `services/websocket.ts` (wraps useWebSocket, adds session lifecycle)
- `hooks/useAuth.ts`, `hooks/useNovaSonic.ts`, `hooks/useVAD.ts`

---

## Backend Migration Plan

### `backend/server.py` → ws/
- `BedrockStreamManager` → migrate to `ws/app/services/bedrock_stream.py`
- Prompt builder / tool defs → rewrite as `ws/app/services/prompt_builder.py`
  - Replace placeholder tools (`getDateAndTimeTool`, `trackOrderTool`) with `record_skill_score` + `trigger_level_up`
  - Update WS route from `/ws` → `/ws/session?type=...&ref_id=...` with auth header validation

### Build from scratch
- `backend/` full structure: models, schemas, routes, services, Celery tasks
- Cognito JWKS validation (cached at startup)
- **No Lambda needed** — `/auth/me` handles student row creation via upsert (see note below)

---

## Recommended Roadmap (7 Phases)

### Phase 1 — DB + Backend Foundation
- Docker-compose up (Postgres + Redis)
- `backend/` directory structure
- SQLAlchemy async engine, Pydantic-settings config
- All DB models (students, modules, classes, enrollments, sessions, skill_scores, level_audit_log, playground_topics)
- Alembic migrations + `scripts/seed.py` (7 modules × 4 classes, 10 playground topics)
- Cognito JWKS fetch + token verify (cached at startup)
- `get_current_student` dependency
- `POST /auth/register` — creates student row explicitly after Cognito confirmation, no Lambda needed

### Phase 2 — REST API
- All routes per CLAUDE.md API reference:
  - `/health`, `POST /auth/register`, `GET /auth/me`, `/auth/confirm-placement`
  - `/students/{id}`, progress, audit-log, history
  - `/modules`, `/classes`
  - `/sessions` (create + patch + scores)
  - `/playground/topics`
- Admin routes (guarded by `require_admin` dependency, Cognito group `admin`):
  - `GET /admin/students` — list + search (name, email, module, band)
  - `GET /admin/students/{id}` — full profile
  - `PUT /admin/students/{id}` — edit XP, module, band
  - `GET /admin/students/{id}/sessions` — session history with transcripts + skill scores
  - `GET /admin/students/{id}/audit-log` — level-up audit log
- Services: StudentService, SessionService, LevelUpService, ModuleService
- Level-up validation (min sessions, min avg score, cooldown — check full audit log)

### Phase 3 — WebSocket Server
- Create `ws/` directory (separate process, port 8080)
- Migrate `BedrockStreamManager` from `server.py`
- Rewrite `prompt_builder.py` with correct student/module context injection
- Implement `record_skill_score` + `trigger_level_up` tools
- Auth header validation on WS connect
- Route: `/ws/session?type={class|playground|placement}&ref_id={id}`

### Phase 4 — Frontend Auth + Store
- Cognito login flow (`amazon-cognito-identity-js`)
- `store/authStore.ts` (AccessToken in memory, RefreshToken in HttpOnly cookie)
- `store/sessionStore.ts`
- `services/api.ts` (axios + Bearer interceptor)
- `hooks/useAuth.ts`
- Auth guard in `App.tsx` router

### Phase 5 — Frontend Pages
- LoginPage
- PlacementSession (uses existing audio hooks)
- Dashboard (module card, recent sessions, skill radar)
- ModulePage + ClassRoom (full session UI)
- PlaygroundHome + PlaygroundSession
- ProfilePage
- LevelUp celebration overlay

### Phase 5B — Admin UI (parallel with Phase 5)
- `AdminGuard` — route wrapper checking `cognito:groups` includes `admin`
- `/admin` — Student list with search/filter (name, email, module, band); paginated table
- `/admin/students/:id` — Student detail: profile view + edit form (XP, module, placement band)
- `/admin/students/:id/sessions` — Session history with transcripts + skill scores
- `/admin/students/:id/audit-log` — Level-up history (reason, evidence, timestamps)
- Design: minimal, functional — does not need FRONTEND.md luxury tokens; clean data table UI
- Payment fields: deferred — no subscription columns until billing is actually built

### Phase 6 — Integration + Celery
- Wire frontend ↔ REST ↔ WS end-to-end
- `services/websocket.ts` session lifecycle (start/end, tool event handling)
- Celery worker + `tasks/summarize.py` (post-session transcript summarization)
- Playground XP daily cap enforcement in `session_service.py`
- Level-up WS event → frontend overlay trigger

### Phase 7 — Polish
- GSAP animations (page transitions, mic button states, XP counter, waveform)
- FRONTEND.md design tokens applied consistently
- WCAG AA accessibility (aria-live, focus rings, reduced-motion)
- Error states, empty states, loading skeletons

---

## Parallelization Opportunities (solo dev)

| When | What can run in parallel |
|---|---|
| During Phase 3 (WS) | Phase 4 frontend auth — different files, no conflict |
| During Phase 5 (pages) | Phase 5B admin UI — completely separate routes/files |
| During Phase 5 (pages) | Phase 7 token/polish on completed pages |
| Phase 7 | Fully independent of Phase 6 integration |

---

## Risk Flags

1. ~~**Cognito Lambda timing**~~ — **Resolved.** No Lambda needed. Frontend calls `POST /auth/register` after Cognito `confirmSignUp()` — backend creates the student row from JWT claims. Placement state (`placement_completed_at = null`) exists from day one.
2. **BedrockStreamManager tool rewrite** — Placeholder tools must be replaced before Phase 6 integration. Easy to forget since voice "works" in demo.
3. **WS route shape change** — Current `/ws` becomes `/ws/session?type=...`. Frontend `useWebSocket.ts` URL construction needs updating in Phase 4.
4. **Celery for MVP** — Synchronous summarization is a valid temporary alternative. Swap to Celery async in Phase 6 once the core path is working.
5. **JWKS caching** — Fetch once at startup. Any per-request JWKS call will cause cold-path latency and potential rate-limiting from Cognito.

---

## Success Criteria

- [ ] User registers (Cognito `confirmSignUp` → `POST /auth/register`), profile available via `GET /auth/me`
- [ ] Placement session runs NovaSonic, scores recorded, module assigned
- [ ] Dashboard shows correct module + XP + skill history
- [ ] Classroom session awards XP on end, summary stored
- [ ] Level-up validation fires correctly from NovaSonic tool call
- [ ] Playground sessions count XP up to daily cap
- [ ] All FRONTEND.md design tokens applied, GSAP animations working
- [ ] WCAG AA compliance for core flows
- [ ] Admin can list/search students, edit XP/module, view session history and audit log
- [ ] Admin route rejects non-admin Cognito users with 403

---

## Admin Auth Pattern (`require_admin` dependency)

```python
# core/dependencies.py
async def require_admin(token: CognitoToken = Depends(verify_token)):
    if "admin" not in (token.groups or []):
        raise HTTPException(403, "Admin access required")
    return token
```

Cognito JWT includes a `cognito:groups` claim automatically when the user is in the `admin` group. No extra DB column or custom attribute needed. To make a user admin: add them to the `admin` group in Cognito console or via `aws cognito-idp admin-add-user-to-group`.

Frontend `authStore` decodes the JWT and exposes `isAdmin: boolean`. `AdminGuard` component redirects to `/` if false.

Payment fields on students table: **deferred** — add subscription columns only when billing is built.

---

## Registration Pattern (`POST /auth/register`)

Frontend calls this endpoint immediately after Cognito `confirmSignUp()` succeeds:

```python
# POST /auth/register  (requires valid Cognito AccessToken)
async def register(token: CognitoToken, db: AsyncSession):
    existing = await student_service.get_by_cognito_sub(db, token.sub)
    if existing:
        return existing  # idempotent — safe to call twice
    student = Student(cognito_sub=token.sub, email=token.email, name=token.name)
    db.add(student)
    await db.commit()
    return student
```

Registration flow:
```
Cognito signUp() → confirm email → Cognito confirmSignUp()
    → POST /auth/register  ← student row created (placement_completed_at = null)
    → redirect to PlacementSession
    → POST /auth/confirm-placement  ← placement_completed_at set, module assigned
    → redirect to Dashboard
```

`GET /auth/me` remains a pure read — no side effects, no upsert.

---

## Celery Clarification

Celery = async post-session job queue. After a session ends, it fires a background task to summarize the transcript (condensed `summary_json`). The next session then receives the last 3 summaries in the system prompt — never the raw transcript. For MVP: synchronous summarization at session close is acceptable, Celery is an optimization for responsiveness.

---

## Next Steps

- Create detailed implementation plan with `/ck:plan` when ready to begin Phase 1
- Confirm Cognito User Pool ID + Client ID before Phase 1 starts
- Ensure docker-compose Postgres + Redis are accessible locally
