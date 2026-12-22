---
title: "Worker registry and heartbeats: telling dead from slow"
description: How each worker registers itself, beats every 10 seconds on its own timer, and gives the reaper the signal it needs.
sidebar:
    order: 9
    label: "9. Registry & heartbeats"
---

A worker has not reported in for 40 seconds. Is it dead, or is it busy with a long job? The two look the same from outside. If ThorQ guesses wrong, it either loses a job or runs it twice. The worker registry exists to answer this question.

## One row per worker process

When a worker starts, it writes a row to the `worker_nodes` table:

```ts
await dataSource.getRepository(WorkerNode).save({
    id,                    // "<hostname>-<uuid>"
    hostname: hostname(),
    state: "active",
    capacity,
    startedAt: now,
    lastHeartbeatAt: now,
});
```

The ID is the host name plus a random UUID. A restarted process gets a new ID and a new row. So the ID names one process, not one machine.

`GET /workers` lists the rows, most recent heartbeat first:

```json
{
    "id": "worker-host-1-c00bc293-c9dc-4384-8645-a4a3f80b895c",
    "hostname": "worker-host-1",
    "state": "active",
    "capacity": 100,
    "startedAt": "2026-12-21T07:09:36.919Z",
    "lastHeartbeatAt": "2026-12-21T07:09:46.921Z"
}
```

## The heartbeat

Every 10 seconds, the worker updates its own `lastHeartbeatAt`:

```ts
export function startHeartbeat(dataSource: DataSource, id: string): NodeJS.Timeout {
    return setInterval(() => {
        heartbeat(dataSource, id).catch((err) =>
            logger.error({ err, workerId: id }, "heartbeat failed"),
        );
    }, HEARTBEAT_INTERVAL_MS);
}
```

Two choices in this code matter.

**It has its own timer.** The heartbeat does not run inside the poll loop. A poll tick that takes a long time cannot delay a heartbeat. A worker that is busy keeps beating. And as the [concurrency post](/blog/02-worker-concurrency/) shows, job code runs in child processes or waits on sockets, so the event loop stays free to fire the timer.

**A failed beat is only logged.** If one update fails, the worker does not stop. One missed beat means nothing. Three in a row will.

## Reading the signal

The reaper treats a worker as dead when one of two things is true:

| Signal | Meaning |
|---|---|
| `state = 'stopped'` | The worker shut down cleanly and said so |
| `lastHeartbeatAt` older than 30 seconds | The worker missed 3 beats in a row |

A busy worker passes both tests. It is `active`, and its last beat is under 10 seconds old. A crashed worker fails the second test after 30 seconds. A worker on a machine that lost power never writes `stopped`, so the stale heartbeat is the only way to find it.

## Why 30 seconds

The number is a trade between two mistakes:

- **Too short**, say 12 seconds, and one slow database write looks like a death. The reaper then takes jobs from a live worker.
- **Too long**, say 5 minutes, and a crashed worker's jobs wait that long before anyone recovers them.

Three missed beats is a common middle point. A single late beat is forgiven. A real crash is found in half a minute.

## What the registry does not do

- **It does not clean up.** Each restart adds a row, and no task removes the old ones. A fleet that deploys often builds a long list of `stopped` and stale rows.
- **It does not check coverage.** The table does not record which job types a worker handles. So ThorQ cannot yet warn that a type has no worker. See [routing by job type](/blog/06-worker-routing/).
- **The `draining` state is only declared.** The type allows `active`, `draining`, and `stopped`, but the code writes only `active` and `stopped`.

## The takeaway

Make liveness a fact the system records, not a guess. A cheap heartbeat on its own timer, plus a clean `stopped` on shutdown, gives the next piece everything it needs. That piece is the [lease and reaper](/blog/10-lease-and-reaper/). See also [Worker Management](/tech-design/worker-management/).
