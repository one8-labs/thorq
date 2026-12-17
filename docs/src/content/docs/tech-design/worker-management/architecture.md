---
title: Architecture
description: The worker registry, the reaper, and the jobs table, and why the reaper is the only reclaimer.
---

Worker Management has three parts. The workers report their life through the registry. The reaper reads the registry and the job leases together. The jobs table holds the lease that ties a job to the worker that claimed it.

```
   Operator
      │ Inspect / Set capacity
      ▼
 ┌──────────────────┐       ┌────────────────────┐
 │  Worker fleet     │       │  worker_nodes table │
 │  active workers:  │       │  id, hostname,      │
 │   - register      │ ───▶  │  last_heartbeat_at, │
 │   - heartbeat     │       │  capacity, state    │
 │   - run jobs      │       └─────────┬──────────┘
 └──────────────────┘                  │ reads heartbeats
                                        ▼
                               ┌────────────────────┐
                               │   Reaper            │
                               │  reclaims jobs of   │
                               │  dead workers       │
                               └─────────┬──────────┘
                                         │ resets leases
                                         ▼
                                   ┌───────────┐
                                   │ jobs table │
                                   └───────────┘
```

The reaper is the only part that reclaims a lease. It does so only on two signals. This keeps the reclaim decision in one place.

## Components, And Why Each Is Separate

| Component | What it does | Why it is not part of its neighbor |
|---|---|---|
| **`worker_nodes` registry** | Hold one row per worker with its last heartbeat and capacity. | A shared table is the only way the fleet sees which workers are alive. Per-worker memory cannot see other workers. |
| **Heartbeat writer** (in each worker) | Update `last_heartbeat_at` on its own timer. | It runs on a separate timer from the claim loop. A slow claim must not delay the heartbeat, or a live worker looks dead. |
| **Reaper** | Reclaim the jobs of a dead worker. | It is a fleet-wide duty, gated on two signals. It must not sit inside the claim, where a worker could reclaim its own in-flight jobs. |
| **Fencing guard** (on the final job update) | Stop a late worker from committing a job it lost. | It is a compare-and-set on `locked_by`. It makes a wrong death-call safe, which heartbeat timing alone cannot. |
| **Capacity control** | Set each worker's max in-flight jobs. | It is an operator and config concern. It is off the claim hot path, so it must not add work to each tick. |

Read next: **[Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/)**.
