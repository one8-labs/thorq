---
title: How do retries and backoff work? Why does jitter matter?
description: Exponential backoff with jitter, and why jitter stops a thundering herd when a downstream dependency recovers.
sidebar:
    order: 7
    label: Retries & jitter
---

Yes. ThorQ retries a failed job with exponential backoff and jitter. This note answers why, in short. For the full mechanism, read the [Retry Engine](/tech-design/retry-engine/).

## What the terms mean

**Backoff** is a growing delay between one try and the next. A failure waits longer each time, instead of a fixed wait or no wait at all.

**Exponential backoff** is a backoff where the delay doubles each time, up to a cap:

```
delay = min(base * 2^attempts, cap)
```

Attempt 1 waits `base` seconds. Attempt 2 waits `base * 2`. Attempt 3 waits `base * 4`. The delay keeps doubling until it hits the cap, then it stays there.

**Jitter** is randomness added to that delay, so the actual wait is not the same number every time:

```
delay = random(0, min(base * 2^attempts, cap))
```

The job waits a random amount between zero and the exponential value, not the exponential value itself. Two jobs on the same attempt number get different, unpredictable delays.

## How a retry works

A retry is a reschedule, not a new job. On a failure, the worker returns the job to `pending` and moves its `run_at` forward by a delay:

```
run_at = now() + random(0, min(base * 2^attempts, cap))
```

- **Exponential** — the delay doubles with each attempt, up to a cap. Attempt 1 waits seconds. Attempt 10 waits minutes.
- **Jitter** — the actual delay is a random point between zero and that exponential value, not the value itself.

The claim then picks the job up again when its new `run_at` arrives. No separate retry path exists.

Two environment variables set the numbers: `RETRY_BASE_SEC` is `base`, with a default of 1 second. `RETRY_CAP_SEC` is `cap`, with a default of 3600 seconds. After `max_attempts` runs, the job goes to the [dead-letter queue](/notes/dead-letter-queue/) instead.

## Why backoff alone is not enough

A downstream outage fails many jobs at once, often in the same second. Plain exponential backoff gives every one of them the same delay for the same attempt number. So all of them retry at the same future second.

This is a thundering herd. The retries do not go away. They move forward in time, as one spike. If the downstream is only just recovering, that spike can fail it again, right when it comes back up.

## Why jitter fixes this

Jitter breaks the synchrony. Each job picks a random delay up to its exponential ceiling, so jobs that failed in the same second do not retry in the same second.

Take 1000 jobs that fail together on attempt 1, with a 2-second ceiling. Plain exponential backoff retries all 1000 at the same instant, 2 seconds later. Jitter spreads those 1000 retries across the whole 2-second window. The downstream sees a ramp, not a wall.

:::note
Jitter trades exact timing for safety. A job no longer retries at a precise, known second. In exchange, no group of jobs retries as one spike. For a retry, a smooth load matters more than an exact time.
:::

## Jitter is a general rule, not a one-off fix

This same failure shows up wherever many independent clients wait on the same clock and then act together. ThorQ applies the idea in two places:

- **A failed job's retry delay** — covered here and in the [Retry Engine](/tech-design/retry-engine/).
- **A worker's wake-up after a `LISTEN`/`NOTIFY` signal** — a `NOTIFY` wakes every listening worker at the same instant, so a small random wait before the claim spreads that herd too. See [Polling vs push](/notes/polling-vs-push/).

The common cause is a shared clock event with no spread. The common fix is the same: add randomness so independent actors do not act in lockstep.
