---
title: Check that the API is up
description: GET /health — a liveness check for the API process.
---

<div class="api-endpoint"><span class="api-method api-method--get">GET</span><code>/health</code></div>

Sends back `200` when the API process runs. Use it as a liveness probe for a load balancer or a container.

:::note
This check does not test the database connection. A `200` means that the process can serve HTTP, not that it can read jobs.
:::

## Request

```bash
curl http://localhost:3000/health
```

## Response

**`200 OK`**

```json
{ "status": "ok" }
```
