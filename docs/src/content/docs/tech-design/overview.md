---
title: Tech Design
description: The architecture of ThorQ as a distributed job processing engine — the delivery guarantee, the planes, and the trade-offs behind them.
---

ThorQ is a distributed job processing engine. It accepts jobs, holds them with durability, and runs them across many worker processes and machines. It is the kind of system that BullMQ, Sidekiq, Celery, and Amazon SQS are. ThorQ builds its own queue management and worker execution on top of PostgreSQL, so it needs no separate message broker.

This page is the architecture overview. It states the one guarantee the whole product is built around, maps the production capabilities to the parts that deliver them, and links to the detailed design of each part. Read it first, then follow the links.

:::caution
This document describes the target architecture. The system runs jobs today with a safe claim and delayed execution. The reliability parts — leases, retries, dead-letter queues, and worker health — are designed, not yet built. Each capability below shows its build status and links to its design.
:::

## The One Guarantee That Shapes Everything

A CRUD service writes rows and reads them back. A job processing engine makes a promise that is much harder to keep:

> **Deliver every job to one worker, and run it to completion exactly once, even when workers crash and many machines compete for the same jobs.**

True exactly-once delivery is not possible in a distributed system. A worker can run a job and then die before it records the result. So ThorQ makes the guarantee the way production systems do. It delivers each job at least once, and it makes job execution idempotent. At-least-once delivery plus idempotency gives an exactly-once effect.

