---
title: How do you handle long-running jobs or crashed workers?
description: How a lease, a heartbeat, and a reaper release and retry a job whose worker died mid-execution.
sidebar:
    order: 3
    label: Crashed workers
---

A worker claims a job and sets it to `executing`. Then the worker can die. It can crash, lose power, or lose the network. Without a recovery step, that job stays `executing` forever. No other worker picks it up, because the claim looks only for `pending` jobs.

ThorQ recovers the job with two things: a lease on the job, and a heartbeat from the worker.

:::note
This recovery is a design, not yet built. Today a crashed worker leaves its job `executing` with no recovery. The lease, the heartbeat, and the reaper are the plan for this work. See [Worker Management](/tech-design/worker-management/).
:::

## The lease is a visibility timeout

When a worker claims a job, it stamps the job with its own ID and the claim time:

- `locked_by` — the worker that holds the job.
- `locked_at` — the time of the claim.

The job also has a `timeout_sec`. Together these make a lease. The lease is like an SQS visibility timeout. The job is "held" by one worker until `locked_at` plus `timeout_sec` passes. After that, the lease is expired and the job can return to the queue.

## The heartbeat proves the worker is alive

Each worker updates a `last_heartbeat_at` time every ten seconds. A fresh heartbeat means the process is alive. A stale heartbeat means the process has not spoken for several missed beats.

The worker runs the heartbeat on its own timer, separate from the job. So a worker that runs a long job still sends heartbeats.

## The reaper releases a dead worker's job

A reaper reclaims a job only when two signals agree: the lease is expired, and the worker's heartbeat is stale.

```sql
UPDATE jobs
SET status = 'pending', locked_by = NULL, attempts = attempts + 1
WHERE status = 'executing'
  AND locked_at + make_interval(secs => timeout_sec) < now()
  AND locked_by IN (
    SELECT id FROM worker_nodes
    WHERE last_heartbeat_at < now() - interval '30 seconds'
  );
```

The job returns to `pending`. The claim then gives it to another worker, which runs it again. This is how a crashed worker's job gets released and retried.

## Why a long job is not reclaimed by mistake

The two-signal rule protects a long-running job. A long job can run past its own `timeout_sec`, so its lease expires. But its worker still sends heartbeats, so the heartbeat stays fresh. The reaper needs both signals, so it leaves that job alone.

To handle a known long job, set a higher `timeout_sec`. The heartbeat protects a live worker in the meantime.

## The fence stops a double run

A reaper can reclaim a job from a worker that was only slow, not dead. That worker can wake up later and finish the job. It must not then commit a job another worker now owns.

The worker commits with a compare-and-set on its own lease:

```sql
UPDATE jobs SET status = 'executed'
WHERE id = :id AND locked_by = :worker_id AND status = 'executing';
```

If the reaper already reclaimed the job, this update changes zero rows. The slow worker drops its result. So two workers never commit the same job.

For the full design, read [Tell Dead Apart From Slow](/tech-design/worker-management/failure-detection/). For how a released job is retried with a backoff delay, read the [Retry Engine](/tech-design/retry-engine/).
