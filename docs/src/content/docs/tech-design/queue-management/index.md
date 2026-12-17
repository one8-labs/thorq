---
title: Queue Management
description: Create a queue, set its priority, and control its state, and how a change reaches every worker.
---

:::caution
This section is a design proposal. The system has the Create operation today. The Configure, Pause, Resume, and Drain operations are not built yet. This section is the plan for them.
:::

Queue Management is the set of operations that act on a queue. An operator creates a queue, sets its priority, and controls its state. This section describes each operation and the one problem that makes the design hard. For the operations that act on one job, read [Job Management](/tech-design/job-management/).

## The One Hard Problem

Create is simple. It writes one row. The hard part of Queue Management is what happens after a queue exists:

> **A queue's settings control how the worker runs jobs. Every worker reads these settings on every poll tick. An operator change, such as a pause, must reach every worker and take effect fast.**

An operator pauses a busy queue to stop an incident. The pause must stop new jobs on that queue, across the whole worker fleet, within about one second. A worker that holds a stale copy of the settings would keep running the paused queue. This one requirement shapes the whole design. If you read one page, read [The Settings Reach Every Claim](/tech-design/queue-management/settings-propagation/).

## Requirements

**Functional**

- **Create** a queue with a name, a concurrency limit, and a rate limit.
- **Configure** a queue: change its priority, its concurrency, or its rate.
- **Control the state** of a queue: pause it, resume it, or drain it.
- **Inspect** a queue: read its settings and its current state.

**Non-functional**

1. **Prompt control.** A state change, such as a pause, takes effect on every worker within about one poll interval.
2. **Consistent control.** Every worker uses the same queue settings at the same time. No worker runs a paused queue.
3. **Safe pause.** A pause stops new jobs. It does not stop a job that already runs.
4. **Low read cost.** The worker reads queue settings often. The read must stay cheap.

NFR 1, NFR 2, and NFR 4 pull against each other. Fresh settings on every worker usually cost more reads. The design shows why, for this system, they do not have to.

## In This Section

Read the pages in this order:

1. **[Queue States](/tech-design/queue-management/states/)** — the states a queue moves through, and the rules for each move.
2. **[Operations](/tech-design/queue-management/operations/)** — the six endpoints and the read cost that shapes them.
3. **[The queues Table](/tech-design/queue-management/data-model/)** — every column ThorQ stores for a queue.
4. **[Architecture](/tech-design/queue-management/architecture/)** — the control plane, the data plane, and the one shared table.
5. **[The Settings Reach Every Claim](/tech-design/queue-management/settings-propagation/)** — the one mechanism that makes a pause prompt.
6. **[Trade-offs & Gaps](/tech-design/queue-management/trade-offs/)** — the design decisions and what the design does not do.
