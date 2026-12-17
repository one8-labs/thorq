---
title: What delivery guarantee does the system provide?
description: Why ThorQ targets at-least-once delivery, and how an idempotent handler makes the effect happen once.
sidebar:
    order: 6
    label: Delivery guarantee
---

ThorQ targets at-least-once delivery. A job runs one or more times. With an idempotent handler, the effect happens once. This combination is often called effectively-once, or an exactly-once effect.

## The three guarantees

| Guarantee | What it means | How it fails |
|---|---|---|
| At-most-once | A job runs zero times or one time. | A crash can drop a job, so it never runs. |
| At-least-once | A job runs one time or more. | A crash can cause a repeat run. |
| Exactly-once | A job runs one time, no more and no less. | Not possible across a crash for an external effect. |

ThorQ aims for at-least-once. It does not drop a job on a crash. It reclaims the job and runs it again.

## Why not exactly-once

True exactly-once delivery is not possible across a crash. A worker can run a job, do its effect, and then die before it records the result. The system cannot tell "done but not recorded" from "not done". So it runs the job again, to be safe. This is why the job can run more than once.

The honest guarantee is at-least-once delivery plus an idempotent effect. That gives the result an exactly-once system promises, without the impossible delivery claim.

:::note
At-least-once is the target. The current build does not retry or reclaim a job yet, so today a crashed job can stay stuck. The [Retry Engine](/tech-design/retry-engine/) and [Worker Management](/tech-design/worker-management/) designs add the re-run that makes delivery at-least-once. Write handlers to be idempotent now, so they are ready for it.
:::

## Two kinds of idempotency key

A job has an `idempotency_key`. This key does one job: it stops a duplicate job at enqueue time. The database has a unique constraint on the key, so a second enqueue with the same key is rejected.

This is not the same as execution idempotency. The same job row can still run twice, through a retry or a reclaim. So the handler must also be idempotent.

- **Enqueue idempotency** stops two jobs. ThorQ gives this with the unique key.
- **Effect idempotency** stops two effects from one job. The handler must give this.

## How to make a handler idempotent

The engine cannot make an arbitrary side effect idempotent. Only the handler and the downstream can. Use one of these.

**Make the operation naturally idempotent.** Write an operation that gives the same result if it runs twice. Set a value, do not add to it. `balance = 100` is safe to repeat. `balance = balance + 100` is not.

**Pass an idempotency key to the downstream.** Send the job's key with the request. A good downstream, such as a payment API, rejects a second request with the same key. The downstream does the dedup.

**Record the effect in a dedup ledger.** For a database effect, do the effect and record the key in one transaction:

```sql
BEGIN;
INSERT INTO processed_jobs (idempotency_key) VALUES (:key)
    ON CONFLICT DO NOTHING;
-- If that insert added no row, this job already ran. Skip the effect.
-- If it added a row, do the effect here, in the same transaction.
COMMIT;
```

The insert and the effect commit together. A repeat run finds the key and skips the effect. This gives an exactly-once effect for a database write.

:::caution
A database transaction cannot cover an external effect, such as an HTTP call. So the dedup-ledger pattern alone does not make an HTTP side effect exactly-once. For an external effect, use the downstream's own idempotency key.
:::

## What ThorQ gives, and what you add

| Concern | Who handles it |
|---|---|
| Deliver the job at least once | ThorQ, through the claim and the reclaim |
| Stop a duplicate job at enqueue | ThorQ, through the unique `idempotency_key` |
| Stop a duplicate effect from a re-run | The handler, through an idempotent operation or a dedup key |

ThorQ makes delivery reliable. The handler makes the effect safe to repeat. Together they give an exactly-once effect. For the system view of this guarantee, read the [Tech Design overview](/tech-design/overview/).
