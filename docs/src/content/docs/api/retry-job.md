---
title: Retry a failed or dead job
description: POST /jobs/{id}/retry — run a dead job again, with a full set of attempts.
---

<div class="api-endpoint"><span class="api-method api-method--post">POST</span><code>/jobs/{id}/retry</code></div>

Moves a `dead` or `failed` job back to `pending`. Use it to replay a job from the dead-letter queue.

The retry makes these changes:

- `status` becomes `pending`.
- `attempts` becomes `0`, so the job gets its full `max_attempts` again.
- `last_error` becomes `null`.
- `run_at` becomes now, so a worker runs the job on its next claim.

The payload does not change. To run different data, [create a new job](/api/create-job/).

A second retry finds the job already `pending`. It sends back `409` and does not cause a second run.

:::caution
A retry runs the whole job again, from the start. A `dead` job can stop part of the way through its work. Make sure that the job is safe to run again before you retry it.
:::

## Path parameters

| Name | Type | Description |
|---|---|---|
| `id` | integer | The job ID. |

## Request

```bash
curl -X POST http://localhost:3000/jobs/2/retry
```

## Responses

**`200 OK`** — the [job](/api/job-object/), now `pending`.

```json
{
    "id": 2,
    "queue_id": 1,
    "job_type": "api_call",
    "payload": {
        "url": "https://example.com/hook"
    },
    "priority": 0,
    "status": "pending",
    "run_at": "2026-12-21T07:10:05.416Z",
    "inserted_at": "2026-12-21T07:10:02.000Z",
    "updated_at": "2026-12-21T07:10:05.000Z",
    "attempts": 0,
    "max_attempts": 2,
    "last_error": null,
    "timeout_sec": 300,
    "idempotency_key": null,
    "tenant_id": null,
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

**`409 Conflict`** — the job is not `failed` or `dead`.

```json
{
    "success": false,
    "error": "job 2 is pending, only a failed or dead job can be retried"
}
```
