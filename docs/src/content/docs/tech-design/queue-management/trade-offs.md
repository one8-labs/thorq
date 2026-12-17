---
title: Trade-offs & Gaps
description: The design decisions behind Queue Management and what the design does not do.
---

## Trade-offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| Read queue settings inside the claim | Cache settings in each worker with a time-to-live | A pause or a priority change reaches every worker within one tick | One extra indexed join on each claim, on each worker |
| Strict queue priority order | Weighted fair sharing across queues | Simple and predictable, and it matches "configure priorities" directly | A busy high-priority queue can starve a low-priority queue |
| Pause stops new jobs only | Stop jobs that already run | A running job has side effects that are hard to undo | A pause is not immediate for jobs that already run |
| A `state` column with soft states | Separate tables, or delete the queue | One row holds the queue's whole lifecycle, and the history stays | Archived rows stay in the table and it grows |
| One row for settings and state | Split settings from runtime state into two rows | One read gets everything the claim needs | A settings change and a state change share one row and one audit trail |

## Known gaps and non-goals

- **No hard stop for a running job.** Pause and drain stop new jobs only. A cooperative stop of a running job is a non-goal for the first version.
- **No weighted fair scheduling.** The first version serves queues by strict priority. Fair sharing across queues is a later addition.
- **No per-tenant queue quotas.** The design does not limit how many queues a tenant can create.
- **Concurrency and rate need Phase 4.** Queue Management stores the concurrency and rate numbers. The worker enforces them only after [Distributed Engine Roadmap](/architecture/distributed-engine/) Phase 4 lands.

## Where this fits

Queue Management has one hard problem, and one mechanism solves it. The worker reads queue settings [inside the claim it already runs](/tech-design/queue-management/settings-propagation/). A pause is then one write to the `state` column, and the next tick on every worker honors it. This is the same idea that [Job Management](/tech-design/job-management/) and [Worker Management](/tech-design/worker-management/) use: one shared store, read by every worker, with no per-worker copy to go stale.
