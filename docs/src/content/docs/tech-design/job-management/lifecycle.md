---
title: Job Lifecycle
description: The states a job moves through and the rules for each transition.
---

A job moves through a set of states. Each operation is a move from one state to another. This state machine is the center of Job Management.

```
   Create
      │
      ▼
  ┌─────────┐   worker claims   ┌───────────┐   job ends   ┌───────────┐
  │ pending │ ────────────────▶ │ executing │ ───────────▶ │ executed  │
  └────┬────┘                   └───────────┘              └───────────┘
       │                              │ job fails
       │ Cancel                       ▼
       ▼                         ┌───────────┐  retries left   (back to)
  ┌───────────┐                  │  failed   │ ──────────────▶  pending
  │ canceled  │                  └─────┬─────┘
  └───────────┘                        │ no retries left
                                       ▼
                                  ┌───────────┐     Retry
                                  │   dead    │ ──────────▶  pending
                                  └───────────┘
```

The rules of the state machine are strict:

- **Cancel** is legal only from `pending`. You cannot cancel a job that runs now. You cannot cancel a job that is already done.
- **Retry** is legal only from `failed` or `dead`. You cannot retry a job that is pending or that runs now.
- `executed` and `canceled` are final. No operation moves a job out of these states.

:::note
The `failed` state, the `dead` state, and the automatic retry step come from the [Distributed Engine Roadmap](/architecture/distributed-engine/), Phase 3. Job Management adds the manual Retry on top of that work.
:::

Read next: **[Operations](/tech-design/job-management/operations/)**.
