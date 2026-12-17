---
title: Trade-offs & Gaps
description: The design decisions behind Worker Management and what the design does not do.
---

## Trade-offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| Reclaim on two signals, lease plus heartbeat | Reclaim on the expired lease alone | A long job can expire its lease while its worker is alive | A second table read, `worker_nodes`, on each reaper pass |
| A fencing compare-and-set on `locked_by` | Trust the heartbeat timing to be right | A late worker can wake after a reclaim and must not double-commit | A reclaimed-then-returned worker wastes the work it already did |
| The heartbeat runs on its own timer | The heartbeat rides on the claim loop | A slow claim must not make a live worker look dead | One more periodic task in each worker process |
| Any worker runs the reaper | One elected leader runs the reaper | `SKIP LOCKED` makes concurrent reapers safe, so no leader election is needed | Each worker runs its own reaper scan, which repeats cheap work |
| Workers self-govern capacity | A central scheduler assigns jobs to workers | Workers are symmetric, so there is no scheduler to build | No global fairness — a fast worker takes more jobs than a slow one |

## Known gaps and non-goals

- **No central scheduler.** The design does not assign a job to a named worker. Workers pull jobs with `SKIP LOCKED`.
- **No autoscaling.** An operator manages capacity by starting and stopping worker processes. The system does not scale itself.
- **Registry cleanup is a janitor task.** A separate task removes `stopped` and long-dead rows. It is not real-time.
- **Needs the lease and the registry first.** Worker Management depends on [Distributed Engine Roadmap](/architecture/distributed-engine/) Phase 2 and Phase 5.

## Where this fits

Worker Management has one hard problem, and two signals plus one guard solve it. The reaper reclaims a job only when the lease is expired and the heartbeat is stale. The [fencing guard](/tech-design/worker-management/failure-detection/) then makes a wrong death-call safe. This uses the same compare-and-set idea that [Job Management](/tech-design/job-management/safe-state-changes/) and [Queue Management](/tech-design/queue-management/) build on: one shared store, read by every worker, with the database as the one arbiter.
