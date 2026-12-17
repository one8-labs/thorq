---
title: Operations
description: The five Job Management endpoints and the cost of each.
---

Each operation is one endpoint. Each endpoint is a thin layer over one service.

| Operation | Method and path | Legal from | Result |
|---|---|---|---|
| Create | `POST /create-job` | — | A new job in `pending`. |
| Retrieve | `GET /jobs/:id` | any state | The full job. |
| Inspect | `GET /jobs?status=&queue_id=` | any state | A page of jobs. |
| Cancel | `POST /jobs/:id/cancel` | `pending` | The job moves to `canceled`. |
| Retry | `POST /jobs/:id/retry` | `failed`, `dead` | The job moves to `pending`. |

:::note
Retrieve and Inspect only read data. They never change a job's state. For this reason, they cannot cause the race that [The Safe State Change](/tech-design/job-management/safe-state-changes/) solves.
:::

## Cost Of Each Operation

The operations have very different costs. The design treats each one by its cost.

- **Retrieve** reads one row by its primary key. This read is fast and cheap.

  **Takeaway:** Retrieve needs no cache and no special index. Do not add one.

- **Inspect** reads many rows by `status` and `queue_id`. During a backlog, the count of `pending` jobs can be very large.

  **Takeaway:** the risk is an unlimited result size, not a slow query. Inspect must use a page limit and an index on `(status, queue_id)`.

- **Cancel and Retry** each change one row. The change is small and fast.

  **Takeaway:** the cost here is correctness, not load. The hard part is the race, not the request rate.

Read next: **[The jobs Table](/tech-design/job-management/data-model/)**.
