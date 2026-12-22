---
title: "The bounded-batch claim: why one worker took all 250 jobs"
description: How a LIMIT set to free capacity lets workers of the same type split a queue instead of one worker taking everything.
sidebar:
    order: 11
    label: "11. Bounded-batch claim"
---

Two workers of the same type start. A queue holds 250 due jobs. Each worker can run 100 jobs at a time. The expected result is a split. Without a limit on the claim, the result is different: worker A takes all 250, and worker B does nothing.

## What went wrong

The worker's `p-limit(100)` cap controls how many jobs run at once. It did not control how many jobs the claim took. The claim query had no `LIMIT`. Worker A claimed 250 rows, marked all 250 `executing`, and fed them to its limiter. The limiter ran 100 and queued 150.

Those 150 were `executing` in the database, so worker B could not see them. B had 100 free slots and found nothing to take. The queue was not spread across the fleet.

## The fix is one line in the claim

Cap the claim at what the worker can start now. That is its free capacity:

```ts
function freeCapacity(limit: ReturnType<typeof pLimit>, cap: number): number {
    return Math.max(0, cap - limit.activeCount - limit.pendingCount);
}
```

`activeCount` is the jobs running. `pendingCount` is the jobs queued inside the limiter. Count both. Counting only the running jobs is a trap, as the next section shows. Then pass the number to the query:

```ts
.limit(capacity);
```

## Why `pendingCount` matters

The poll runs on `setInterval`, once each second. It does not wait for the last tick. Imagine a tick that claims 100 jobs, each slow. One second later, the next tick starts. The 100 jobs are still running or queued.

If the worker counted only `activeCount`, and some jobs were still queued, it could compute free capacity too high. It would claim more jobs than it can start. Those jobs would sit `executing` in the queue again, invisible to B.

## Skip the query when full

A worker with no free slots does not run the claim query at all:

```ts
const capacity = freeCapacity(limit, MAX_CONCURRENT_JOBS);
if (capacity === 0) return;
```

A full worker used to query the table every second for nothing. Now it stays quiet. This is a small saving on the database that came for free.

## What we measured

A test seeded 250 jobs against one worker with a cap of 100:

| Moment | Claimed | Left `pending` |
|---|---|---|
| First tick | 100 | 150 |
| Later ticks | as slots freed | falling to 0 |

Before the change, the claim had no `LIMIT`, so the first tick would take all 250 and leave 0.

## What did not change

The claim still orders by priority, then by `run_at`. It still uses `FOR UPDATE SKIP LOCKED`. It still stamps `locked_by` and `locked_at`, so the [lease and reaper](/blog/10-lease-and-reaper/) work as before. A smaller batch changes how many jobs one worker takes, not which jobs are most urgent.

## A bug found on the way

While checking this on PostgreSQL, the `locked_at` column definition failed. The earlier lease work had only been run on SQLite. The [two databases post](/blog/08-postgres-or-sqlite/) tells that story.

## What it does not do

The cap is per worker, across all queues. It does not limit one queue across the whole fleet. The `concurrency` value on a queue is stored, but no worker reads it. A queue-level limit needs shared state. See [making ThorQ truly distributed](/notes/making-thorq-distributed/).

## The takeaway

A limit inside a worker is not a limit on what the worker claims. If you bound work in one place, bound the pull in the same place. See [Bounded-Batch Claim](/tech-design/bounded-batch-claim/) for the design, and the [atomic claim](/blog/01-atomic-claim/) post for the query it extends.
