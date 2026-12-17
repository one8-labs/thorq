---
title: Architecture
description: The control plane, the data plane, and the one shared table that both use.
---

Queue Management has two planes. The control plane changes queue settings. The data plane reads them to run jobs. They meet at one place: the `queues` table.

```
   Operator / clients
          │
          ▼
 ┌────────────────────┐   writes settings    ┌────────────────────┐
 │  Control plane     │ ──────────────────▶  │   queues table     │
 │  Create / Configure│                      │  (name, priority,  │
 │  Pause / Resume    │                      │   concurrency,     │
 │  Drain / Inspect   │ ◀──────────────────  │   rate, state)     │
 └────────────────────┘    reads settings    └─────────┬──────────┘
                                                       │reads in claim
                                              ┌────────┴──────────┐
                                              │   Worker loop     │
                                              │   (data plane)    │
                                              └───────────────────┘
```

The control plane writes a row. Every worker reads that row. There is no copy of the settings anywhere else. This is what lets a pause reach the whole fleet with one write.

## Components, And Why Each Is Separate

| Component | What it does | Why it is not part of its neighbor |
|---|---|---|
| **Control plane** (Create, Configure, Pause, Resume, Drain) | Write queue settings and state. | Operator actions are rare. They must not run inside the per-second claim loop, or a slow write would delay every claim. |
| **`queues` table** | Hold the one committed copy of each queue's settings and state. | A shared row is the only way every worker sees the same settings. Per-worker memory would let two workers disagree. |
| **Worker claim** (reads settings) | Read queue settings in the claim and apply them. | The worker reads settings in the claim it already does. A separate config-cache component would add a staleness window to a pause, which must be prompt. |
| **Create guard** | Reject a new job for an archived queue. | The queue's state decides whether Create is legal. The guard reads the same `state` column, so one source controls the rule. |

Read next: **[The Settings Reach Every Claim](/tech-design/queue-management/settings-propagation/)**.
