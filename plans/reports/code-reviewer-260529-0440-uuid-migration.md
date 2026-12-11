# Code Review: UUIDv7 Migration
**Date:** 2026-05-29  
**Reviewer:** code-reviewer  
**Scope:** UUIDv7 migration across backend models, services, routes, WS server, and frontend  

---

## Overall Assessment

The migration is structurally sound. All ORM models, schemas, and route path params are consistently typed as `UUID`. The migration file is a clean initial schema (no data migration burden). However, there are **three concrete bugs** — one critical, one high, one medium — plus stale documentation.

**Rating: 6/10** (correct direction, but bugs in half-duplex gating and WS event serialization are production-breaking)

---

## Critical Issues

### 1. Half-duplex gate opens during audio playback (aiSpeakingRef stuck false)

**Files:** `frontend/src/services/websocket.ts` (lines 128–142), `ClassRoom.tsx` / `PlacementSession.tsx` / `PlaygroundSession.tsx`

**Bug:** `onContentStart(role)` is called **only** for `type === 'TEXT'` content. The ASSISTANT's AUDIO content block (`contentStart(ASSISTANT, AUDIO)`) is silently skipped. `onContentEnd()` fires on every `contentEnd` event without filtering.

The NovaSonic event sequence for an assistant turn is:
```
contentStart(ASSISTANT, TEXT, SPECULATIVE)  → aiSpeakingRef = true
contentEnd (TEXT)                           → aiSpeakingRef = false  ← gate OPENS here
contentStart(ASSISTANT, AUDIO)              → onContentStart not called
audioOutput × N                             ← mic is OPEN while AI audio plays
contentEnd (AUDIO)                          → aiSpeakingRef = false (already false)
completionEnd                               → assistant_speaking = false (server-side)
```

Result: the student's microphone is open and sending audio frames to Bedrock **while the AI is still speaking audio**. This causes barge-in on every turn, degrading conversation quality and likely triggering the `interrupted` marker loop.

**Fix:** Track audio state separately from text state. The cleanest fix is to gate on `completionEnd` (which NovaSonic sends after all audio for a turn ends) rather than `contentEnd`:

```ts
// websocket.ts handleMessage
} else if (evt['completionEnd']) {
  this.config.onContentEnd();  // signal end of ASSISTANT turn including audio
}
```

And in `contentEnd`, only call `onContentEnd` for USER bubbles (or omit the aiSpeakingRef clear entirely, clearing only on `completionEnd`). Alternatively, add an explicit `onAudioStreamEnd` callback triggered by `completionEnd` that clears `aiSpeakingRef`.

---

## High Priority Issues

### 2. `to_module_id` sent as integer `0` when student is at max module

**Files:** `ws/app/routes/session_ws.py` line 109

```python
"to_module_id": result.get("new_module_id", 0),   # BUG: fallback is int 0
```

When a student is at the highest module and `validate_and_execute` returns `new_module_id: None`, `result.get("new_module_id", 0)` returns the integer `0`. The frontend's `LevelUpData.to_module_id` is typed as `string`, causing a type mismatch. Any downstream code using `to_module_id` as a UUID string (e.g., API calls) will fail.

**Fix:**
```python
"to_module_id": str(result.get("new_module_id")) if result.get("new_module_id") else None,
```
The frontend type should also update `to_module_id: string | null`.

---

## Medium Priority Issues

### 3. `xp_in_module` sums XP across all sessions, not current module sessions

**File:** `backend/app/services/student_service.py` lines 52–58

```python
select(func.coalesce(func.sum(Session.xp_awarded), 0)).where(
    Session.student_id == student.id,
    Session.ended_at.isnot(None),
)
```

No filter on `class_id` or module membership. A student who previously completed Module 1 and is now in Module 2 will see their Module 1 XP counted toward their Module 2 progress bar. The `xp_in_module` value displayed on the dashboard will be inflated.

