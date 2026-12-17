---
title: Job Distribution
description: How thousands of jobs in one queue spread across many workers, with no central dispatcher.
---

One queue can hold thousands of jobs. Many workers must run them. This page explains how the jobs reach the workers. For the worker lifecycle, read [Worker Management](/tech-design/worker-management/). For the queue settings, read [Queue Management](/tech-design/queue-management/).

## The One Hard Problem

The question sounds like it needs a router:

> **A queue holds thousands of due jobs. Many workers are ready. How does each job reach the right worker?**

The answer changes the question. ThorQ has no router. No part sends a job to a chosen worker. There is no "right worker" for a job, because every worker can run every job. The real problem is this:

> **Spread thousands of due jobs across many workers, so each job goes to exactly one worker, and the work balances, with no central dispatcher.**

The design solves this with a pull model. Each worker claims its own jobs from the database. The database decides who gets what.

## Push Versus Pull

Two models can move jobs from a queue to workers.

| Model | How it works | Cost |
|---|---|---|
| **Push** | A dispatcher holds the queue and sends each job to a chosen worker. | The dispatcher is a new service. It must track every worker, balance load, and not become a single point of failure. |
| **Pull** | Each worker asks the database for jobs and claims them. | Each worker polls, so there is a small poll delay and some empty polls. |

ThorQ uses the pull model. The workers are symmetric. Any worker runs any job. So there is no dispatcher to build, to scale, or to keep alive. This is the same model that Sidekiq and database-backed queues use.

## How A Worker Claims A Batch

A worker does not claim one job. It claims a batch. The batch size is the room the worker has free.

The worker computes its free capacity first. Free capacity is the worker's capacity minus its in-flight jobs. The worker then claims up to that many due jobs in one query:

```sql
WITH due AS (
    SELECT j.id
    FROM jobs j
    JOIN queues q ON q.id = j.queue_id
    WHERE j.status = 'pending'
      AND j.run_at <= now()
      AND q.state = 'active'
    ORDER BY q.priority DESC, j.priority DESC, j.run_at ASC
    FOR UPDATE OF j SKIP LOCKED
    LIMIT :free_capacity
)
UPDATE jobs
SET status = 'executing', locked_by = :worker_id, locked_at = now()
FROM due
WHERE jobs.id = due.id
RETURNING jobs.*;
```

Two clauses do the distribution:

- **`SKIP LOCKED`** makes a second worker skip the rows the first worker locked. So two workers that claim at the same moment get disjoint batches. No job is claimed by two workers.
- **`LIMIT :free_capacity`** makes a worker take only what it can run now. So one worker cannot grab the whole queue. It leaves the rest for its peers.

:::caution
The current build does not use `LIMIT`. The worker claims every due job in one query and marks all of them `executing`. It then throttles only the execution with `p-limit(100)`. So the first worker to poll takes the whole batch, and the other workers find nothing. Real distribution needs the bounded-batch claim above. This is the change that turns a single worker into a balanced fleet.
:::

## Why No Job Runs Twice

The claim marks each job `executing` inside the same statement that selects it. The row lock plus `SKIP LOCKED` give each job to one worker only. A worker then holds the job through its `locked_by` lease. The [Worker Management](/tech-design/worker-management/failure-detection/) design recovers the job if that worker dies. The [compare-and-set](/tech-design/job-management/safe-state-changes/) rule stops a late commit from a worker that lost the job.

## How The Load Balances

The pull model balances itself. A free worker claims more. A busy worker claims less. A worker with zero free capacity claims nothing.

No part measures load or assigns shares. Each worker claims up to its free capacity every tick. A fast machine finishes its jobs sooner, so it has free capacity sooner, so it claims again sooner. The faster workers pull more work on their own.

## Thousands Of Jobs, Many Workers

Take a concrete case. One queue holds 3000 due jobs. Ten workers are idle. Each worker has a capacity of 100.

- **Tick 1.** Each worker claims up to 100 jobs. `SKIP LOCKED` gives each worker a different 100. The fleet claims 1000 jobs in disjoint batches. Each worker starts its 100.
- **Next ticks.** A worker finishes some jobs and gets free capacity. It claims more on its next poll. The fleet keeps pulling 1000 jobs per round until the queue is empty.
- **Result.** The 3000 jobs drain across all ten workers in a few rounds. Each worker runs about 300.

**Takeaway:** the distribution rate is the sum of the workers' free capacity per tick. An operator adds throughput by adding workers. The database does the partitioning with `SKIP LOCKED`, so no dispatcher is needed at any fleet size.

## Ordering And Fairness

The claim reads jobs in a fixed order: queue priority first, then job priority, then `run_at`. So a worker's batch holds the most urgent due jobs first.

Order is not a strict promise across the fleet. Two workers claim at the same moment, so job 5 and job 6 can start on different workers in any order. ThorQ gives priority order for the claim, not a strict run order for the whole queue.

Queue priority decides which queue a worker drains first. A busy high-priority queue can starve a low-priority queue. See [Queue Management](/tech-design/queue-management/settings-propagation/) for that trade-off.

## Workload On The Database

Every worker runs one claim query per tick. Ten workers make ten claim queries per second. Each query is an indexed read on `(status, run_at)` with a `LIMIT`.

**Takeaway:** the claim load grows with the worker count, not with the job count. The `(status, run_at)` index is the one thing to keep healthy. The [Distributed Engine Roadmap](/architecture/distributed-engine/) partitions the poll across workers when this load gets large, so no broker is needed first.

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| Pull: workers claim jobs | Push: a dispatcher assigns jobs | No dispatcher to build, scale, or keep alive, and the database arbitrates the split | A poll delay of up to one tick, and some empty polls on an idle queue |
| Bounded batch, `LIMIT` is free capacity | Claim every due job in one query | The work spreads across workers, and worker memory stays bounded | A worker polls again when it has room, so there are more claim queries |
| Claim a batch per query | Claim one job per query | Fewer round trips when a queue holds thousands of jobs | A bigger lock set per claim, kept small because the claim commits fast |
| `SKIP LOCKED` partitions the batch | Hash or range jobs to named workers | No assignment map to maintain, and workers stay symmetric | No control over which worker runs which job |

## Known Limits And Non-Goals

- **No sticky routing.** The design cannot pin a job to a chosen worker. Jobs are symmetric, so a target worker has no meaning here.
- **A poll delay.** A worker claims on its next tick, so a job can wait up to one poll interval, about one second.
- **The unbounded claim today.** The current build claims all due jobs at once. The bounded-batch claim is the change that makes the fleet balance.
- **Empty polls.** Many idle workers can poll a small batch and find nothing. `SKIP LOCKED` keeps this safe, but it is wasted work. The roadmap's poll partitioning reduces it.

## Summary

A queue with thousands of jobs needs no router. ThorQ spreads the jobs with a pull model. Each worker claims a batch sized to its free capacity. `SKIP LOCKED` gives each worker a different batch, so no job runs twice. `LIMIT` stops one worker from taking the whole queue, so the work balances across the fleet. The database does the partitioning, so an operator scales the fleet by adding workers, with no dispatcher to build. Read [Worker Management](/tech-design/worker-management/) for how a worker holds and recovers the jobs in its batch.
