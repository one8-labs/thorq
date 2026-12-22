---
title: Cancel a pending job
description: POST /jobs/{id}/cancel — stop a job that has not started.
---

<div class="api-endpoint"><span class="api-method api-method--post">POST</span><code>/jobs/{id}/cancel</code></div>

Moves a `pending` job to `canceled`. ThorQ never runs a canceled job.

You can cancel a job only while it is `pending`. A job that runs now, or that is done, cannot be canceled. If a worker claims the job at the same moment, only one of the two wins: the job either runs, or it is canceled. See [The Safe State Change](/tech-design/job-management/safe-state-changes/).

A second cancel of a `canceled` job is safe. It sends back `200` and changes nothing.

## Path parameters

| Name | Type | Description |
|---|---|---|
| `id` | integer | The job ID. |

## Request

```bash
curl -X POST http://localhost:3000/jobs/1/cancel
```

## Responses

**`200 OK`** — the [job](/api/job-object/), now `canceled`.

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
    "status": "canceled",
    "run_at": "2030-01-01T00:00:00.000Z",
    "inserted_at": "2026-12-21T07:10:02.000Z",
    "updated_at": "2026-12-21T07:10:05.000Z",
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

**`404 Not Found`** — no job has this ID.

```json
{
    "success": false,
    "error": "job 99 not found"
}
```

**`409 Conflict`** — the job is not `pending`. The worker claimed it first, or it is already done.

```json
{
    "success": false,
    "error": "job 2 is dead, only a pending job can be canceled"
}
```
