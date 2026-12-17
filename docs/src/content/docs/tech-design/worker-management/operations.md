---
title: Operations
description: The five Worker Management operations and the read cost that shapes the design.
---

Each row is one operation. The worker itself drives the first three. An operator drives the last two.

| Operation | Actor | Mechanism |
|---|---|---|
| Register | Worker (at startup) | Insert a row in `worker_nodes`. |
| Heartbeat | Worker (every ~10s) | Update `last_heartbeat_at` to `now()`. |
| Deregister | Worker (clean shutdown) | Set the worker state to `stopped`. |
| Set capacity | Operator or config | Set the worker's max in-flight jobs. |
| Inspect | Operator | `GET /workers`, `GET /workers/:id`. |

## Workload

Heartbeats are small and frequent. The worker fleet is small. These facts decide the design.

- **Heartbeat writes are cheap.** Each worker writes one row every ten seconds. Fifty workers make about five writes per second.

  **Takeaway:** heartbeat load is negligible. The interval can stay short for fast detection, with no cost worry.

- **Detection latency is the sum of the interval and the grace.** With a ten-second interval and a thirty-second timeout, a dead worker's jobs stall up to about thirty seconds.

  **Takeaway:** the design cost is the choice of timeout, not query speed. Tune the timeout against false positives, not against database load.

- **The registry is tiny.** It holds one row per worker, so tens to a few hundred rows.

  **Takeaway:** the reaper's scan of `worker_nodes` is trivial. The hard part is the rule it applies, not the rows it reads.

Read next: **[The worker_nodes Table](/tech-design/worker-management/data-model/)**.
