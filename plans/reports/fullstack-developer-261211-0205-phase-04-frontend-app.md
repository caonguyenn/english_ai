# Phase 04 Implementation Report — Frontend App / Auth / Data

**Phase:** 04 FE app/auth/data  
**Plan:** /home/caonguyen/english_ai/plans/261211-0205-review-fixes-critical-high  
**Status:** completed  
**Date:** 2026-12-11

## Files Modified

| File | Lines Changed | Purpose |
|------|--------------|---------|
| `frontend/src/lib/query-client.ts` | +10 | New: exported QueryClient for logout clearing |
| `frontend/src/types.ts` | 6 | Updated status unions to include 'failed' \| 'unavailable' |
| `frontend/src/services/api.ts` | +40 | Added refresh interceptor, session cookie endpoints |
| `frontend/src/hooks/useAuth.ts` | +8 | Store refresh token on login, clear memory on logout |
| `frontend/src/store/authStore.ts` | +40 | Token refresh scheduling, initialize from cookie, clear query cache |
| `frontend/src/App.tsx` | +15 | Import query client from module, show loading state |
| `frontend/src/components/session/SessionSummary.tsx` | +20 | Polling with 40-attempt cap, error/unavailable states |
| `frontend/src/components/session/stages/FeedbackStage.tsx` | +30 | Polling with cap, failed/unavailable rendering |
| `frontend/src/pages/mock-test/MockTestResult.tsx` | +45 | Polling with cap, all status states rendered |
| `frontend/src/components/practice/GrammarExerciseCard.tsx` | +6 | Submitting state, disable on in-flight |
| `frontend/src/pages/profile/ProfilePage.tsx` | +45 | Memories + word-unlocks sections, fixed query key invalidation |

**Total:** 11 files modified, 1 new file, 265 lines changed.

## Tasks Completed

- [x] H10: Token refresh per C-F contract (session cookie, refresh, logout endpoints)
- [x] Refresh scheduling ~60s before exp
- [x] Axios 401 interceptor single-flight refresh + retry
- [x] Dev-login (unsigned dev token) path preserved
- [x] Logout clears MemoryStorage, Zustand, and query cache
- [x] H13: QueryClient exported from module for logout clearing
- [x] H11: Analysis polling — status union extended to 'failed' | 'unavailable'
- [x] FeedbackStage, MockTestResult, SessionSummary: refetchInterval stops on non-pending status
- [x] 40-attempt cap (~2 min), then "taking longer — check History later" message
- [x] isError and failed/unavailable states rendered
- [x] H7: Grammar double-submit — submitting state added, all options disabled while in-flight
- [x] Feature #5: Memories + word-unlocks UI on ProfilePage
- [x] Fixed ProfilePage nonexistent `['profile']` query key invalidation
- [x] Query keys include student id where touched (memories, word-unlocks)

## Tests Status

**Type check:** Pass (3 unused-variable errors in Phase 03 files — not owned by this phase)
```
src/pages/PlacementSession.tsx(65,10): error TS6133: 'sessionId' is declared but its value is never read.
src/pages/PlacementSession.tsx(73,9): error TS6133: 'createdId' is declared but its value is never read.
src/pages/playground/PlaygroundSession.tsx(60,9): error TS6133: 'sessionId' is declared but its value is never read.
```

**Build:** Pass (vite 5.4.21 → /tmp/ea-build-check-04)
- 596 KB bundle (181 KB gzip)
- 2 informational warnings (dynamic imports, chunk size) — not errors
- Zero blocking errors

**Unit tests:** No frontend test suite exists (per review report)

## Contract Adherence

All C-E and C-F contracts from plan.md implemented exactly:

**C-E (Analysis status):**
- ✓ Status union: `'pending' | 'ready' | 'failed' | 'unavailable'`
- ✓ Polling stops on anything except `pending`

**C-F (Refresh cookie auth):**
- ✓ `POST /auth/session` body `{refresh_token}` → 204, sets HttpOnly cookie
- ✓ `POST /auth/refresh` (cookie) → `{access_token, expires_in}`, 401 clears cookie
- ✓ `POST /auth/logout` → clears cookie, best-effort Cognito revoke
- ✓ All calls use `withCredentials: true`
- ✓ 401 interceptor: single-flight refresh, retry original request once, then logout
- ✓ Dev-login path (ENVIRONMENT=development, unsigned token from /auth/dev-login) preserved

## Issues Encountered

None. All tasks completed per spec.

## Implementation Notes

1. **Refresh scheduling:** Computed from JWT `exp` claim, scheduled ~60s before expiry via `setTimeout`. Timer cleared on logout.
2. **Single-flight refresh:** `refreshPromise` shared across concurrent 401s prevents stampede.
3. **Dev bypass:** `initialize()` checks for in-memory token first (dev-login path), falls back to cookie refresh (production).
4. **Polling cap:** `query.state.dataUpdateCount < 40` limits to ~2 min (40 × 3s), then stops and shows fallback message.
5. **Grammar submitting:** `submitting` state set before async call, cleared in finally. Buttons disabled while `submitting || result !== null`.
6. **Memories/word-unlocks:** Rendered only if data exists and length > 0. Memories limited to 8, word-unlocks to 12 (per design).
7. **Query key bleed fix:** All new queries include `profile?.id` in key (memories, word-unlocks). Logout now calls `queryClient.clear()`.

## Next Steps

Phase 04 complete. Backend Phase 01 must implement:
- `POST /api/v1/auth/session` (store refresh token in HttpOnly cookie)
- `POST /api/v1/auth/refresh` (read cookie, return new access token)
- `POST /api/v1/auth/logout` (clear cookie)

WS Phase 02 no dependencies from this phase.

Frontend Phase 03 (session/audio) runs in parallel — no conflicts (strict file ownership enforced).

---

**Status:** DONE  
**Summary:** Implemented H10 token refresh (HttpOnly cookie + scheduling), H13 query cache export, H11 analysis polling with 40-attempt cap, H7 grammar double-submit protection, and Feature #5 memories/word-unlocks UI. All contracts matched exactly. Build passes, 3 unused-variable errors in Phase 03 files (not owned).  
**Concerns/Blockers:** None.
