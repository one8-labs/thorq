---
title: "Retry, backoff, and jitter: failing without starting a stampede"
description: How a failed job goes back to the queue with a random, growing delay, and why the randomness matters more than the growth.
sidebar:
    order: 12
    label: "12. Retry, backoff & jitter"
---

A partner API goes down at 10:00:00. Your queue has 1,000 jobs that call it. All 1,000 fail in the same second. What should they do next?

## Retry at once: the worst answer

If each job retries immediately, 1,000 requests hit a service that is already struggling. It fails again, and all 1,000 retry again. You have built a machine that keeps a broken service broken.

## Backoff: wait longer each time

Backoff makes each wait longer than the last. A job that fails the first time waits a little. One that fails five times waits much longer. The load on the downstream falls.

ThorQ doubles the ceiling each time, up to a cap:

```
ceiling = min(base × 2^attempts, cap)
```

With the defaults (`RETRY_BASE_SEC=1`, `RETRY_CAP_SEC=3600`), the ceiling is 2 seconds after attempt 1, 32 seconds after attempt 5, and one hour from attempt 12 on.

## Backoff alone only moves the spike

Look at the 1,000 jobs again. All of them are on attempt 1. Plain backoff gives all of them the same wait. So all 1,000 retry at 10:00:02. The spike did not go away. It moved two seconds later.

## Jitter: pick a random point in the window

Jitter fixes this. Each job waits a random time between zero and the ceiling:

```ts
export function backoffDelayMs(
    attempts: number,
    backoff: BackoffSettings = defaultBackoff,
    random: () => number = Math.random,
): number {
    const ceilingSec = Math.min(backoff.baseSec * 2 ** attempts, backoff.capSec);
    return Math.floor(random() * ceilingSec * 1000);
}
```

The 1,000 jobs now spread over the whole window. The recovering service sees a ramp, not a wall.

We sampled 1,000 delays at each attempt number to check:

| Attempt | Ceiling | The 1,000 delays fell in |
|---|---|---|
| 1 | 2 s | 2 different seconds |
| 5 | 32 s | 32 different seconds |
| 12 | 1 hour | 879 different seconds |

No delay passed the cap.

## A retry is a reschedule

ThorQ has no retry queue. A failed job goes back to `pending` with a later `run_at`. The same claim that runs new jobs runs the retry.

```ts
export function decideAfterFailure(job, now: Date): RetryDecision {
    const attempts = job.attempts + 1;

    if (attempts >= job.maxAttempts) {
        return { status: "dead", attempts };
    }

    return { status: "pending", attempts, runAt: new Date(now.getTime() + backoffDelayMs(attempts)) };
}
```

So `max_attempts` is the total number of runs. A job with `max_attempts = 4` runs four times. After the fourth failure it goes to `dead`. See [the dead-letter queue](/blog/13-dead-letter-queue/).

The worker and the reaper both call this one function. A crash counts as a failed attempt, so a job that kills its worker each time also ends in `dead`.

## One real run

A job pointed at an unreachable address, with `max_attempts = 4` and a base of 0.5 seconds:

| Failure | Ceiling | Actual wait |
|---|---|---|
| 1 | 1 s | 0.87 s |
| 2 | 2 s | 1.58 s |
| 3 | 4 s | 3.10 s |
| 4 | | moved to `dead` |

The waits sit under their ceilings and grow, as designed.

## How long is "25 attempts"?

The default `max_attempts` is 25. With the default base and cap, the longest total wait is about 14 hours. At 10 attempts it is about 17 minutes. At 5 attempts it is 30 seconds. Pick the number from how long the downstream can stay down. The [effective use guide](/guides/using-thorq-effectively/) has the full table.

## What it gets wrong

:::caution
ThorQ retries every failure the same way. A request that can never work, such as an HTTP `400`, fails on each attempt and uses all its attempts before it reaches `dead`. Set a low `max_attempts` for jobs that can fail this way. An error classifier is on the build log.
:::

Jitter also costs exact timing. A retry has no known time, only a window. For a retry, that is the right trade.

## The takeaway

Backoff reduces the load. Jitter removes the synchrony. You need both. Compute the delay in code, and write a plain `run_at`, so it works on both databases. See the [Retry Engine](/tech-design/retry-engine/) and the note on [retries and jitter](/notes/retries-and-jitter/).
