---
title: Queue States
description: The states a queue moves through and the rules for each transition.
---

A queue moves through a small set of states. Each control operation is a move from one state to another.

```
   Create
      │
      ▼
  ┌─────────┐   Pause    ┌─────────┐
  │ active  │ ─────────▶ │ paused  │
  │         │ ◀───────── │         │
  └────┬────┘   Resume   └─────────┘
       │
       │ Drain
       ▼
  ┌──────────┐   in-flight jobs reach zero   ┌──────────┐
  │ draining │ ───────────────────────────▶  │ archived │
  └──────────┘                               └──────────┘
```

The rules of the state machine are strict:

- **active** — the worker claims and runs jobs from this queue.
- **paused** — the worker claims no new jobs from this queue. Jobs that already run continue. Resume returns the queue to `active`.
- **draining** — the worker claims no new jobs. The queue waits for its running jobs to finish. The operator uses drain before an archive.
- **archived** — the queue is closed. The worker claims nothing. A user cannot create a new job on an archived queue.

:::note
The worker treats `paused` and `draining` the same way. It claims no new jobs from either. The difference is the operator's intent. Drain is a planned shutdown. Pause is a stop that you expect to resume.
:::

Read next: **[Operations](/tech-design/queue-management/operations/)**.
