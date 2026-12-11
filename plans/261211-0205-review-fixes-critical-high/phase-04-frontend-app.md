# Phase 04 — Frontend App / Auth / Data

**Owns ONLY:** `frontend/src/services/api.ts`, `frontend/src/types.ts`, `frontend/src/store/authStore.ts`, `frontend/src/hooks/useAuth.ts`, `frontend/src/App.tsx`, `frontend/src/main.tsx`, `frontend/src/components/layout/**`, `frontend/src/components/session/SessionSummary.tsx`, `frontend/src/components/session/stages/FeedbackStage.tsx`, `frontend/src/pages/mock-test/MockTestResult.tsx`, `frontend/src/components/practice/GrammarExerciseCard.tsx`, `frontend/src/pages/profile/**`, `frontend/src/components/vocab/**`, `frontend/src/pages/auth/**`, a new `frontend/src/lib/query-client.ts` if needed.
Do NOT edit session pages, websocket.ts, audio hooks (Phase 03).
Contracts: `plan.md` (C-E, C-F). Evidence: `plans/reports/code-reviewer-261211-0205-frontend-review.md` (H1, H2, H3, H5, M8).

## Tasks
1. **H10 token refresh per C-F:**
   - After Cognito `signIn` → `POST /auth/session` with the refresh token (withCredentials).
   - On app load, `authStore.initialize` → `POST /auth/refresh` → set token → `/auth/me` → profile. Show a loading state until done, so ProtectedRoute doesn't bounce to login.
   - Schedule the refresh ~60s before `exp`.
   - axios 401 interceptor: single-flight refresh, retry the original request once, then logout + redirect. Never retry `/auth/refresh` itself.
   - Dev-login (unsigned dev token) path keeps working without refresh.
   - Logout → `POST /auth/logout`, clear MemoryStorage, Zustand, and `queryClient.clear()` (H13).
2. **H13:** export the app QueryClient from one module so logout can clear it.
3. **H11 analysis polling (feature #3):**
   - Update `AnalysisResult.status` / `MockTestResult.status` unions to `'pending'|'ready'|'failed'|'unavailable'`.
   - FeedbackStage, MockTestResult, SessionSummary: `refetchInterval` returns false unless status is `pending`; cap at ~40 attempts (~2 min), then a "taking longer — check History later" message.
   - Render `isError` and failed/unavailable states.
   - SessionSummary gets polling too. Fix its nonexistent `pulse` keyframe usage (use GSAP or static).
4. **H7 grammar double-submit:** `submitting` state; disable all options while in flight; ignore clicks when submitting.
5. **Feature #5 — memories + word unlocks UI:** on ProfilePage, add "What your tutor remembers" (`getStudentMemories`) and "Words unlocked" (`getWordUnlocks`, reuse existing `WordUnlockBadge`). Query keys include student id. Add types only if missing. Fix ProfilePage invalidating the nonexistent `['profile']` key.
6. **Query-key bleed:** where you touch queries, include the student id in keys (e.g. `['modules', studentId]`) — only in files you own.

## Verify
`cd frontend && npx tsc --noEmit -p .` → 0 errors; `npx vite build --outDir /tmp/ea-build-check-04` succeeds.

## Don'ts
No new deps. Don't store tokens in localStorage/sessionStorage. GSAP only for animation. Append new api helpers in a labelled block at the END of api.ts (`// ── Auth session cookie (review fixes) ──`); editing the existing interceptor is allowed.
