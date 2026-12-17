---
title: "ADR 0001: Pull-Based Job Distribution"
description: Why ThorQ makes workers claim jobs from the database instead of a dispatcher that pushes jobs to workers.
---

**Status:** Accepted

**Date:** 2026-12-17

## Context

A queue can hold thousands of due jobs. Many workers must run them. The system has to move each job from the queue to a worker.

ThorQ stores all state in one PostgreSQL database. The database is the broker and the source of truth. Workers are symmetric, so any worker can run any job. See the [Tech Design overview](/tech-design/overview/) for this stance.

The system must move jobs to workers in a way that meets six needs:

- No job runs on two workers at the same time.
- The load spreads across the workers.
- A worker can crash at any moment with no lost job.
- An operator scales throughput by adding workers.
- The design adds no single point of failure.
- The design adds no new infrastructure to run.

## Decision Drivers

These drivers decide the choice. The first three are must-haves.

1. **No single point of failure** in the path from queue to worker.
2. **No extra infrastructure.** Keep PostgreSQL as the only store.
3. **Exactly-once claim.** One job goes to one worker.
4. **Horizontal scale** by adding symmetric workers.
5. **Crash recovery** without lost or stuck jobs.
6. **Simple to operate** and to reason about.

## Options We Considered

### Option A — Pull: workers claim jobs

Each worker asks the database for due jobs and claims a batch with `SELECT ... FOR UPDATE SKIP LOCKED`. The database hands each worker a disjoint set.

- **Good:** no dispatcher, no broker. The database arbitrates the claim. `SKIP LOCKED` gives the exactly-once claim. A worker holds its jobs through a lease, so a crash recovers in the same store. Scale means adding a worker.
- **Bad:** each worker polls, so a job waits up to one poll interval. Idle workers run empty polls. The claim load grows with the worker count.

### Option B — Central push: a dispatcher assigns jobs

One service reads the queue and sends each job to a chosen worker. It tracks which workers are free and balances the load.

- **Good:** no poll delay. The dispatcher can route by load or by affinity.
- **Bad:** the dispatcher is a new service and a single point of failure. It must track every worker and stay available. It holds the assignment state, which the database must then agree with. This is more to build and more to break.

### Option C — Broker push: a message broker feeds workers

A broker, such as Redis, RabbitMQ, or Kafka, holds the jobs and pushes them to worker consumers.

- **Good:** brokers do push and fan-out well. Many teams know them.
- **Bad:** the broker is a second system to run and to keep alive. The job state now lives in two places, the broker and the database. The system must write both and keep them consistent. This dual-write problem is hard and is a common source of lost or doubled jobs.

## How We Decided

We scored each option against the drivers.

| Driver | A — Pull | B — Central push | C — Broker push |
|---|---|---|---|
| No single point of failure | Yes | No, the dispatcher | No, the broker |
| No extra infrastructure | Yes | A new service | A new broker |
| Exactly-once claim | Yes, `SKIP LOCKED` | Needs care | Dual-write risk |
| Scale by adding workers | Yes | Dispatcher is a limit | Yes |
| Crash recovery in one store | Yes, a lease | Split state | Split state |
| Simple to operate | Yes | More parts | More parts |

Only Option A meets all three must-have drivers. Option B and Option C each break the first two: they add a part that can fail alone and that an operator must run. Option C also breaks the third driver, because two stores hold the job state and can disagree.

Option A has real costs, but they are the costs of the pull model, not failures of it. A poll delay of about one second is fine for a scheduled job system. Empty polls are cheap. The claim load grows with the worker count, and the [Distributed Engine Roadmap](/architecture/distributed-engine/) partitions the poll when the fleet gets large.

## Decision

ThorQ uses the pull model. Workers claim jobs from the database. No dispatcher sends a job to a worker.

Each worker claims a batch sized to its free capacity. `SKIP LOCKED` gives each worker a disjoint batch. See [Job Distribution](/tech-design/job-distribution/) for the claim query and the balance behavior.

## Consequences

**Good**

- The distribution path has no single point of failure. The database is the one store, and it is already there.
- The claim is exactly-once by construction, through `SKIP LOCKED` and the `status` gate.
- A crash recovers from the same store, through the worker lease. See [Worker Management](/tech-design/worker-management/).
- An operator scales the fleet by starting more workers. No part needs a change.

**Costs**

- A job waits up to one poll interval, about one second.
- Idle workers run empty polls. `SKIP LOCKED` keeps them safe, but they are wasted work.
- The claim load grows with the worker count, not the job count.
- The pull model needs a bounded-batch claim to balance the load. The current build does not use `LIMIT` yet. See [Job Distribution](/tech-design/job-distribution/) for this gap.
- The model gives no sticky routing. A job cannot be pinned to a chosen worker. Jobs are symmetric, so this is acceptable.

## Links

- [Job Distribution](/tech-design/job-distribution/) — the claim query and the balance behavior.
- [Tech Design overview](/tech-design/overview/) — the delivery guarantee this decision serves.
- [Worker Management](/tech-design/worker-management/) — the lease that recovers a claimed job.
- [Distributed Engine Roadmap](/architecture/distributed-engine/) — the plan to partition the poll at scale.
