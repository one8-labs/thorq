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
       │      ▲                       │ job fails, or its worker dies
       │      │  attempts left        │
       │      └───────────────────────┤  (back to pending, later run_at)
       │ Cancel                       │ no attempts left
       ▼                              ▼
  ┌───────────┐                  ┌───────────┐     Retry
  │ canceled  │                  │   dead    │ ──────────▶  pending
  └───────────┘                  └───────────┘
```

The rules of the state machine are strict:

- **Cancel** is legal only from `pending`. You cannot cancel a job that runs now. You cannot cancel a job that is already done.
- **Retry** is legal only from `failed` or `dead`. You cannot retry a job that is pending or that runs now. The worker no longer writes `failed`. Only rows from before the retry engine can have it.
- `executed` and `canceled` are final. No operation moves a job out of these states.

:::note
The `dead` state and the automatic retry step come from the [Retry Engine](/tech-design/retry-engine/). Cancel and the manual Retry come from the job API. See [Operations](/tech-design/job-management/operations/).
:::

Read next: **[Operations](/tech-design/job-management/operations/)**.
