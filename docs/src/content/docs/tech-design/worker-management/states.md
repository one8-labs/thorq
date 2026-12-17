---
title: Worker States
description: The states a worker moves through, and why one state is set by another process.
---

A worker moves through a small set of states. The worker sets most of them itself. One state, `dead`, is set by another process, because a dead worker cannot speak for itself.

```
   Register
      │
      ▼
  ┌─────────┐   stop signal   ┌──────────┐   in-flight jobs end   ┌─────────┐
  │ active  │ ──────────────▶ │ draining │ ─────────────────────▶ │ stopped │
  └────┬────┘                 └──────────┘                        └─────────┘
       │
       │ misses heartbeats past the timeout
       ▼
  ┌─────────┐
  │  dead   │   (set by the reaper — its jobs become reclaimable)
  └─────────┘
```

The rules of the state machine are strict:

- **active** — the worker sends heartbeats and claims jobs.
- **draining** — the worker got a stop signal. It claims no new jobs. It finishes its running jobs.
- **stopped** — the worker exited in a clean way. Its row can be removed.
- **dead** — the worker missed its heartbeats past the timeout. The reaper infers this state. The worker's leased jobs become reclaimable.

:::note
Only the `dead` path is a failure. The `draining` and `stopped` path is a planned shutdown. A draining worker tells the fleet it is leaving, so the reaper does not need to guess.
:::

Read next: **[Operations](/tech-design/worker-management/operations/)**.
