---
title: Trade-offs & Gaps
description: The design decisions behind Job Management and what the design does not do.
---

## Trade-offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| One conditional UPDATE for each state change | Read the job, check the status in code, then write | The database decides the race in one atomic step | Complex checks across many fields are harder to do in one SQL statement |
| Cancel is legal only from `pending` | Stop a job that already runs | A job that runs has side effects that are hard to undo | A user cannot stop a long job after it starts |
| A `canceled` state, kept in the table | Delete the job row | The history and the audit trail stay available | The table grows, because canceled rows stay |
| Retry resets the same job row | Create a new job row for each retry | One ID keeps the full history and the idempotency key | Each attempt is not a separate row (the `job_attempts` table holds per-attempt detail instead) |
| Inspect returns a fixed page size | Return every matching row | Memory use stays bounded during a backlog | The client must send more requests to read all pages |
| A cursor by job ID for each page | An offset or a page number | A new job does not move the rows of the next page, and a deep page stays fast | A client cannot jump to page 40. It must read the pages in order |
| A repeat cancel gives `200`, a repeat retry gives `409` | The same code for both | A `canceled` job is the result the client asked for. A `pending` job can also be a job that never failed, so `200` can mislead | The two operations do not answer a repeat in the same way |

## Known gaps and non-goals

- **No stop for a running job.** Cancel works only before a job starts. A cooperative stop needs the worker to check a flag during the run. This is a non-goal for the first version.
- **No bulk operations.** This design acts on one job at a time. Cancel-many and retry-many are a later addition.
- **Retry does not change the payload.** A manual retry runs the same payload again. To change the payload, create a new job.

## Where this fits

Job Management has one hard problem, and one mechanism solves it. The [compare-and-set update](/tech-design/job-management/safe-state-changes/) makes Cancel safe against the worker, makes Retry safe against a double run, and makes both safe to repeat. The worker uses the same status gate for its claim. [Queue Management](/tech-design/queue-management/) and [Worker Management](/tech-design/worker-management/) extend the same idea to queues and workers.
