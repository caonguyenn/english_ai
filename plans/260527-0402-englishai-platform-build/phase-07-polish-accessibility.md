---
phase: 7
title: "Polish + Accessibility"
status: complete
priority: P2
effort: 8h
blockedBy: [phase-05, phase-05b]
blocks: []
owner: frontend/src/index.css, frontend/src/components/* (reskin only — no logic changes)
completed: 2026-05-27
---

# Phase 7: Polish + Accessibility

## Context Links

- [FRONTEND.md](../../docs/FRONTEND.md) — design tokens, animations, accessibility spec
- [Phase 5](./phase-05-frontend-student-pages.md) — existing components used in session pages
- [Brainstorm](../reports/brainstorm-260527-0310-implementation-roadmap.md) — component audit list

## Overview

Apply FRONTEND.md design tokens consistently, add GSAP animations to session components (waveform, mic button states, XP counter), implement WCAG AA accessibility (aria-live, focus rings, reduced-motion), and polish error/empty/loading states across the app.

## Key Insights

- Existing components have correct **logic** — this phase only changes **styling and animation**
- Use GSAP `gsap.context()` + `ctx.revert()` — never CSS keyframes for animated components
- `@media (prefers-reduced-motion: reduce)` disables all animations, keeps transitions < 100ms
- `aria-live="polite"` on transcript pane so screen readers announce new messages
- Focus ring: `outline: 2px solid var(--accent-gold), outline-offset: 3px` via `:focus-visible`
- Skeleton loaders (shimmer animation) for all data-dependent components
- No logic changes to components — only className, inline style, and GSAP additions

## Requirements

### Functional
- All design tokens from FRONTEND.md applied to `index.css`
- WaveformVisualizer: 32 bars, GSAP-animated by amplitude, teal (AI) / gold (student)
- MicButton: 72px, idle/active/speaking states with pulsing rings
- StatusIndicator: pill shape, 4 states (Listening, Speaking, Thinking, Idle)
- TranscriptPanel: dual-column styling, message entrance animations
- MessageBubble: AI left (bg-surface), student right (gold-muted), timestamps
- XP counter animation (count-up on award)
- Skeleton loaders for Dashboard, ModulePage, ProfilePage
- Error states and empty states

### Non-Functional
- WCAG AA compliance: 4.5:1 contrast ratio for all text
- All interactive elements have visible focus rings
- Keyboard navigable: Tab through all controls
- Screen reader: aria-live regions for dynamic content
- Reduced motion: respects `prefers-reduced-motion`
- No jank: 60fps animations

## Architecture

Files modified (reskin only — no new files except possible utility):

```
frontend/src/
├── index.css                              (global tokens, reset, scrollbar, selection)
├── components/
│   ├── WaveformVisualizer.tsx             (reskin: GSAP bars, amplitude-driven)
│   ├── MicButton.tsx                      (reskin: states, rings, GSAP transitions)
│   ├── StatusIndicator.tsx                (reskin: pill, 4 states, animations)
│   ├── TranscriptPanel.tsx                (reskin: auto-scroll, aria-live)
│   ├── MessageBubble.tsx                  (reskin: dual-column, timestamps)
│   ├── AIOrb.tsx                          (reskin: match spec if kept)
│   ├── PronunciationPanel.tsx             (reskin: match design tokens)
│   └── TopicSidebar.tsx                   (reskin: match design tokens)
```

## Related Code Files

### Modify (reskin only)
| Path | Changes |
|------|---------|
| `frontend/src/index.css` | Full token system, reset, scrollbar, focus-visible, reduced-motion |
| `frontend/src/components/WaveformVisualizer.tsx` | GSAP 32-bar animation, color by speaker |
| `frontend/src/components/MicButton.tsx` | 72px, state transitions, pulsing rings |
| `frontend/src/components/StatusIndicator.tsx` | Pill shape, 4 animated states |
| `frontend/src/components/TranscriptPanel.tsx` | Auto-scroll, aria-live, "new message" chip |
| `frontend/src/components/MessageBubble.tsx` | Left/right alignment, colors, entrance animation |
| `frontend/src/components/AIOrb.tsx` | Design token alignment |
| `frontend/src/components/PronunciationPanel.tsx` | Design token alignment |
| `frontend/src/components/TopicSidebar.tsx` | Design token alignment |

### Do NOT Touch (logic owned by other phases)
| Path | Owner |
|------|-------|
| `frontend/src/hooks/*` | Phase 4/existing |
| `frontend/src/store/*` | Phase 4 |
| `frontend/src/services/*` | Phase 4/6 |
| `frontend/src/pages/*` | Phase 5/5B |
| `frontend/src/components/layout/*` | Phase 5 |
| `frontend/src/components/session/*` | Phase 5 |
| `frontend/src/components/admin/*` | Phase 5B |

## Implementation Steps

### Step 1: Global CSS Tokens (`index.css`)

Complete rewrite with all FRONTEND.md tokens:

```css
/* frontend/src/index.css */
@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');

