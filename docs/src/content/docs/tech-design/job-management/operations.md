---
title: Operations
description: The five Job Management endpoints and the cost of each.
---

Each operation is one endpoint. Each endpoint is a thin layer over one service.

| Operation | Method and path | Legal from | Result |
|---|---|---|---|
| Create | `POST /create-job` | — | A new job in `pending`. |
| Retrieve | `GET /jobs/:id` | any state | The full job. |
| Inspect | `GET /jobs?status=&queue_id=&limit=&cursor=` | any state | A page of jobs, newest first. |
| Cancel | `POST /jobs/:id/cancel` | `pending` | The job moves to `canceled`. |
| Retry | `POST /jobs/:id/retry` | `failed`, `dead` | The job moves to `pending`. |

## Responses

| Operation | Success | Errors |
|---|---|---|
| Retrieve | `200` and the job. | `404` if no job has the ID. `400` if the ID is not a positive number. |
| Inspect | `200` and `{ "jobs": [...], "next_cursor": <id or null> }`. | `400` for an unknown `status` or a `limit` more than `100`. |
| Cancel | `200` and the job, now `canceled`. A second cancel of a `canceled` job also gives `200`. | `409` if the job is in any other state. `404` if no job has the ID. |
| Retry | `200` and the job, now `pending`, with `attempts` set to `0`. | `409` if the job is not `failed` or `dead`. `404` if no job has the ID. |

A `409` response names the job's current state in the `error` field, for example `job 2 is dead, only a pending job can be canceled`.

## Paging

Inspect returns jobs newest first, ordered by `id`. Use these query fields:

- `limit`: the page size. The default value is `50`. The maximum value is `100`.
- `cursor`: the `next_cursor` value from the last page. Leave it out for the first page.

When `next_cursor` is `null`, there are no more pages.

The cursor is a job ID, not a page number. The next page starts after that ID. So a new job that arrives while you read does not move the rows on your next page. An offset page does not give this.

:::note
Retrieve and Inspect only read data. They never change a job's state. For this reason, they cannot cause the race that [The Safe State Change](/tech-design/job-management/safe-state-changes/) solves.
:::

## Cost Of Each Operation

The operations have very different costs. The design treats each one by its cost.

- **Retrieve** reads one row by its primary key. This read is fast and cheap.

  **Takeaway:** Retrieve needs no cache and no special index. Do not add one.

- **Inspect** reads many rows by `status` and `queue_id`. During a backlog, the count of `pending` jobs can be very large.

  **Takeaway:** the risk is an unlimited result size, not a slow query. Inspect uses a page limit of at most 100 and an index on `(status, queue_id, id)`. The `id` column in the index serves the cursor and the sort order.

- **Cancel and Retry** each change one row. The change is small and fast.

  **Takeaway:** the cost here is correctness, not load. The hard part is the race, not the request rate.

Read next: **[The jobs Table](/tech-design/job-management/data-model/)**.