**Fix:** Add a join/subquery filter to only count sessions whose `class_id` belongs to the current module:
```python
class_ids_subq = select(Class.id).where(Class.module_id == student.current_module_id).scalar_subquery()
select(func.coalesce(func.sum(Session.xp_awarded), 0)).where(
    Session.student_id == student.id,
    Session.ended_at.isnot(None),
    Session.class_id.in_(class_ids_subq),
)
```

---

## Low Priority / Informational

### 4. Stale integer comment in WS auth docstrings

**Files:** `ws/app/auth.py` line 68, `ws/app/routes/session_ws.py` line 9

Both still say `"session_id": 42` — the old integer. Should read `"session_id": "<uuid-string>"`. Confusing for future maintainers.

### 5. `_apply_playground_xp_cap` double-fetches the student row

**File:** `backend/app/services/session_service.py` lines 77–80 vs 54–59

`end_session` already fetches the student row with `SELECT FOR UPDATE` (line 54–59) before calling `_apply_playground_xp_cap`. The cap function then issues a second `SELECT Student` without the lock. The student data read in the cap function is potentially stale relative to the locked row above. Low risk in practice (the student row is locked in the caller), but the unlocked read inside `_cap` is misleading and creates an extra query.

**Fix:** Pass the already-loaded `student_row` into `_apply_playground_xp_cap` as a parameter instead of re-fetching.

### 6. `uuid_utils` import wrapping is correct but fragile

**File:** `backend/app/db/base.py` line 10

```python
return UUID(str(uuid_utils.uuid7()))
```

`uuid_utils.uuid7()` returns a `uuid_utils.UUID` object (not stdlib `UUID`). The `str() + UUID()` round-trip is correct but allocates an extra string. If `uuid_utils` ever returns a native stdlib UUID, this is a no-op overhead. Not a bug. A comment noting why the conversion is needed would prevent future "optimization" removal.

### 7. WS server `session_id` is not validated as a UUID string

**File:** `ws/app/auth.py` line 92

The auth handler accepts any truthy `session_id` value. A client could send `session_id: "not-a-uuid"` and the WS session would proceed. When tool_handler calls `POST /sessions/<session_id>/scores`, the REST API has `session_id: UUID` as a path param and will return 422, which tool_handler handles gracefully. Not exploitable for injection, but best to validate format at auth time with `try: UUID(str(msg["session_id"]))`.

---

## Checklist Results

| Item | Status |
|---|---|
| UUID type consistency (stdlib UUID vs string) across Python models and REST API | PASS — all ORM models use `Mapped[UUID]`, schemas use `UUID`, FastAPI auto-serializes to string in responses |
| Ownership checks (session.student_id != current.id) with UUID | PASS — both are `UUID` objects from SQLAlchemy, `!=` comparison works correctly |
| Migration: clean UUID-from-scratch (no int column remnants) | PASS — single initial migration, no `server_default serial`, no integer PK columns |
| Remaining `int` type hints in service layer | PASS — `limit: int`, `offset: int`, `-> int` (XP cap return) are correct non-UUID integers |
| Half-duplex gating correctness | FAIL — see Critical Issue #1 |
| WS server to_module_id UUID serialization | FAIL — see High Issue #2 |
| `xp_in_module` calculation scope | FAIL — see Medium Issue #3 |

---

## Recommended Actions (priority order)

1. **Fix aiSpeakingRef gating** — change clear point from `contentEnd` to `completionEnd` in `websocket.ts`. Apply to all three session pages.
2. **Fix `to_module_id` fallback** in `ws/app/routes/session_ws.py:109` — use `None` not `0`.
3. **Fix `xp_in_module` query** in `student_service.py:get_progress` — filter to current module's class_ids.
4. Update stale `session_id: 42` comments in WS auth/route docstrings.
5. Pass locked student row into `_apply_playground_xp_cap` to eliminate redundant SELECT.
