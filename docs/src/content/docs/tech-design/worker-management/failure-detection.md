---
title: Tell Dead Apart From Slow
description: Two signals decide when to reclaim a job, and one guard keeps a wrong call safe.
---

This page is the reason for the whole section. The design never has to be certain that a worker is dead. It uses two independent signals to reclaim, and one guard to stay safe when the signals are wrong.

## Signal one: the lease is expired

A worker stamps each job it claims with its own ID and the claim time. The job carries `locked_by` and `locked_at`. A lease is expired when `locked_at` plus the job's `timeout_sec` is in the past. An expired lease means the job ran longer than its own timeout allows.

## Signal two: the worker's heartbeat is stale

The worker updates `last_heartbeat_at` every ten seconds. A heartbeat is stale when it is older than the timeout, for example thirty seconds. A stale heartbeat means the process has not spoken for three missed beats.

## The reaper needs both signals

The reaper reclaims a job only when both signals agree:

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

An expired lease alone is not enough. A long job can expire its own lease while its worker is alive and still beating. The second signal protects that worker. Its heartbeat is fresh, so the reaper leaves its jobs alone. This meets NFR 2.

## The fencing guard makes a wrong call safe

The two signals lower the risk of a wrong death-call. They do not remove it. A worker can pause for thirty-one seconds and then wake up. By then the reaper may have reclaimed its job and given it to another worker.

The guard handles this. A worker commits a finished job with a compare-and-set on its own lease:

```sql
UPDATE jobs SET status = 'executed'
WHERE id = :id AND locked_by = :worker_id AND status = 'executing';
```

- If the update changes one row, this worker still held the lease. The commit is valid.
- If the update changes zero rows, the reaper already reclaimed the job. Another worker owns it now. This worker drops its result and does not write it.

For this reason, two workers never commit the same job. The slow worker wastes its run, but it cannot corrupt the outcome. This meets NFR 1.

:::note
This guard is the same compare-and-set method that [Job Management](/tech-design/job-management/safe-state-changes/) uses for cancel and retry. Every contested write in ThorQ gates on the state it expects, so the database picks one winner.
:::

## Capacity is self-governed

Each worker runs at most its own capacity of jobs at once. The worker reads its capacity and caps its own in-flight count with `p-limit`. The fleet's total capacity is the sum of the workers' capacities. An operator scales throughput by starting more workers, not by assigning jobs to a worker. The registry gives the operator the fleet view to make that choice.

Read next: **[Trade-offs & Gaps](/tech-design/worker-management/trade-offs/)**.
