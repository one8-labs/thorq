---
title: API Reference
description: The ThorQ HTTP API — base URL, request format, errors, and rate limits.
---

The ThorQ API is a JSON-over-HTTP API. The API process serves it. Start the API with `npm run start:api` or `npm start`. See [Installation & Setup](/getting-started/installation/).

## Endpoints

| Method | Path | Operation |
|---|---|---|
| `GET` | `/health` | [Check that the API is up](/api/health/) |
| `POST` | `/create-queue` | [Create a queue](/api/create-queue/) |
| `POST` | `/create-job` | [Create a job](/api/create-job/) |
| `GET` | `/jobs/{id}` | [Get a job](/api/get-job/) |
| `GET` | `/jobs` | [List jobs](/api/list-jobs/) |
| `POST` | `/jobs/{id}/cancel` | [Cancel a pending job](/api/cancel-job/) |
| `POST` | `/jobs/{id}/retry` | [Retry a failed or dead job](/api/retry-job/) |
| `GET` | `/workers` | [List worker nodes](/api/list-workers/) |

## OpenAPI specification

The same API is also in an OpenAPI 3.1 file: [`openapi.yaml`](/openapi.yaml). Import this file into Postman, Insomnia, or a client code generator.

## Base URL

The API listens on the port in the `PORT` environment variable. The default value is `3000`.

```
http://localhost:3000
```

## Requests

- Send a request body as JSON. Set the `Content-Type: application/json` header.
- The largest body the API accepts is 300 KB.
- Field names use `snake_case`.
- Send all times as ISO 8601 strings in UTC, for example `2030-01-01T00:00:00Z`. The API sends back all times in UTC.

## Errors

Every error response has the same shape:

```json
{
    "success": false,
    "error": "job 2 is dead, only a pending job can be canceled"
}
```

| HTTP status | Meaning |
|---|---|
| `400` | A field failed validation. The `error` field names each bad field, for example `queue_id: Required`. |
| `404` | No route matches the path, or no job has the ID. |
| `409` | The job is in the wrong state for a cancel or a retry. The `error` field gives its current state. |
| `429` | You sent too many requests. Only when rate limiting is on. |
| `500` | The server failed to complete the request. |

## Rate limits

Rate limiting is off by default. Set `RATE_LIMIT_ENABLED=true` to turn it on.

When it is on, it applies only to `POST /create-queue` and `POST /create-job`. Each client IP address can send 4 requests to these paths in each 10-minute window. The API sends back `429` after that. The response has the standard `RateLimit-*` headers.

## Authentication

The API has no authentication. Do not expose it to a network you do not trust.
