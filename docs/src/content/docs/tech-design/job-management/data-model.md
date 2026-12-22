---
title: The jobs Table
description: Every column ThorQ stores for a job, and the job status values.
---

ThorQ stores every job as one row in the `jobs` table. The columns below hold the full state of one job. For the complete SQL, see the [Database Schema](/reference/database-schema/).

## Columns today

| Column | Type | Purpose |
|---|---|---|
| `id` | BIGINT | The job's unique ID. |
| `queue_id` | BIGINT | The queue that owns the job. |
| `job_type` | TEXT | The kind of job: `api_call`, `py_fn_call`, or `js_fn_call`. |
| `payload` | JSONB | The data the job needs to run. |
| `priority` | INT | The run order. A higher number runs first. |
| `status` | TEXT | The job's state in its lifecycle. |
| `run_at` | TIMESTAMPTZ | The time to run the job, in UTC. |
| `inserted_at` | TIMESTAMPTZ | The time the job was created. |
| `updated_at` | TIMESTAMPTZ | The time of the last change. |
| `attempts` | INT | The count of run attempts so far. |
| `max_attempts` | INT | The most attempts before the job becomes `dead`. |
| `last_error` | TEXT | The reason for the last failure. |
| `timeout_sec` | INT | The most seconds one run can take. |
| `idempotency_key` | TEXT | A unique key that stops a duplicate job. |
| `tenant_id` | TEXT | The owner of the job. |

## Columns this design adds

Job Management and its related phases add two columns for the lease:

| Column | Type | Purpose |
|---|---|---|
| `locked_by` | TEXT | The ID of the worker that holds the job. See [Worker Management](/tech-design/worker-management/). |
| `locked_at` | TIMESTAMPTZ | The time the worker claimed the job. |

## The status values

The `status` column holds one value at a time. It is the job's place in [the lifecycle](/tech-design/job-management/lifecycle/).

| Value | Meaning | Built? |
|---|---|---|
| `pending` | The job waits for a worker. | Built |
| `executing` | A worker runs the job now. | Built |
| `executed` | The job ended with no error. | Built |
| `failed` | Legacy. Only rows from before automatic retries have it. A failed run now goes back to `pending`. | Legacy |
| `canceled` | A user canceled the job before it ran. | Built |
| `dead` | The job used all its attempts. | Built |

:::note
The Type column shows the canonical types from the [Database Schema](/reference/database-schema/). The current build uses portable types, so the same entities run on PostgreSQL and SQLite. It stores `payload` as text and times without a time zone. See the [Tech Design overview](/tech-design/overview/) trade-offs for why.
:::

Read next: **[Architecture](/tech-design/job-management/architecture/)**.
