# Code Review: Phase 1 Analysis Engine

**Date:** 2026-05-29
**Scope:** 8 files, ~420 LOC
**Focus:** nova_client.py, summarize.py, profile_updater.py, learning.py, transcript_serializer.py, analysis schemas

---

## Overall Assessment

The architecture is sound: clean separation of concerns, correct use of sync SQLAlchemy in Celery, non-fatal wrapping of the analysis pipeline. Three issues are blocking for production: a real data integrity hole in the transaction boundary, a functional bug in the Bedrock API call, and a silent WPM corruption in the serializer. Two additional high-severity issues follow.

**Quality: 6/10** — structure is good, but the three critical bugs would each cause silent data corruption or undefined behavior in production.

---

## Critical Issues

### C1 — Partial transaction commit on pipeline failure (summarize.py:97–109 + outer catch)

**File:** `app/tasks/summarize.py`, `_run_analysis_pipeline`

`_run_analysis_pipeline` calls `db.flush()` after inserting `AnalysisResult` (line 110), then calls `profile_updater.upsert_profile()`. If `upsert_profile` raises (e.g., a `UniqueConstraintViolation` from the race condition described in C3), the outer `except` block at line 54 swallows the exception — but then `db.commit()` at line 63 **commits the partial state**: the `AnalysisResult` row exists with no corresponding `StudentLearningProfile` update and no `StudyPlan` update.

The intent ("analysis pipeline is non-fatal") is correct, but the implementation conflates "the pipeline can fail without breaking the session commit" with "partial pipeline output is acceptable." The result is a `analysis_results` row that does not match the learning profile, causing drift between tables on every error.

**Fix:** wrap the pipeline in a nested savepoint so a failure rolls back only the analysis work, not the already-flushed summary:

```python
# summarize.py, inside `with SyncSession() as db:`
session.summary_json = summary
db.flush()

try:
    sp = db.begin_nested()   # SAVEPOINT
    _run_analysis_pipeline(db, session)
    sp.commit()
except Exception as exc:
    sp.rollback()            # rolls back ONLY pipeline work
    logger.error("analysis pipeline failed for session %s: %s", session_id, exc)

db.commit()   # commits summary_json; analysis data either all-or-nothing
```

---

### C2 — `additionalModelRequestFields` nesting is wrong; topK is silently ignored (nova_client.py:104–108)

**File:** `app/services/analysis/nova_client.py`

```python
additionalModelRequestFields={
    "inferenceConfig": {   # <- WRONG: creates a nested "inferenceConfig" key
        "topK": 10,
    }
}
```

The Bedrock `converse()` API's `inferenceConfig` top-level field accepts only `maxTokens`, `temperature`, `topP`, and `stopSequences`. Model-specific parameters like `topK` must go **directly** into `additionalModelRequestFields`, not nested under a sub-key. The current form passes `{"inferenceConfig": {"topK": 10}}` as a free-form JSON document — Nova does not recognize the `inferenceConfig` wrapper key inside `additionalModelRequestFields` and silently ignores it. The call succeeds but topK is not applied.

**Fix:**

```python
additionalModelRequestFields={"topK": 10}
```

---

### C3 — Race condition: concurrent Celery tasks for the same student can double-insert `student_learning_profiles` (profile_updater.py:64–88)

**File:** `app/services/analysis/profile_updater.py`

The upsert pattern is SELECT → INSERT-if-None. Two Celery tasks dispatched for the same student (e.g., a re-run or concurrent session completion) both read `None`, both enter the `if profile is None` branch, and both try to INSERT. The second flush hits the `UNIQUE(student_id)` constraint. That exception propagates to `_run_analysis_pipeline` and — because of C1 — may leave partial data committed.

The `UNIQUE` constraint exists (confirmed in `learning.py:40`) and will prevent duplicate rows at the DB level, but there is no application-level guard.

**Fix:** use `SELECT ... FOR UPDATE` to serialize concurrent upserts:

```python
profile = db.execute(
    select(StudentLearningProfile)
    .where(StudentLearningProfile.student_id == student_id)
    .with_for_update()            # acquires row lock; second task blocks until first commits
).scalar_one_or_none()
```

Alternatively, use a PostgreSQL `INSERT ... ON CONFLICT DO UPDATE` via Core for a single-statement upsert.

---

## High Priority Issues

### H1 — WPM calculation uses timestamp from the dropped (overflowing) turn (transcript_serializer.py:37–39, 57–63)

**File:** `app/services/analysis/transcript_serializer.py`

Timestamps are collected **before** the overflow check:

```python
if ts is not None:
    timestamps.append(float(ts))   # appended for THIS turn

new_words = len(re.findall(r"\w+", text))
if word_count + new_words > _MAX_WORDS:
    lines.append("[... earlier turns truncated for length ...]")
    break                          # turn is dropped, but its timestamp is already in timestamps[]
```

If turn N causes overflow, its timestamp is in `timestamps[-1]` but its words are NOT in `word_count`. The WPM formula `word_count / duration` divides a smaller numerator by a larger denominator — the WPM is **understated**, not inflated. In the 2500+600-word example above, the output was `1250.0 WPM` (a nonsensical value; the true WPM would be ~1041 if that turn were included). In real sessions with long final turns this produces garbage metrics stored in `fluency_metrics.wpm`.

