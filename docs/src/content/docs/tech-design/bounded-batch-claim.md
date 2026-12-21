---
title: "Tech Design: Bounded-Batch Claim"
description: How ThorQ caps each claim at a worker's free capacity, so same-type workers split the load instead of one worker taking it all.
---

A worker's claim query caps itself at the worker's own free capacity, so a worker takes only the work it can run now and leaves the rest for its peers.

:::note
This is built. The claim reads a `LIMIT` from the worker's own free capacity on every tick. A worker with no free capacity skips the claim query entirely.
:::

## The One Hard Problem

Two workers of the same type should split a queue of due jobs between them. Today they do not.

> **Cap a claim at what the worker can run now, so a second worker of the same type still finds work.**

A worker's concurrency cap (`p-limit(100)`) bounds how many jobs it runs at once. It does not bound how many jobs the claim query takes. A worker can claim a thousand due jobs in one query, flip all of them to `executing`, and then run only 100 at a time through its own limiter. The other 900 sit `executing` under this one worker, visible to no one else, even while a second worker of the same type sits idle with full capacity. [Job Distribution](/tech-design/job-distribution/) names this gap. This page is the build plan to close it.

## What ThorQ Adds

One change: a `LIMIT` on the claim query, set to the worker's free capacity at the moment it polls.

> **Free capacity** is the number of job slots a worker is not using right now: its concurrency cap, minus the jobs it has active or already queued to run.

## Why

**Why cap at free capacity, not a fixed number.** A fixed `LIMIT 20` either wastes an idle worker's spare capacity or still over-claims a busy one. Free capacity tracks what the worker can actually start the moment it claims, so a claim never sits `executing` waiting for a free slot. An idle worker claims up to its full cap. A worker already half full claims only the rest.

**Why this does not weaken the lease or the reaper.** The claim still stamps `locked_by` and `locked_at` on every row it takes, exactly as today. The `LIMIT` only changes how many rows one claim takes, not how a row is claimed. [Lease & Reaper](/tech-design/lease-and-reaper/) and `SKIP LOCKED` keep working unchanged underneath it.

**Why this is a claim-side fix, not a p-limit change.** `p-limit(100)` already queues excess work correctly inside one worker. The gap is upstream of it: the claim hands the limiter far more than 100 jobs in one shot, so the queue inside the limiter fills with jobs that are already marked `executing` in the database, invisible to every other worker. Capping the claim keeps a job `pending`, and visible to the whole fleet, until a worker is actually ready to start it.

## How ThorQ Built It

### Read the worker's free capacity

`p-limit` exposes how busy a limiter is through two counters: `activeCount` (running now) and `pendingCount` (queued, waiting for a slot). Free capacity is the cap minus both:

```ts
function freeCapacity(limit: ReturnType<typeof pLimit>, cap: number): number {
    return Math.max(0, cap - limit.activeCount - limit.pendingCount);
}
```

`pendingCount` matters because a slow tick can still have jobs queued inside the limiter from the previous poll. Counting only `activeCount` could let a worker over-claim across two overlapping ticks.

### Skip the claim when there is no room

If free capacity is `0`, the worker is already full. The tick does not run the claim query at all:

```ts
const capacity = freeCapacity(limit, MAX_CONCURRENT_JOBS);
if (capacity === 0) return;
```

This also means a fully busy worker stops reading the `jobs` table every second, which is a small, free win on database load.

### Add the LIMIT to the claim

`fetchReadyJobs` (`src/core/workers/runtime.ts`) takes the free capacity as a parameter and caps the query:

```ts
const query = manager
    .createQueryBuilder(Job, "job")
    .where("job.status = :status", { status: "pending" })
    .andWhere("job.runAt <= :now", { now })
    .andWhere("job.jobType IN (:...jobTypes)", { jobTypes })
    .orderBy("job.priority", "DESC")
    .addOrderBy("job.runAt", "ASC")
    .limit(capacity);
```

Everything after the `SELECT` is unchanged: the same `FOR UPDATE SKIP LOCKED` on PostgreSQL, the same bulk update that stamps `status`, `lockedBy`, and `lockedAt` on exactly the rows the `LIMIT` returned.

## How This Changes The Fleet

Take a queue with 1,000 due jobs and two workers, A and B, each with a cap of 100 and both idle.

- **Before this change.** Worker A's tick claims all 1,000 rows. It runs 100 at a time through its own limiter. Worker B's tick finds zero `pending` rows and does nothing, even though it has 100 free slots.
- **After this change.** Worker A's tick computes free capacity 100 and claims 100 rows. Worker B's tick, at nearly the same moment, also computes free capacity 100 and claims up to 100 of the remaining rows. `SKIP LOCKED` keeps the two claims disjoint if they overlap. The other 800 rows stay `pending` for the next round of ticks from both workers.

This is the behavior [Job Distribution](/tech-design/job-distribution/) already describes for a healthy fleet. This page is what makes it real.

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| `LIMIT` set to free capacity, computed each tick | A fixed `LIMIT` for every worker | Matches the claim to what the worker can start right now | One small counter read (`p-limit`'s own state) before every claim |
| Skip the claim query when capacity is `0` | Always run the claim, even with no room | A full worker stops adding load to the `jobs` table for nothing | A fully busy worker is briefly slower to notice it has room again, bounded by the 1-second poll |
| Count `activeCount` and `pendingCount` | Count only `activeCount` | Protects against over-claiming across two overlapping ticks | Nothing worth naming. The extra counter read is free |

## What This Unblocks, And What Is Still Pending

- **Same-type workers now split a batch.** Verified directly: 250 jobs seeded against one worker with a cap of 100 claimed exactly 100 on the first tick, left 150 `pending`, and drained in batches as capacity freed. Before this, all 250 would have been claimed and marked `executing` in one query.
- **Per-queue concurrency is a separate, later change.** This `LIMIT` is per worker, across every queue it serves. A cap on one specific queue, across the whole fleet, is the [Concurrency Control](/tech-design/concurrency-control/) queue-level work.
- **No change to ordering.** The claim still orders by queue priority, then job priority, then `run_at`. A smaller batch size does not change which jobs are most urgent, only how many one worker takes at a time.

## Summary

Two workers of the same type now split a queue, because the claim caps itself at a `LIMIT` set to the worker's free capacity: its concurrency cap minus the jobs it already has active or queued. A full worker's claim takes nothing, and does not even run the query. An idle worker claims up to its whole cap. The lease, the fence, and `SKIP LOCKED` all keep working underneath this, unchanged. Read [Job Distribution](/tech-design/job-distribution/) for the fleet-level behavior this unlocks, and [Lease & Reaper](/tech-design/lease-and-reaper/) for how a claimed job is held and recovered.
