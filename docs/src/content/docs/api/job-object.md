---
title: The Job Object
description: Every field that the job endpoints send back.
---

Every job endpoint sends back a job in this shape. [Create a job](/api/create-job/), [Get a job](/api/get-job/), [Cancel a pending job](/api/cancel-job/), and [Retry a failed or dead job](/api/retry-job/) each send back one job. [List jobs](/api/list-jobs/) sends back a list of them.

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

## Fields

| Field | Type | Description |
|---|---|---|
| `id` | integer | The job ID. |
| `queue_id` | integer | The queue that owns the job. |
| `job_type` | string | The job type, for example `api_call`, `py_fn_call`, or `js_fn_call`. A worker runs only the job types it has a handler for. |
| `payload` | any JSON | The data the job needs. Its shape depends on `job_type`. |
| `priority` | integer | The run order. A higher number runs first. |
| `status` | string | The job's state. See [Status values](#status-values). |
| `run_at` | string (date-time) | The next time the job can run. After a failure, ThorQ moves this time forward by the backoff delay. |
| `inserted_at` | string (date-time) | The time ThorQ created the job. |
| `updated_at` | string (date-time) | The time of the last change to the job. |
| `attempts` | integer | The number of runs that failed. |
| `max_attempts` | integer | The total number of runs before the job goes to `dead`. |
| `last_error` | string or null | The reason for the last failure. |
| `timeout_sec` | integer | The most seconds one run can take. |
| `idempotency_key` | string or null | A unique key that stops a duplicate job. |
| `tenant_id` | string or null | The owner of the job. |
| `locked_by` | string or null | The ID of the worker that runs the job now. `null` when the job is not `executing`. |
| `locked_at` | string (date-time) or null | The time the worker claimed the job. |

## Status values

| Value | Meaning | Next states |
|---|---|---|
| `pending` | The job waits for its `run_at` time and a worker. A failed job with attempts left also waits here. | `executing`, `canceled` |
| `executing` | A worker runs the job now. | `executed`, `pending`, `dead` |
| `executed` | The job ran with no error. Final. | — |
| `dead` | The job failed on all of its `max_attempts` runs. ThorQ does not run it again. | `pending`, by [retry](/api/retry-job/) |
| `canceled` | A user canceled the job before it ran. Final. | — |
| `failed` | Legacy. Only jobs from before automatic retries can have it. | `pending`, by [retry](/api/retry-job/) |

See [Job Lifecycle](/tech-design/job-management/lifecycle/) for the full state machine.