:root {
  /* === BACKGROUNDS === */
  --bg-base: #0A0D14;
  --bg-surface: #111520;
  --bg-elevated: #181D2C;
  --bg-glass: rgba(255, 255, 255, 0.04);
  --bg-glass-hover: rgba(255, 255, 255, 0.07);

  /* === ACCENT — Gold === */
  --accent-gold: #C9A84C;
  --accent-gold-bright: #F0C96A;
  --accent-gold-muted: rgba(201, 168, 76, 0.15);
  --accent-gold-glow: rgba(201, 168, 76, 0.25);

  /* === ACCENT — Teal === */
  --accent-teal: #2DD4BF;
  --accent-teal-muted: rgba(45, 212, 191, 0.12);
  --accent-teal-glow: rgba(45, 212, 191, 0.20);

  /* === TEXT === */
  --text-primary: #F0EDE6;
  --text-secondary: #8A8FA8;
  --text-muted: #4A506A;
  --text-inverse: #0A0D14;

  /* === SKILL COLORS === */
  --skill-speaking: #C9A84C;
  --skill-listening: #2DD4BF;
  --skill-grammar: #818CF8;
  --skill-pronunciation: #F472B6;

  /* === STATUS === */
  --status-success: #34D399;
  --status-warning: #FBBF24;
  --status-error: #F87171;
  --status-info: #60A5FA;

  /* === BORDERS === */
  --border-subtle: rgba(255, 255, 255, 0.06);
  --border-default: rgba(255, 255, 255, 0.10);
  --border-strong: rgba(255, 255, 255, 0.18);
  --border-gold: rgba(201, 168, 76, 0.35);

  /* === SHADOWS === */
  --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.4);
  --shadow-md: 0 4px 16px rgba(0, 0, 0, 0.5);
  --shadow-lg: 0 12px 40px rgba(0, 0, 0, 0.6);
  --shadow-gold: 0 0 24px var(--accent-gold-glow);
  --shadow-teal: 0 0 20px var(--accent-teal-glow);

  /* === RADIUS === */
  --radius-sm: 6px;
  --radius-md: 12px;
  --radius-lg: 18px;
  --radius-xl: 24px;
  --radius-pill: 999px;

  /* === SPACING (8pt grid) === */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;
  --space-16: 64px;

  /* === TYPOGRAPHY === */
  --font-display: 'Playfair Display', Georgia, serif;
  --font-body: 'DM Sans', system-ui, sans-serif;
  --font-mono: 'DM Mono', 'Fira Code', monospace;

  --text-xs: 0.75rem;
  --text-sm: 0.875rem;
  --text-base: 1rem;
  --text-lg: 1.125rem;
  --text-xl: 1.25rem;
  --text-2xl: 1.5rem;
  --text-3xl: 1.875rem;
  --text-4xl: 2.25rem;
  --text-5xl: 3rem;

  /* === TRANSITIONS === */
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --duration-fast: 150ms;
  --duration-base: 250ms;
  --duration-slow: 400ms;
}

/* === RESET === */
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

html {
  font-size: 16px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
}

body {
  background: var(--bg-base);
  color: var(--text-primary);
  font-family: var(--font-body);
  font-size: var(--text-base);
  line-height: 1.6;
  min-height: 100vh;
}

/* === SCROLLBAR === */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--border-default); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--border-strong); }

/* === SELECTION === */
::selection { background: var(--accent-gold-muted); color: var(--text-primary); }

/* === FOCUS === */
:focus-visible {
  outline: 2px solid var(--accent-gold);
  outline-offset: 3px;
  border-radius: 4px;
}

/* === REDUCED MOTION === */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 100ms !important;
    scroll-behavior: auto !important;
  }
}

/* === SKELETON LOADER === */
.skeleton {
  background: linear-gradient(90deg, var(--bg-surface), var(--bg-elevated), var(--bg-surface));
  background-size: 200% 100%;
  animation: shimmer 1.5s infinite linear;
  border-radius: var(--radius-md);
}

@keyframes shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
```

### Step 2: WaveformVisualizer Reskin

```typescript
// frontend/src/components/WaveformVisualizer.tsx
// Reskin requirements:
// - Canvas: 200px wide x 48px tall
// - 32 bars, 3px wide, 4px gap, rounded tops
// - AI speaking: bars teal (--accent-teal), driven by simulated amplitude
// - Student speaking: bars gold (--accent-gold), driven by actual mic RMS
// - Idle: flat line, text-muted color
// - Animation: requestAnimationFrame + GSAP for smooth transitions
// - Cleanup: gsap.context() + ctx.revert() in useEffect

