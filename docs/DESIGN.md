# EnglishAI Design System — "Playful EdTech, Personal Learning Companion"

> Source of truth for visual design. Supersedes the dark navy/gold direction in `FRONTEND.md`
> (that file's architecture notes still apply). Implementation: `frontend/src/index.css` (tokens),
> `frontend/src/styles/design-system.css` (utility classes), `frontend/src/components/ui/` (primitives).

## Principles
Friendly · Approachable · Encouraging · Personalized · Playful but professional.
- The learning task is always the visual focus; stats support it.
- One soft surface level. No cards inside cards. Hairline lists for secondary data.
- Colour carries meaning (skill, state), never decoration. No glassmorphism, no glow, gradients only inside illustrations.
- The mascot is the coach. It appears where the coach speaks — never as filler.

## Theme strategy (hybrid)
| Surface | Theme |
|---|---|
| Dashboard, My Modules, Playground, Profile, Practice, Mock-test home/result, Admin, Login | **Light** (default, `:root`) |
| AI conversation: Playground session, Class speaking stage, Placement, Mock-test session | **Dark** (`data-theme="dark"` on the page root) |

Both themes define the **same token names**; components never branch on theme.

> Gotcha: a token that references another (`--x: var(--y)`) resolves where it is declared. Such tokens
> (legacy aliases, `--hairline`) are declared on `:root, [data-theme="dark"]` so they re-resolve in dark scope.

## Colour tokens
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg-base` | `#FFF8EF` cream | `#141A33` | page background |
| `--bg-surface` | `#FFFFFF` | `#1C2443` | cards, panels |
| `--bg-elevated` | `#F4EEFB` | `#26305A` | icon tiles, hover, insets |
| `--text-primary` | `#202B50` navy | `#F4F1FA` | headings, body |
| `--text-secondary` | `#4A5375` | `#B8BDD9` | supporting text |
| `--text-muted` | `#6F7694` (4.5:1 on cream) | `#8F95B8` | metadata |
| `--accent` | `#7650C9` purple | `#A68BEE` | primary action, active, progress |
| `--accent-hover` | `#6440B5` | `#B9A2F3` | |
| `--accent-soft` | `#EFE8FB` | `rgba(166,139,238,.16)` | selected bg, coach bubble |
| `--on-accent` | `#FFFFFF` | `#160F2E` | text on accent |
| `--yellow` | `#FFD45C` | same | XP, streak, celebration (navy text on it) |
| `--mint` `--pink` `--blue` `--orange` | `#8BD6AE` `#F5B9DB` `#69A9F5` `#F6A54A` | same | skills, topic illustrations |

Skill mapping: fluency/speaking = mint, grammar = blue, vocabulary = orange, pronunciation = pink, listening = purple.
Supporting colours are **fills only** (bars, tiles, illustration blobs). Text on them is navy.
Legacy names (`--accent-gold*`, `--border-gold`, `--accent`, `--fg`…) are aliases kept for untouched pages — do not use in new code.

## Typography
| Role | Font | Token / class |
|---|---|---|
| Editorial headings, learning content titles | **Fraunces** 600 | `--font-display`, `.display-lg/md/sm`, `.section-title` |
| UI, body, buttons, navigation | **Plus Jakarta Sans** 400–700 | `--font-body`, `.body`, `.meta`, `.eyebrow` |
| Numbers, XP, timers | **JetBrains Mono** 500 | `--font-mono`, `.num` |

Scale: 40 / 28 / 22 / 20 display · 17 lead · 15 body · 13 meta · 12 label.

## Shape, space, depth
Radius `8 / 14 / 20 / 28 / pill`. Spacing 4-pt scale (`--space-*`). One shadow: `--shadow-soft` on raised surfaces in light theme; dark theme uses borders only.

## Components (`frontend/src/components`)
| Component | Where | Notes |
|---|---|---|
| `AppShell`, `Sidebar`, `TopBar` (Header) | `layout/` | light shell; mobile tab bar < 768px |
| `Button`, `Card`, `Badge`, `Progress` | `ui/` | thin wrappers over `.btn/.card/.badge/.progress` |
| `Mascot` | `mascot/` | single SVG character, `expression` prop |
| `CoachMessage` | `mascot/` | mascot + speech bubble |
| `ContinueLearningHero` (LearningCard) | `dashboard/` | current module + next class |
| `ModuleProgress` | `modules/` | learning-path step: done / current / locked |
| `TopicCard`, `TopicIllustration` | `playground/` | illustration tile + level + duration |
| `Transcript`, `AudioControls`, `LiveFeedback` | `conversation/` | shared by Playground session + Class speaking stage |

## Mascot
Original fantasy creature: purple body (`#7650C9`), cream face mask, very large pointed ears with pink inner,
a signature curled purple tuft, navy eyes, small cream belly. Built once as SVG — **same geometry for every
expression**; only eyes, mouth, ear tilt and small props change.

| Expression | Eyes | Mouth / props | Used when |
|---|---|---|---|
| `happy` | open | smile | default greetings, empty states |
| `thinking` | glance up | small side mouth, thought dots | coach recommendations, loading |
| `listening` | open | closed smile, ear tilted, sound arcs | mic open, student speaking |
| `speaking` | open | open mouth (animated) | AI audio playing |
| `celebrating` | ^ ^ | big smile, yellow sparkles | goal met, summary, level up |
| `encouraging` | wink | smile, yellow star | streak at risk, next step |

Motion via GSAP only (`gsap.context` cleanup, honours `prefers-reduced-motion`).

## Accessibility
Text contrast ≥ 4.5:1 in both themes; focus ring `2px var(--accent)`; all interactive items are `<button>`/`<a>`;
mascot SVG is `aria-hidden` unless it conveys state (then `role="img"` + label); live transcript is `aria-live="polite"`.
