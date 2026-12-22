---
title: "Routing jobs to the right workers by type"
description: How WORKER_JOB_TYPES makes specialized workers, and the silent failure that routing makes possible.
sidebar:
    order: 6
    label: "6. Routing by job type"
---

A report job needs 4 GB of memory. An email job needs almost none. If every worker takes every job, a small machine can pick up a report and fall over. Routing lets you send each job type to the machines that suit it.

## One environment variable

A worker reads `WORKER_JOB_TYPES` at startup:

```bash
# a specialized worker
WORKER_JOB_TYPES=api_call,send_email npm run start:worker

# a general worker: leave it unset
npm run start:worker
```

If the variable is unset, the worker handles every type in its [registry](/blog/05-handler-registry/). If it is set, the worker handles only those types.

## The claim carries the filter

The worker passes its types to the claim query:

```ts
.andWhere("job.jobType IN (:...jobTypes)", { jobTypes })
```

So a worker never claims a job it cannot run. The [atomic claim](/blog/01-atomic-claim/) is unchanged. `SKIP LOCKED` still gives each job to one worker. Routing only narrows which rows a worker can see.

## Three layouts

| Layout | Workers | Use it when |
|---|---|---|
| One general pool | 5 workers, no `WORKER_JOB_TYPES` | All jobs are light and alike |
| Fast and slow pools | 4 workers on `api_call,send_email`, 1 worker on `generate_report` | A slow job type must not fill the fast workers |
| Dedicated hardware | 1 GPU worker on `ml_inference`, 3 cheap workers on the rest | One type needs a special machine |

The second layout fixes a real problem. A flood of slow jobs fills every slot on a general worker. The fast jobs then wait behind them. With a separate pool, the slow jobs can only fill their own workers.

## The silent failure

Routing has a cost. A job type with no live worker never runs, and nothing reports it.

This is a real response from the API for a job with an unknown type, trimmed to the main fields:

```json
{ "id": 3, "job_type": "no_such_type", "status": "pending", "attempts": 0, "last_error": null }
```

The API said `200`. The job stayed `pending`. No error appeared in any log. The same happens if you create a `generate_report` job and no worker handles it, or if every `generate_report` worker is down.

:::caution
`job_type` is open text, and ThorQ does not check that a worker handles it. Before you use a new type, make sure at least one worker claims it. Check `GET /workers` and your `WORKER_JOB_TYPES` values.
:::

## How to catch it today

Count the jobs that wait too long, by type:

```sql
SELECT job_type, count(*), min(run_at) AS oldest
FROM jobs
WHERE status = 'pending' AND run_at < now() - interval '5 minutes'
GROUP BY job_type;
```

A type with a growing count and an old `oldest` has no worker. A coverage monitor would run this check for you, using the [worker registry](/blog/09-worker-registry-heartbeats/). It is on the build log, not built.

## The takeaway

Route by type to protect small machines from big jobs and to keep slow work away from fast work. Pay for it with one habit: for every job type you create, name the workers that claim it. See [Job Types & Routing](/tech-design/job-types/) for the design.
