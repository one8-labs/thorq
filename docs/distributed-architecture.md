# How To Make ThorQ A Distributed Queue And Worker Engine

This document uses Simplified Technical English (ASD-STE100).

This document is a plan. It is not a final design. This plan has no code
yet. This document shows three things:

- the parts of ThorQ that work now
- the parts that are missing
- the order to add the missing parts

Read each phase as a proposal. Agree on a phase before you start work on it.

## Where ThorQ Is Now

The function `fetchReadyJobs` in `src/worker/worker.ts` locks rows. It uses
`SELECT ... FOR UPDATE SKIP LOCKED` inside a transaction. This method works
only with PostgreSQL.

Other tools that use PostgreSQL for a job queue work the same way. Examples
are Oban, River, and Que. This method lets many worker processes poll one
table at the same time. Two worker processes cannot lock the same row at
the same time.

ThorQ does not start from zero. This document closes specific gaps around
this one method.

**NOTE:** We made a decision before this document. ThorQ will poll
PostgreSQL for jobs. ThorQ will not use Redis, Kafka, or NATS. ThorQ will
use one of these tools only when a later phase shows a real need for it.
This document covers only what PostgreSQL can do.

**CAUTION:** Every phase in this document needs `DB_DRIVER` set to
`postgres`. SQLite stores all data in one file. Only one process can write
to this file at a time. Do not run more than one worker process when
`DB_DRIVER` is `sqlite`. This can cause data errors. Phase 1 adds a check
for this case at startup.

## The Missing Parts, In Order

### Phase 1 — Split The API Process From The Worker Process

Today, `src/server.ts` starts the HTTP server. It also calls
`startWorker()`. Both tasks run in the same process. Because of this, you
cannot add more worker capacity without also adding more API capacity.

Make these changes:

1. Add an environment variable named `ROLE`. Set it to `api`, `worker`, or
   `all`. The default value is `all`. This default lets a small setup run
   with one process.
2. Change `src/server.ts` to read the `ROLE` value. When `ROLE` is `api`,
   do not call `startWorker()`. When `ROLE` is `worker`, do not call
   `app.listen()`.
3. Add two new npm scripts: `start:api` and `start:worker`. Keep the
   `start` script as `ROLE=all`, so old commands still work.
4. Add a startup check. The process cannot count other worker replicas by
   itself. Add an environment variable named `WORKER_REPLICAS` to give it
   this count. If `ROLE` is `worker` or `all`, and `DB_DRIVER` is `sqlite`,
   and `WORKER_REPLICAS` is more than 1, stop the process and show a clear
   error message.

This phase is simple. It has low risk. You need this phase before you run
more than one worker process in production. This phase does not fix any
error in the job logic. For this reason, complete Phase 2 and Phase 3
before you run more than one worker process against production data.

### Phase 2 — Add A Lease To Each Job

This is the most important gap. A worker sets a job's status to
`executing`. After this, no process checks the job again. If the worker
process fails while it runs the job, the job stays at `executing` forever.
No other worker can pick up this job, because `fetchReadyJobs` looks only
for jobs with `status = 'pending'`.

**Schema change** (`src/entities/job.entity.ts`):

```ts
@Column({ type: "varchar", nullable: true })
lockedBy!: string | null;

@Column({ type: "timestamptz", nullable: true })
lockedAt!: Date | null;
```

Make these changes:

1. At startup, make each worker process build one ID for itself. Use
   `crypto.randomUUID()` and the hostname to build this ID. Call this the
   worker ID. This ID stays the same for the life of the process.
2. When `fetchReadyJobs` claims a job, update three fields in one query:
   - `status` to `executing`
   - `lockedBy` to the worker ID
   - `lockedAt` to the current time
3. Add a new task. Run this task every 15 to 30 seconds. Run it separately
   from the 1-second job-fetch task. This new task finds rows where
   `status` is `executing` and `lockedAt` plus `timeout_sec` seconds is
   before the current time. For each row it finds, set `status` back to
   `pending` and add 1 to `attempts`. Call this task the reaper.
4. Write the reaper query with `SKIP LOCKED`. This stops two reaper tasks
   from resetting the same row two times.

After you add this phase, a worker process can fail at any time. This is
no longer a hidden data-loss error. The system expects this case, and the
system handles it. This is the real meaning of the word "distributed" in
this document. The word does not mean only "more than one process runs."

### Phase 3 — Add Retry And A Dead-Letter Status

The file `docs/design.md` always asked for a retry step, then a
dead-letter queue. No one built this part, in the Go version or in this
version. The fields `attempts` and `max_attempts` get a value when you
create a job. After that, no code reads these fields again. Fix this
problem at the same time as Phase 2. Phase 2's reaper task already
changes the `attempts` field.

Change `processJob` and `updateJobStatus` in `src/worker/jobProcessor.ts`:

When a job fails, check the value of `attempts + 1`.

If `attempts + 1` is less than `maxAttempts`, do these steps:
1. Add 1 to `attempts`.
2. Set `status` to `pending`. Do not set it to `failed`.
3. Set `lastError` to the error message.
4. Move `runAt` to a later time. Use this formula:
   `now() + min(2 ** attempts, 300)` seconds.

