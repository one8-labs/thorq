---
title: "Atomic claim: how two workers never take the same job"
description: Why a read followed by a write double-runs jobs, and how one locked transaction gives each job to exactly one worker.
sidebar:
    order: 1
    label: "1. Atomic claim"
---

Two workers poll at the same millisecond. One job is due: "send the welcome email to user 42". If both workers take it, user 42 gets two emails. The claim is the piece of ThorQ that stops this.

## The race in the obvious design

The obvious claim has two steps. Read a pending job. Then mark it `executing`.

```ts
const job = await repo.findOne({ where: { status: "pending" } });
await repo.update(job.id, { status: "executing" });
```

Each step is correct alone. Together they are not. Both workers can finish the read before either one starts the write.

| Time | Worker A | Worker B |
|---|---|---|
| t1 | reads job 7, sees `pending` | |
| t2 | | reads job 7, sees `pending` |
| t3 | sets job 7 to `executing`, runs it | |
| t4 | | sets job 7 to `executing`, runs it |

Job 7 runs twice. Nothing in the database complains, because both writes are valid.

## The fix: lock the rows you read

ThorQ reads the due jobs with a row lock. The lock stays until the transaction commits. The code is in `src/core/workers/runtime.ts`:

```ts
const query = manager
    .createQueryBuilder(Job, "job")
    .where("job.status = :status", { status: "pending" })
    .andWhere("job.runAt <= :now", { now })
    .andWhere("job.jobType IN (:...jobTypes)", { jobTypes })
    .orderBy("job.priority", "DESC")
    .addOrderBy("job.runAt", "ASC")
    .limit(capacity);

if (config.dbDriver === "postgres") {
    query.setLock("pessimistic_write").setOnLocked("skip_locked");
}
```

On PostgreSQL this becomes `SELECT ... FOR UPDATE SKIP LOCKED`. The two words do two jobs:

- **`FOR UPDATE`** locks every row the query returns. No other transaction can lock or change those rows until this one ends.
- **`SKIP LOCKED`** tells a second worker to pass over any row that is already locked, as if the row did not exist.

Without `SKIP LOCKED`, worker B would wait for worker A to commit. Then B would look at the row again and drop it, because it is no longer `pending`. That is also correct, but all workers queue behind one another. With `SKIP LOCKED`, B does not wait. B takes the next due job that nobody holds.

## The status flip lives in the same transaction

The lock is not enough alone. The worker must also change the status before the lock ends:

```ts
await manager
    .createQueryBuilder()
    .update(Job)
    .set({ status: "executing", lockedBy: workerId, lockedAt: now })
    .whereInIds(jobs.map((job) => job.id))
    .execute();
```

Both statements run inside one `dataSource.transaction`. After the commit, the rows say `executing`. A later poll from any worker filters on `status = 'pending'`, so it never sees them. The same update also records who holds the job and since when. The [lease and reaper](/blog/10-lease-and-reaper/) post uses those two columns.

## What it costs

- **A poll delay.** A worker looks for jobs once each second. A due job can wait up to one second.
- **One query per worker per tick.** Ten workers send ten claim queries each second. Each query reads the `(status, run_at)` index and returns at most `capacity` rows.
- **Short locks.** The lock lives only for the claim transaction, a few milliseconds. It does not live for the job run.

## What it does not do

The claim decides who gets the job. It does not decide that the job finishes. If a worker claims job 7 and then loses power, the job stays `executing`. The [lease and reaper](/blog/10-lease-and-reaper/) post covers that case.

SQLite has no `SKIP LOCKED`, so the code skips the lock clause there. SQLite allows one writer at a time, which makes one worker safe. Use PostgreSQL for more than one worker. See [one codebase, two databases](/blog/08-postgres-or-sqlite/).

:::note
The repository has no automated test for the claim yet. The guarantee comes from PostgreSQL row locking, and the cancel-versus-claim race test in the [job API post](/blog/14-job-api-compare-and-set/) exercises it from the outside.
:::

## The takeaway

Never let the application decide who wins a race that the database can decide. Lock the rows, flip the status in the same transaction, and let `SKIP LOCKED` keep workers from waiting on each other. For the full claim design, read [Job Distribution](/tech-design/job-distribution/).
