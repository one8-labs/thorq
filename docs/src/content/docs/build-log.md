---
title: Build Log
description: What is built in ThorQ, what is still pending, and a thread of the work as it happened.
---

This page tracks the state of ThorQ. The top is the current snapshot. Below it is a thread of entries, newest first, that records the work as it happened.

## Built

| Feature | Notes |
|---|---|
| Node.js + TypeScript service | Express, TypeORM. Ported from the original Go service. |
| Postgres / SQLite switch | One environment variable picks the driver. |
| Atomic claim | `SELECT ... FOR UPDATE SKIP LOCKED` plus a flip to `executing`. No duplicate pickup. |
| Per-worker concurrency | `p-limit(100)` caps in-flight jobs on one worker. |
| Delayed execution | A `run_at` time, claimed when due. Priority ordering. |
| Enqueue idempotency | A unique `idempotency_key` stops a duplicate job at enqueue. |
| Open job types + handler registry | `job_type` is an open string. A handler runs each type. |
| Worker routing by type | `WORKER_JOB_TYPES` makes a specialized worker. The claim filters by handled types. |
| Independent processes | `start:api`, `start:worker`, and `start` (both) run as separate entrypoints. |
| Component structure | `core/{job,queue,workers}`, `http/`, `entrypoints/`. |
| Worker registry + heartbeats | `worker_nodes` table, register on startup, heartbeat on its own timer, `stopped` on clean shutdown. `GET /workers` lists the fleet. |
| Lease + reaper | Every claim stamps `locked_by` / `locked_at`. A reaper reclaims a job whose lease is expired and whose worker is dead. A fence on commit stops a double run. |
| Bounded-batch claim | The claim caps itself at the worker's free capacity. A full worker claims nothing. Same-type workers now split a batch instead of one worker taking it all. |
| Retry + backoff + jitter | A failed job returns to `pending` with `run_at = now + random(0, min(base × 2^attempts, cap))`. `RETRY_BASE_SEC` and `RETRY_CAP_SEC` set the numbers. |
| Dead-letter queue | A job that uses its `max_attempts` moves to `dead`. The reaper uses the same rule, so a worker crash counts as an attempt. |
| Read / cancel / retry job API | `GET /jobs/:id`, `GET /jobs` with filters and cursor pages, `POST /jobs/:id/cancel`, `POST /jobs/:id/retry`. Each state change is one compare-and-set update. |
| Operations | Structured logging (pino), Helmet, optional rate limiter, DB connect-retry. |
| Docs site | Astro Starlight site with a GitHub Pages deploy. |
| API reference | One page per endpoint with method tags in the sidebar, plus an OpenAPI 3.1 file at `/openapi.yaml`. |

## Pending

One list, ordered by priority. The highest-priority item is first.

| # | Feature | Why it matters |
|---|---|---|
| 1 | Queue state and priority | `state` (pause / resume / drain) and `priority` are not columns yet. |
| 2 | Enforce queue `concurrency` / `rate_per_sec` | Stored on the queue, read by no worker. |
| 3 | Coverage monitor | A job type with no live worker stalls `pending` with no error. |
| 4 | Error classifier | A non-retryable error, such as a `400`, retries like any other and uses all its attempts before `dead`. |
| 5 | Recurring / cron schedules | Each job is one-shot. No repeat schedule. |
| 6 | Metrics and admin dashboard | No metrics, no fleet or queue dashboard. |
| 7 | PostgreSQL bloat control | No autovacuum tuning, partial index, or partitioning yet. `dead` and `canceled` rows stay in `jobs` too. |
| 8 | Bulk cancel / retry | Cancel and retry act on one job at a time. |

---

## Log

### 2026-12-22 — Blog series on the built features

- Added a `Blog` section with 14 posts, one for each built feature, in build order. It starts with the atomic claim and ends with the job API.
- Each post uses real code from the repository and real results from test runs. A post says so when a claim has no test behind it.
- The posts found no new bugs. They repeat the known gaps: no drain on shutdown, the time zone storage, and the missing coverage monitor.

### 2026-12-21 — API reference

- Added an API Reference section: an overview, the job object, and one page for each of the 8 endpoints. Each sidebar entry shows its HTTP method as a coloured tag.
- Added `docs/public/openapi.yaml`, an OpenAPI 3.1 file for the same API. It passes `redocly lint`.
- The examples come from a real run of the API, not from the design.
- The run found three defects, now marked in the reference: a duplicate queue `name` or `idempotency_key` gives `500` with the raw database error, not `409`. `create-job` accepts an unknown `queue_id` or `job_type`, and the job then stays `pending`.

### 2026-12-21 — Read, cancel, and retry job API

