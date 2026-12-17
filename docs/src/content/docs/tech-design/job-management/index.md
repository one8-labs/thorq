---
title: Job Management
description: Create, retrieve, inspect, cancel, and retry a job, and the one race the design must win.
---

:::caution
This section is a design proposal. The system has the Create operation today. The Retrieve, Inspect, Cancel, and Retry operations are not built yet. This section is the plan for them.
:::

Job Management is the set of operations that act on one job. A user creates a job, reads it, cancels it, or retries it. This section describes each operation and the one problem that makes the design hard. For the worker that runs the jobs, read the [Tech Design overview](/tech-design/overview/).

## The One Hard Problem

Four of the operations are simple. Create writes a row. Retrieve and Inspect read a row. Two operations are not simple:

> **Change a job's state from the outside — cancel it or retry it — without a collision with the worker that may change the same job's state at the same moment.**

A user can send a cancel request for a job at the same second that a worker claims that job to run it. Only one of these two actions can win. The job cannot run and be canceled at the same time. This one race controls the whole design. If you read one page, read [The Safe State Change](/tech-design/job-management/safe-state-changes/).

## Requirements

**Functional**

- **Create** a job on a queue with a `run_at` time.
- **Retrieve** one job by its ID.
- **Inspect** many jobs with a filter on `status` and `queue_id`.
- **Cancel** a job that has not started.
- **Retry** a job that failed or that reached the dead state.

**Non-functional**

1. **No double run.** The system must never run a job that a user canceled. The system must never cancel a job that is already running.
2. **No double retry.** A retry of a job must not make two copies of that job run.
3. **Bounded reads.** An Inspect request must not return an unlimited number of rows.
4. **Safe to repeat.** A user can send the same cancel or retry request two times with no extra effect.

NFR 1 and NFR 2 are the same problem in two forms. The design solves both with one mechanism.

## In This Section

Read the pages in this order:

1. **[Job Lifecycle](/tech-design/job-management/lifecycle/)** — the states a job moves through, and the rules for each move.
2. **[Operations](/tech-design/job-management/operations/)** — the five endpoints and the cost of each.
3. **[The jobs Table](/tech-design/job-management/data-model/)** — every column ThorQ stores for a job.
4. **[Architecture](/tech-design/job-management/architecture/)** — the read path, the state-change path, and the worker.
5. **[The Safe State Change](/tech-design/job-management/safe-state-changes/)** — the one mechanism that wins the race.
6. **[Trade-offs & Gaps](/tech-design/job-management/trade-offs/)** — the design decisions and what the design does not do.
