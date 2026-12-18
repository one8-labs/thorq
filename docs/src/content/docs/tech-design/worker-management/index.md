---
title: Worker Management
description: Register workers, track heartbeats, reclaim a dead worker's jobs, and manage capacity.
---

:::note
The worker registry, the heartbeat, the lease, and the reaper are all built. A worker registers itself in the `worker_nodes` table at startup, updates its heartbeat on its own timer, and sets its state to `stopped` on a clean shutdown. `GET /workers` lists the fleet. Every claimed job carries a lease, and a reaper reclaims a dead worker's leases. See [Lease & Reaper](/tech-design/lease-and-reaper/) for how.
:::

Worker Management is the set of operations that track the worker processes. It registers them, reads their heartbeats, and manages their capacity. This section describes each operation and the one problem that makes the design hard. For the claim loop that each worker runs, read the [Tech Design overview](/tech-design/overview/).

## The One Hard Problem

A worker is a process. A process can stop at any moment. It can crash, lose power, or lose the network.

> **Tell a dead worker apart from a slow worker. Reclaim the jobs of a worker that died. Never take a job from a worker that is only slow.**

A worker claims a job and sets it to `executing`. Then the worker goes quiet. Two causes look the same from outside. The worker may be dead. Or the worker may be busy with a long job or a garbage-collection pause.

If the system reclaims too early, two workers run the same job. If it reclaims too late, the job stalls. This one judgment shapes the whole design. If you read one page, read [Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/).

## Requirements

**Functional**

- **Register** a worker when its process starts.
- **Heartbeat** — each worker reports that it is alive on a fixed interval.
- **Reclaim** the jobs of a worker that stopped reporting.
- **Manage capacity** — set how many jobs one worker runs at the same time.
- **Inspect** the fleet — read which workers are alive and what they run.

**Non-functional**

1. **No double commit.** A reclaimed job is committed by one worker only.
2. **Correct detection.** Reclaim a dead worker's jobs. Tolerate a slow worker.
3. **Prompt detection.** A dead worker's jobs return to `pending` within a bounded time.
4. **Self-healing.** A restarted worker registers again with no manual step.

NFR 2 and NFR 3 pull against each other. Fast reclaim raises the risk of reclaiming a slow worker. The design solves both with two signals and one guard.

## In This Section

Read the pages in this order:

1. **[Worker States](/tech-design/worker-management/states/)** — the states a worker moves through, and the rules for each move.
2. **[Operations](/tech-design/worker-management/operations/)** — the five operations and the read cost that shapes them.
3. **[The worker_nodes Table](/tech-design/worker-management/data-model/)** — every column ThorQ stores for a worker.
4. **[Architecture](/tech-design/worker-management/architecture/)** — the registry, the reaper, and the jobs table.
5. **[Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/)** — the two signals and the one guard.
6. **[Trade-offs & Gaps](/tech-design/worker-management/trade-offs/)** — the design decisions and what the design does not do.
