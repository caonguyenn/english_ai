# EnglishAI v2 — Phases 2–7 Learning Intelligence Build Complete

**Date**: 2026-05-29 07:23
**Severity**: Medium
**Component**: Learning Intelligence (feedback, gamification, adaptive grammar/vocab, staged lessons, mock test)
**Status**: Complete — staging ready

---

## What Happened

Executed 6 consecutive phases of the EnglishAI v2 roadmap in a single session using **parallel agent execution** to compress wall-clock time. Phases 2 and 3 ran in parallel; Phases 4, 5, 7 ran in parallel; Phase 6 blocked on API completion. Result: ~10K insertions across 123 files, 8 migrations, 0 test failures.

| Phase | Features | Tables | Routes |
|-------|----------|--------|--------|
| **2** | Feedback UI + Memory | `student_memories` | 3 (profile, analysis, memories) |
| **3** | Gamification | `streaks`, `achievements`, `student_achievements` | 5 (list, check, claim, dashboard) |
| **4** | Adaptive Grammar | `student_grammar_weaknesses`, `grammar_exercises` | 3 (create, grade, recommend) |
| **5** | Adaptive Vocab | `student_vocabulary`, `word_unlocks` | 2 (growth, check-unlock) |
| **6** | 4-Stage Lessons | `classes.stage_content`, `sessions.current_stage` | 0 (new columns, ClassRoom refactor) |
| **7** | IELTS Mock Test | `mock_test_results`, `SessionType.mock_test` | 4 (home, start, next-part, result) |

---

## The Brutal Truth

We shipped a **massive feature expansion in one day** with zero regression. The cost was complexity debt we accepted intentionally:

- **Celery fold pattern**: All post-analysis aggregation (grammar, vocab, memory) runs **non-fatally** inside the same `summarize_session` task. If any fold fails, the analysis is already persisted and the session considered complete. Feels fragile, but it's the only way to avoid cascading blocking in the critical path. We documented the tradeoff explicitly.

- **Part-transition heuristic in mock test**: Using regex on examiner output to detect part transitions is acceptable-but-brittle. The examiner prompt **explicitly blocks tool use during exam**, so we're reading plain text. This won't work if the prompt changes. Added a TODO for Phase 9 to implement explicit frame boundaries.

- **Answer key hiding**: Grammar exercises hide the answer key on creation — only returned on grade. This required Pydantic model separation (`GrammarExerciseCreate` vs `GrammarExerciseRead`). Frontend has no way to cheat, but it also can't pre-validate form. We're okay with this for now; cheating is a P9 concern.

---

## Technical Details

### Phase 2 — Feedback UI + AI Memory
- `prompt_builder.py` refactored from inline prompt building to **section-builder pattern**: each phase registers a callable that returns a dict with `header`, `content`, `placeholder`. Prevents merge conflicts.
- Memory extractor runs Nova Lite (cheaper than Sonic) with an **allow-list** (`name`, `job`, `country`, etc.) and a `sensitive_data_filter` regex to catch emails/phone numbers in student responses. Stored in `student_memories(student_id, type, value, UNIQUE(student_id, type, value))`.
- Last 3 session summaries → **last 1 session summary** in prompt (too much context; summaries already aggregate).
- Frontend: GrammarMistakes, VocabPanel, BandCard, PronunciationComingSoon read from `/students/{id}/analysis` endpoint.

### Phase 3 — Gamification (parallel with Phase 2)
- **Streak logic**: same-day no-op, consecutive +1, gap (>24h) resets. `longest_len` always updated; this is the one immutable field.
- **Achievement checker**: data-driven `criteria_json` dispatch (e.g., `{"type": "xp_threshold", "value": 1000}`). Deferred achievements flagged but not awarded (we have 3 marked deferred for Phase 5/7).
- Hook at session end: `StreakService.touch(student_id)` + `AchievementChecker.evaluate(session_id)` after XP awarded. Both non-fatal.
- Frontend: GSAP pulse animation on StreakFlame, AchievementsGrid on Dashboard.

### Phase 4 — Adaptive Grammar (parallel with 5, 7)
- `grammar/` service package: aggregator rolls severity (0-100) + frequency over Phase 1 mistakes. Decision engine picks top category by `severity × frequency`, skips pending exercises.
- Exercise generator: Nova Lite MCQ (4 options, only 1 correct). Pydantic validates structure; per-category fallback if Nova fails.
- Grade endpoint: answer key **never** in create response; returns only on POST grade. XP multiplier: **2×** (150 XP for 100-point grammar).
- Celery task: `aggregate_grammar_weaknesses` called post-analysis, non-fatal.

