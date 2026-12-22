---
title: Get a job
description: GET /jobs/{id} — read one job and its current status.
---

<div class="api-endpoint"><span class="api-method api-method--get">GET</span><code>/jobs/{id}</code></div>

Sends back one job. Use it to check the status of a job, or to read why it failed.

## Path parameters

| Name | Type | Description |
|---|---|---|
| `id` | integer | The job ID. |

## Request

```bash
curl http://localhost:3000/jobs/2
```

## Responses

**`200 OK`** — the [job](/api/job-object/).

```json
{
    "id": 2,
    "queue_id": 1,
    "job_type": "api_call",
    "payload": {
        "url": "https://example.com/hook"
    },
    "priority": 0,
    "status": "dead",
    "run_at": "2026-12-21T07:10:03.187Z",
    "inserted_at": "2026-12-21T07:10:02.000Z",
    "updated_at": "2026-12-21T07:10:04.000Z",
    "attempts": 2,
    "max_attempts": 2,
    "last_error": "fetch failed",
    "timeout_sec": 300,
    "idempotency_key": null,
    "tenant_id": null,
    "locked_by": null,
    "locked_at": null
}
```

**`400 Bad Request`** — `id` is not a positive integer.

```json
{
    "success": false,
    "error": "id: Expected number, received nan"
}
```

**`404 Not Found`** — no job has this ID.

```json
{
    "success": false,
    "error": "job 99 not found"
}
```
