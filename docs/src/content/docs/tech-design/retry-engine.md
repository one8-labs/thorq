---
title: Retry Engine
description: How ThorQ retries a failed job with a backoff delay, and sends it to the dead-letter queue after its last attempt.
---

A job can fail. A downstream API can time out. A script can error. The retry engine runs a failed job again, later, with a growing delay. For a user-driven retry of a single job, read [Job Management](/tech-design/job-management/safe-state-changes/).

:::caution
This page is a design proposal. Today the worker sets a failed job to `failed` and stops. It does not count attempts, apply backoff, or retry. The retry engine is the plan for this work.
:::

## The One Hard Problem

A naive retry runs the job again at once. This is the wrong move. A failure often means the downstream is already in trouble. An immediate retry piles more load onto a service that is already failing.

> **Retry a failed job in a way that relieves the failing downstream, not one that hammers it.**

The danger grows with scale. A downstream outage fails a thousand jobs in the same second. If all thousand retry at the same moment, they hit the recovering service as one spike. This is a retry storm. The design stops it with a backoff delay and with jitter. If you read one section, read [Jitter Stops The Retry Storm](#jitter-stops-the-retry-storm).

## Retry Is A Reschedule

ThorQ needs no separate retry queue. A retry is a reschedule.

A failed job goes back to `pending`. The worker sets its `run_at` to a time in the future. The claim then picks the job up again when that time arrives. The same claim that runs a new job runs a retry. See [Job Distribution](/tech-design/job-distribution/).

So the retry engine is not a new service. It is three fields on the job and one failure handler in the worker:

- `attempts` — the count of tries so far.
- `max_attempts` — the limit before the job goes to the dead-letter queue.
- `run_at` — the next time to run the job. The backoff delay moves this forward.

## What Happens On A Failure

The worker catches the error from a failed job. It then does one of two things.

If the job has attempts left, the worker reschedules it:

```sql
UPDATE jobs
SET status = 'pending',
    attempts = attempts + 1,
    last_error = :error,
    run_at = now() + (:backoff_seconds * interval '1 second'),
    locked_by = NULL,
    locked_at = NULL
WHERE id = :id AND status = 'executing' AND locked_by = :worker_id;
```

If the job has used its last attempt, the worker sends it to the dead-letter queue:

```sql
UPDATE jobs
SET status = 'dead',
    attempts = attempts + 1,
    last_error = :error,
    locked_by = NULL,
    locked_at = NULL
WHERE id = :id AND status = 'executing' AND locked_by = :worker_id;
```

Both updates gate on `locked_by = :worker_id`. This is the same fencing rule that [Worker Management](/tech-design/worker-management/failure-detection/) uses. A worker that lost its lease does not reschedule a job another worker now owns.

## Backoff Strategies

The `backoff_seconds` value comes from a strategy. You can choose the strategy and its base delay. The worker computes the delay from the strategy and the attempt count.

| Strategy | Delay for attempt n | Use when |
|---|---|---|
| Fixed | `base` | the downstream recovers at a steady, known rate |
| Exponential | `min(base × 2ⁿ, cap)` | a transient fault that may need a growing time to clear |
| Exponential with jitter | `random(0, min(base × 2ⁿ, cap))` | many jobs fail at once and must not retry together |

Exponential backoff grows the delay fast. With a base of one second, attempt 1 waits two seconds, attempt 5 waits about half a minute, and attempt 10 hits the cap. So a failing job backs off to minutes in a few tries. The downstream sees a retry rate that falls, not a constant load.

## Jitter Stops The Retry Storm

This section is the reason for the document. Exponential backoff alone does not stop a retry storm. It only moves the spike.

Take a downstream outage. It fails 1000 jobs at the same second. Each job is on attempt 1. Plain exponential backoff gives every one of them the same delay. So all 1000 retry at the same future second. The spike moved two seconds into the future. It did not go away.

Jitter breaks the synchrony. The worker picks a random delay between zero and the exponential value. The 1000 jobs then spread their retries across the whole window. The recovering service sees a smooth ramp of load, not a wall.

```sql
-- the worker picks a random point up to the exponential ceiling
run_at = now() + (random() * least(:base * pow(2, attempts), :cap)) * interval '1 second';
```

:::note
Jitter trades a little order for a lot of safety. Two jobs that failed together no longer retry in a set order. In exchange, no group of jobs retries as one spike. For a retry, the smooth load matters more than the order.
:::

## Retry Safety

A retry runs the job again. So a job can run more than once. A job that is not safe to repeat can cause a repeat effect, such as a double charge.

The retry engine does not make a job safe on its own. The job must be idempotent. Each job carries an idempotency key for this. At-least-once delivery plus an idempotent job gives an exactly-once effect. See the [Tech Design overview](/tech-design/overview/).

## Workload Notes

Retries add load, but the design bounds it at two points.

- **`max_attempts` bounds the work per job.** A job retries at most `max_attempts` times, which defaults to 25. After that it goes to the dead-letter queue.

  **Takeaway:** a job that always fails is bounded work, not an endless loop. It cannot retry forever.

- **Backoff bounds the rate on a downstream.** Each retry waits longer than the last. A failing job backs off from seconds to minutes.

  **Takeaway:** the downstream sees a falling retry rate from each job, and jitter spreads the retries of many jobs. The design does not amplify an outage.

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| Exponential backoff with jitter | A fixed retry delay | It relieves a failing downstream and spreads a retry storm | A retry does not run at a known, exact time |
| Retry is a reschedule in the jobs table | A separate retry queue or a delay queue | The existing claim runs retries, so there is no new component | The `run_at` column now carries two meanings: the first run and the next retry |
| Retry every failure up to the limit | Classify failures and skip the permanent ones | Simple, with no failure classifier to build | A permanent failure, such as a bad request, still uses all its attempts |
| A `dead` state for the dead-letter queue | Delete a job that used its attempts | The failed job stays for an operator to inspect and retry by hand | Dead rows stay in the table and it grows |

## Known Gaps And Non-Goals

- **Not built yet.** The worker counts no attempts and applies no backoff today. A failed job stays `failed`.
- **No failure classifier.** The design retries every failure. It does not yet tell a transient fault from a permanent one, so a `400` response still retries.
- **The strategy is not per-queue yet.** The design stores one backoff strategy. A later change can set a strategy for each queue.
- **No retry budget across jobs.** The design bounds retries per job, not across the whole fleet. A fleet-wide retry cap is a later addition.

## Summary

The retry engine runs a failed job again, but it does so with care. A retry is a reschedule: the job returns to `pending` with a future `run_at`, and the claim runs it when due. The backoff delay grows with each attempt, so a failing job backs off from seconds to minutes. Jitter spreads the retries of many jobs, so a downstream outage does not cause a retry storm. A job that uses its last attempt goes to the dead-letter queue for an operator to inspect. Read [Job Management](/tech-design/job-management/safe-state-changes/) for the manual retry that shares this path.
