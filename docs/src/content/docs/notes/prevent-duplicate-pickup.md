---
title: How do you prevent multiple workers from picking up the same job?
description: The atomic claim that gives each job to one worker, even when many workers poll at the same instant.
sidebar:
    order: 1
    label: No duplicate pickup
---

ThorQ gives each job to one worker with a single atomic claim. The worker selects due jobs and marks them `executing` in one database transaction. The database, not the application code, decides which worker wins.

The claim runs inside a transaction:

```sql
SELECT id FROM jobs
WHERE status = 'pending' AND run_at <= now()
ORDER BY priority DESC, run_at ASC
FOR UPDATE SKIP LOCKED
LIMIT :free_capacity;
```

The worker then sets the selected rows to `status = 'executing'` and commits.

Three things together prevent a duplicate pickup:

- **The row lock.** `FOR UPDATE` locks each row the worker reads. A second worker cannot take a locked row.
- **The skip.** `SKIP LOCKED` makes the second worker skip a locked row. The second worker does not wait for it and does not see it. So two workers that claim at the same instant get different rows.
- **The status gate.** The worker claims only rows with `status = 'pending'`, and it flips them to `executing` in the same transaction. After the commit, no other worker finds the job as `pending`.

This holds at any number of workers. Add a worker, and the fleet has one more claimant. `SKIP LOCKED` still gives each claimant a different set of rows. The count of duplicate pickups is always zero, not a small number that grows with load.

:::note
SQLite has no `SKIP LOCKED`. It allows one writer at a time, so the claim is safe on SQLite with one worker only. A fleet of many workers needs PostgreSQL.
:::

If a worker dies after the claim, the job must not stay stuck. A lease on the job recovers it. See [Worker Management](/tech-design/worker-management/failure-detection/). For how the claimed jobs spread across the fleet, read [Job Distribution](/tech-design/job-distribution/).
