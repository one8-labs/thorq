---
title: How does the Dead-Letter Queue work, and can you replay a job from it safely?
description: When a job moves to the dead-letter queue, and how an operator inspects and replays it without a duplicate run.
sidebar:
    order: 8
    label: Dead-letter queue
---

ThorQ needs no separate dead-letter table. The dead-letter queue is a job row with `status = 'dead'`. An operator reads it with a filter, the same way as any other status. For the mechanism behind a retry, read the [Retry Engine](/tech-design/retry-engine/).

:::caution
The dead state and the retry that creates it are a design proposal. Today a failed job stays `failed` with no count and no dead state. The move to `dead`, and the read and replay endpoints below, are not built yet.
:::

## When a job moves to the dead-letter queue

**Max retries.** This is the one trigger the design has today. Each failure adds 1 to `attempts`. When `attempts` reaches `max_attempts`, the worker sets `status = 'dead'` instead of rescheduling it. See [Retry Engine](/tech-design/retry-engine/) for the update.

**A poison-pill job.** A poison-pill job is a job whose payload or code always fails, and that can crash the process that runs it, not only throw a caught error. ThorQ's job processors give this little room:

- Every job runs inside one try/catch in `processJob`. A thrown error is caught there, not left to crash the worker.
- A script job (`py_fn_call`, `js_fn_call`) runs in a separate child process. A crash or a hang in that process does not crash the worker's own process. The worker only sees the child process end, with an error if it failed.

So a poison-pill job rarely brings a worker down. It still uses up its attempts first, because ThorQ has no fast-fail path for it today. It reaches `dead` through the max-retries trigger, after `max_attempts` tries, not sooner.

**A non-retryable error.** Some errors, such as a `400` response for a malformed request, will never succeed on a retry. ThorQ has no error classifier today. It retries a non-retryable error the same as any other, so it still uses up its attempts before it reaches `dead`.

:::note
A fast path for a poison-pill job or a non-retryable error is a known gap. It needs an error classifier that maps an error, such as a `4xx` response, straight to `dead`, instead of a full set of retries. This is a later addition, not part of the design today.
:::

## Inspecting a dead-letter job

An operator reads the dead-letter queue with the read API:

```
GET /jobs?status=dead
```

This is the same endpoint that reads any job status. It gives the job's payload, its `attempts`, and its `last_error`, so an operator can see why it failed. See [Job Management](/tech-design/job-management/operations/).

## Editing a dead-letter job

ThorQ does not support an edit. A replay runs the same payload again. To change the payload or the job type, create a new job. This keeps the replay path to one simple rule: run the same job again, with no field to check or sanitize first.

## Replaying a dead-letter job safely

An operator replays a job with the retry operation:

```sql
UPDATE jobs
SET status = 'pending', attempts = 0, last_error = NULL, run_at = now()
WHERE id = :id AND status IN ('failed', 'dead');
```

This is a compare-and-set. It changes the row only if the job is still `failed` or `dead`. See [The Safe State Change](/tech-design/job-management/safe-state-changes/).

Two clicks of replay cause one run, not two. The first click finds the job `dead` and moves it to `pending`. The second click finds the job already `pending`. The `WHERE` clause matches no row, so the update changes nothing. The database stops the duplicate replay.

:::caution
The database stops a duplicate replay click. It cannot stop a duplicate effect if the job itself is not idempotent. A dead-letter job may have partly run before it failed. A replay runs the whole job again, from the start. Make sure the job's effect is safe to repeat before you replay it. See [What delivery guarantee does the system provide?](/notes/delivery-guarantee/).
:::

## Summary

The dead-letter queue is a job with `status = 'dead'`, reached today only when a job uses up its `max_attempts`. A poison-pill job rarely crashes a worker, because its code runs inside one error boundary and a script job runs in its own process, but it still burns through its attempts before it reaches `dead`. A non-retryable error does the same today, with no fast path. An operator inspects a dead-letter job with the read API and replays it with the same compare-and-set that cancel and retry use, which stops a duplicate replay click. The replay cannot make the job's own effect safe to repeat. That is the job's responsibility, not the engine's.
