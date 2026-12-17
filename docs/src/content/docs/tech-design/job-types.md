---
title: "Tech Design: Job Types & Routing"
description: How to open ThorQ from three built-in job types to any job type, with workers that pull only the types they handle.
---

Today ThorQ runs three job types: an API call, a Node.js script, and a Python script. This is focused. This page shows how to open ThorQ to any job type, so it becomes a general job queue. The change is small, because a worker can pull jobs by their `job_type`.

:::caution
This page is a design proposal. Today the `job_type` is a fixed set of three values, and the worker runs them from a hardcoded switch. Every worker runs every type. The handler registry and the type routing below are the plan.
:::

## The One Hard Problem

A symmetric worker runs any job, so every job always has a worker. Routing by type breaks that promise.

> **Let a worker pull only the job types it can run, without leaving a job type that no worker runs.**

Once a worker pulls by type, a job type can have no live worker. Its jobs then sit `pending` forever. This coverage problem is the cost of a flexible type system. If you read one section, read [The Coverage Problem](#the-coverage-problem).

## Today: three types, one switch

The job carries a `job_type`. The worker reads it and runs a fixed branch:

```ts
switch (job.jobType) {
    case "api_call": return runApiCall(job);
    case "py_fn_call": return runPython(job);
    case "js_fn_call": return runNode(job);
}
```

Two things make this focused:

- The `job_type` is a fixed set of three values, checked at the API edge.
- The worker holds the three handlers in code. It cannot run a type it does not know.

The database column is already a free text column. So only the schema check and the switch limit the types. The change is close.

## The change: a handler registry

Replace the switch with a registry. A handler is a function that runs one job type. The worker registers a handler for each type it can run.

```ts
const handlers = new Map<string, JobHandler>();
handlers.set("api_call", runApiCall);     // built in
handlers.set("py_fn_call", runPython);    // built in
handlers.set("js_fn_call", runNode);      // built in
handlers.set("send_email", runSendEmail); // your own type
```

The three built-in types become three registered handlers. A user adds a new type by registering one more handler. The worker runs the handler that matches a claimed job's `job_type`.

## Route the claim by job_type

A worker knows its types: the keys of its registry. The claim then pulls only those types. It adds one clause to the claim:

```sql
SELECT id FROM jobs
WHERE status = 'pending'
  AND run_at <= now()
  AND job_type = ANY(:handled_types)
ORDER BY priority DESC, run_at ASC
FOR UPDATE SKIP LOCKED
LIMIT :free_capacity;
```

The worker passes its registry keys as `handled_types`. So a worker claims only jobs it can run. The claim stays safe. `SKIP LOCKED` still gives each job to one worker. Routing only narrows which jobs a worker sees.

## General and specialized workers

The registry decides what a worker pulls. This gives two worker shapes from one design.

- **A general worker** registers a handler for every type. It pulls any job. This is the symmetric worker ThorQ has today.
- **A specialized worker** registers a handler for a few types. A worker with a GPU registers the `ml_inference` type. A cheap worker registers the `send_email` type. Each worker pulls only its own work.

So an operator can send a heavy job type to strong machines and a light job type to cheap ones, with no change to the claim.

## The Coverage Problem

This section is the reason for the document. Routing lets a job type have no live worker. Its jobs then stay `pending` with no error. Nothing runs them.

The [worker registry](/tech-design/worker-management/) knows which types each live worker handles. So the system can list the covered types. A monitor compares the job types in the queue against the covered types. It alerts on a type with no worker.

:::caution
A job with a job type that no worker handles does not fail. It waits. Make sure every job type in use has at least one live worker, or its jobs stall with no sign of an error.
:::

## Keeping The Claim Fast

The routed claim filters by `status`, `run_at`, and `job_type`. An index that covers all three keeps it fast:

```sql
CREATE INDEX jobs_claim_idx ON jobs (status, job_type, run_at)
WHERE status = 'pending';
```

The partial `WHERE status = 'pending'` keeps the index small, as the [bloat note](/notes/postgres-bloat-and-vacuum/) describes. The `job_type` column lets a specialized worker's claim skip the other types without a scan.

## Trade-Offs

| Decision | Alternative | Why | What we give up |
|---|---|---|---|
| A handler registry per worker | A fixed switch in the worker code | A user adds a job type with no change to the worker core | A job type with no registered handler has no worker |
| Route the claim by `job_type` | Every worker runs every type | An operator sends a job type to the right machines | A job type with no live worker stalls, with no error |
| An open string `job_type` | A fixed set of allowed types | Any new type works with no schema change | A typo in a type makes a job no worker runs |
| Keep the built-in types as handlers | Drop them for custom types only | The API call and the script keep working, with no special case | The built-in types are now plugins, not core, so they can be removed by mistake |

## Known Gaps And Non-Goals

- **Not built yet.** Today the `job_type` is a fixed set, and the worker uses a switch. The registry and the routing are the design.
- **No coverage monitor yet.** The design needs a check that every job type in use has a live worker. This depends on the [worker registry](/tech-design/worker-management/).
- **No per-type retry or rate policy yet.** A later change can set a backoff or a rate for each job type, not only for each queue.

## Summary

ThorQ is focused today because the `job_type` is a fixed set and the worker runs it from a switch. The database already stores the type as free text, so the change is small. Replace the switch with a handler registry, and a user adds any job type by registering a handler. Add one `job_type` clause to the claim, and a worker pulls only the types it handles. This opens ThorQ from a three-type scheduler to a general job queue, with general or specialized workers. The one new risk is coverage: a job type with no worker stalls, so the design watches the worker registry for an uncovered type. Read [Job Distribution](/tech-design/job-distribution/) for the claim that this routing extends.
