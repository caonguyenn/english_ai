# Plan — Playful EdTech design system (hybrid light/dark) + mascot

Spec: `docs/DESIGN.md`. Constraint: frontend only; no API/schema changes; Nova Sonic streaming untouched.

## Audit (2026-12-11)
- Styling is inline-style + CSS vars; ~30 files with hardcoded colours, rest token-based → retheme at token level, alias legacy names.
- Reusable today: AppShell/Sidebar/TopBar, `design-system.css` classes (.btn/.panel/.progress/.row-list/.tile), dashboard components, SessionBar, MicButton, StatusIndicator, SessionSummary (+ feedback panels), StreakFlame, AchievementsGrid, VocabularyGrowthWidget.
- Dead (no importers): PronunciationPanel, TranscriptPanel, MessageBubble, AIOrb, WaveformVisualizer, TopicSidebar — left untouched.
- Duplication: PlaygroundSession and SpeakingStage repeat transcript + mic layout → shared `conversation/` components.
- Bugs: PlaygroundSession summary gets `durationSeconds={0}` and no `sessionId/studentId` (analysis never shown).
- Data limits: no live pronunciation/feedback stream → live feedback = transcript stats + target words (`/word-unlocks`); pronunciation stays "coming soon".

## Phases (one commit each)
| # | Phase | Status |
|---|---|---|
| 1 | Audit + DESIGN.md + plan | done |
| 2 | Tokens (light root + dark scope), fonts, ui primitives, Mascot, CoachMessage | done |
| 3 | Dashboard | done |
| 4 | My Modules (ModuleProgress, lesson progress, objectives) | done |
| 5 | Speaking Playground (TopicCard + illustrations, recommended, categories) | done |
| 6 | AI Conversation (dark; Transcript, AudioControls w/ mute, LiveFeedback, summary fix) | done |
| 7 | Responsive QA across pages, hardcoded-colour fixes, screenshots, changelog | done |

## Risks
- Light flip exposes hardcoded dark colours on untouched pages → phase 7 screenshot sweep.
- Mute = GainNode in AudioPlaybackManager; must not change scheduling (transcript sync depends on it) → unit test.
