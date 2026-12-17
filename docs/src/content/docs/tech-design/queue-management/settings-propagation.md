---
title: The Settings Reach Every Claim
description: How a pause or a priority change reaches every worker in one tick, with no cache to go stale.
---

This page is the reason for the whole section. The worker must honor the current queue settings on every tick. The design reaches this with one choice: **the worker reads queue settings inside the claim query, not from a cache.**

The claim already selects due jobs every second. The design adds a join to `queues`. The claim then reads each job's queue settings in the same query:

```sql
SELECT j.*
FROM jobs j
JOIN queues q ON q.id = j.queue_id
WHERE j.status = 'pending'
  AND j.run_at <= now()
  AND q.state = 'active'
ORDER BY q.priority DESC, j.priority DESC, j.run_at ASC
FOR UPDATE OF j SKIP LOCKED;
```

Three queue settings now act on every claim:

- **State.** The `q.state = 'active'` clause removes paused, draining, and archived queues. A pause is one write: `UPDATE queues SET state = 'paused'`. The next tick on every worker already skips that queue, because every worker re-reads `state` every tick. This meets NFR 1 and NFR 2 with no cache to go stale.
- **Priority.** The `ORDER BY q.priority DESC` clause serves higher-priority queues first. An operator raises a queue's priority with one write. The next claim on every worker already uses the new order.
- **Concurrency and rate.** The claim also caps claimed rows per queue by `q.concurrency`. This mechanism comes from the [Distributed Engine Roadmap](/architecture/distributed-engine/), Phase 4. Queue Management sets the numbers that Phase 4 enforces.

## Why not a per-worker cache

A cache of queue settings would cut an already-cheap read. The cost is a staleness window. During that window, a worker runs a queue with old settings. For a pause, that window is a worker that keeps running jobs the operator just stopped. The settings are tiny and the claim already hits the database, so the cache saves almost nothing and breaks NFR 1. The design does not use one.

## Why pause does not stop a running job

A pause changes `state` to `paused`. The claim then skips the queue. A job that is already `executing` is past the claim. It keeps running until it ends. A hard stop of a running job has the same risk as a job cancel. The job may have side effects that are hard to undo. See [Job Management trade-offs](/tech-design/job-management/trade-offs/) for that reasoning. This is NFR 3.

Read next: **[Trade-offs & Gaps](/tech-design/queue-management/trade-offs/)**.
