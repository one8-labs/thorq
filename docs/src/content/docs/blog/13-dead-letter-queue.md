---
title: "The dead-letter queue is just a status"
description: How a job that fails every attempt is parked in a dead state, and how an operator inspects and replays it.
sidebar:
    order: 13
    label: "13. Dead-letter queue"
---

Some jobs will never succeed. The URL is gone. The payload is wrong. The partner shut down. After the last attempt, ThorQ must stop retrying and keep the job where a person can look at it. That place is the dead-letter queue.

## No new table

The usual picture is a second queue. ThorQ has none. A dead job is a row in `jobs` with `status = 'dead'`.

That has three benefits:

- No second table to keep in step with the first.
- The job keeps its ID, payload, and history, so a replay needs no copy.
- Reading the queue is a normal filter, the same as any status.

## How a job gets there

Two paths lead to `dead`. Both use the same rule: when `attempts` reaches `max_attempts`, stop.

| Path | What happens |
|---|---|
| The handler fails | The worker adds 1 to `attempts`. On the last attempt, it writes `dead` instead of rescheduling. |
| The worker crashes | The reaper reclaims the job. The reclaim counts as an attempt. On the last one, the job goes to `dead`. |

The second path matters. A job that crashes its worker every time would otherwise loop forever. Now it ends.

## Look inside

An operator reads the queue with the job API:

```bash
curl "http://localhost:3000/jobs?status=dead&queue_id=1"
```

Each job shows its `attempts` and the `last_error`. This is a real dead job:

```json
{
    "id": 2,
    "job_type": "api_call",
    "status": "dead",
    "attempts": 2,
    "max_attempts": 2,
    "last_error": "fetch failed"
}
```

## Replay

Fix the cause first. Then send one request:

```bash
curl -X POST http://localhost:3000/jobs/2/retry
```

The job returns to `pending`. `attempts` goes to 0, so it gets its full set of attempts again. `last_error` clears, and `run_at` becomes now.

We tried the full loop. Job 2 failed twice and went to `dead`. We replayed it. It ran, failed twice more, and went to `dead` again. That is the correct result, because the cause was not fixed.

A second replay click does nothing. The job is already `pending`, so the API answers `409`. See [the job API post](/blog/14-job-api-compare-and-set/).

:::caution
A replay runs the whole job again from the start. A dead job may have done half its work before it failed. Make sure the job is safe to repeat before you replay it.
:::

## What is missing

- **No fast path.** A job that cannot succeed, such as one with a bad payload, still uses all its attempts first. A classifier that sends a `400` straight to `dead` is on the build log.
- **No alert.** ThorQ does not tell you when a job goes dead. Check the queue each day, or alert on `status = 'dead'`.
- **No bulk replay.** You replay one job at a time.
- **Dead rows stay.** They remain in `jobs` until you delete them.

## The takeaway

A dead-letter queue does not need a queue. It needs a status, a reason, and a way back. Keep the reason in `last_error`, keep the way back safe to repeat, and look at the queue every day. See the notes on the [dead-letter queue](/notes/dead-letter-queue/) and [retry and backoff](/blog/12-retry-backoff-jitter/).
