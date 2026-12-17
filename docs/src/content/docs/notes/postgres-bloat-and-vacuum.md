---
title: How do you handle PostgreSQL bloat and vacuuming in a high-throughput queue?
description: Why a queue table bloats, and how autovacuum tuning, a partial index, partitioning, and batch archival keep it small.
sidebar:
    order: 4
    label: Bloat & vacuum
---

A queue table is a hard case for PostgreSQL. Each job is inserted once, updated several times, and then deleted or archived. This churn makes dead tuples fast. The table and its indexes bloat. The claim query then reads more pages and runs slower.

You keep the table healthy with four levers: aggressive autovacuum, a small hot index, partitioning, and batch archival.

:::note
This note is guidance for running ThorQ at high throughput. The current build uses the default PostgreSQL settings and does not partition the `jobs` table. These are the changes to make when the load grows.
:::

## Why the queue table bloats

PostgreSQL uses MVCC. An `UPDATE` does not change a row in place. It writes a new version of the row and marks the old version dead. A `DELETE` marks the row dead too.

A queue updates each job several times: `pending` to `executing`, then to `executed` or back to `pending` for a retry. So each job leaves a trail of dead tuples. Autovacuum reclaims that dead space for reuse, but it does not give the disk back to the operating system. If autovacuum falls behind, the table and the `(status, run_at)` index grow with dead rows, and every claim scan gets slower.

## Tune autovacuum for the jobs table

The default autovacuum waits until 20% of a table is dead before it runs. For a hot queue table, that is far too late. Set tighter limits on the `jobs` table only:

```sql
ALTER TABLE jobs SET (
    autovacuum_vacuum_scale_factor = 0.02,
    autovacuum_vacuum_threshold = 500,
    autovacuum_vacuum_cost_delay = 2
);
```

- The low scale factor makes autovacuum run after about 2% of the rows are dead, not 20%.
- The low cost delay lets autovacuum do more work per round, so it keeps up with the churn.

## Keep the hot index small with a partial index

The claim reads only `pending` jobs. So index only `pending` jobs:

```sql
CREATE INDEX jobs_pending_idx ON jobs (priority DESC, run_at)
WHERE status = 'pending';
```

A job leaves this index the moment its status changes. So the index holds only the open work, not the millions of finished jobs. The hot index stays small whatever the table size. This is the single best lever for a queue on PostgreSQL.

## FILLFACTOR and HOT updates

A HOT update ("heap-only tuple") keeps the new row version on the same page and adds no index entry. It cuts index bloat and vacuum work. A `FILLFACTOR` below 100 leaves free space on each page for these updates:

```sql
ALTER TABLE jobs SET (fillfactor = 90);
```

:::caution
A HOT update works only when the update changes no indexed column. ThorQ indexes `status`, and a status change is the most common update. So those updates are not HOT, and `FILLFACTOR` helps them little. `FILLFACTOR` helps most for churn on columns that no index covers, such as `last_error` or `attempts`.
:::

## Partition by time or status

Declarative partitioning splits the `jobs` table into child tables. Partition by a time column, such as `inserted_at`, or by status.

```sql
CREATE TABLE jobs (...) PARTITION BY RANGE (inserted_at);
```

Partitioning gives two wins:

- **Small active partition.** The claim touches only the current partition, so its scans stay fast.
- **Instant cleanup.** You drop a whole old partition with `DROP TABLE`, which is instant. You do not delete millions of rows one by one and make millions of dead tuples.

:::caution
A partitioned table cannot enforce a unique constraint across partitions unless the unique key includes the partition column. ThorQ has `UNIQUE (idempotency_key)`. To keep that guarantee, make `idempotency_key` part of the partition key, or enforce the key in the application.
:::

## Archive, do not delete row by row

A row-by-row `DELETE` of finished jobs makes a dead tuple per row and gives autovacuum more work. Move finished jobs out in bulk instead.

- With partitioning, detach or drop a whole partition of old jobs.
- Without partitioning, copy a batch to an archive table and delete that batch in one statement, on a schedule.

:::caution
Do not use `VACUUM FULL` to reclaim disk on a live queue. It takes an `ACCESS EXCLUSIVE` lock and blocks every read and write for its whole run. Use `pg_repack` for an online rewrite, or avoid the need with partitioning.
:::

## Summary

A high-throughput queue table bloats because every status change leaves a dead tuple. Tune autovacuum on the `jobs` table so it runs early and keeps up. Put a partial index on `pending` jobs so the hot index stays tiny. Partition by time, so the active partition is small and old jobs drop in one step. Archive finished jobs in bulk, never row by row. For the claim query that reads this index, read [Job Distribution](/tech-design/job-distribution/).
