# Frontend Code Review — EnglishAI (React 18 + Vite + TS)

Scope: `frontend/src/**` (~10.1K LOC, 72 files), excluding the real-time audio path (`services/websocket.ts`, `useAudioCapture/Playback/WebSocket/Transcript`). Plus config and repo hygiene. Read-only.

Tooling: `npx tsc --noEmit -p .` → **exit 0, 0 errors** (`strict: true`, `noUnusedLocals` on). **No ESLint config** in `frontend/`, so lint could not run, and the `eslint-disable` comments in the code do nothing. No frontend test suite.

## Hypothesis verification

| # | Hypothesis | Verdict | Evidence |
|---|---|---|---|
| 1a | AccessToken in memory only | HANDLED | No `localStorage`/`sessionStorage`/`document.cookie` anywhere. Cognito SDK uses `MemoryStorage` (useAuth.ts:14-29) |
| 1b | RefreshToken in HttpOnly cookie | **NOT IMPLEMENTED** | No cookie and no refresh code. The refresh token sits in the JS-memory `MemoryStorage` and is never used |
| 1c | Refresh on 401 (loop/stampede) | **NOT IMPLEMENTED** | api.ts:22-32: any 401 calls `logout()` and then `window.location.href='/auth/login'`. No retry loop, but no refresh either |
| 1d | Logout clears RQ cache + Zustand | PARTIAL | Zustand is cleared (authStore.ts:35-37). The React Query cache is never cleared (no `queryClient.clear` anywhere) |
| 2 | Route guards client-only | OK | Backend enforces `require_admin` (admin.py:21) and `_assert_own` (grammar.py:17). Placement redirect: no loop, but stale flag (see M3) |
| 3 | api.ts the only REST caller | **VIOLATED** | No raw `fetch`, but 18 files call `api.get/post/...` directly (Dashboard, PlacementSession, SpeakingStage, Playground*, MockTestSession, admin/*, ProfilePage, AppShell, LoginPage...). Errors are handled differently in each place. Base URL comes from env, with a silent `localhost:8000` fallback (api.ts:5) |
| 4 | TS strict / any / ts-ignore | MOSTLY OK | No `@ts-ignore`. The only explicit `any` is in out-of-scope useAudioCapture. However, every Phase 2+ api.ts helper returns `Promise<any>` (`.then(r => r.data)` on untyped `api.get`), and callers cast with `as Promise<T>`, which checks nothing |
| 5 | GSAP + gsap.context | MOSTLY OK | All 23 GSAP files use `gsap.context`. Two contexts are never reverted (L3). **Rule violated:** index.css:165-300 has 12 CSS `@keyframes` (orb, shimmer, msg-in, ring-draw, page-enter…). No Framer Motion |
| 5b | RQ keys missing student id | **VIOLATED** | `['modules']` (5-min staleTime, per-student progress overlay), `['classes', id]`, `['class', id]`; see H5 |
| 6 | Grammar double-submit / answer key | Answer key HANDLED (schemas/grammar.py `GrammarExerciseOut` has no `answer`). Double-submit **UNHANDLED** (H2) |
| 7 | PrepTimer/CueCard timers | Timers cleaned up correctly (PrepTimer.tsx:17-32). **But the cue-card UI can never show** (H4). Part state is lost on refresh, but refresh logs the user out anyway (H1) |
| 8 | XSS | HANDLED | No `dangerouslySetInnerHTML`/`innerHTML`/dynamic `href`/`src`. AI text renders as React text nodes |
| 9 | Analysis pending polling | **UNBOUNDED / BROKEN** | See H3 |
| 10 | A11y | POOR | See H6 and M7 |
| 11 | >200 lines / dead code | See M8 and L1 |

---

## Critical

None verified. I found no token persistence, no XSS sink, and no client-only authz. Admin and ownership are enforced on the backend.

## High

**H1. No token refresh: every page reload or 1-hour token expiry logs the user out mid-lesson and orphans the session.**
- api.ts:26-28, authStore.ts:39-53 (`initialize` is a no-op: the token is always null on load), useAuth.ts:52-89 (refresh token is never used).
- Scenario: a Cognito AccessToken lasts 60 minutes by default. A student starts a lesson 55 minutes after login. Five minutes in, `PATCH /sessions/{id}/stage` or the end-of-session `PATCH` returns 401. The page hard-reloads to `/auth/login` and the session ends without a clean finish. A browser F5 gives the same result, and unmount cleanup never runs on reload, so `ended_at` is never PATCHed. The Celery pipeline never runs and analysis stays "pending" forever (feeds H3).
- Fix: on login, schedule `cognitoUser.refreshSession(refreshToken)` about 5 minutes before `exp`. Or add a single-flight 401 handler: share one refresh promise, retry the original request once, and hard-logout only if the refresh fails. Also add a `pagehide` handler that ends the session with `navigator.sendBeacon`. The CLAUDE.md "RefreshToken in HttpOnly cookie" claim needs either a backend `/auth/refresh` cookie endpoint or a correction to the docs.

**H2. Grammar answer: no in-flight lock, plus a backend check-then-write race, lets a student farm XP.**
- GrammarExerciseCard.tsx:31-48. `if (result) return` protects only after the response arrives, and buttons are `disabled={result !== null}`, so all 4 options stay clickable while the request is in flight.
- Backend grammar_service.py:48-72 reads `answered_correctly is None`, then writes, with no row lock or conditional UPDATE.
- Scenario: the student rapidly clicks A, B, C and D. Four concurrent POSTs all see NULL, one of them is correct, and +20 XP is awarded. Every exercise becomes guaranteed XP. `student.xp_total += …` can also lose updates. Generate is also unlimited (one Nova Lite call each), which adds cost.
- Fix (frontend): add a `submitting` state, return early if set, and disable buttons while `submitting || result`. Show an error on failure; today it only logs to the console and leaves a highlighted option with no feedback.
- Fix (backend, required): `UPDATE grammar_exercises SET answered_correctly=:c, answered_at=now() WHERE id=:id AND answered_correctly IS NULL RETURNING id`, and award XP only if a row is returned.

**H3. Analysis "pending" has no end state: polling runs forever, or there is no polling and the skeleton stays forever.**
- FeedbackStage.tsx:16-22 polls every 3 seconds with no limit. The backend returns `status:"pending"` whenever no row exists (feedback.py:75, mock_test_service.py:29) and has no `failed` state. If Celery step 2 fails, which the pipeline treats as non-fatal, the student sees "This takes about 30 seconds" forever and the tab polls every 3 seconds until closed. MockTestResult.tsx:44-50 has the same problem.
- SessionSummary.tsx:46-62 has **no refetchInterval** and a 30-second staleTime. On a student's first session, `profile.status === 'pending'` (feedback.py:44), so `isPending` stays true and the skeleton never resolves, even after analysis lands.
- Query errors: `isError` is never checked anywhere in pages or components. A 4xx/5xx leaves `!analysis` true, so the page shows an endless spinner or "Loading…" (MockTestResult.tsx:65) with no retry.
- Fix: in `refetchInterval`, stop after about 40 polls (`query.state.dataUpdateCount`), then show "Analysis is taking longer than usual — check back from History". Add the same interval to SessionSummary. Render `isError`. Backend: write a `status='failed'` marker when analysis fails.

**H4. The Mock Test Part 2 cue card and prep timer cannot appear.**
- MockTestSession.tsx:46-47. `setCueCard` is never called with a value. Nothing in `services/` or `ws/app` emits a cue-card event (the `CueCardEvent` type at types.ts:259 is unused). CueCard and PrepTimer (lines 160-185) are therefore unreachable: the 1-minute prep plus 2-minute talk flow promised for IELTS Part 2 never runs.
- Part detection is also fragile: `detectPart(text)` (lines 23-27) runs on each streamed text chunk, so a phrase split across chunks is missed. It can also step backwards (3→2) if the examiner repeats the phrase.
- Fix: emit a `cueCard {topic, bullets}` JSON event from the WS server when entering Part 2 (prompt_mock_test already has the script), and handle it in websocket.ts. Run `detectPart` on the accumulated message in `finalizeCurrentMessage`, and only ever move forward (`Math.max`).

**H5. Cross-user cache bleed after logout and re-login in the same tab.**
- TopBar.tsx:32-35 → useAuth.ts:91-100 → authStore.ts:35-37. Logout navigates without a reload and never clears the QueryClient.
- `['modules']` (AppShell.tsx:16, ModulesList.tsx:26, Dashboard.tsx:48) has a 5-minute staleTime and contains **per-student progress and locked/unlocked state**.
- Scenario: on a shared device, student A logs out and student B logs in within 5 minutes. B sees A's module progress and unlock state, served from cache with no refetch. `['classes', id]` and `['class', id]` (completion status) can also show A's data for a moment.
- Fix: one line, `queryClient.clear()` in logout. Export `queryClient` from a module, or call `useQueryClient().clear()` in `handleLogout` and in the 401 path (the 401 path already reloads, so it is fine). Optionally add `profile.id` to those keys.

**H6. Main navigation cards are mouse-only.**
- ModulesList.tsx:95-97 (module card) and PlaygroundHome.tsx:105-107 (topic card) are `<div onClick>` with no `role`, `tabIndex` or key handler. Keyboard and screen-reader users cannot open a module or start a playground topic, which are the core product flows. TopicSidebar (dead code) shows the right pattern.
- Fix: make them `<button>` elements (reset styles), or add `role="button" tabIndex={0} onKeyDown`. Locked modules should get `aria-disabled`.

**H7. Session pages: an unmount during session creation leaks a live WebSocket and Bedrock stream.**
- SpeakingStage.tsx:43-116, PlaygroundSession.tsx:57-120, MockTestSession.tsx:49-112, PlacementSession.tsx:69-138. `sessionId` and `wsRef` are assigned after `await api.post('/sessions')`, and there is no `cancelled` flag.
- Scenario: the user opens a class or mock test and presses Back before the POST resolves. Cleanup runs with `sessionId=null` and `wsRef.current=null`, so it closes nothing. `start()` then resumes and opens a WebSocket that nobody owns. NovaSonic streams until the server times out, which costs Bedrock money, and the session row is never ended.
- Fix: `let cancelled=false;` and in cleanup set `cancelled=true`. After the await: `if (cancelled) { void api.patch(.../ended_at); return; }`, before constructing the WebSocket. This overlaps the audio reviewer's area; the fix is lifecycle-only.

## Medium

**M1. ClassRoom: lessons with grammar_focus but no vocab show a blank page; failed stage loads also stay blank.**
- ClassRoom.tsx:18, 72-77. Initial `stage=1`. If `hasGrammar && !hasVocab`, then `hasStageContent` is true, so the effect never jumps to 3, and `stage===1 && hasVocab` renders nothing. There is no way forward.
- If `/classes/{id}/stages` errors, `stages` stays undefined and the page is blank forever.
- Fix: derive the initial stage as `hasVocab ? 1 : hasGrammar ? 2 : 3` once stages load, and fall back to 3 on `isError`.

**M2. GrammarFocusStage ignores the lesson's grammar focus.**
- GrammarFocusStage.tsx:17-23 calls `generateGrammarExercise(studentId)`, which uses the student's weakest category, while it shows the label "Category: {grammarCategory}" (line 74). The lesson's `grammar_focus.note` is never rendered.
- Every visit to stage 2 also triggers a fresh Nova Lite generation. "Skip" during loading still pays for it and leaves an exercise that is never answered.
- Fix: pass the category to the API (backend param) or relabel the stage, and render `note`.

**M3. Stale Zustand profile after placement, level-up and XP changes.**
- `setProfile` is only called in login and on a name edit. After `confirm-placement` (PlacementSession.tsx:174-190), `placement_required` stays true. Any route to `/` (the catch-all at App.tsx:96, or the AdminRoute redirect) then sends the user back to `/placement`, which creates a new placement session and WebSocket; confirming then returns 409.
- After a level-up (SpeakingStage.tsx:81), `profile.current_module_id` is stale, so Dashboard's "Continue" card (Dashboard.tsx:87, 190) and the AppShell module badge show the old module for the whole tab lifetime. A reload would fix it, but a reload logs the user out (H1).
- Fix: re-fetch `/auth/me` and call `setProfile` after confirm-placement, level-up and session end.

**M4. Placement result is chosen by the client (trust boundary).**
- PlacementSession.tsx:178-181 POSTs `{module_id, placement_band}` that come from client-side state. The backend (auth.py:113-131) checks only that the module exists, that 0 ≤ band ≤ 9, and that placement has not been done before.
- Scenario: a new user sends the request themselves with the top module's id and skips the curriculum. This happens once per account, so it is bounded, but the XP/level-up gating is bypassed.
- Fix (backend): derive the module from the placement session's server-recorded band (tool call or analysis), and ignore the client's value.

**M5. Typed API layer is a fiction.**
- api.ts:35-80 returns `Promise<any>`. Callers cast, e.g. GrammarPractice.tsx:22 and `.then((ex: GrammarExercise) =>` in GrammarFocusStage.tsx:20. A backend shape change compiles cleanly and fails at runtime. 18 files also bypass api.ts entirely (violates the CLAUDE.md rule).
- Fix: `api.get<T>(...).then(r => r.data)` with an explicit `T` in each helper, then move the direct calls into api.ts blocks gradually.

**M6. GSAP-only rule violated.** index.css:165-300 has 12 `@keyframes`, used by the orb, skeleton shimmer, message-in, score bars and the ring. SessionSummary.tsx:35 uses inline `animation: 'pulse …'`, but no `pulse` keyframe exists (Tailwind v4 emits it only when `animate-pulse` is used), so that skeleton does not animate. AnimatedCount (SessionSummary.tsx:108-123) uses a manual rAF that is never cancelled on unmount.

**M7. Overlays have no dialog semantics.**
- LevelUpOverlay.tsx and SessionSummary.tsx have zero `role` or `aria-*` attributes, no focus move or trap, and no Escape handling (no `Escape` handler exists in the codebase). The TopBar menu has no `aria-expanded`.
- LevelUpOverlay auto-dismisses after 8 seconds (lines 116-121) and calls `onDismiss()` inside a `setState` updater. That is a side effect in an updater, which updates the parent during render and triggers a React warning.
- Fix: `role="dialog" aria-modal aria-labelledby`, focus the primary CTA on mount, close on Escape, and call `onDismiss` from an effect when `countdown===0`.

**M8. Dead code (~1.1K LOC).** Unimported: `components/TranscriptPanel.tsx` (189), `MessageBubble.tsx` (91, only used by TranscriptPanel), `PronunciationPanel.tsx` (268), `AIOrb.tsx` (130), `WaveformVisualizer.tsx` (95), `TopicSidebar.tsx` (146), `vocab/WordUnlockBadge.tsx` (36), `hooks/useWebSocket.ts` (81, out of scope but dead). Unused api helpers: `getStudentMemories`, `getWordUnlocks`, `createMockTestSession`. Consequence: the **word-unlock and AI-memory features have no UI at all**, even though CLAUDE.md lists them. ProfilePage.tsx:108 invalidates `['profile']`, a key no query uses, so it does nothing.

**M9. Repo and build hygiene.**
- `frontend/dist/**` is **tracked** (index.html, js, the `.js.map`, css, worklet) even though `.gitignore:20` lists `frontend/dist/`. Every build shows up as deletions and modifications (visible in git status now). Fix: `git rm -r --cached frontend/dist`.
- `vite.config.ts:25` has `sourcemap: true`. If `dist` is deployed, the full source is public. Use `'hidden'` or drop it for prod.
- `frontend/client.html` (tracked) and `english-ai-app.html` / `english-ai-app-2.html` (untracked, 52-60 KB design dumps): delete them or move them to `docs/`. No secrets found in them.
- Frontend Dockerfile: there is no `.dockerignore`, so `COPY . .` copies host `node_modules` over the `npm ci` result, plus `dist` and `.env`. It also runs the Vite dev server (no prod build or static serve).
- `vite.config.ts:13-18`: the `/ws` proxy targets `ws://localhost:80`, but the WS server runs on 8080 and websocket.ts uses `VITE_WS_URL` directly. The proxy is dead or wrong.

## Low

- **L1. Files over 200 lines (19):** Dashboard 426, LoginPage 391, ProfilePage 378, PlacementSession 373, StudentSessions 337, index.css 316, SpeakingStage 287, MockTestSession 284, LevelUpOverlay 280, types.ts 278, SessionSummary 278, PlaygroundSession 278, PronunciationPanel 268 (dead), ModulePage 224, StudentDetail 222, StudentAuditLog 218, MockTestResult 205, StatusIndicator 201 (plus websocket.ts 221, out of scope). The four session pages duplicate the same create-session → WS → cleanup effect: extract a `useLessonSession(type, refId)` hook, which also fixes H7 once.
- **L2. `signOut` never revokes tokens.** useAuth.ts:92-99: `userPool.getCurrentUser()` returns a user with no `signInUserSession`, so `globalSignOut` always fails with "User is not authenticated", and that failure is swallowed. `memoryStorage` (which holds the refresh token) is not cleared either. Fix: keep the `CognitoUser` from `signIn` and call `signOut()`/`globalSignOut` on it, then `memoryStorage.clear()`.
- **L3. Two GSAP contexts are never reverted.** ClassRoom.tsx:48 (`advanceStage` returns ctx and nobody reverts it), and GrammarExerciseCard.tsx:45-52 (`return () => ctx.revert()` inside an async click handler does nothing).
- **L4. `signIn` can leave a half-logged-in state.** useAuth.ts:74-86 sets the token before `/auth/register` and `/auth/me`. If those fail with a non-401 error, the store has `accessToken` set but `profile=null`. Protected pages then render `null`, because many of them `return null` when the profile is missing.
- **L5. Latent import-time crash.** useAuth.ts:24-28: `new CognitoUserPool({UserPoolId: ''})` throws at import when `VITE_COGNITO_USER_POOL_ID` is unset, yet that same state is what `IS_DEV_MODE` (LoginPage.tsx:16-18) is designed for. The current `.env` has a placeholder that passes the regex, so it works today by luck.
- **L6. No route-level code splitting.** All pages, including the admin tables, load eagerly for every student. Use `React.lazy` for `/admin/*` and the mock-test pages.
- **L7. Accidental dismissal.** SessionSummary closes on a backdrop click (lines 138-140). In MockTestSession that navigates straight to the result page, so one stray click dismisses the summary.

## Feature/UX improvements (top 5)

1. **Silent token refresh plus "resume session" after reload** (fixes H1). This is the biggest real-world reliability gain for lessons longer than about 30 minutes.
2. **An analysis status state machine** (`pending → ready | failed`) with a bounded poll and a "we'll notify you" fallback linking to History (fixes H3).
3. **A word-unlock and AI-memory surface.** `WordUnlockBadge` and `getWordUnlocks`/`getStudentMemories` already exist; mount them on Dashboard and Profile ("words you unlocked this week", "what your tutor remembers"). The backend features are done and invisible.
4. **A real IELTS Part 2 flow:** a WS `cueCard` event drives CueCard and PrepTimer, with the mic auto-muted during prep (fixes H4).
5. **Lesson-focused grammar warm-up:** a stage 2 exercise in the class's `grammar_focus.category`, showing `note` as a mini-lesson (fixes M2).

## Unresolved questions

1. Is the HttpOnly refresh-cookie design still intended, or should CLAUDE.md be updated to "refresh token in memory, re-login on reload"?
2. Is `RECOMMENDED_XP_MULTIPLIER` (2.0×) supposed to apply to every correct grammar answer? grammar_service.py:66-69 always applies it.
3. Does the seed data include any class with `grammar_focus` but an empty `vocab`? If so, M1 is live today.
4. Is the WS server supposed to emit a cue-card event (missing in ws/), or should the frontend parse it from transcript text?
5. Is `frontend/dist` deployed directly from git? That decides how urgent the sourcemap issue is.

**Status:** DONE_WITH_CONCERNS
**Summary:** tsc is clean. I verified no token persistence, no XSS sink, and backend authz. Seven High issues: no token refresh (reload or expiry kills sessions), grammar double-submit with a backend race allowing XP farming, unbounded or stuck analysis polling, unreachable IELTS cue card, cross-user React Query bleed, keyboard-inaccessible nav cards, and leaked WebSockets on fast unmount.
**Concerns/Blockers:** No ESLint config, so lint was not run. No frontend tests. H2 and M4 also need backend fixes.
