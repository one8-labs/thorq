---
title: Operations
description: The six Queue Management endpoints and the read cost that shapes the design.
---

Each operation is one endpoint over one service.

| Operation | Method and path | Result |
|---|---|---|
| Create | `POST /create-queue` | A new queue in `active`. |
| Configure | `PATCH /queues/:id` | New priority, concurrency, or rate. |
| Pause | `POST /queues/:id/pause` | The queue moves to `paused`. |
| Resume | `POST /queues/:id/resume` | The queue moves to `active`. |
| Drain | `POST /queues/:id/drain` | The queue moves to `draining`. |
| Inspect | `GET /queues/:id` | The queue's settings and state. |

## Workload

Queue settings are small and they change rarely. The worker reads them often. These facts decide the design.

- **Queue count is small.** A system has tens to a few thousand queues, not millions. A queue row is tiny.

  **Takeaway:** all queue settings fit in memory and in one cheap index. The cost of reading them is never the problem.

- **The worker already reads the database every tick.** The claim query runs once per second on every worker. It already opens a transaction and reads the `jobs` table.

  **Takeaway:** the worker can read queue settings inside that same claim with one indexed join. The extra cost is one small lookup per tick, not a new round trip.

- **Pause must be fast.** An operator expects a pause to stop new jobs within about one second.

  **Takeaway:** a per-worker cache with a long time-to-live cannot meet this. A cache would keep a paused queue running until the cache expires. Reading settings in the claim meets NFR 1 by construction.

Read next: **[The queues Table](/tech-design/queue-management/data-model/)**.
