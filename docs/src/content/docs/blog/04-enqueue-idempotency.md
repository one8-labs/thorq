---
title: "Enqueue idempotency: stopping a duplicate job at the door"
description: How a unique idempotency key makes a double-clicked Pay button produce one job, and what it does not protect.
sidebar:
    order: 4
    label: "4. Enqueue idempotency"
---

A user double-clicks "Pay". The checkout service sends two requests. Each request tries to create the job "send the receipt for order 981". Without protection, the customer gets two receipts.

## One column does the work

Each job has an optional `idempotency_key`. The column has a unique constraint:

```ts
@Column({ type: "varchar", nullable: true, unique: true })
idempotencyKey!: string | null;
```

The key comes from your business event, not from a random generator. For example, `receipt-order-981`. Both clicks send the same key. The database accepts the first insert and rejects the second.

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "api_call",
        "payload": { "url": "https://mail.internal/receipt", "method": "POST", "body": { "order_id": 981 } },
        "run_at": "2026-01-01T00:00:00Z",
        "idempotency_key": "receipt-order-981"
    }'
```

## Why a constraint, not a check

The first idea is to look for the key, then insert if it is missing. That is the same race as the [atomic claim](/blog/01-atomic-claim/) post. Both requests can look, both see nothing, and both insert.

A unique constraint closes the race. The database checks it at insert time, under its own locks. Two requests at the same instant cannot both pass.

Jobs without a key store `NULL`. PostgreSQL and SQLite both allow many `NULL` values in a unique column, so jobs without keys never collide.

## What the caller sees

The second request fails. In a test run on SQLite, the response was:

```json
{ "success": false, "error": "SqliteError: UNIQUE constraint failed: jobs.idempotency_key" }
```

The status code was `500`.

:::caution
A duplicate key returns `500` with the raw database error. It should return `409` with a clear message. The job is still not created twice, so the protection works. But a client cannot tell "duplicate" from "server broke". Do not retry a key error with a new key.
:::

## Two different protections

This feature protects the enqueue. It does not protect the run. These are two separate problems:

| Problem | Example | Protection |
|---|---|---|
| The same job is created twice | Double click, client retry | `idempotency_key` |
| The same job runs twice | Worker crashes after sending the email | An idempotent job, with a key sent downstream |

ThorQ can run a job more than once. A crashed worker's job goes back to the queue, and a replayed dead job runs again from the start. So a job must be safe to repeat. Put a unique ID in the request body, as the example above does with `order_id`, so the downstream service can ignore a second request. See [delivery guarantee](/notes/delivery-guarantee/).

## Two limits to know

- **The key is global.** It is unique across all jobs, queues, and tenants. Put the tenant in the key if two tenants can have the same order number.
- **The key stays forever.** A finished job keeps its key. You cannot reuse `receipt-order-981` after the job ends, unless the row is deleted.

## The takeaway

Build the key from the event that caused the job, and let the database reject the duplicate. Then make the job itself safe to repeat, because the key cannot do that for you.
