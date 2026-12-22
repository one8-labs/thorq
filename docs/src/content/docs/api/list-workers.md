---
title: List worker nodes
description: GET /workers — read every worker process and its last heartbeat.
---

<div class="api-endpoint"><span class="api-method api-method--get">GET</span><code>/workers</code></div>

Sends back every worker process that registered, with the most recent heartbeat first. A live worker sends a heartbeat every 10 seconds.

A worker that stops cleanly has the state `stopped`. A worker that crashed keeps the state `active`, but its `lastHeartbeatAt` gets old. ThorQ treats a worker as dead when its heartbeat is more than 30 seconds old. See [Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/).

## Request

```bash
curl http://localhost:3000/workers
```

## Responses

**`200 OK`** — an array of workers. The array has no page limit.

```json
[
    {
        "id": "worker-host-1-c00bc293-c9dc-4384-8645-a4a3f80b895c",
        "hostname": "worker-host-1",
        "state": "active",
        "capacity": 100,
        "startedAt": "2026-12-21T07:09:36.919Z",
        "lastHeartbeatAt": "2026-12-21T07:09:46.921Z"
    }
]
```

| Field | Type | Description |
|---|---|---|
| `id` | string | The worker ID: the host name and a random UUID. |
| `hostname` | string | The host the worker runs on. |
| `state` | string | `active` or `stopped`. |
| `capacity` | integer | The most jobs the worker runs at the same time. |
| `startedAt` | string (date-time) | The time the worker started. |
| `lastHeartbeatAt` | string (date-time) | The time of the worker's last heartbeat. |

:::note
This endpoint uses `camelCase` field names. The other endpoints use `snake_case`.
:::
