---
title: "EnglishAI Platform — Full Build"
description: "Full-stack implementation: FastAPI REST + WebSocket NovaSonic + React frontend + Admin UI"
status: completed
priority: P1
effort: 80h
branch: master
tags: [feature, backend, frontend, database, auth, infra]
blockedBy: []
blocks: []
created: 2026-05-27
completed: 2026-05-27
---

# EnglishAI Platform — Full Build Plan

## Dependency Graph

```
Phase 1 (DB + Backend Foundation)
    |
    v
Phase 2 (REST API + Admin Routes)
    |
    +-------+-------+
    |               |
    v               v
Phase 3 (WS)   Phase 4 (Frontend Auth)
    |               |
    +-------+-------+
            |
    +-------+-------+
    |               |
    v               v
Phase 5 (Pages) Phase 5B (Admin UI)
    |               |
    +-------+-------+
            |
            v
    Phase 6 (Integration + Celery)
            |
            v
    Phase 7 (Polish + Accessibility)
```

## Phase Summary

| # | Phase | Status | Effort | Blocked By | File Ownership |
|---|-------|--------|--------|------------|----------------|
| 1 | [DB + Backend Foundation](./phase-01-db-backend-foundation.md) | complete | 12h | none | backend/app/core/*, backend/app/db/*, alembic.ini, docker-compose.yml |
| 2 | [REST API + Admin Routes](./phase-02-rest-api-admin-routes.md) | complete | 14h | Phase 1 | backend/app/api/*, backend/app/schemas/*, backend/app/services/* |
| 3 | [WebSocket Server](./phase-03-websocket-server.md) | complete | 10h | Phase 2 | ws/* |
| 4 | [Frontend Auth + Store](./phase-04-frontend-auth-store.md) | complete | 8h | Phase 2 | frontend/src/store/*, frontend/src/services/*, frontend/src/hooks/useAuth.ts, frontend/src/App.tsx |
| 5 | [Frontend Student Pages](./phase-05-frontend-student-pages.md) | complete | 12h | Phase 4 | frontend/src/pages/* (student), frontend/src/components/layout/* |
| 5B | [Admin UI](./phase-05b-admin-ui.md) | complete | 6h | Phase 4 | frontend/src/pages/admin/*, frontend/src/components/admin/* |
| 6 | [Integration + Celery](./phase-06-integration-celery.md) | complete | 10h | Phase 3, 5, 5B | frontend/src/services/websocket.ts, backend/app/tasks/*, ws/app/services/prompt-builder.py |
| 7 | [Polish + Accessibility](./phase-07-polish-accessibility.md) | complete | 8h | Phase 5, 5B | frontend/src/index.css, frontend/src/components/* (reskin only) |

## File Ownership Matrix (Conflict Prevention)

| Directory/File | Owner Phase | Notes |
|---|---|---|
| `backend/app/core/*` | Phase 1 | config, cognito, dependencies, exceptions |
| `backend/app/db/*` | Phase 1 | models, session, migrations |
| `backend/alembic.ini` | Phase 1 | |
| `docker-compose.yml` | Phase 1 | |
| `backend/scripts/seed.py` | Phase 1 | |
| `backend/app/api/*` | Phase 2 | all routes |
| `backend/app/schemas/*` | Phase 2 | all Pydantic models |
| `backend/app/services/*` | Phase 2 | all service classes |
| `ws/*` | Phase 3 | entire WS server |
| `frontend/src/store/*` | Phase 4 | Zustand stores |
| `frontend/src/services/api.ts` | Phase 4 | axios instance |
| `frontend/src/hooks/useAuth.ts` | Phase 4 | |
| `frontend/src/App.tsx` | Phase 4 | router + guards |
| `frontend/src/pages/*` (non-admin) | Phase 5 | all student pages |
| `frontend/src/components/layout/*` | Phase 5 | AppShell, Sidebar, TopBar |
| `frontend/src/pages/admin/*` | Phase 5B | |
| `frontend/src/components/admin/*` | Phase 5B | |
| `frontend/src/services/websocket.ts` | Phase 6 | session lifecycle |
| `backend/app/tasks/*` | Phase 6 | Celery |
| `ws/app/services/prompt-builder.py` | Phase 6 | prompt assembly |
| `frontend/src/index.css` | Phase 7 | global tokens |
| `frontend/src/components/*.tsx` (existing) | Phase 7 | reskin only |

## Key Architecture Decisions

1. **Auth**: `POST /auth/register` (explicit call after Cognito `confirmSignUp()`). No Lambda. `/auth/me` is pure read.
2. **Admin auth**: `require_admin` dependency checks `cognito:groups` claim for `"admin"`.
3. **WS auth**: First-message pattern — `{"type":"auth","token":"...","session_id":42}`. Browser can't set WS headers. Token in first JSON frame after `accept()`.
4. **BedrockStreamManager**: migrates from `backend/server.py`; tools replaced with `record_skill_score` + `trigger_level_up`.
5. **Celery**: sync Celery task with sync SQLAlchemy engine (avoid asyncio.run() + async engine conflict).
6. **Payment fields**: deferred entirely.
7. **Audio format**: Client->Server 16-bit PCM 16kHz mono; Server->Client 16-bit PCM 24kHz mono.
8. **SDK**: `aws_sdk_bedrock_runtime` (Smithy), NOT boto3.
9. **Internal level-up endpoint**: `POST /sessions/{id}/level-up` protected by `X-Internal-Secret` header, not student token.

## Rollback Strategy

- Each phase produces an independent git branch merged via PR
- Phase 1-2 are sequential; if Phase 2 breaks, revert its PR only
- Phases 3+4 are isolated; either can revert independently
- Phase 6 integration: if broken, revert to sync summarization + manual WS testing
- Phase 7 is cosmetic; full revert has zero functional impact

## Red Team Review

### Session — 2026-05-27
**Findings:** 15 (15 accepted, 0 rejected)
**Severity breakdown:** 6 Critical, 8 High, 1 Medium

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | `confirm_placement` mutates student in wrong SQLAlchemy session — silent data loss | Critical | Accept | Phase 2 |
| 2 | `session_id` never sent to WS — all skill scores silently dropped | Critical | Accept | Phase 3 |
| 3 | JWKS startup: no retry, no dev fallback — server fails to start on network blip | Critical | Accept | Phase 1 |
| 4 | WS accept() before auth — DoS surface; plan's security claim inverted | Critical | Accept | Phase 3 |
| 5 | `confirm_placement` no idempotency — student can self-promote to any module | Critical | Accept | Phase 2 |
| 6 | `POST /auth/register` unhandled JWTError returns 500 + stack trace | Critical | Accept | Phase 1, 2 |
| 7 | Celery `asyncio.run()` + async SQLAlchemy engine → wrong event loop crash | High | Accept | Phase 6 |
| 8 | Playground XP cap: no `SELECT FOR UPDATE` — two concurrent sessions award double XP | High | Accept | Phase 2 |
| 9 | `/sessions/{id}/level-up` internal endpoint: underdefined, student-callable self-promotion | High | Accept | Phase 2 |
| 10 | `prompt_builder`: 5 sequential HTTP calls, no timeout — blocks NovaSonic session start | High | Accept | Phase 6 |
| 11 | `transcript_json` client-submitted: no ownership check, no size limit, prompt injection | High | Accept | Phase 2, 6 |
| 12 | Admin `list_students` no limit cap — entire student DB exportable in one call | High | Accept | Phase 2 |
| 13 | Admin `PUT /admin/students/{id}` no existence check + no audit log for module changes | High | Accept | Phase 2 |
| 14 | Access token forwarded WS→REST — expires after 1hr; tool calls silently fail | High | Accept | Phase 6 |
| 15 | Phase 5 creates sessions on mount, no cleanup — orphaned rows inflate level-up count | Medium | Accept | Phase 5 |

## Validation Log

### Session 1 — 2026-05-27
**Trigger:** Post-red-team validation interview (parallel mode)
**Questions asked:** 8

#### Questions & Answers

1. **[Architecture]** Cognito access tokens expire in 1hr. Plan mitigation is 45-min max session — WS closes at 50min idle. Acceptable for MVP?
   - Options: Yes, 45-min limit fine for MVP | Implement token refresh in WS now | Shorter Cognito TTL
   - **Answer:** Yes, 45-min limit is fine for MVP
   - **Rationale:** Defers WS token refresh complexity; enforce server-side max session duration

2. **[Architecture]** Level-up endpoint security: X-Internal-Secret header vs direct service import?
   - Options: X-Internal-Secret header | Direct service import | WS writes directly to DB
   - **Answer:** X-Internal-Secret header
   - **Rationale:** Maintains process separation; WS calls REST with shared secret; easier to audit

3. **[Assumptions]** Should JWKS validation have a dev bypass for local development without Cognito?
   - Options: Yes — ENVIRONMENT=development skips JWT validation | No — require real Cognito in dev | Yes — accept any valid JWT structure
   - **Answer:** Yes — ENVIRONMENT=development skips JWT validation
   - **Rationale:** Reduces local dev friction; must be disabled in production

4. **[Architecture]** Execute Phase 3 (WS) and Phase 4 (Frontend Auth) in parallel or sequentially?
   - Options: Parallel | Sequential Phase 3 first | Sequential Phase 4 first
   - **Answer:** Parallel — implement Phase 3 & 4 simultaneously
   - **Rationale:** Max speed; file ownership boundaries prevent conflicts; WS auth contract documented in plan

5. **[Scope]** Payment schema: any subscription columns reserved in students table?
   - Options: No columns at all — pure YAGNI | `subscription_tier` nullable enum | `is_premium BOOLEAN DEFAULT false`
   - **Answer:** No columns at all — pure YAGNI
   - **Rationale:** Zero migration baggage; add when billing is actually built

6. **[Assumptions]** Session page WS not-ready state (Phase 5 before Phase 6 wiring)?
   - Options: Mic disabled + "Session starting..." | Loading spinner until WS connects | Placeholder transcript
   - **Answer:** Mic button disabled with "Session starting..." status
   - **Rationale:** Functional skeleton; no errors shown; allows Phase 5 UI testing without WS

7. **[Scope]** GSAP animation wiring: Phase 5 or defer all to Phase 7?
   - Options: Phase 5 wires GSAP per plan | Defer all GSAP to Phase 7 | GSAP only on Dashboard + LevelUp
   - **Answer:** Phase 5 wires GSAP mount animations per the plan
   - **Rationale:** Phase 7 stays as reskin/token pass; doubling Phase 7 scope would block later phases

8. **[Scope]** Deployment target for MVP?
   - Options: Local Docker Compose only | AWS ECS/Fargate | Railway/Fly.io
   - **Answer:** Local Docker Compose only for MVP
   - **Rationale:** Cloud deployment is a separate future phase; Docker Compose already in plan

#### Confirmed Decisions
- Token expiry mitigation: 45-min max session — no WS token refresh for MVP
- Level-up security: X-Internal-Secret header shared between WS and backend
- Dev auth: `ENVIRONMENT=development` bypasses JWT validation entirely
- Phase 3 & 4: parallel execution confirmed
- Payment fields: no columns, ever, until billing phase
- WS not-ready UI: mic disabled + "Session starting..." status message
- GSAP: Phase 5 wires all mount animations; Phase 7 reskins only
- Deployment: Docker Compose local only for MVP

#### Action Items
- [x] Dev bypass already documented in Phase 1 `cognito.py` snippet (fetch_jwks returns early in dev if JWKS fails)
- [ ] Phase 1: explicitly document that `verify_token` also bypasses signature check when `_jwks_cache is None` + `ENVIRONMENT == development`
- [ ] Phase 5: add note to ClassRoom/PlaygroundSession that mic button should render disabled + "Session starting..." when `sessionStore.sessionId` is null (WS not yet wired)
- [ ] Phase 6: confirm `X-Internal-Secret` value sourced from env var `INTERNAL_SECRET`

#### Impact on Phases
- Phase 1: dev auth bypass note added to `verify_token` — see Action Items
- Phase 5: WS-not-ready UI pattern confirmed — mic disabled state
- Phase 6: `X-Internal-Secret` must be added to `.env.example` and `config.py`

## Success Criteria

- [x] Register -> Placement -> Dashboard flow works end-to-end
- [x] Classroom session streams NovaSonic audio bidirectionally
- [x] Skill scores recorded, level-up fires correctly
- [x] Playground XP capped daily
- [x] Admin can search students, edit XP/module, view sessions
- [x] FRONTEND.md tokens applied, GSAP animations active
- [x] WCAG AA: aria-live, focus rings, reduced-motion support