If `attempts + 1` is equal to or more than `maxAttempts`, set `status` to
a new value: `dead`. Do not use the `failed` status for this case.

**NOTE:** The `failed` status means "this one try failed." In many cases,
ThorQ can still retry the job after this status. The `dead` status means
"ThorQ will not try this job again." The current code uses one status for
both meanings. This is why ThorQ has no real dead-letter queue today.

The dead-letter queue is a job row with `status` equal to `dead`. ThorQ
needs no new table for this. The endpoint `GET /jobs?status=dead` (Phase 5)
gives access to the dead-letter queue.

### Phase 4 — Enforce `concurrency` And `rate_per_sec`

The current code confirms this gap. The fields `Queue.concurrency` and
`Queue.ratePerSec` get a value when you create a queue. The worker code
never reads these fields again. Today, a `concurrency` value of 5 on a
queue has no effect. The only limit on job concurrency is one global
value: `p-limit(100)` in `src/worker/worker.ts`. Every queue shares this
one limit.

**Concurrency limit:** Change the `fetchReadyJobs` query. For each
`queue_id`, limit the claimed rows to this value: `queue.concurrency`
minus the count of rows with `status = 'executing'` for that `queue_id`.
Write this as one SQL query. Use a correlated subquery or a `LATERAL` join
for each queue. This query enforces the limit at the moment of the claim.
The limit stays correct on every node, because every node claims rows
through the same `SKIP LOCKED` transaction.

**Rate limit:** A rate limit is harder to enforce than a concurrency
limit. A rate limit of N jobs per second needs shared state. Many writers
can change this state at the same time, so the state can drift.

One way to do this with only the database:

1. Add a table named `queue_rate_state`, with these fields: `queue_id`,
   `tokens`, and `last_refill_at`.
2. Update this table inside a transaction, like a token bucket.
3. Let a worker claim a job for a queue only when it takes one token from
   this table.

This way needs no new tool, such as Redis. This matches the earlier
decision to stay with the database. The cost is one more write for each
claim.

**NOTE:** If this method is too strict for your needs, Redis is still an
option. Make this choice on purpose. Do not add Redis as a default choice.

### Phase 5 — Add A Node Registry, Heartbeats, And A Read API

This phase groups two changes.

**Node registry:**
1. Add a table named `worker_nodes`, with these fields: `id`, `hostname`,
   `started_at`, and `last_heartbeat_at`.
2. Make each worker process write a new value to this table every 10 to
   15 seconds.

This table gives the Phase 2 reaper a second check. The reaper takes back
a lease only when two facts are true: the lease is old, and the owning
node's heartbeat is also old. This rule stops the reaper from taking a job
from a worker that is only slow. A slow worker is not a dead worker. A
long garbage-collection pause or a long job can make a worker slow.

**Read API:** Add these endpoints:
- `GET /jobs/:id`
- `GET /jobs?status=...&queue_id=...`
- `DELETE /jobs/:id`, to cancel a job with `status = pending`

The endpoint `GET /jobs?status=dead` also gives access to the dead-letter
queue from Phase 3.

### Phase 6 — Split The Poll Load (Only With Proof Of Need)

At a normal job volume, many workers can poll the same table every second
with no problem. This is the normal way that PostgreSQL job queues run in
production. Do not build this phase before you have proof that you need
it.

If the poll load becomes a real problem, try these options in this order:

1. Use a hash function to split `queue_id` values across worker
   processes. Each worker then polls only its own group of queues. This
   change lowers the query cost for each worker. This option needs no new
   tool.
2. Add PostgreSQL's `LISTEN` and `NOTIFY` commands. Workers then react to
   new rows. Workers do not need to poll every second with no result.
   This option still uses only PostgreSQL.
3. Try an outside broker tool only after option 1 and option 2 do not
   solve the problem. This change makes a new, different design. It is
   not a small patch. Write a separate design document for this change.

## Suggested Build Order

1. Do Phase 2 (lease and reaper) and Phase 3 (retry and dead-letter
   status) together. These two phases fix errors in the job logic.
   Complete both phases before you run more than one worker process on
   real data. If you do not, you only copy an error across many
   processes.
2. Do Phase 1 (split the processes). This phase is simple. You can do
   this phase at the same time as step 1. Phase 1 does not depend on
   step 1.
3. Do Phase 4 (concurrency and rate limits for each queue). This phase
   gives the `Queue` entity a real effect. Before this phase, a queue is
   only a name on a `jobs` row.
4. Do Phase 5 (node registry and read API). This phase adds visibility
   into the system. This phase also adds read endpoints that ThorQ has
   not had before now. This phase also makes Phase 2's edge case more
   safe.
5. Do Phase 6 (split the poll load) only after a metric shows a real
   need for it.

## Items Not Covered By This Document

- **SQLite as a distributed store.** This is not possible by design. This
  is not a missing part. This document covers this hard limit above.
- **A safe run space for `py_fn_call` and `js_fn_call`.** This is a real
  problem. An earlier discussion named this problem. This fix is a
  security fix. It is not part of distribution. Code from an unknown
  source is just as dangerous on one node as on ten nodes.
- **Copies of data across regions.** This document does not cover this
  topic. In this document, "distributed" means many worker processes with
  one PostgreSQL database. Data copies across regions are a much bigger
  problem than this document covers.
