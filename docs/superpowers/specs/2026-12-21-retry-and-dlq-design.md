# Retry + backoff + jitter, and the dead-letter queue

Short design, approved 2026-12-21. Full reasoning lives in `docs/src/content/docs/tech-design/retry-engine.md`.

## Intent

A failed job stays `failed` forever today, and `attempts` / `max_attempts` are never read. Retry a failed job later with a growing, randomized delay so a downstream outage does not cause a retry storm. Park a job that uses all its attempts in a `dead` state for an operator.

## Approaches

| Approach | Trade-off | Picked |
|---|---|---|
| Retry is a reschedule in `jobs` (`pending` + later `run_at`) | No new component; `run_at` carries two meanings | Yes |
| A separate retry / delay queue | A new component the existing claim already makes unnecessary | No |

## Design

1. `JobStatus` gains `dead`. `failed` stays in the type for old rows; nothing writes it.
2. `src/core/job/retryPolicy.ts` — `decideAfterFailure(job, now)`: `attempts + 1 >= maxAttempts` → `dead`; else `pending` with `runAt = now + random(0, min(base × 2^(attempts+1), cap))` (full jitter). Delay computed in TS so SQLite and Postgres behave the same.
3. Runner: on a thrown error or a missing handler, commit the decision under the existing lease fence.
4. Reaper: each reclaimed job gets the same decision (a worker crash counts as an attempt), fenced on its `lockedBy`, with a `last_error` naming the dead worker.
5. Config: `RETRY_BASE_SEC` (default 1), `RETRY_CAP_SEC` (default 3600).
6. Docs updated to the built state; build log entry added.

## Non-goals

- Read / replay endpoints for dead jobs (job API, next on the build log).
- Error classification (non-retryable errors still use all attempts).
- Per-queue or per-type retry policy.
