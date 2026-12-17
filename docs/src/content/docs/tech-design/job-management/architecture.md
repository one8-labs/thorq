---
title: Architecture
description: The read path, the state-change path, and the worker, and why they are separate.
---

Job Management has two paths to the data. The worker is a third writer to the same table. All three meet at one column: `status`.

```
   HTTP clients
        │
        ▼
 ┌──────────────────┐        ┌────────────────────┐
 │  Read path        │        │  State-change path  │
 │  Retrieve         │        │  Cancel             │
 │  Inspect          │        │  Retry              │
 └────────┬─────────┘         └─────────┬──────────┘
          │ reads                        │ conditional UPDATE
          ▼                              ▼
   ┌──────────────────────────────────────────────┐
   │   jobs table (status is the shared gate)      │
   └──────────────────────────────────────────────┘
                     ▲
                     │ claim: conditional UPDATE on status='pending'
             ┌───────┴────────┐
             │  Worker loop    │
             └────────────────┘
```

The read path and the state-change path are separate on purpose. The worker claims and runs jobs on its own. These three writers never coordinate in code. They coordinate through the `status` column in the database.

## Components, And Why Each Is Separate

| Component | What it does | Why it is not part of its neighbor |
|---|---|---|
| **Read path** (Retrieve, Inspect) | Read one job or a page of jobs. | Kept apart from the state-change path. A large Inspect scan must not slow down a Cancel request. |
| **State-change path** (Cancel, Retry) | Move a job to a new state with one guarded update. | This is the only writer that a user controls. It must go through the same status gate as the worker, so the database decides every race. |
| **State-transition service** | Hold the rules for which state change is legal. | One place owns the rules. If each endpoint checked the status by itself, the rules would differ between Cancel, Retry, and the worker. |
| **Worker loop** (exists today) | Claim and run due jobs. | The worker and the user both write `status`. They must share one gate, or a cancel and a claim can both win. |

Read next: **[The Safe State Change](/tech-design/job-management/safe-state-changes/)**.
