---
title: Create a queue
description: POST /create-queue — make a new queue to hold jobs.
---

<div class="api-endpoint"><span class="api-method api-method--post">POST</span><code>/create-queue</code></div>

Makes a new queue. You need the queue's ID to create a job on it.

## Request body

| Field | Type | Required | Description |
|---|---|---|---|
| `name` | string | Yes | A unique name for the queue. |
| `concurrency` | integer | No | The most jobs from this queue to run at the same time. Must be more than `0`. The default value is `10`. |
| `rate_per_sec` | number | No | The most jobs from this queue to start each second. Must be more than `0`. The default value is `100`. |

:::caution
ThorQ stores `concurrency` and `rate_per_sec`, but no worker reads them yet. Each worker uses its own limit of 100 jobs at the same time. See the [Build Log](/build-log/).
:::

## Request

```bash
curl -X POST http://localhost:3000/create-queue \
    -H "Content-Type: application/json" \
    -d '{ "name": "emails", "concurrency": 10, "rate_per_sec": 50 }'
```

## Responses

**`200 OK`** — ThorQ made the queue.

```json
{ "queue_id": 1 }
```

**`400 Bad Request`** — a field failed validation.

```json
{
    "success": false,
    "error": "name: Required"
}
```

**`500 Internal Server Error`** — a queue with this name already exists.

```json
{
    "success": false,
    "error": "SqliteError: UNIQUE constraint failed: queues.name"
}
```

:::caution
A duplicate `name` gives `500`, not `409`, and the `error` field shows the database error. This is a known defect. Check for the name before you send the request again.
:::
