---
title: Create a job
description: POST /create-job — add a job to a queue, to run now or at a set time.
---

<div class="api-endpoint"><span class="api-method api-method--post">POST</span><code>/create-job</code></div>

Adds a job to a queue in the `pending` state. A worker that handles the `job_type` runs the job when its `run_at` time arrives.

## Request body

| Field | Type | Required | Description |
|---|---|---|---|
| `queue_id` | integer | Yes | The ID of the queue. Get it from [Create a queue](/api/create-queue/). |
| `job_type` | string | Yes | The job type. The built-in types are `api_call`, `py_fn_call`, and `js_fn_call`. |
| `payload` | any JSON | No | The data the job needs. See [Payloads](#payloads). |
| `run_at` | string (date-time) | Yes | The time to run the job, in UTC. Send a time in the past to run the job now. |
| `priority` | integer | No | The run order. A higher number runs first. The default value is `0`. |
| `max_attempts` | integer | No | The total number of runs before the job goes to `dead`. Must be more than `0`. The default value is `25`. |
| `timeout_sec` | integer | No | The most seconds one run can take. Must be more than `0`. The default value is `300`. |
| `idempotency_key` | string | No | A key that must be unique across all jobs. A second job with the same key is not made. |
| `tenant_id` | string | No | A string that identifies the owner of the job. |

### Payloads

| `job_type` | `payload` |
|---|---|
| `api_call` | `{ "url": string, "method": "GET" or "POST", "body": any }`. `method` defaults to `GET`. ThorQ sends `body` only for `POST`. A response that is not `2xx` is a failure. |
| `js_fn_call` | A string of Node.js code. |
| `py_fn_call` | A string of Python code. |

### Retries

If a run fails, ThorQ runs the job again after a random delay. The delay grows with each attempt. After `max_attempts` runs, the job goes to `dead`. See [Retry Engine](/tech-design/retry-engine/).

:::caution
ThorQ does not check that `queue_id` is a real queue, or that a worker handles `job_type`. A job with an unknown value stays `pending` with no error. Make sure that both values are correct.
:::

## Request

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "api_call",
        "payload": { "url": "https://example.com/hook", "method": "POST", "body": { "user_id": 42 } },
        "run_at": "2030-01-01T00:00:00Z",
        "priority": 5,
        "max_attempts": 3,
        "idempotency_key": "welcome-42",
        "tenant_id": "acme"
    }'
```

## Responses

**`200 OK`** — ThorQ made the job. The body is a [job](/api/job-object/).

```json
{
    "id": 1,
    "queue_id": 1,
    "job_type": "api_call",
    "payload": {
        "url": "https://example.com/hook",
        "method": "POST",
        "body": {
            "user_id": 42
        }
    },
    "priority": 5,
    "status": "pending",
    "run_at": "2030-01-01T00:00:00.000Z",
    "inserted_at": "2026-12-21T07:10:02.000Z",
    "updated_at": "2026-12-21T07:10:02.000Z",
    "attempts": 0,
    "max_attempts": 3,
    "last_error": null,
    "timeout_sec": 300,
    "idempotency_key": "welcome-42",
    "tenant_id": "acme",
    "locked_by": null,
    "locked_at": null
}
```

**`400 Bad Request`** — a field failed validation.

```json
{
    "success": false,
    "error": "queue_id: Required, run_at: Invalid date"
}
```

**`500 Internal Server Error`** — a job with this `idempotency_key` already exists.

```json
{
    "success": false,
    "error": "SqliteError: UNIQUE constraint failed: jobs.idempotency_key"
}
```

:::caution
A duplicate `idempotency_key` gives `500`, not `409`, and the `error` field shows the database error. This is a known defect. ThorQ does not make the second job, so the key still stops the duplicate.
:::
