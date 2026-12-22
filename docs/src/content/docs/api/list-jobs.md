---
title: List jobs
description: GET /jobs — read a page of jobs, with a filter on status and queue.
---

<div class="api-endpoint"><span class="api-method api-method--get">GET</span><code>/jobs</code></div>

Sends back a page of jobs, newest first. Use a filter on `status` to read the dead-letter queue, or to see the jobs that wait to run.

## Query parameters

| Name | Type | Required | Description |
|---|---|---|---|
| `status` | string | No | Show only jobs with this [status](/api/job-object/#status-values). |
| `queue_id` | integer | No | Show only jobs on this queue. |
| `limit` | integer | No | The page size, from `1` to `100`. The default value is `50`. |
| `cursor` | integer | No | The `next_cursor` value from the last page. Leave it out for the first page. |

## Paging

1. Send the request with no `cursor`.
2. Read `next_cursor` in the response.
3. If `next_cursor` is a number, send the same request again with `cursor` set to that number.
4. If `next_cursor` is `null`, you read the last page.

The cursor is a job ID. A job that ThorQ makes while you read does not move the rows on your next page.

## Request

Read the dead-letter queue of queue `1`:

```bash
curl "http://localhost:3000/jobs?status=dead&queue_id=1&limit=20"
```

## Responses

**`200 OK`**

```json
{
    "jobs": [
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
    ],
    "next_cursor": null
}
```

| Field | Type | Description |
|---|---|---|
| `jobs` | array of [jobs](/api/job-object/) | The jobs on this page, newest first. |
| `next_cursor` | integer or null | The `cursor` for the next page. `null` on the last page. |

**`400 Bad Request`** — a query parameter failed validation.

```json
{
    "success": false,
    "error": "limit: Number must be less than or equal to 100"
}
```
