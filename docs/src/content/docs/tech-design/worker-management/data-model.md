---
title: The worker_nodes Table
description: Every column ThorQ stores for a worker, and the lease columns it adds to the jobs table.
---

ThorQ stores every worker as one row in the `worker_nodes` table. This table is new. Worker Management adds it. For the `jobs` table, see [Job Management](/tech-design/job-management/data-model/).

## Columns

| Column | Type | Purpose |
|---|---|---|
| `id` | TEXT | The worker's unique ID. The worker builds it at startup. |
| `hostname` | TEXT | The machine that runs the worker. |
| `state` | TEXT | The worker's state: `active`, `draining`, or `stopped`. |
| `capacity` | INT | The most jobs this worker runs at the same time. |
| `started_at` | TIMESTAMPTZ | The time the worker process started. |
| `last_heartbeat_at` | TIMESTAMPTZ | The time of the worker's last heartbeat. |

:::note
The `dead` state is not a stored value. The reaper infers it when a worker's heartbeat is stale. The stored states are `active`, `draining`, and `stopped`.
:::

## The lease columns on the jobs table

Worker Management also adds two columns to the `jobs` table. They tie a job to the worker that holds it.

| Column | Type | Purpose |
|---|---|---|
| `locked_by` | TEXT | The ID of the worker that holds the job. It matches `worker_nodes.id`. |
| `locked_at` | TIMESTAMPTZ | The time the worker claimed the job. |

Read next: **[Architecture](/tech-design/worker-management/architecture/)**.
