---
title: Retry Engine
description: How ThorQ retries a failed job with a backoff delay, and sends it to the dead-letter queue after its last attempt.
---

A job can fail. A downstream API can time out. A script can error. The retry engine runs a failed job again, later, with a growing delay. For a user-driven retry of a single job, read [Job Management](/tech-design/job-management/safe-state-changes/).

## The One Hard Problem

A naive retry runs the job again at once. This is the wrong move. A failure often means the downstream is already in trouble. An immediate retry piles more load onto a service that is already failing.

> **Retry a failed job in a way that relieves the failing downstream, not one that hammers it.**

The danger grows with scale. A downstream outage fails a thousand jobs in the same second. If all thousand retry at the same moment, they hit the recovering service as one spike. This is a retry storm. The design stops it with a backoff delay and with jitter. If you read one section, read [Jitter Stops The Retry Storm](#jitter-stops-the-retry-storm).

## Retry Is A Reschedule

ThorQ needs no separate retry queue. A retry is a reschedule.

A failed job goes back to `pending`. The worker sets its `run_at` to a time in the future. The claim then picks the job up again when that time arrives. The same claim that runs a new job runs a retry. See [Job Distribution](/tech-design/job-distribution/).

So the retry engine is not a new service. It is three fields on the job and one retry policy, `src/core/job/retryPolicy.ts`, that the worker and the reaper both use:

- `attempts` — the count of tries so far.
- `max_attempts` — the limit before the job goes to the dead-letter queue.
- `run_at` — the next time to run the job. The backoff delay moves this forward.

## What Happens On A Failure

The worker catches the error from a failed job. It adds 1 to `attempts`. It then does one of two things.

If `attempts` is still less than `max_attempts`, the worker reschedules the job:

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

If `attempts` reaches `max_attempts`, the worker sends the job to the dead-letter queue:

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

So `max_attempts` is the total number of runs. A job with `max_attempts = 4` runs four times, then goes to `dead`.

:::note
The worker calculates the backoff delay in TypeScript, not in SQL. It writes the result as a plain `run_at` value. The same code then runs on PostgreSQL and on SQLite, with no SQL date arithmetic.
:::

### A dead worker counts as a failed attempt

A worker can crash while it runs a job. The [reaper](/tech-design/lease-and-reaper/) then reclaims the job. The reaper uses the same retry policy as the worker. It adds 1 to `attempts`, sets a backoff `run_at`, and moves the job to `dead` after the last attempt. It writes `worker <id> died while running the job` to `last_error`.

This closes a loop. A job that crashes its worker each time does not cycle forever. It backs off, and it reaches `dead` after `max_attempts` runs, the same as a job that throws an error.

### A job with no handler

The claim takes only the job types that the worker has a handler for. So a worker does not usually get a job it cannot run. If it does, the worker treats it as a failure and retries it. A worker with the correct handler can start later and run the job.

## Backoff Strategies

The `backoff_seconds` value comes from a strategy. The table shows the three common strategies. ThorQ uses exponential with jitter, the last row. It is the only strategy that stops a retry storm.

| Strategy | Delay for attempt n | Use when |
|---|---|---|
| Fixed | `base` | the downstream recovers at a steady, known rate |
| Exponential | `min(base × 2ⁿ, cap)` | a transient fault that may need a growing time to clear |
| Exponential with jitter | `random(0, min(base × 2ⁿ, cap))` | many jobs fail at once and must not retry together |

Exponential backoff grows the delay fast. With a base of one second, the ceiling for attempt 1 is two seconds, for attempt 5 about half a minute, and attempt 12 hits the one-hour cap. So a failing job backs off to minutes in a few tries. The downstream sees a retry rate that falls, not a constant load.

### Configuration

Two environment variables set the backoff for all jobs:

| Variable | Default | Meaning |
|---|---|---|
| `RETRY_BASE_SEC` | `1` | The `base` value, in seconds. |
| `RETRY_CAP_SEC` | `3600` | The `cap` value, in seconds. No retry waits longer than this. |

## Jitter Stops The Retry Storm

This section is the reason for the document. Exponential backoff alone does not stop a retry storm. It only moves the spike.

Take a downstream outage. It fails 1000 jobs at the same second. Each job is on attempt 1. Plain exponential backoff gives every one of them the same delay. So all 1000 retry at the same future second. The spike moved two seconds into the future. It did not go away.

Jitter breaks the synchrony. The worker picks a random delay between zero and the exponential value. The 1000 jobs then spread their retries across the whole window. The recovering service sees a smooth ramp of load, not a wall.

```ts
// the worker picks a random point up to the exponential ceiling
const ceilingSec = Math.min(baseSec * 2 ** attempts, capSec);
const delayMs = Math.floor(Math.random() * ceilingSec * 1000);
```

A test of the policy took 1000 delays for each attempt number. On attempt 5, the 1000 delays fell into 32 different seconds, from 0 to 31. On attempt 12, they fell into 879 different seconds, up to the one-hour cap. No group of jobs retried in the same second.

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

- **The `failed` state is legacy.** The worker no longer writes `failed`. A row from before this change can still have it.
- **No failure classifier.** The design retries every failure. It does not yet tell a transient fault from a permanent one, so a `400` response still retries.
- **The policy is not per-queue yet.** One `RETRY_BASE_SEC` and one `RETRY_CAP_SEC` apply to all jobs. A later change can set a policy for each queue or job type.
- **No bulk replay.** An operator replays one `dead` job at a time with `POST /jobs/:id/retry`. See [Dead-letter queue](/notes/dead-letter-queue/).
- **No retry budget across jobs.** The design bounds retries per job, not across the whole fleet. A fleet-wide retry cap is a later addition.

## Summary

The retry engine runs a failed job again, but it does so with care. A retry is a reschedule: the job returns to `pending` with a future `run_at`, and the claim runs it when due. The backoff delay grows with each attempt, so a failing job backs off from seconds to minutes. Jitter spreads the retries of many jobs, so a downstream outage does not cause a retry storm. A job that uses its last attempt goes to the dead-letter queue for an operator to inspect. A worker crash counts as an attempt too, so a job that crashes its worker also reaches the dead-letter queue. Read [Job Management](/tech-design/job-management/safe-state-changes/) for the manual retry that shares this path.
