---
title: "Tech Design: Lease & Reaper"
description: How ThorQ recovers a crashed worker's job with a lease on the job, a reaper that reclaims it, and a fence on commit.
---

A worker claims a job and sets it to `executing`. Then the worker can crash. Without a recovery step, that job stays `executing` forever, and no other worker runs it. ThorQ fixes this with a lease on each claimed job, a reaper that reclaims a dead worker's leases, and a fence that stops a double run.

:::note
This is built. Every claim stamps a lease. A reaper runs on its own timer in every worker. A commit is fenced on the lease, so a reclaimed job can never be double-committed.
:::

## The One Hard Problem

The system must return a crashed worker's job to the queue, and run it again, without taking a job from a worker that is only slow.

> **Reclaim a job from a dead worker, exactly once, and never from a live worker that is busy.**

A quiet worker may be dead, or it may be busy with a long job. The two look the same from outside. For the full reasoning on this, read [Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/). This page turns that reasoning into a build plan for the current code.

## What ThorQ Adds

Three parts, in order:

1. **A lease on the job.** Two columns, `locked_by` and `locked_at`, tie a claimed job to the worker that holds it.
2. **A reaper.** A loop that finds a job whose lease is expired and whose worker is dead, and returns it to `pending`.
3. **A fence.** A guard on the final commit, so a slow worker that wakes late cannot commit a job that the reaper already reclaimed.

## Why

**Why a lease.** The claim already sets a job to `executing`. That flag says the job is taken, but not by whom, or since when. The lease adds both. Without them, the system cannot tell a stuck job from a running one, so it cannot recover a stuck job in a safe way.

**Why a reaper, not a timeout alone.** A job that runs past its `timeout_sec` is not always a dead worker. A long job on a live worker also passes its timeout. So an expired lease alone is not enough proof. The reaper needs a second signal: the worker's heartbeat. The heartbeat already exists in the `worker_nodes` table. A worker that is alive keeps beating, so the reaper leaves its jobs alone.

**Why a fence.** The reaper can misjudge a slow worker as dead, reclaim its job, and give it to another worker. The slow worker can then wake up and finish. The fence stops it from committing a job it no longer holds, so the job never runs to a committed result twice.

## How ThorQ Builds It

### The lease columns

The `Job` entity (`src/core/job/job.entity.ts`) carries two nullable columns:

```ts
@Column({ type: "varchar", nullable: true })
lockedBy!: string | null;

@Column({ type: "datetime", nullable: true })
lockedAt!: Date | null;
```

A `pending` job has both as `null`. The explicit `"datetime"` type is a cross-driver type both PostgreSQL and SQLite recognize, so the same entity works on both.

### Stamping the lease at claim time

The claim (`src/core/workers/runtime.ts`) already flips a job to `executing`. It now stamps the lease in the same update, using the worker's own ID, which the worker already holds from registering in `worker_nodes` at startup:

```ts
await manager
    .createQueryBuilder()
    .update(Job)
    .set({ status: "executing", lockedBy: workerId, lockedAt: now })
    .whereInIds(jobs.map((job) => job.id))
    .execute();
```

So every `executing` job records which worker holds it, and since when.

### Fencing the commit

The runner (`src/core/workers/runner.ts`) commits a finished job with a compare-and-set on the lease, not on the job's ID alone:

```ts
await dataSource
    .createQueryBuilder()
    .update(Job)
    .set({ status, lastError, lockedBy: null, lockedAt: null })
    .where("id = :id", { id: job.id })
    .andWhere("lockedBy = :workerId", { workerId })
    .andWhere("status = :executing", { executing: "executing" })
    .execute();
```

If the reaper already reclaimed the job, this update changes zero rows. The worker logs that it dropped the result and moves on. This is the same compare-and-set method that [Job Management](/tech-design/job-management/safe-state-changes/) uses. On a successful commit, the lease is cleared along with the status change.

### The reaper

The reaper (`src/core/workers/reaper.ts`) runs on its own timer, every 20 seconds, started from `startWorkerProcess` alongside the poll loop and the heartbeat. It does not share the poll loop's timer, so a slow claim never delays a reclaim.