- Added `GET /jobs/:id`, `GET /jobs`, `POST /jobs/:id/cancel`, and `POST /jobs/:id/retry`.
- `GET /jobs` filters by `status` and `queue_id`. It returns jobs newest first, in pages of at most 100, with a cursor by job ID. Added an index on `(status, queue_id, id)` for it.
- Cancel and retry each run one compare-and-set update. Cancel works only from `pending`. Retry works only from `failed` or `dead`, and it sets `attempts` to `0`, `last_error` to null, and `run_at` to now. Any other state gives `409`. A second cancel of a `canceled` job gives `200`.
- Added the `canceled` status. The claim takes only `pending` jobs, so a canceled job never runs.
- Verified on SQLite and on PostgreSQL over HTTP: every success and error code, paging, filters, and a replay of a `dead` job that ran again and went back to `dead`.
- Verified the race on PostgreSQL: 200 due jobs, 200 cancels sent at the same time as the worker claimed. 100 cancels won and those jobs never ran. 100 got `409` and those jobs ran. No job was both canceled and run.

### 2026-12-21 — Retry, backoff, jitter, and the dead-letter queue

- Added `src/core/job/retryPolicy.ts`. After a failure, it adds 1 to `attempts`. If attempts are left, the job goes back to `pending` with `run_at = now + random(0, min(base × 2^attempts, cap))`. This is full jitter. If no attempts are left, the job goes to `dead`.
- The worker uses the policy for a thrown error and for a job with no handler. The update keeps the lease fence, so a worker that lost its lease changes nothing.
- The reaper uses the same policy. A worker crash counts as a failed attempt, so a job that crashes its worker each time now ends in `dead`. Before this, it could cycle forever. Each reclaim also writes `last_error`.
- Added `RETRY_BASE_SEC` (default `1`) and `RETRY_CAP_SEC` (default `3600`).
- The worker no longer writes `failed`. The status stays in the type for old rows.
- Verified on SQLite and on PostgreSQL. A job with `max_attempts = 4` and an unreachable URL ran four times with growing random delays, then went to `dead`. A reclaimed job on its last attempt went to `dead`. A reclaimed job with attempts left went to `pending` with a future `run_at`. 1000 delays on attempt 5 spread over 32 different seconds, and no delay passed the cap.
- Not in this change: the read and replay endpoints. They come with the job API, now pending item 1.

### 2026-12-18 — Bounded-batch claim

- Added a `LIMIT` to the claim query, set to the worker's free capacity: its concurrency cap minus jobs it already has active or queued (`p-limit`'s own `activeCount` and `pendingCount`).
- A worker with no free capacity skips the claim query entirely for that tick.
- Verified directly: 250 seeded jobs against a worker with a cap of 100 claimed exactly 100 on the first tick, left 150 `pending`, and drained in capacity-sized batches. Before this, all 250 would have been claimed in one query.
- Caught and fixed a real pre-existing bug along the way: the `lockedAt` column (added for the lease) used an explicit `"datetime"` type, which PostgreSQL's driver rejects at the DDL level even though it accepts it for value conversion. This had been untested against PostgreSQL since the lease and reaper work, which was only verified on SQLite. Fixed by using the `Date` constructor as the type, which both drivers normalize correctly. Re-verified the lease and reaper on PostgreSQL after the fix, with no errors.

### 2026-12-18 — Lease and reaper

- Added `locked_by` and `locked_at` to the `jobs` table. The claim stamps both on every job it takes.
- Added a reaper that runs on its own timer. It reclaims a job only when its lease is expired and its worker is dead (stopped, or a stale heartbeat).
- Fenced the final commit on the lease, so a worker that lost its job to a reclaim cannot overwrite the new result.
- Verified directly: a dead worker's job is reclaimed, a slow-but-alive worker's job is left alone, and a commit with the wrong worker ID changes nothing.
- This was the top pending item. A crashed worker no longer loses a job.

### 2026-12-18 — Worker registry and heartbeats

- Added the `worker_nodes` table: `id`, `hostname`, `state`, `capacity`, `started_at`, `last_heartbeat_at`.
- A worker registers at startup, heartbeats every 10 seconds on its own timer, and sets `stopped` on a clean shutdown.
- Added `GET /workers` to list the fleet.
- This gives the liveness signal. The reaper that acts on it is still pending.

### 2026-12-18 — Reorganized the worker directory

- Renamed the confusing `processors/` to `handlers/`. Each handler lives in its own folder as an `index.ts`.
- Split the worker into `registry` (handlers), `runner` (runs one job), and `runtime` (the poll loop).
- Adding a job type is now a new folder plus one line in `handlers/index.ts`.

### 2026-12-18 — Independent processes and component structure

- Split the single server into three entrypoints: `api`, `worker`, and `all`.
- The API and the worker now run as separate processes, so you can scale each one apart.
- Moved the domain code into `core/{job,queue,workers}`, the HTTP layer into `http/`, and the entrypoints into `entrypoints/`.

### 2026-12-18 — Open job types and routing

- Changed `job_type` from a fixed set of three values to an open string.
- Replaced the hardcoded switch with a handler registry.
- A worker claims only the job types it handles, set with `WORKER_JOB_TYPES`.

### 2026-12-17 — Documentation site

- Built the Astro Starlight docs site: tech-design pages, a notes knowledge base, and an ADR.
- Added a GitHub Pages deploy workflow.

### 2026-12-15 — Migration from Go to Node.js

- Ported the service from Go to Node.js and TypeScript, on Express and TypeORM.
- Added the Postgres / SQLite switch.
- Built the worker poll loop with the atomic `SKIP LOCKED` claim and three built-in job types.
