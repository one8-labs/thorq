---
title: "Lease, reaper, and fence: getting a job back from a dead worker"
description: How ThorQ recovers a job from a crashed worker without taking it from a slow one, and stops a late worker from overwriting the result.
sidebar:
    order: 10
    label: "10. Lease & reaper"
---

A worker claims job 7 and starts an API call. Then the machine loses power. Job 7 says `executing`. No process will ever finish it. Without a recovery step, job 7 stays stuck forever.

## Step one: record who holds the job

The claim already flips the status. It also writes two more columns:

```ts
.set({ status: "executing", lockedBy: workerId, lockedAt: now })
```

Together they are a lease: worker X has held this job since time T. The lease ends at `lockedAt + timeoutSec`, because a healthy run never takes longer than its timeout.

## Step two: the reaper

A reaper is a loop that finds stuck jobs. Every worker process runs one, every 20 seconds. It needs two facts about a job before it acts:

```ts
function isLeaseExpired(job: Job, now: Date): boolean {
    if (!job.lockedAt) return false;
    return job.lockedAt.getTime() + job.timeoutSec * 1000 < now.getTime();
}
```

1. **The lease has expired.** The job has run longer than its timeout.
2. **The holder is dead.** The worker's state is `stopped`, or its heartbeat is over 30 seconds old. See [registry and heartbeats](/blog/09-worker-registry-heartbeats/).

Why both? A lease alone is not proof. A job that runs 10 minutes on a live worker also passes its 5-minute timeout. Taking that job would run it twice. The heartbeat is the second signal. A live worker keeps beating, so the reaper leaves its jobs alone.

## Step three: the fence

The reaper can still be wrong. A worker on a slow network can miss 3 beats, get declared dead, lose its job, and then recover. It will finish the job it no longer owns. If it writes its result, it overwrites the new owner's work.

The fence stops that. The final write is a compare-and-set on the lease:

```ts
.update(Job)
.set({ ...update, lockedBy: null, lockedAt: null })
.where("id = :id", { id: job.id })
.andWhere("lockedBy = :workerId", { workerId })
.andWhere("status = :executing", { executing: "executing" })
```

If the reaper already reclaimed the job, the update changes zero rows. The late worker logs `dropped job result, the lease was reclaimed by another worker` and moves on.

## Two reapers are safe

Every worker runs a reaper. There is no leader. The reclaim is also a compare-and-set, so the database decides the winner:

```ts
.andWhere("status = :status", { status: "executing" })
.andWhere("lockedBy = :lockedBy", { lockedBy: job.lockedBy })
```

Two reapers that target the same job both run the update. The first changes one row. The second changes zero.

## What happens to the reclaimed job

A reclaim counts as a failed attempt. The reaper uses the same policy as the worker: add 1 to `attempts`, back off, and move the job to `dead` after the last attempt. A job that crashes its worker every time does not loop forever. See [retry, backoff, and jitter](/blog/12-retry-backoff-jitter/). The job's `last_error` names the dead worker.

## What we checked

The build log records three direct checks:

- A job held by a dead worker was reclaimed.
- A job held by a slow but live worker was left alone.
- A commit with the wrong worker ID changed nothing.

## What it costs

- **Recovery is slow by design.** The lease must expire first. The default `timeout_sec` is 300. So a job from a crashed worker returns after about 5 minutes. Add up to 20 seconds for the next reaper pass. A short `timeout_sec` makes recovery faster.
- **At-least-once, not exactly-once.** The fence protects the job row. It does not protect the job's side effects. A worker that loses its lease can still send an email before it reaches the commit. The job must be safe to repeat. See [delivery guarantee](/notes/delivery-guarantee/).
- **The reaper reads all `executing` jobs into memory.** It filters in code, not in SQL. This is fine at small scale and a cost at large scale.

## The takeaway

Recovery needs three parts, and each fixes the flaw of the one before it. The lease says who holds the job. The reaper needs two signals so that slow is not mistaken for dead. The fence makes a wrong guess safe. See [Lease & Reaper](/tech-design/lease-and-reaper/) for the full design.
