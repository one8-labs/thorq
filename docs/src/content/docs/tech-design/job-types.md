---
title: "Tech Design: Job Types & Routing"
description: How to open ThorQ from three built-in job types to any job type, with workers that pull only the types they handle.
---

ThorQ ships with three built-in job types: an API call, a Node.js script, and a Python script. It is not limited to them. A worker pulls jobs by their `job_type`, so you can add your own job types and send each type to the workers that handle it.

:::note
The handler registry and the type routing on this page are built. A worker registers a handler for each type it runs, and it claims only those types. The coverage monitor and the per-type policies in [Known Gaps](#known-gaps-and-non-goals) are not built yet.
:::

## The One Hard Problem

A symmetric worker runs any job, so every job always has a worker. Routing by type breaks that promise.

> **Let a worker pull only the job types it can run, without leaving a job type that no worker runs.**

Once a worker pulls by type, a job type can have no live worker. Its jobs then sit `pending` forever. This coverage problem is the cost of a flexible type system. If you read one section, read [The Coverage Problem](#the-coverage-problem).

## Before: three types, one switch

Earlier the worker read the `job_type` and ran a fixed branch:

```ts
switch (job.jobType) {
    case "api_call": return runApiCall(job);
    case "py_fn_call": return runPython(job);
    case "js_fn_call": return runNode(job);
}
```

Two things made this focused:

- The `job_type` was a fixed set of three values, checked at the API edge.
- The worker held the three handlers in code. It could not run a type it did not know.

The database column was already free text. So only the schema check and the switch limited the types.

## The handler registry

The switch is now a registry. A handler is a function that runs one job type. A worker registers a handler for each type it can run.

```ts
const registry = new HandlerRegistry();
registry.register("api_call", runApiCall);     // built in
registry.register("py_fn_call", runPython);    // built in
registry.register("js_fn_call", runNode);      // built in
registry.register("send_email", runSendEmail); // your own type
```

The three built-in types are three registered handlers. You add a new type by registering one more handler. The worker runs the handler that matches a claimed job's `job_type`. A job type with no handler is not accepted into the worker's set, so the worker fails fast at startup if it is told to handle a type it has no handler for.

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

:::note
The `job_type` filter is built. The `LIMIT :free_capacity` clause is the separate bounded-batch work, which is not built yet. See [Job Distribution](/tech-design/job-distribution/).
:::

## General and specialized workers

The registry decides what a worker pulls. This gives two worker shapes from one design.

- **A general worker** registers a handler for every type. It pulls any job. This is the default worker, started with no `WORKER_JOB_TYPES`.
- **A specialized worker** sets `WORKER_JOB_TYPES` to a subset of its types. A worker with a GPU handles `ml_inference`. A cheap worker handles `send_email`. Each worker pulls only its own work.

```bash
# a worker that handles only these two types
WORKER_JOB_TYPES=api_call,send_email npm start
```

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

- **No coverage monitor yet.** A job type with no live worker stays `pending` with no error. The design needs a check that every job type in use has a live worker. This depends on the [worker registry](/tech-design/worker-management/), which is not built yet.
- **Handlers are registered in code.** You add a custom handler by registering it in the server's startup code. There is no plugin or external handler loader yet.
- **No per-type retry or rate policy yet.** A later change can set a backoff or a rate for each job type, not only for each queue.

## Summary

ThorQ is no longer limited to three job types. The worker's switch is now a handler registry, so you add any job type by registering a handler. The claim carries one `job_type` clause, so a worker pulls only the types it handles. Set `WORKER_JOB_TYPES` to make a specialized worker, or leave it unset for a general worker. This makes ThorQ a general job queue, with general or specialized workers from one design. The one new risk is coverage: a job type with no worker stalls, so a later monitor will watch the worker registry for an uncovered type. Read [Job Distribution](/tech-design/job-distribution/) for the claim that this routing extends.