### Phase 5 — Adaptive Vocab + Word Unlock
- `mastery.py` (pure deltas): new word = 20 pts, repeat = 5 pts, new context = 15 pts, unlock threshold = 80 pts.
- `target_words.py`: static band lists (1000 words per band, seeded).
- `word_unlock_service`: detects when a student uses an unlocked word in a session transcript. Awards +20 XP. **Idempotent** (only fires when `used_at IS NULL`).
- Prompt builder injects "unlocked words to use" section. Frontend: VocabularyGrowthWidget with GSAP count-up animation.

### Phase 6 — 4-Stage Lessons
- `classes.stage_content` (JSONB, nullable): vocab stage, grammar focus stage, mock-up stage, feedback stage.
- `sessions.current_stage` (SMALLINT, nullable): 0=vocab, 1=grammar, 2=lesson, 3=feedback.
- **WS session created only at Stage 3 entry** (never during 0/1/4). Stages 0/1/4 are pure UI. Stage 2 is live conversation.
- Backwards compatible: null `stage_content` → skip to Stage 3 (existing classrooms unaffected).
- FeedbackStage and GrammarFocusStage import Phase 2/4 panels read-only.

### Phase 7 — IELTS Mock Test
- `SessionType.mock_test` added via `ALTER TYPE ... ADD VALUE IF NOT EXISTS` (non-transactional, safe).
- Mock test has 3 parts (Q&A, cue card, discussion). Part transitions detected by regex on examiner output.
- `complete_class` tool no-op for mock_test (scoring happens post-session via Phase 1 analysis).
- Part-stepper on frontend; CueCard displays when Part 2 begins; PrepTimer (GSAP count-down).
- MockTestResult component polls until analysis lands, then displays IELTS-band score.

---

## Root Cause Analysis

Why could we execute 6 phases in one session?

1. **Architecture was already solid** (Phase 0, 1 locked in a sane foundation). Phases 2–7 are **additive**, not refactoring.
2. **Parallel agent execution**. Instead of `phase2 → phase3 → phase4 → …`, we spawned agents for (2, 3), waited, then (4, 5, 7), waited, then 6. Total time: ~4× faster than sequential.
3. **Section-builder pattern** in `prompt_builder.py` meant Phases 2, 5, 7 could all register sections without merge conflicts. Designed this deliberately after Phase 1.
4. **Non-fatal folds in Celery**. Grammar, vocab, memory aggregation all run inside the same `summarize_session` task. If any fails, the session analysis is already persisted. Frees us from blocking on these enrichments.

---

## Lessons Learned

1. **Parallel agents are a force multiplier** — We got 6 phases working when sequential would have meant ~10h+ of sync wait time. The orchestration protocol (context isolation + clear task boundaries) made this painless.

2. **Section-builder pattern prevents merge conflicts** — Every phase registered its own section callback. No hand-merging of prompt strings. Copy this pattern in Phase 8/9.

3. **Idempotency is worth the extra code** — `word_unlock_service.detect_and_award` checks `used_at IS NULL` before firing. Means we can safely re-run Celery tasks without double-awarding. Cost: ~10 lines. Benefit: sleep at night.

4. **Answer key hiding forces frontend simplicity** — Frontend can't cheat because it never sees the key. Pydantic model separation feels like boilerplate, but it's the right boundary.

5. **Part-transition heuristic is a tech debt marker** — Regex on text is fragile. Worth shipping now (working MVP); Phase 9 should add explicit frame boundaries from the examiner prompt.

---

## Next Steps

- **Phase 8 — Microlearning + Spaced Repetition** (ready to plan; depends on Phase 5 vocab foundation)
- **Phase 9 — AI Analytics Dashboard + Tutor Mode** (depends on Phase 8; Phase 7 mock test scoring pipeline)
- **Production hardening**: mock test part boundaries, Celery error handling, JWKS cache staleness
- **Security audit**: before shipping; memory extractor filtering, answer key separation

---

## Unresolved Questions

- Should part transitions in mock test be frame-based (explicit) instead of heuristic? (P9)
- Do we need to rate-limit grammar exercise generation to avoid spamming? (P8)
- Should deferred achievements unlock automatically, or only via tutor override? (P9)
