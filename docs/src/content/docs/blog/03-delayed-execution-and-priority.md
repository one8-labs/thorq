---
title: "Delayed execution and priority with one timestamp and one sort"
description: How run_at and priority turn a plain table into a scheduler, and what a high-priority flood does to low-priority jobs.
sidebar:
    order: 3
    label: "3. Delayed jobs & priority"
---

Two requests: "Send this reminder on 1 January at 09:00." and "Run this report before the nightly jobs." ThorQ handles both with two columns on the `jobs` table: `run_at` and `priority`. There is no separate scheduler.

## One timestamp is the scheduler

Every job has a `run_at` time. The claim takes only jobs whose time has passed:

```ts
.where("job.status = :status", { status: "pending" })
.andWhere("job.runAt <= :now", { now })
```

A job with a future `run_at` stays `pending` and invisible to the claim. When the clock passes the time, the next poll finds it. To run a job now, send a time in the past.

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "api_call",
        "payload": { "url": "https://example.com/hook" },
        "run_at": "2030-01-01T09:00:00Z"
    }'
```

The time is UTC. The API rejects a value that is not a date.

The retry engine reuses the same column. A failed job goes back to `pending` with a later `run_at`. One column now means "the first run" and "the next retry". See [retry, backoff, and jitter](/blog/12-retry-backoff-jitter/).

## One sort is the priority

When many jobs are due, the claim sorts them:

```ts
.orderBy("job.priority", "DESC")
.addOrderBy("job.runAt", "ASC")
```

A higher number goes first. Among equal priorities, the job that waited longest goes first. Take three jobs that are all due at 10:06:

| Job | `priority` | `run_at` | Order |
|---|---|---|---|
| A | 0 | 10:00 | third |
| B | 5 | 10:05 | second |
| C | 5 | 10:01 | first |

C and B beat A because of priority. C beats B because C waited longer.

## The index that makes this cheap

The claim filters on `status` and `run_at`. The entity declares an index for it:

```ts
@Index(["status", "runAt"])
export class Job { ... }
```

The query reads only `pending` rows, in time order, and stops at the `LIMIT`. The index lets the query skip finished rows, so a table with a million `executed` rows should not slow the claim much. The repository has no benchmark for this yet.

## What goes wrong

**Starvation.** The sort has no aging. If high-priority jobs arrive faster than the workers finish them, a priority 0 job can wait forever. If this matters, keep priority differences small, or use a separate queue and separate workers.

**Order is not a promise.** Two workers claim at the same moment. Job 5 and job 6 can start on different workers, in either order. Priority sets who is claimed first, not who finishes first.

**Time zones.** The `run_at` column has no time zone. In a PostgreSQL test, the driver stored the value in the local time of the process. A machine whose time zone differs from the database's can read a schedule hours off. The note on [making ThorQ truly distributed](/notes/making-thorq-distributed/) lists this as the first fix.

## The takeaway

A table, one timestamp, and one `ORDER BY` give you delayed jobs and priorities with no extra service. Keep the index on `(status, run_at)` healthy, and keep your priority levels few. For the claim that reads these columns, see the [atomic claim](/blog/01-atomic-claim/) post.
