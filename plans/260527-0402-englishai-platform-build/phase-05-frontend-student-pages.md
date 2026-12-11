---
phase: 5
title: "Frontend Student Pages"
status: complete
priority: P1
effort: 12h
blockedBy: [phase-04]
blocks: [phase-06, phase-07]
owner: frontend/src/pages/* (non-admin), frontend/src/components/layout/*
completed: 2026-05-27
---

# Phase 5: Frontend Student Pages

## Context Links

- [FRONTEND.md](../../docs/FRONTEND.md) — full page designs, layout specs, component library
- [CLAUDE.md](../../CLAUDE.md) — frontend directory structure, API routes
- [Phase 4](./phase-04-frontend-auth-store.md) — auth store, api service, router

## Overview

Build all student-facing pages and layout components. Each page uses the `api` service from Phase 4, renders with FRONTEND.md design tokens, and follows the app shell layout. Session pages (ClassRoom, Playground, Placement) use the existing audio hooks but defer WebSocket wiring to Phase 6.

## Key Insights

- App shell: fixed sidebar (240px) + top bar (64px) + main content
- Session pages are **full-screen immersive** — no sidebar
- Use GSAP `gsap.context()` + `ctx.revert()` in useEffect for all animations
- React Query for server state; Zustand only for auth/session
- Skeleton loaders (NOT spinners) for page loads
- Existing audio hooks (`useAudioCapture`, `useAudioPlayback`, `useWebSocket`, `useTranscript`) stay as-is

## Requirements

### Functional
- AppShell layout (sidebar, topbar, content area)
- LoginPage (split-screen, sign in/up toggle, confirm code)
- Dashboard (greeting, current module card, recent sessions, skill bars, quick actions)
- ModulePage (class cards grid, progress bar, weak areas callout)
- ClassRoom (full-screen session UI: session bar, transcript, controls)
- PlaygroundHome (topic card grid, XP cap indicator)
- PlaygroundSession (same session UI as ClassRoom)
- PlacementSession (session UI with progress stepper, end screen with band result)
- ProfilePage (stats, level journey timeline, skill performance)
- SessionSummary modal (post-session stats)
- LevelUp celebration overlay

### Non-Functional
- Desktop-first; responsive at 768px breakpoint
- Page transitions: fade in + translateY(12px), 300ms ease-out
- Stagger children on dashboard
- All interactive elements: visible focus ring

## Architecture

```
frontend/src/
├── components/
│   └── layout/
│       ├── AppShell.tsx        (sidebar + topbar wrapper)
│       ├── Sidebar.tsx         (nav items, user section, XP bar)
│       └── TopBar.tsx          (page title, avatar menu)
├── pages/
│   ├── auth/
│   │   └── LoginPage.tsx       (full design from FRONTEND.md)
│   ├── Dashboard.tsx
│   ├── PlacementSession.tsx
│   ├── modules/
│   │   ├── ModulePage.tsx
│   │   └── ClassRoom.tsx
│   ├── playground/
│   │   ├── PlaygroundHome.tsx
│   │   └── PlaygroundSession.tsx
│   └── profile/
│       └── ProfilePage.tsx
└── components/
    └── session/
        ├── SessionBar.tsx      (exit, title, timer, XP)
        ├── SessionSummary.tsx  (post-session modal)
        └── LevelUpOverlay.tsx  (celebration screen)
```

### Data Flow

```
Dashboard:
  mount → useQuery('profile', /auth/me) → render greeting
  mount → useQuery('modules', /modules) → find current module → render module card
  mount → useQuery('history', /students/{id}/history) → render recent sessions
  mount → useQuery('progress', /students/{id}/progress) → render skill bars

ModulePage:
  params.id → useQuery('module', /modules/{id}) → render header
  params.id → useQuery('classes', /modules/{id}/classes) → render class cards

ClassRoom:
  params.id → useQuery('class', /classes/{id}) → set session context
  mount → POST /sessions (creates session record) → sessionStore.setSession()
  [Phase 6 wires WebSocket here]
  unmount / exit → PATCH /sessions/{id} → sessionStore.endSession()

PlaygroundHome:
  mount → useQuery('topics', /playground/topics) → render topic grid

ProfilePage:
  mount → useQuery('progress') + useQuery('audit-log') + useQuery('history')
```

## Related Code Files

### Create
| Path | Purpose |
|------|---------|
| `frontend/src/components/layout/AppShell.tsx` | Main layout wrapper |
| `frontend/src/components/layout/Sidebar.tsx` | Navigation sidebar |
| `frontend/src/components/layout/TopBar.tsx` | Page top bar |
| `frontend/src/components/session/SessionBar.tsx` | Session header bar |
| `frontend/src/components/session/SessionSummary.tsx` | Post-session modal |
| `frontend/src/components/session/LevelUpOverlay.tsx` | Level-up celebration |
| `frontend/src/pages/auth/LoginPage.tsx` | Full login/signup (replaces Phase 4 minimal) |
| `frontend/src/pages/Dashboard.tsx` | Main dashboard |
| `frontend/src/pages/PlacementSession.tsx` | Placement assessment |
| `frontend/src/pages/modules/ModulePage.tsx` | Module detail + classes |
| `frontend/src/pages/modules/ClassRoom.tsx` | Live session UI |
| `frontend/src/pages/playground/PlaygroundHome.tsx` | Topic selection |
| `frontend/src/pages/playground/PlaygroundSession.tsx` | Playground session UI |
| `frontend/src/pages/profile/ProfilePage.tsx` | User profile |

### Modify
| Path | Reason |
|------|--------|
| `frontend/src/App.tsx` | Replace placeholder routes with real page imports |

### Keep (no changes)
| Path | Reason |
|------|--------|
| `frontend/src/hooks/useAudioCapture.ts` | Production-quality, used in session pages |
| `frontend/src/hooks/useAudioPlayback.ts` | Production-quality, used in session pages |
| `frontend/src/hooks/useWebSocket.ts` | Phase 6 wires this |
| `frontend/src/hooks/useTranscript.ts` | Used in session pages |
| `frontend/src/components/WaveformVisualizer.tsx` | Phase 7 reskins |
| `frontend/src/components/MicButton.tsx` | Phase 7 reskins |
| `frontend/src/components/TranscriptPanel.tsx` | Phase 7 reskins |
| `frontend/src/components/StatusIndicator.tsx` | Phase 7 reskins |

## Implementation Steps

### Step 1: AppShell Layout

```typescript
// frontend/src/components/layout/AppShell.tsx
// Fixed sidebar (240px) + main content area
// Sidebar: logo, nav items, user section at bottom
// TopBar: page title + avatar menu
// Main: padding 32px, max-width 1200px centered
// Mobile (< 768px): sidebar → bottom tab bar

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
}
```

**Sidebar nav items:**
- Dashboard (icon: Target)
- My Modules (icon: BookOpen)
- Speaking Playground (icon: Gamepad2)
- Profile (icon: User)

**User section (bottom):**
- Avatar circle (initials, gold border)
- Name + IELTS band badge
- XP progress bar (compact, 4px)

### Step 2: LoginPage (Full Design)

Per FRONTEND.md 5.1:
- Split layout: left 50% (brand, tagline, features), right 50% (form card)
- Pill toggle: Sign In / Sign Up
- Form: email, password (+confirm for signup, +name for signup)
- Confirmation code step after signup
- GSAP: card fades in + slides up 16px on mount
- Error states below fields
- Loading state on submit button

### Step 3: Dashboard

Per FRONTEND.md 5.2:
- Greeting: "Good morning, {name}" + streak info
- 8+4 grid layout
- **Left (8 col):**
  - Current module card (gold border, XP bar, CTA)
  - Recent sessions list (last 5, with type badge + XP earned)
- **Right (4 col):**
  - Skill score bars (4 skills, avg from last 5 sessions)
  - Quick action cards (Playground, Today's Goal)

```typescript
// Key queries
const { data: profile } = useQuery({ queryKey: ['profile'], queryFn: () => api.get('/auth/me') });
const { data: modules } = useQuery({ queryKey: ['modules'], queryFn: () => api.get('/modules') });
const { data: history } = useQuery({
  queryKey: ['history', profile?.id],
  queryFn: () => api.get(`/students/${profile.id}/history`),
  enabled: !!profile,
});
const { data: progress } = useQuery({
  queryKey: ['progress', profile?.id],
  queryFn: () => api.get(`/students/${profile.id}/progress`),
  enabled: !!profile,
});
```

### Step 4: ModulePage

Per FRONTEND.md 5.3:
- Module title + band badge + description
- Progress bar + "X of 4 classes complete"
- 2-col class cards grid
  - Left border colored by skill type
  - Skill badge + XP pill + completion check
  - "Start Class" ghost button or "Completed" faded
- Weak areas callout box (amber, if data exists)

### Step 5: ClassRoom (Session UI)

Per FRONTEND.md 5.4 — **full-screen immersive, no sidebar:**
- SessionBar: exit button (shows confirm), title, timer (font-mono), XP badge
- Transcript pane: flex-1, auto-scroll, uses existing `TranscriptPanel` component
  - AI turns: left-aligned, bg-surface, teal avatar
  - Student turns: right-aligned, gold-muted bg, font-mono
- Control bar (bottom):
  - AI status indicator (uses existing `StatusIndicator`)
  - Mic button (uses existing `MicButton`)
  - Waveform (uses existing `WaveformVisualizer`)

```typescript
// Lifecycle
// On mount: POST /sessions to create session record → store session_id in sessionStore
// During: audio hooks handle capture/playback (Phase 6 wires WS)
// On exit: PATCH /sessions/{id} with ended_at
// After end: show SessionSummary modal

// WS not-ready UI (Validation Session 1): before Phase 6 wires WebSocket,
// MicButton renders DISABLED and StatusIndicator shows "Session starting..."
// Condition: sessionStore.wsConnected === false (Phase 6 sets this to true on WS open)
// Do NOT show error state — just disabled mic with status message.

// Red Team Fix #15: cleanup on unmount even without WS (prevents orphaned sessions in dev)
// useEffect cleanup:
// return () => {
//   if (sessionStore.sessionId && !sessionStore.ended) {
//     api.patch(`/sessions/${sessionStore.sessionId}`, { ended_at: new Date().toISOString() });
//     sessionStore.endSession();
//   }
// }
```

<!-- Updated: Validation Session 1 - WS not-ready UI: mic disabled + "Session starting..." when wsConnected=false -->

### Step 6: PlaygroundHome

Per FRONTEND.md 5.6:
- 3-col topic card grid
- Each card: emoji (from map), title, description, difficulty badge, arrow
- Hover: gold border glow, translateY(-2px)
- XP cap indicator top-right: "Playground XP today: X / Y"

Topic emoji map (hardcoded):
```typescript
const TOPIC_EMOJIS: Record<string, string> = {
  'nature-environment': '🌿',
  'family-relationships': '👨‍👩‍👧',
  'travel-places': '✈️',
  'technology-science': '🔬',
  'food-culture': '🍜',
  'current-events': '📰',
  'health-wellbeing': '💚',
  'sports-hobbies': '🏄',
  'work-career': '💼',
  'animals-wildlife': '🦋',
};
```

### Step 7: PlacementSession

Per FRONTEND.md 5.5:
- Same session UI as ClassRoom with modifications:
  - No exit button (only minimize)
  - Progress stepper replaces XP: "Question X of 8" + 8 dots
  - Initial placeholder text before conversation starts
  - End screen: full-page overlay with IELTS band (72px gold), module recommendation, CTA

```typescript
// On session end: show result screen
// CTA calls: POST /auth/confirm-placement { module_id, placement_band }
// Then redirect to /dashboard
```

### Step 8: ProfilePage

Per FRONTEND.md 5.7:
- 6+6 two-column layout
- **Left:**
  - Avatar (80px, initials, gold border)
  - Name, member since date, email
  - Stats grid 2x2: Total Sessions, Total XP, Current Streak, Avg Score
  - Edit profile (collapsible): name field + save
- **Right:**
  - Level Journey timeline (vertical, newest first, max 5)
  - Skill Performance (4 horizontal bars, percentage, trend arrow)

### Step 9: SessionSummary Modal

```typescript
// Shown after session ends (ClassRoom or Playground)
// Content:
//   Session duration
//   XP earned (animated counter)
//   Skill scores (if any recorded)
//   "Back to Module" or "Back to Playground" CTA
// Glass card styling, centered overlay
```

### Step 10: LevelUp Overlay

Per FRONTEND.md 5.8:
- Full-screen overlay (z-9999, blur backdrop)
- Confetti animation (canvas, 3 seconds)
- Trophy icon + "Level Up!" text (font-display, gold)
- New module card with glow
- Stats summary
- CTA buttons (delay 900ms): "Begin Module X" + "View my progress"
- Auto-dismiss 8 seconds

### Step 11: GSAP Animations

Apply to all pages:
```typescript
// Page mount animation (in each page component)
useEffect(() => {
  const ctx = gsap.context(() => {
    gsap.from('[data-animate]', {
      duration: 0.3,
      opacity: 0,
      y: 12,
      ease: 'expo.out',
      stagger: 0.06,
    });
  }, containerRef);
  return () => ctx.revert();
}, []);
```

### Step 12: Update App.tsx

Replace all placeholder `<div>` routes with real page component imports.

## Todo List

- [x] Create `components/layout/AppShell.tsx`
- [x] Create `components/layout/Sidebar.tsx`
- [x] Create `components/layout/TopBar.tsx`
- [x] Rewrite `pages/auth/LoginPage.tsx` (full FRONTEND.md design)
- [x] Create `pages/Dashboard.tsx`
- [x] Create `pages/modules/ModulePage.tsx`
- [x] Create `pages/modules/ClassRoom.tsx`
- [x] Create `pages/playground/PlaygroundHome.tsx`
- [x] Create `pages/playground/PlaygroundSession.tsx`
- [x] Create `pages/PlacementSession.tsx`
- [x] Create `pages/profile/ProfilePage.tsx`
- [x] Create `components/session/SessionBar.tsx`
- [x] Create `components/session/SessionSummary.tsx`
- [x] Create `components/session/LevelUpOverlay.tsx`
- [x] Update `App.tsx` with real page imports
- [x] Add GSAP page animations to all pages
- [x] Test: login → dashboard renders with API data
- [x] Test: navigate to module → class cards render
- [x] Test: session page enters immersive mode (no sidebar)

## Success Criteria

- All routes render correct pages with proper layout
- AppShell sidebar navigation works (active state highlights)
- Dashboard shows real data from API (modules, progress, history)
- Module page shows class cards with correct skill colors
- Session pages are full-screen immersive (no sidebar)
- Login page has working sign-in/sign-up toggle + confirmation flow
- Profile page shows level journey timeline
- LevelUp overlay renders with confetti animation
- Pages use skeleton loaders during data fetch
- GSAP animations fire on mount + clean up on unmount

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| GSAP import size bloats bundle | Low | Low | Tree-shake; only import gsap core (no plugins needed yet) |
| React Query cache stale after session | Medium | Medium | Invalidate relevant queries on session end |
| Layout shift from skeleton → content | Medium | Low | Match skeleton dimensions to real content |
| Session page audio not connected (Phase 6) | Expected | None | UI renders correctly; audio wiring deferred by design |

## Security Considerations

- All API calls use `api` service with Bearer interceptor (from Phase 4)
- No direct token handling in page components
- Session creation requires authenticated API call
- Student can only view own data (enforced by backend)

## Next Steps

- Phase 6 wires WebSocket to session pages (ClassRoom, Playground, Placement)
- Phase 7 reskins existing components (MicButton, WaveformVisualizer, etc.)
