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
| Operations | Structured logging (pino), Helmet, optional rate limiter, DB connect-retry. |
| Docs site | Astro Starlight site with a GitHub Pages deploy. |

## Pending

One list, ordered by priority. The highest-priority item is first.

| # | Feature | Why it matters |
|---|---|---|
| 1 | Retry + backoff + jitter | `attempts` / `max_attempts` are stored but never read. A failed job stays `failed`. |
| 2 | Dead-letter queue | No `dead` state. A job that uses its attempts has nowhere to go. |
| 3 | Read / cancel / retry job API | Only `health`, `create-queue`, and `create-job` exist. Job status is DB-query only. |
| 4 | Queue state and priority | `state` (pause / resume / drain) and `priority` are not columns yet. |
| 5 | Enforce queue `concurrency` / `rate_per_sec` | Stored on the queue, read by no worker. |
| 6 | Coverage monitor | A job type with no live worker stalls `pending` with no error. |
| 7 | Error classifier | A non-retryable error, such as a `400`, retries like any other. |
| 8 | Recurring / cron schedules | Each job is one-shot. No repeat schedule. |
| 9 | Metrics and admin dashboard | No metrics, no fleet or queue dashboard. |
| 10 | PostgreSQL bloat control | No autovacuum tuning, partial index, or partitioning yet. |

---

## Log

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