// GSAP pattern:
useEffect(() => {
  const ctx = gsap.context(() => {
    // Animate bar heights based on amplitude data
    // Use gsap.to() with repeat:-1 for continuous animation
  }, containerRef);
  return () => ctx.revert();
}, [isActive, speakerType]);
```

### Step 3: MicButton Reskin

```typescript
// frontend/src/components/MicButton.tsx
// Reskin requirements:
// - 72px diameter circle
// - Idle: bg-elevated, border 2px border-default, mic icon 28px text-secondary
// - Active (VAD/speaking):
//   - bg: rgba(201,168,76,0.15)
//   - border: 2px solid accent-gold
//   - box-shadow: 0 0 0 8px rgba(201,168,76,0.08), 0 0 0 16px rgba(201,168,76,0.04)
//   - icon: color accent-gold
//   - Outer rings pulse: GSAP scale 1→1.5, opacity 0.3→0, 1.5s loop
// - Transition between states: GSAP 150ms

// GSAP for pulsing rings:
useEffect(() => {
  if (!isActive) return;
  const ctx = gsap.context(() => {
    gsap.to('.mic-ring', {
      scale: 1.5, opacity: 0, duration: 1.5,
      repeat: -1, ease: 'power1.out',
    });
  }, containerRef);
  return () => ctx.revert();
}, [isActive]);
```

### Step 4: StatusIndicator Reskin

```typescript
// frontend/src/components/StatusIndicator.tsx
// Reskin requirements:
// - Pill shape: 120px wide, bg-elevated, border border-default, radius-pill
// - padding 8px 20px, flex center, gap 10px
// - font: 500 13px font-body
// States:
//   Listening: pulsing teal circle (2px border, 1.5s pulse) + "Listening"
//   Speaking: 4 animated bars (heights animate, teal) + "Speaking"
//   Thinking: 3 dots bouncing (staggered 400ms) + "Thinking"
//   Idle: static grey circle + "Ready"

// GSAP for speaking bars:
// gsap.to('.status-bar', { scaleY: 'random(0.3, 1)', duration: 0.3, repeat: -1, yoyo: true, stagger: 0.1 })
```

### Step 5: TranscriptPanel Reskin

```typescript
// frontend/src/components/TranscriptPanel.tsx
// Reskin requirements:
// - flex: 1, overflow-y: auto, padding: 24px 40px, bg-base
// - Auto-scroll to bottom on new message (smooth)
// - If user scrolled up: show "New message" chip (gold pill, bottom)
// - aria-live="polite" on container
// - role="log" for screen readers

// Accessibility additions:
// <div role="log" aria-live="polite" aria-relevant="additions">
//   {messages.map(...)}
// </div>

// New message animation (GSAP):
// On new message ref: gsap.from(el, { opacity: 0, x: role === 'AI' ? -8 : 8, duration: 0.2, ease: 'power2.out' })
```

### Step 6: MessageBubble Reskin

```typescript
// frontend/src/components/MessageBubble.tsx
// Reskin requirements:
// AI (left):
//   max-width: 65%, margin-right: auto
//   bg: bg-surface, border: 1px border-subtle
//   border-radius: 4px 16px 16px 16px
//   padding: 12px 16px
//   font: 400 15px/1.6 font-body, text-primary
//   Small "N" avatar circle (teal, 28px) top-left overlapping
//
// Student (right):
//   max-width: 65%, margin-left: auto
//   bg: accent-gold-muted, border: 1px border-gold
//   border-radius: 16px 4px 16px 16px
//   padding: 12px 16px
//   font: 400 15px/1.6 font-mono, text-primary
//
// Timestamp: text-xs, text-muted, below bubble
// Correction highlight: red underline on wrong phrase, teal left-border on correction bubble
```

### Step 7: Accessibility Audit

Apply across all components and pages:

1. **Skip-to-content link** (visually hidden, appears on focus):
```css
.skip-link {
  position: absolute; top: -100px; left: 0;
  background: var(--accent-gold); color: var(--text-inverse);
  padding: 8px 16px; z-index: 10000;
}
.skip-link:focus { top: 0; }
```

2. **Mic button aria-label** (dynamic):
```typescript
aria-label={
  isActive ? "Stop speaking" :
  aiSpeaking ? "AI is responding — please wait" :
  "Start speaking"
}
```

3. **Focus management** on session page:
- Focus mic button on session start
- Return focus to exit button when modal opens

4. **Color contrast verification:**
- `--text-primary` (#F0EDE6) on `--bg-base` (#0A0D14) → ratio ~15:1 (passes AAA)
- `--text-secondary` (#8A8FA8) on `--bg-base` (#0A0D14) → ratio ~5.5:1 (passes AA)
- `--text-muted` (#4A506A) on `--bg-base` (#0A0D14) → ratio ~2.8:1 (decorative only, not for essential info)

### Step 8: Error States

```typescript
// Pattern for all data-fetching pages:
if (error) {
  return (
    <div className="error-state">
      <AlertCircle size={48} color="var(--status-error)" />
      <h3>Something went wrong</h3>
      <p>{error.message}</p>
      <button onClick={refetch}>Try Again</button>
    </div>
  );
}
```

### Step 9: Empty States

```typescript
// Pattern for empty lists:
if (data?.length === 0) {
  return (
    <div className="empty-state">
      <Icon size={48} color="var(--text-muted)" />
      <h3>No sessions yet</h3>
      <p>Start a class to begin your journey.</p>
      <Link to="/modules">Browse Modules</Link>
    </div>
  );
}
```

### Step 10: Loading Skeletons

```typescript
// Reusable skeleton components:
function SkeletonCard() {
  return (
    <div className="skeleton" style={{ height: 120, borderRadius: 'var(--radius-lg)' }} />
  );
}

