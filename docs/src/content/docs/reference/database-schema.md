---
title: Database Schema
description: The PostgreSQL tables ThorQ uses — queues, jobs, and job_attempts.
---

ThorQ stores queues and jobs in three tables. When you start the server, ThorQ creates these tables automatically through TypeORM. This page documents the schema as originally defined in `docs/sql/thorq.sql`.

:::note
The running schema is managed by the TypeORM entities in `src/entities/`. Column names match the SQL below (snake_case), so an existing PostgreSQL database stays compatible.
:::

## `queues`

A queue is a named group for jobs.

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` | Primary key. |
| `name` | `TEXT` | Unique, required. |
| `concurrency` | `INT` | Default `10`. |
| `rate_per_sec` | `DOUBLE PRECISION` | Target rate for the queue. |
| `created_at` | `TIMESTAMPTZ` | Default `now()`. |

## `jobs`

A job is one unit of scheduled work.

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` | Primary key. |
| `queue_id` | `BIGINT` | References `queues(id)`. |
| `job_type` | `TEXT` | `api_call`, `py_fn_call`, or `js_fn_call`. |
| `payload` | `JSONB` | The data the job needs. |
| `priority` | `INT` | Default `0`. Higher runs first. |
| `status` | `TEXT` | Default `pending`. |
| `run_at` | `TIMESTAMPTZ` | When the job should run (UTC). |
| `inserted_at` | `TIMESTAMPTZ` | Default `now()`. |
| `updated_at` | `TIMESTAMPTZ` | Default `now()`. |
| `attempts` | `INT` | Default `0`. |
| `max_attempts` | `INT` | Default `25`. |
| `last_error` | `TEXT` | Reason for the last failure. |
| `timeout_sec` | `INT` | Default `300`. |
| `idempotency_key` | `TEXT` | Unique. Stops duplicate jobs. |
| `tenant_id` | `TEXT` | Identifies the owner of the job. |

## `job_attempts`

A record of each execution attempt for a job.

| Column | Type | Notes |
|---|---|---|
| `id` | `BIGSERIAL` | Primary key. |
| `job_id` | `BIGINT` | References `jobs(id)`, cascade delete. |
| `started_at` | `TIMESTAMPTZ` | Default `now()`. |
| `finished_at` | `TIMESTAMPTZ` | When the attempt ended. |
| `success` | `BOOLEAN` | Whether the attempt succeeded. |
| `error` | `TEXT` | Error from the attempt. |

## Full SQL

```sql
CREATE TABLE queues (
    id            BIGSERIAL PRIMARY KEY,
    name          TEXT UNIQUE NOT NULL,
    concurrency   INT NOT NULL DEFAULT 10,
    rate_per_sec  DOUBLE PRECISION,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
    id               BIGSERIAL PRIMARY KEY,
    queue_id         BIGINT NOT NULL REFERENCES queues(id) ON DELETE RESTRICT,
    job_type         TEXT NOT NULL,
    payload          JSONB NOT NULL,
    priority         INT NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'pending',
    run_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    inserted_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts         INT NOT NULL DEFAULT 0,
    max_attempts     INT NOT NULL DEFAULT 25,
    last_error       TEXT,
    timeout_sec      INT NOT NULL DEFAULT 300,
    idempotency_key  TEXT,
    tenant_id        TEXT,
    UNIQUE (idempotency_key)
);

CREATE TABLE job_attempts (
    id           BIGSERIAL PRIMARY KEY,
    job_id       BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    success      BOOLEAN,
    error        TEXT
);
```

:::note
The `job_attempts` table is defined in the schema but is not yet written to by the worker. See the [Distributed Engine Roadmap](/architecture/distributed-engine/) for the retry and dead-letter work that will use it.
:::
