---
title: Concurrency Control
description: How ThorQ runs many jobs at once, with three concurrency knobs, and never claims one job twice.
---

ThorQ runs many jobs at the same time. It must never run one job twice. This page explains the knobs that bound how much runs at once, and the mechanism that keeps every claim unique. For how jobs spread across workers, read [Job Distribution](/tech-design/job-distribution/).

## The One Hard Problem

More concurrency means more throughput. More concurrency also means more workers that reach for the same jobs at the same moment.

> **Run as many jobs at once as the hardware allows, and never let two workers claim the same job.**

A naive design ties these two together. It lowers concurrency to stay safe. ThorQ does not. The claim is safe at any concurrency, so the two concerns are separate. If you read one section, read [No Duplicate Claim](#no-duplicate-claim).

## The Three Levels Of Concurrency

ThorQ bounds concurrency at three levels. Each level has its own knob.

| Level | Knob | Default | What it bounds | Status |
|---|---|---|---|---|
| Worker | `p-limit` (`MAX_CONCURRENT_JOBS`) | 100 | The jobs one worker runs at once | Built |
| Queue | `queues.concurrency` | 10 | The jobs one queue runs at once, across the whole fleet | Designed (Phase 4) |
| Fleet | the sum of the worker limits | — | The jobs the whole system runs at once | Emergent |

- **Worker.** Each worker caps its in-flight jobs with `p-limit`. The worker claims no more than its free slots. See [Job Distribution](/tech-design/job-distribution/).
- **Queue.** A queue caps how many of its jobs run at once, across every worker. The claim reads this number in the same query that reads the queue state. See [Queue Management](/tech-design/queue-management/settings-propagation/).
- **Fleet.** No one sets the fleet number. It is the sum of the worker caps. An operator raises it by adding a worker.

:::note
The worker cap is built today. The queue cap is stored but not enforced yet. A `concurrency` value on a queue has no effect until the Phase 4 work lands. See [Known Gaps](#known-gaps-and-non-goals).
:::

## No Duplicate Claim

This section is the reason for the document. The claim gives each job to one worker only, whatever the concurrency level.

The worker claims due jobs inside one transaction. It selects the rows and marks them `executing` in the same statement:

```sql
SELECT id FROM jobs
WHERE status = 'pending' AND run_at <= now()
ORDER BY priority DESC, run_at ASC
FOR UPDATE SKIP LOCKED
LIMIT :free_capacity;
```

Two clauses make the claim unique:

- **`FOR UPDATE`** locks each row the worker reads.
- **`SKIP LOCKED`** makes a second worker skip a row the first worker locked. The second worker does not wait for it. It does not see it.

So two workers that claim at the same instant get different rows. The worker then flips its rows to `executing` and commits. No job is `pending` for two workers at the same time. The database arbitrates the claim, not the application code.

:::caution
SQLite has no `SKIP LOCKED`. It allows one writer at a time. The claim is safe on SQLite with one worker only. Do not run more than one worker against SQLite. Use PostgreSQL for a multi-worker fleet.
:::

## Why More Concurrency Is Safe

The claim's correctness does not depend on the concurrency level. This is the key property. It separates the throughput dial from the safety guarantee.

- Raise the worker cap, and a worker claims a bigger batch. The claim still gives each job to one worker.
- Add a worker, and the fleet has one more claimant. `SKIP LOCKED` still gives each claimant a different batch.
- Run a thousand jobs at once, and no two of them are the same job.

So an operator tunes concurrency for throughput and for resource use. The operator never lowers concurrency to stay correct. The "no duplicate claim" guarantee holds at one job per second and at ten thousand.

## Choosing The Numbers

Each knob answers a different question.

- **The worker cap** answers "how much can one machine run?" Set it by the job mix. An HTTP job waits on the network, so a worker runs many at once. A script job uses a CPU core, so a worker runs fewer. ThorQ runs each script job as a separate process, so a heavy job does not block the event loop.
- **The queue cap** answers "how much load can the downstream take?" Set it to protect the service the jobs call. A queue that calls a fragile API gets a low cap. A queue that calls a strong API gets a high cap.
- **The fleet size** answers "how much total throughput do we need?" Add workers until the throughput is enough or the database claim load is the limit.

## Workload Notes

The concurrency numbers interact with the database pool and the claim query.

- **In-flight jobs do not hold a database connection.** A running job does HTTP or script work, not database work. One worker runs 100 jobs but uses one connection for its claim and its status writes.

  **Takeaway:** size the connection pool for the claim and the status updates, not for the in-flight job count. The default pool of 50 serves a large worker cap.

- **Duplicate claims do not get more likely at high concurrency.** The claim is atomic, so the count of duplicate claims is always zero. It is not a small number that grows with load.

  **Takeaway:** concurrency is a resource dial. It is not a correctness risk. Tune it for CPU, memory, and downstream load.

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| One worker cap for all queues | A separate cap per queue inside the worker | One simple dial per worker | A busy queue can use the whole worker and starve other queues, until the queue cap lands |
| Claim marks a batch `executing` before it runs | Mark each job `executing` as it starts | One round trip claims many jobs at once | A claimed job that never starts needs the lease to recover it |
| In-process concurrency with `p-limit` | A worker thread or process per job | Cheap for HTTP jobs, with no thread overhead | A CPU-bound job must run as a separate process, or it blocks the event loop |
| The database arbitrates the claim | The application tracks which worker takes which job | Correct at any concurrency, with no shared state in the app | A claim query on every tick, on every worker |

## Known Gaps And Non-Goals

- **The queue cap is not enforced yet.** The `queues.concurrency` number is stored but has no effect. The claim starts to read it in the Phase 4 work.
- **The worker cap is shared across queues.** One `p-limit` covers every queue on a worker, so one queue can take all of a worker's slots today.
- **SQLite is single-writer.** A multi-worker fleet needs PostgreSQL. This is a hard limit, not a gap.
- **No dynamic concurrency.** An operator sets the caps. ThorQ does not raise or lower them on its own in response to load.

## Summary

ThorQ runs many jobs at once but never runs one twice. Three knobs bound the concurrency: a worker cap, a queue cap, and the fleet size. The atomic claim keeps every claim unique, through `FOR UPDATE SKIP LOCKED` and a status flip in one transaction. The claim is correct at any concurrency, so concurrency is a throughput dial and not a safety risk. An operator raises it for more throughput and watches CPU, memory, and downstream load, never correctness. Read [Job Distribution](/tech-design/job-distribution/) for how the claimed jobs spread across the fleet.