## How The Reaper Decides

The reaper reclaims a job only when two signals agree: the lease is expired, and the owning worker is dead. It works in two portable steps, so the same logic runs on PostgreSQL and SQLite with no raw SQL date arithmetic:

1. **Find jobs with an expired lease.** Fetch every `executing` job, then keep the ones where `lockedAt + timeoutSec` is in the past. This check runs in application code, not in a database-specific date expression.
2. **Find which of those jobs' workers are dead.** A worker counts as dead when its `worker_nodes` row is `stopped`, or its `last_heartbeat_at` is older than 30 seconds. A `stopped` state is definite proof of death, so it reclaims immediately, with no need to wait out the heartbeat window.

A job is reclaimed only when both checks agree. The reclaim itself is one atomic update:

```ts
await dataSource
    .createQueryBuilder()
    .update(Job)
    .set({ status: "pending", lockedBy: null, lockedAt: null, attempts: () => "attempts + 1" })
    .whereInIds(reclaimable.map((job) => job.id))
    .andWhere("status = :status", { status: "executing" })
    .execute();
```

The reclaimed job returns to `pending`, so the next claim runs it again. The reclaim counts as a failed attempt. The reaper uses the [Retry Engine](/tech-design/retry-engine/) policy for each job: it adds 1 to `attempts`, sets a backoff `run_at`, and moves the job to `dead` after its last attempt. Each job gets its own update, because each job gets its own random delay. The update also gates on the dead worker's `locked_by`.

:::note
Any worker can run the reaper. There is no leader to elect. Two reapers that run at the same time are safe. Each reclaim is one atomic update, so the database serializes it: the first reaper to update a row wins, and the second reaper's `WHERE status = 'executing'` no longer matches that row.
:::

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| Reclaim on two signals, lease plus heartbeat | Reclaim on the expired lease alone | A long job on a live worker keeps its job | A second table read, `worker_nodes`, on each reaper pass |
| A fence on the commit | Trust the reaper to never misjudge | A slow worker can wake after a reclaim and must not double-commit | A reclaimed-then-returned worker wastes the work it already did |
| The reaper runs in every worker | One elected leader runs the reaper | No leader election to build, and the reclaim is atomic | Each worker runs its own reaper scan, which repeats cheap work |
| Reaper on its own timer | The poll loop also reaps | A slow claim does not delay a reclaim | One more periodic task in the worker process |
| Two application-side checks, not one SQL statement | A single `UPDATE ... WHERE` with date arithmetic in SQL | The same code runs on PostgreSQL and SQLite with no per-driver SQL | Fetches the `executing` set into memory each pass, which is small at ThorQ's current scale |

## What This Unblocks, And What Is Still Pending

- **Safe multi-worker is now real.** Before this, a crashed worker silently lost its job forever. Now a dead worker's jobs return to the queue within one reaper interval.
- **This pairs with retry.** The reaper uses the same retry policy as the worker. A job that crashes its worker each time backs off, then reaches `dead`. It does not cycle forever.
- **Stale node rows still accumulate.** A dead worker's `worker_nodes` row stays, marked by its stale heartbeat. A later janitor task can remove old rows. The reaper does not need that cleanup to work correctly.
- **The bounded-batch claim is still pending.** The reaper makes a crashed worker's job recoverable. It does not make two live workers of the same type split a batch. That is the separate `LIMIT` work.

## Summary

A crashed worker's job used to stay stuck, because the claim recorded that a job was taken but not by whom. The lease adds `locked_by` and `locked_at` at claim time. The reaper returns a job to `pending` when its lease is expired and its worker is dead — stopped, or its heartbeat stale — so it recovers a dead worker's job but leaves a slow worker's job alone. The fence on the commit makes a wrong call safe: a reclaimed-then-returned worker finds its commit affects zero rows and drops its result instead of overwriting another worker's outcome. All three parts are verified: a dead worker's job is reclaimed, a slow-but-alive worker's job is not, and a fenced commit with the wrong worker ID changes nothing. Read [Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/) for the reasoning behind the two-signal rule.