Every design choice below serves this one guarantee. The claim makes delivery go to one worker. The lease and the heartbeat recover a job from a dead worker. The retry and the dead-letter queue handle a job that keeps failing. The idempotency key stops a repeat from causing a repeat effect. If you read one section, read [The delivery guarantee](#component-deep-dive-the-delivery-guarantee).

## Production Capabilities

ThorQ is an infrastructure product, not a background-job library. These are the capabilities it targets. Each one links to its design and shows what is built today.

| Capability | How ThorQ delivers it | Status | Design |
|---|---|---|---|
| Concurrent job execution | `SKIP LOCKED` claim plus a per-worker concurrency cap | Built | [The claim](#component-deep-dive-the-delivery-guarantee) |
| Multiple worker processes and machines | Stateless workers that all claim from one PostgreSQL | Designed | [Distributed Engine](/architecture/distributed-engine/) |
| Reliable job delivery | A lease on each claimed job, reclaimed if the worker dies | Designed | [Worker Management](/tech-design/worker-management/) |
| Automatic retries with backoff | A failed job returns to `pending` with a later `run_at` | Designed | [Distributed Engine](/architecture/distributed-engine/) |
| Idempotent job processing | A unique idempotency key per job | Partial | [Job Management](/tech-design/job-management/) |
| Job scheduling and delayed execution | A `run_at` time on each job, claimed when due | Built | [The claim](#component-deep-dive-the-delivery-guarantee) |
| Dead-letter queues | A `dead` state for a job that uses all its attempts | Designed | [Distributed Engine](/architecture/distributed-engine/) |
| Worker health monitoring | A worker registry with heartbeats | Designed | [Worker Management](/tech-design/worker-management/) |
| Horizontal scaling | Add worker machines. The claim keeps them safe | Designed | [Distributed Engine](/architecture/distributed-engine/) |
| Observability and operational controls | Structured logs now. Metrics and queue controls next | Partial | [Queue Management](/tech-design/queue-management/) |

## Requirements

**Functional**

- Accept a job on a queue with a `run_at` time.
- Run a job at its scheduled time as one of three types: an HTTP call, a Node.js script, or a Python script.
- Record the outcome of each job.
- Let an operator control queues and inspect jobs and workers.

**Non-functional**

1. **At-least-once delivery.** The system runs every job at least once. A worker crash does not lose a job.
2. **Exactly-once effect.** A repeat run does not cause a repeat effect, because job execution is idempotent.
3. **Horizontal scale.** An operator adds throughput by adding stateless worker machines.
4. **Fault isolation.** A slow or hanging job does not block job ingestion. A crash does not corrupt the queue.
5. **Operability.** The system gives structured logs, metrics, and controls to pause, drain, and reconfigure queues.

NFR 1 and NFR 3 are the hard pair. More machines means more claimants for the same jobs. The claim must stay correct as the fleet grows.

## Workload And Scaling

ThorQ scales out, not up. Its numbers show where the limit sits.

- **Throughput per worker.** One worker runs up to 100 jobs at once (`p-limit(100)`). With an average job of about 300ms, one worker runs about 330 jobs per second.

  **Takeaway:** a worker is not the ceiling. An operator adds workers to add throughput, so the claim under contention is the scaling-critical path, not the HTTP API.

- **The claim is the shared bottleneck.** Every worker runs the claim query every second. The query reads the `jobs` table by `(status, run_at)`.

  **Takeaway:** at large scale, this one index and this one query decide throughput. The [Distributed Engine](/architecture/distributed-engine/) roadmap partitions the poll across workers when this limit is reached, so no new broker is needed first.

- **Storage is not the limit.** A job row is a few hundred bytes plus its payload. A million jobs is low hundreds of megabytes.

  **Takeaway:** the cost at scale is index health as rows churn from `pending` to `executed`, not disk space.

## Architecture

ThorQ has three parts. The control plane accepts and manages work. The data plane runs it. PostgreSQL holds the state and acts as the broker between them.

```
          clients / operators
                  │
       ┌──────────┴──────────┐
       ▼                     ▼
 ┌───────────┐         ┌───────────┐
 │ API node  │  ...    │ API node  │      control plane: ingest + manage
 └─────┬─────┘         └─────┬─────┘
       └──────────┬──────────┘
                  ▼
        ┌───────────────────┐
        │    PostgreSQL      │           broker + source of truth
        │  queues · jobs ·   │           (state every node shares)
        │  workers           │
        └───────────────────┘
                  ▲
       ┌──────────┴──────────┐
       ▼                     ▼
 ┌───────────┐         ┌───────────┐
 │  worker    │  ...    │  worker    │     data plane: claim + execute
 │  machine   │         │  machine   │
 └───────────┘         └───────────┘
```

PostgreSQL is the center on purpose. It is the broker, the scheduler, and the source of truth in one store. Every API node and every worker machine shares one copy of the state. No node holds state that another node cannot see. This is what lets a worker crash with no data loss and lets an operator add a worker with no coordination step.

### Components, And Why Each Is Separate

| Component | What it does | Why it is not part of its neighbor |
|---|---|---|
| **Control plane** (API nodes) | Accept jobs. Manage queues. Serve reads. | Kept off the execution path, so a backlog of running jobs does not slow job ingestion. The system keeps accepting work while it runs work. |
| **Data plane** (worker machines) | Claim due jobs and run them. | Stateless and symmetric. Any worker can run any job, so an operator adds or removes a machine with no reassignment. |
| **PostgreSQL** (broker + store) | Hold queues, jobs, and worker state. Arbitrate the claim. | The one shared store. It is where the claim lock lives, so the database — not application code — decides which worker gets a job. |
| **Job processors** (per type) | Run one job type: an HTTP call or a script. | Held outside the claim transaction, so a slow job does not hold a row lock and block every other worker's claim. |

## Component Deep-Dive: The Delivery Guarantee

This section is the reason for the product. The guarantee is a chain. Each link closes one way a job can be lost or run twice.

### Link one — the claim delivers a job to one worker

The worker claims due jobs inside a transaction every second:

```sql
SELECT * FROM jobs
WHERE status = 'pending' AND run_at <= now()
ORDER BY priority DESC, run_at ASC
FOR UPDATE SKIP LOCKED;
```

Then it sets the claimed rows to `executing` and commits. `FOR UPDATE` locks each row the worker reads. `SKIP LOCKED` makes a second worker skip a locked row instead of waiting for it. So two workers that poll the same second never claim the same job. This is the primitive that BullMQ-class systems and Oban, River, and Que all build on.

The processor runs after the commit, not inside the transaction. The lock window stays at a few microseconds, so a 30-second job does not block the fleet's claim scans.

### Link two — the lease recovers a job from a dead worker

A claim alone is not reliable. A worker can crash while a job is `executing`, and the job would stay stuck. So each claim stamps the job with the worker's ID and the claim time. This is a lease. A reaper reclaims a job when its lease is expired and the owning worker's heartbeat is stale. The job returns to `pending` and another worker runs it. This is at-least-once delivery. See [Worker Management](/tech-design/worker-management/).

### Link three — retries and the dead-letter queue handle a job that fails

A job that fails returns to `pending` with a later `run_at`. The delay grows with each attempt, which is exponential backoff. A job that uses all its attempts moves to `dead`. The dead-letter queue is the set of `dead` jobs, kept for an operator to inspect and retry. See the [Distributed Engine](/architecture/distributed-engine/) roadmap, Phase 3.

### Link four — idempotency makes a repeat safe

At-least-once delivery means a job can run more than once. A job that charges a card twice is a bug. So each job carries an idempotency key. The design makes the effect happen once even if the run happens twice. At-least-once delivery plus an idempotent effect is the exactly-once promise the product makes.

:::note
Every contested write in ThorQ uses the same method: a conditional update that changes a row only if the row is still in the state the writer expects. The claim, the lease reclaim, a job cancel, and a worker's final commit all gate on the expected state. The database picks one winner each time. [Job Management](/tech-design/job-management/safe-state-changes/) shows this method in full.
:::

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| PostgreSQL as broker and store | A dedicated broker, such as Redis or Kafka | One store holds the state, the schedule, and the lock, so there is no second system to run and keep consistent | Per-worker query cost grows with the fleet, and workers poll even when the queue is idle |
| At-least-once delivery plus idempotency | Aim for true exactly-once delivery | True exactly-once is not possible across a crash, so this is the honest and standard guarantee | The job author must make each job idempotent, not only the engine |
| Poll with `SKIP LOCKED` | Push jobs to workers from the broker | No broker to run, and the claim stays correct as the fleet grows | A one-second poll delay, and empty polls on an idle queue |
| Stateless, symmetric workers | A scheduler that assigns jobs to named workers | An operator scales by adding a machine, with no reassignment step | No global fairness — a fast worker takes more jobs than a slow one |
| Run job code in-process on the worker | A sandbox or container per job | The simplest execution path, with no isolation layer to build | A job can read the host environment or crash the worker, so the input must be trusted |

## Build Status

The product vision above is the target. The current system is the first slice of it.

- **Built today:** the `SKIP LOCKED` claim, per-worker concurrency, and delayed execution by `run_at`.
- **Designed next, in order:** split the API and worker processes, then leases and a reaper, then retries and the dead-letter queue, then per-queue concurrency and rate, then the worker registry and read APIs.

The [Distributed Engine Roadmap](/architecture/distributed-engine/) holds the full phase plan. The reliability links of the guarantee — the lease, the retry, and the dead-letter queue — are the next work, because they are what turn a working scheduler into a reliable engine.

## Summary

ThorQ is a distributed job processing engine with one guarantee at its center: run every job to completion exactly once in effect, across many machines, through crashes and retries. The guarantee is a chain. The claim delivers a job to one worker. The lease recovers a job from a dead worker. The retry and the dead-letter queue handle a job that fails. The idempotency key makes a repeat run cause no repeat effect. PostgreSQL holds the whole chain in one shared store, so a worker can crash with no data loss and an operator can scale out with no coordination. Read the [Distributed Engine Roadmap](/architecture/distributed-engine/) for the plan that builds the rest of the chain.
