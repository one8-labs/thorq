---
title: The queues Table
description: Every column ThorQ stores for a queue, including its settings and its control state.
---

ThorQ stores every queue as one row in the `queues` table. The columns below hold the queue's settings and its control state. For the complete SQL, see the [Database Schema](/reference/database-schema/).

## Columns today

| Column | Type | Purpose |
|---|---|---|
| `id` | BIGINT | The queue's unique ID. |
| `name` | TEXT | The queue's name. The name is unique. |
| `concurrency` | INT | The most jobs this queue runs at the same time. |
| `rate_per_sec` | DOUBLE PRECISION | The most jobs per second for this queue. |
| `created_at` | TIMESTAMPTZ | The time the queue was created. |

## Columns this design adds

| Column | Type | Purpose |
|---|---|---|
| `state` | TEXT | The control state: `active`, `paused`, `draining`, or `archived`. |
| `priority` | INT | The run order against other queues. A higher number runs first. |

:::note
The worker stores `concurrency` and `rate_per_sec` today, but it does not enforce them yet. The claim starts to read them in [Distributed Engine](/architecture/distributed-engine/), Phase 4.
:::

Read next: **[Architecture](/tech-design/queue-management/architecture/)**.
