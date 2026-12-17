---
title: How do you manage concurrency inside one Node.js worker?
description: One semaphore bounds every job type, because no job type runs CPU work on the worker's own event loop.
sidebar:
    order: 9
    label: Worker concurrency
---

One worker uses one semaphore. It caps the jobs it runs at once, across every job type. It needs no separate limit for I/O-bound work and CPU-bound work, because no job type runs CPU work on the worker's own event loop.

## The one semaphore

The worker builds one limiter at startup and reuses it on every poll tick:

```ts
const limit = pLimit(MAX_CONCURRENT_JOBS); // 100

await Promise.allSettled(
    jobs.map((job) => limit(() => processJob(dataSource, job))),
);
```

Every claimed job, of any `job_type`, goes through this same limiter. At most 100 jobs run at once, and a 101st job waits for a slot to open.

## Why one limit covers every job type

A plain semaphore works well for I/O-bound work. It works badly for CPU-bound work on a single thread, because a CPU-heavy job blocks the event loop and starves every other job that is only waiting on I/O.

ThorQ does not have this problem, because no job type does its CPU work on the worker's own event loop:

- **An API call job** does one thing: `await fetch(...)`. This is I/O. The event loop is free while it waits for the response.
- **A function call job** (`py_fn_call`, `js_fn_call`) does not run the script in the worker's process at all. The worker writes the code to a file and runs it with `node:child_process execFile`, in a separate OS process. The worker only awaits that child process.

So from the event loop's view, every job type is "wait for an outside thing to finish," whether that thing is a socket or a child process. This is exactly the shape a semaphore is for. The worker needs no `worker_threads` and no CPU-bound path, because the one job type that could be CPU-heavy already runs outside the worker's process.

## The limit it does not cover

The single number bounds the count of jobs. It does not bound the kind of load each job puts on the host.

- 100 jobs of `api_call` open 100 sockets. This is a light load.
- 100 jobs of `py_fn_call` or `js_fn_call` start 100 child processes. Each one pays the cost of a new process and a new language runtime. This is a much heavier load, on memory and on the operating system's process table.

:::caution
A queue made up mostly of `py_fn_call` or `js_fn_call` jobs can try to start 100 interpreter processes at once on one worker. This can exhaust memory or hit the host's process limit, well before 100 concurrent `fetch` calls would cause any strain. The current limit bounds job count, not host resource use.
:::

## A split limit, as a later addition

A second, smaller limiter for the process-spawning job types would close this gap:

```ts
const ioLimit = pLimit(100);          // api_call
const processLimit = pLimit(20);      // py_fn_call, js_fn_call

const limitFor = (jobType: string) =>
    jobType === "api_call" ? ioLimit : processLimit;
```

Each job then runs through the limiter that matches its resource cost, not one limiter for all of them. This is not built today. The worker uses one limit for every job type.

For how a job type picks its handler, read [Job Types & Routing](/tech-design/job-types/). For the bounds that cap concurrency at the queue and the fleet level, read [Concurrency Control](/tech-design/concurrency-control/).
