---
title: EnglishAI v2 — Learning Intelligence Roadmap (Brainstorm Report)
date: 2026-05-29
type: brainstorm-design
status: approved
source_docs:
  - docs/new_version.md
  - docs/learning-intelligence.md
  - docs/adaptive-learning-engine.md
  - docs/ai-memory-system.md
  - docs/database-learning-model.md
research:
  - plans/reports/researcher-260529-0407-amazon-nova-text-analysis.md
---

# EnglishAI v2 — Learning Intelligence Roadmap

## Problem Statement

Evolve the existing EnglishAI platform (React+Vite+GSAP frontend, FastAPI REST + WS
backend, Nova Sonic S2S, Postgres/Redis/Celery — all built, phases 1-7) into the
`new_version.md` vision: a "Duolingo for IELTS Speaking" with adaptive grammar/vocab,
AI memory, mock tests, gamification, and monetization.

**Constraint:** evolve, don't rewrite. Keep current stack. All new data is additive —
no breaking changes to `students`, `sessions`, `skill_scores`, `modules`, `classes`,
`level_audit_log`.

## Key Decisions (locked)

| Decision | Choice | Rationale |
|---|---|---|
| Frontend stack | Keep React+Vite+GSAP+Zustand | Next.js rewrite = months of work, zero user benefit for an auth'd WS-audio SPA. `new_version.md` stack section is WRONG — correct it. |
| Analysis model | `amazon.nova-lite-v1:0` via boto3 `converse()` | 10-15x cheaper than Pro, sufficient for 2-4k-token transcripts. JSON-schema output. NOT the Smithy SDK (that's streaming-only). |
| Pronunciation | **Deferred** | Text LLM cannot score pronunciation (purely acoustic). Phase 1 = grammar+vocab+fluency. Band = 3-skill estimate. Pronunciation = future audio phase. |
| Schema PK type | **UUIDv7** all tables (app-side `uuid_utils.uuid7()`) | Restores original architecture-spec intent (build drifted to INTEGER). Time-ordered = index-friendly. PG16 has no native `uuidv7()` → generate app-side. Existing tables migrated via Phase 0 clean reset (throwaway dev data). |
| Build strategy | 9 phases, dependency-ordered | One keystone (analysis engine) unblocks 4 downstream features. |

## Critical Insight — The Keystone

Almost every new feature is a **consumer of one foundation**: structured analysis of
what the student said.

```
Adaptive Grammar   needs → detected mistakes
Adaptive Vocab     needs → tracked word usage
Mock Test scoring  needs → band scoring engine
Weekly Reports     needs → accumulated metrics
Study Plans        needs → strengths/weaknesses profile
```

All five are **outputs of the Learning Intelligence analysis engine**. Build it once
(Phase 1), reuse everywhere. It also **fixes the tool-timing fragility** seen earlier
(placement calling `record_skill_score` 10x mid-conversation) by moving scoring OUT of
the live session into a post-session Nova Lite pass. The existing
`backend/app/tasks/summarize.py` Celery task is the natural home — it already has the
correct sync-SQLAlchemy pattern and a comment reading "Phase 7+ can replace this with a
Bedrock text model call."

## Evaluated Approaches

### A. Live scoring via Nova Sonic tools (current)
- ❌ Fragile tool timing (caused crashes), inaccurate (model guesses mid-talk),
  couples conversation to analysis. **Reject.**

### B. Post-session Nova Lite transcript analysis (CHOSEN)
- ✅ Accurate (full transcript context), cheap, decoupled, reuses Celery task,
  removes tool-timing risk. Pronunciation limitation accepted (deferred).

### C. Real-time streaming analysis (separate model in parallel to Sonic)
- ❌ Over-engineered (YAGNI). Doubles inference cost, adds latency/complexity for
  marginal "live feedback" benefit not in the vision. **Reject.**

## Recommended Solution — 9-Phase Roadmap

```
Phase 0  Foundations          stack-doc fix, half-duplex audio fix, Tailwind/Radix opt-in
Phase 1  ★ Analysis Engine    transcript → {grammar, vocab, fluency, band} via Nova Lite   [KEYSTONE]
Phase 2  Feedback UI + Memory  surface analysis; upgrade session-summary→prompt to memory store
Phase 3  Gamification          streaks, badges, achievements        [PARALLEL — no AI dep]
Phase 4  Adaptive Grammar      mistakes → generated exercises
Phase 5  Adaptive Vocab        usage tracking + Word Unlock (+XP on use)
Phase 6  4-Stage Lessons       Vocab→Grammar→Speak→Feedback restructure of ClassRoom
Phase 7  IELTS Mock Test       Part 1/2/3 + band breakdown
Phase 8  Weekly Reports        accumulated-metrics dashboards
Phase 9  Monetization          free/pro gating + payments           [LAST]
```

### Dependency rationale
- **1 unblocks 4, 5, 7, 8** — keystone first.
- **3 runs parallel** — zero AI dependency, fast retention win.
- **6 is mid-roadmap** — its "Feedback" stage is meaningless before Phase 1; restructuring ClassRoom earlier = rework.
- **9 last** — can't sell analytics/memory/mock-tests until they exist.

## Data Model (additive; UUIDv7 PKs/FKs, app-side `uuid_utils.uuid7()`)

All `id`/FK columns are `UUID`. Existing 8 tables migrated to UUID in Phase 0 (clean reset).

```sql
-- Phase 1
student_learning_profiles (student_id UUID PK FK→students.id, estimated_band NUMERIC(3,1),
    fluency_score INT, grammar_score INT, vocabulary_score INT,   -- pronunciation_score deferred
    strengths JSONB, weaknesses JSONB, updated_at TIMESTAMPTZ)
analysis_results (id UUID PK, session_id UUID FK, fluency INT, lexical INT, grammar_acc INT,
    band_estimate NUMERIC(3,1), raw_json JSONB, created_at)

-- Phase 2
student_memories (id UUID PK, student_id UUID FK, memory_type VARCHAR, memory_value TEXT,
    confidence_score INT, updated_at)        -- job|hobbies|family|goals|interests

-- Phase 3
streaks (student_id UUID PK FK, current_len INT, longest_len INT, last_active_date DATE)
achievements (id UUID PK, slug UNIQUE, title, criteria_json)
student_achievements (student_id UUID FK, achievement_id UUID FK, earned_at)  -- PK(both)

-- Phase 4
student_grammar_weaknesses (id UUID PK, student_id UUID FK, category VARCHAR, severity INT,
    frequency INT, updated_at)
grammar_exercises (id UUID PK, student_id UUID FK, category VARCHAR, question_json JSONB,
    answered_correctly BOOL, created_at)

-- Phase 5
student_vocabulary (id UUID PK, student_id UUID FK, word VARCHAR, mastery_score INT,
    usage_count INT, first_seen_at, last_used_at)
word_unlocks (id UUID PK, student_id UUID FK, word VARCHAR, introduced_at, used_at, xp_awarded INT)

-- Phase 8 (reuses Phase 1 outputs; may need a periodic snapshot table)
-- Phase 9
subscriptions (student_id UUID PK FK, plan VARCHAR, status VARCHAR, period_end TIMESTAMPTZ)

-- Phase 1 (study plans — generated weekly)
study_plans (id UUID PK, student_id UUID FK, target_band NUMERIC(3,1), generated_plan JSONB, created_at)
```

Existing tables: PK/FK types migrated INT→UUID in Phase 0; columns otherwise unchanged.

## Phase 1 Design Detail (Keystone)

**Where:** extend `backend/app/tasks/summarize.py` (sync Celery, already wired to fire on
session end via `PATCH /sessions/{id}` with transcript).

**Flow:**
```
session ends → PATCH stores transcript_json → summarize_session.delay(id)
  → boto3 bedrock-runtime.converse(model=amazon.nova-lite-v1:0,
        system=<IELTS-examiner analyzer prompt>, messages=[transcript],
        JSON-schema output)
  → parse → write analysis_results + upsert student_learning_profiles
  → (optional) regenerate study_plans
```

**Analyzers (from text only):**
- Grammar: category, original, corrected, severity, frequency → feeds `student_grammar_weaknesses` (Phase 4)
- Vocabulary: words used, level, mastery delta → feeds `student_vocabulary` (Phase 5)
- Fluency: wpm, hesitation, response length, turn-taking (coherence-level only)
- Band predictor: overall + per-skill (3 skills; pronunciation excluded with caveat)

**Honesty note baked into output:** band estimate flagged as text-derived,
pronunciation excluded.

## Implementation Considerations & Risks

| Risk | Mitigation |
|---|---|
| Nova Lite JSON output drift | Use `converse()` JSON-schema enforcement; validate with Pydantic; retry on parse fail (Celery already retries 3x). |
| Analysis cost creep | Lite is cheap; cap transcript tokens; one analysis per session (not per turn). |
| Docs say UUID / Nova Pro / Pronunciation / Next.js | All 4 reconciled above — update source docs to match before/during Phase 0. |
| Pronunciation expectation gap | UI must label pronunciation "coming soon (needs audio)"; don't show fake scores. |
| Half-duplex audio not done | Interruptions worsen with longer AI-led flows; fix in Phase 0. |
| 9 phases = scope | Each phase independently shippable; re-validate plan at each phase boundary. |

## Success Metrics

- Phase 1: ≥90% of ended class sessions produce a valid `analysis_results` row; band estimate within ±0.5 of manual rater on a 10-session sample.
- Phase 2: AI references a stored memory in ≥1 of first 3 turns next session.
- Phase 4/5: personalized exercise generated from a real detected mistake; Word Unlock XP awarded on confirmed reuse.
- Phase 9: free/pro gating enforced server-side (not just UI).

## Next Steps

1. Correct source docs (stack=Vite, model=Nova Lite, drop pronunciation-from-text, PK=INT).
2. `/ck:plan` → full detailed phase files for all 9 phases.
3. Build Phase 0 → Phase 1 first.

## Unresolved Questions

- Fluency metrics (wpm, hesitation) need TIMING data. Transcript-only gives coherence/length but not true speed/pauses. Do we capture turn timestamps in `transcript_json` now (cheap, additive) to enable real fluency later? **Recommend yes — add timestamps in Phase 0.**
- Study-plan cadence: weekly cron vs. on-demand regeneration after each session? (Defer to Phase 1 plan.)
- Payments provider for Phase 9 (Stripe assumed; Vietnam-market alternatives?).