**Fix:** collect the timestamp only if the turn is not dropped:

```python
new_words = len(re.findall(r"\w+", text))
if word_count + new_words > _MAX_WORDS:
    lines.append("[... earlier turns truncated for length ...]")
    break

# Only append timestamp AFTER confirming the turn is included
if ts is not None:
    try:
        timestamps.append(float(ts))
    except (TypeError, ValueError):
        pass
lines.append(line)
word_count += new_words
```

Also: the truncation message reads `"[... earlier turns truncated ...]"` but it is **later** turns that are dropped (the first N turns that fit are kept). The message is misleading — rename to `"[... remaining turns omitted for length ...]"`.

---

### H2 — `model_dump()` called 4–5 times on the same object (summarize.py:103–116)

**File:** `app/tasks/summarize.py`, `_run_analysis_pipeline`

`validated.model_dump()` is called at lines 103, 104, 105, 106, and 116. Each call serializes the full object. This is not a correctness bug (Pydantic `model_dump()` is deterministic), but it is unnecessary work on every session completion.

**Fix:** call once:

```python
dumped = validated.model_dump()
analysis_row = AnalysisResult(
    ...
    grammar_mistakes=dumped["grammar_mistakes"],
    vocab_usage=dumped["vocab_usage"],
    fluency_metrics={**dumped["fluency_metrics"], **pre_metrics},
    band_estimate=dumped["band_estimate"],
    raw_nova_output=raw,
)
...
profile = profile_updater.upsert_profile(db, student_id=session.student_id, analysis=dumped, ...)
```

---

## Items Verified as Correct

- **`onupdate=func.now()` with SQLAlchemy 2.x sync ORM** (learning.py:58): Works correctly. SQLAlchemy includes `updated_at = now()` in every ORM-generated UPDATE statement. The function expression is treated as a server-side clause, not a Python callable, which is correct behavior.

- **`object.__setattr__` in `BandEstimate.bands_in_half_increments`** (schemas/analysis.py:43): Verified functional. `BandEstimate` is not a frozen model (no `model_config = {"frozen": True}`), so direct assignment would also work, but `object.__setattr__` is harmless and will remain compatible if the model becomes frozen later.

- **EMA first-session handling** (profile_updater.py:16–20): Correct. `_ema(None, new_value)` returns `new_value` directly. The `or 0` fallback on line 91 is dead code (Pydantic enforces `ge=1` on all band fields) but causes no harm.

- **Celery `UUID(session_id)` conversion** (summarize.py:40): Correct. `session_id` arrives as `str`, `UUID(session_id)` handles well-formed UUID strings. An invalid string raises `ValueError` which is caught by the outer `except` and triggers retry — appropriate.

- **Summary commit on analysis failure** (summarize.py): The intent is sound — `summary_json` should always be committed even if Nova fails. The bug in C1 is about partial pipeline data leaking through, not about the summary itself.

- **No PII in logs**: The logging statements emit only counts, band values, session IDs, and student UUIDs. No transcript text, correction strings, or student utterances are logged. Pydantic `ValidationError` messages could theoretically include field values (e.g., `GrammarMistake.original` contains student text), but `ValidationError` is only thrown before the `AnalysisResult` row is built — and that exception propagates to the outer non-fatal handler which logs only `str(exc)` (the schema path, not the value). Low risk.

- **`additionalModelRequestFields` is `Document` type**: Confirmed via boto3 introspection. It accepts arbitrary JSON — the field itself is valid; only the **nesting** of `inferenceConfig` inside it is wrong (C2).

---

## Summary of Required Actions

| # | Severity | File | Action |
|---|---|---|---|
| C1 | Critical | summarize.py | Wrap pipeline in `db.begin_nested()` savepoint |
| C2 | Critical | nova_client.py | Change `additionalModelRequestFields` to `{"topK": 10}` |
| C3 | Critical | profile_updater.py | Add `.with_for_update()` to profile SELECT |
| H1 | High | transcript_serializer.py | Move timestamp append to after overflow check; fix misleading message |
| H2 | High | summarize.py | Cache `validated.model_dump()` in a single variable |

---

## Unresolved Questions

1. `NOVA_ANALYSIS_MODEL_ID` defaults to `amazon.nova-lite-v1:0` in config but the CLAUDE.md spec says to use `aws_sdk_bedrock_runtime` (Smithy-based) for bidirectional streaming. The analysis pipeline correctly uses boto3 `converse()` (not bidirectional streaming) so this is a separate flow — confirm this is intentional and document it.
2. There is no size limit on `grammar_mistakes` or `vocab_usage` arrays stored in JSON columns. A pathologically long session could store thousands of entries. Consider a cap (e.g., top 50 mistakes) before DB insert.
3. The `StudyPlan.generated_at` field is set at INSERT time only (via `server_default`). It is never updated when the plan is regenerated on line 126–127. A stale `generated_at` makes it impossible to know when the plan was last refreshed.
