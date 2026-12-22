---
title: What must change to make ThorQ truly distributed?
description: The gaps between ThorQ today and a system with no single point of failure, in the order to close them.
sidebar:
    order: 10
    label: Truly distributed
---

ThorQ is distributed in one sense today. Many stateless workers on many machines share one PostgreSQL database. They claim jobs with no duplicate pickup, and they recover jobs from a crashed worker. ThorQ is not yet distributed in two other senses. The database is a single point of failure. Some parts also trust the clock or the memory of one machine.

This note lists each gap and the fix. The list is in the order to close the gaps.

:::note
This note is a roadmap, not a description of built work. Each item below is a gap that exists today.
:::

## What "distributed" means here

| Level | Meaning | Status |
|---|---|---|
| Scale out | You add worker machines to get more throughput. | Mostly built |
| No single point of failure | Any one machine can fail, and the system keeps running. | Not built. The database is a single point of failure. |
| Scale beyond one database | The data lives on more than one database server. | Not planned. See [What to skip](#what-to-skip). |

## 1. Use the database clock, not each machine clock

This is the first item because it can cause wrong behavior today.

**The problem.** Workers and API processes write `run_at`, `locked_at`, and `last_heartbeat_at` with their own `new Date()`. The reaper decides that a heartbeat is old with its own clock. Two machines whose clocks differ by a few seconds can disagree. The reaper can then take a job from a worker that is alive.

**The time zone problem.** The time columns use `timestamp without time zone`. In a test on PostgreSQL, `run_at` was stored in the local time of the process, not in UTC. Take an API in one time zone and a worker in another. They read the same stored value as two different times. A scheduled job then runs hours early or hours late.

**The fix.**

1. Change the time columns to `timestamptz`.
2. Set the claim time, the lease time, and the heartbeat time with `now()` in SQL.
3. Compute the reaper cutoff in SQL, for example `now() - interval '30 seconds'`.
4. Compute the retry `run_at` in SQL.

:::caution
Item 4 undoes one choice of the [Retry Engine](/tech-design/retry-engine/). The worker computes the delay in TypeScript, so that SQLite and PostgreSQL run the same code. Use `now()` for the base time and keep the random delay in TypeScript. Then the clock comes from the database, and both drivers still work.
:::

## 2. Stop the processes from fighting over the database

**Schema changes.** The data source sets `synchronize: true`. Every process changes the schema when it starts. A rollout of 10 workers runs this 10 times at the same time. Use migrations. Run them one time for each deploy, before the new processes start.

**Connections.** Each process opens at most 50 connections. 10 processes can open 500. PostgreSQL has a fixed limit, `max_connections`. Put PgBouncer in front of the database.

**The reaper query.** The reaper loads every `executing` job into memory, then filters them in code. A large fleet has many `executing` jobs. Move the filter into the SQL query. Select only jobs whose lease is expired.

## 3. Make a deploy or a crash cheap

**Shutdown.** A worker that stops does not wait for its running jobs. Those jobs stay `executing` until their `timeout_sec` ends. Each stop also counts as one attempt. On `SIGTERM`, the worker must do these steps:

1. Stop claiming new jobs.
2. Wait for the running jobs to end, up to a set time limit.
3. Set its own state to `stopped`.

**Side effects.** The lease fence protects the job row. It does not protect what the job does. A worker that lost its lease can still finish its job and send an email. Give each handler the attempt number. A downstream service can then reject a request from an old attempt. See [What delivery guarantee does the system provide?](/notes/delivery-guarantee/).

## 4. Enforce limits across the whole fleet

**Queue limits.** A queue stores `concurrency` and `rate_per_sec`. No worker reads them. To enforce them, the workers need shared state. Use one of these methods:

| Method | How it works | Cost |
|---|---|---|
| Count at claim time | The claim counts the `executing` jobs of the queue. It claims only up to `concurrency`. | One more query on each claim |
| Token bucket in the database | A row for each queue holds the tokens. A worker takes a token before it claims. | A hot row that all workers update |

**API rate limit.** The optional rate limiter keeps its counts in the memory of one process. With 3 API processes, the real limit is 3 times the set limit. Use a shared store, or do the limiting in an API gateway.

## 5. Remove the database as a single point of failure

Run PostgreSQL with a standby server and automatic failover. Patroni and the managed PostgreSQL services give this.

After a failover, workers lose their connections for a short time. The worker already retries its connection at start, but it does not do so while it runs. Make sure that a worker survives a lost connection. It must retry the claim on the next poll, and it must not stop.

This item removes the single point of failure. It needs no change to the data model.

## 6. Other improvements

- **Idle polling.** Each worker queries the database one time each second, also when the queue is empty. Use `LISTEN`/`NOTIFY` and a short random wait, as the [Polling vs push](/notes/polling-vs-push/) note describes.
- **Old worker rows.** The `worker_nodes` table keeps the row of each dead worker. Add a task that removes old rows.
- **Request tracing.** Put the request ID of the API call into the job. The worker can then write it to its logs, and one ID follows a job from the API to the worker.

## 7. Prove it with fault tests

A claim of "distributed" needs a test that tries to break it. The repository has no tests today. Write a test run that does these things while it checks that no job is lost and no job runs two times:

1. Stop a worker with `kill -9` in the middle of a job.
2. Set the clock of one worker 60 seconds ahead.
3. Set the time zone of one worker to a different value.
4. Cut the database connection of one worker for 20 seconds.
5. Restart the database.

## What to skip

Do not shard the jobs across several PostgreSQL servers now. It is a large change. One tuned PostgreSQL server with `SKIP LOCKED` runs thousands of jobs each second. Make this change only when a measured load shows that one server is not enough.

## Order of work

| Order | Item | Why this order |
|---|---|---|
| 1 | Database clock and `timestamptz` | It can cause wrong behavior today. |
| 2 | Migrations, PgBouncer, reaper query | It removes startup races and connection limits. |
| 3 | Graceful shutdown and attempt number | Each deploy costs less. |
| 4 | Fleet-wide limits | It makes queue settings real. |
| 5 | Database failover | It removes the single point of failure. |
| 6 | Fault tests | It proves items 1 to 5. Write them with each item, not after. |

## Summary

ThorQ scales out today, but one database and several local assumptions still limit it. The first fix is the clock. All timestamps must come from the database, in UTC. After that, remove the startup and connection races, and make shutdown clean. Then enforce the queue limits with shared state, and run the database with a standby. Test each step with a fault, such as a killed worker or a skewed clock.