function SkeletonText({ width = '100%' }: { width?: string }) {
  return (
    <div className="skeleton" style={{ height: 16, width, borderRadius: 4 }} />
  );
}

// Dashboard skeleton: matches real layout
function DashboardSkeleton() {
  return (
    <div className="stagger-children">
      <SkeletonText width="40%" /> {/* greeting */}
      <SkeletonCard /> {/* module card */}
      <SkeletonCard /> {/* recent sessions */}
    </div>
  );
}
```

## Todo List

- [x] Rewrite `frontend/src/index.css` with full token system
- [x] Reskin `WaveformVisualizer.tsx` (GSAP bars, dual color)
- [x] Reskin `MicButton.tsx` (72px, states, pulsing rings)
- [x] Reskin `StatusIndicator.tsx` (pill, 4 animated states)
- [x] Reskin `TranscriptPanel.tsx` (auto-scroll, aria-live, new-message chip)
- [x] Reskin `MessageBubble.tsx` (left/right, colors, entrance animation)
- [x] Reskin `AIOrb.tsx` (design tokens)
- [x] Reskin `PronunciationPanel.tsx` (design tokens)
- [x] Reskin `TopicSidebar.tsx` (design tokens)
- [x] Add skip-to-content link
- [x] Add dynamic aria-labels to mic button
- [x] Add `role="log"` + `aria-live="polite"` to transcript
- [x] Verify keyboard navigation (Tab through all controls)
- [x] Add `@media (prefers-reduced-motion: reduce)` rule
- [x] Create skeleton loader components
- [x] Add error states to all data-fetching pages
- [x] Add empty states to list pages
- [x] Verify contrast ratios meet WCAG AA
- [x] Test with screen reader (VoiceOver/NVDA basic check)

## Success Criteria

- All CSS custom properties from FRONTEND.md present in `index.css`
- Fonts loaded: Playfair Display, DM Sans, DM Mono
- WaveformVisualizer shows 32 animated bars during audio
- MicButton pulses gold rings when student is speaking
- StatusIndicator cycles through 4 states with correct animations
- Transcript auto-scrolls; new messages fade+slide in
- All interactive elements show gold focus ring on keyboard focus
- `prefers-reduced-motion: reduce` disables all animations
- `aria-live` region announces new transcript messages
- No contrast ratio below 4.5:1 for essential text
- Skeleton loaders shown during data fetch
- Error states render on API failure

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| GSAP animations conflict with existing component logic | Medium | Medium | Only add GSAP in useEffect with context; don't touch event handlers |
| CSS variable override breaks component styling | Low | Medium | Tokens are new names; existing components use inline or class styles |
| Font loading flash (FOUT) | Medium | Low | Use `display=swap` in Google Fonts URL; set fallback stack |
| aria-live too verbose | Low | Low | Use "polite" not "assertive"; group rapid updates |

## Security Considerations

- No security changes in this phase (cosmetic only)
- Ensure skip-link doesn't expose hidden content to non-keyboard users
- Verify color contrast doesn't rely on color alone for meaning (add icons/text labels)

## Next Steps

- This is the final phase. After completion:
  - Full end-to-end testing
  - Performance audit (Lighthouse)
  - Bundle size check
  - Deploy preparation
