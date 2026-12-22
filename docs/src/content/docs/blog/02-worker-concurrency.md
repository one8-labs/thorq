---
title: "Worker concurrency: 100 jobs on one Node.js process"
description: How one semaphore bounds every job type, and why the worker's event loop stays free while jobs run.
sidebar:
    order: 2
    label: "2. Worker concurrency"
---

One ThorQ worker is one Node.js process. It runs up to 100 jobs at the same time. Node.js runs JavaScript on one thread, so the number sounds wrong. This post explains why it works, and where it stops working.

## One semaphore

The worker builds one limiter at startup. It is `p-limit`, a small library that works like a counter of free slots:

```ts
const limit = pLimit(MAX_CONCURRENT_JOBS); // 100

await Promise.allSettled(
    jobs.map((job) => limit(() => runJob(dataSource, registry, job, workerId))),
);
```

Every claimed job passes through the same limiter, whatever its job type. The 101st job waits until one of the first 100 ends.

`Promise.allSettled` matters here. One failed job must not stop the others. The runner catches each error itself, so the batch always settles.

## Why one number is enough

A semaphore is the right tool for work that waits. It is the wrong tool for work that computes. A job that loops over a million rows on the main thread blocks every other job on that process.

ThorQ has no such job type. Look at what each built-in handler does:

| Job type | What the worker does | Where the CPU work happens |
|---|---|---|
| `api_call` | `await fetch(url)` with a timeout | On the remote server |
| `js_fn_call` | writes the code to a file, runs `node` on it | In a child process |
| `py_fn_call` | writes the code to a file, runs `python3` on it | In a child process |

The script handler uses `execFile` from `node:child_process`:

```ts
await writeFile(scriptPath, code);
await execFileAsync(interpreter, [scriptPath], { timeout: timeoutSec * 1000 });
```

The worker only awaits the child process. So the event loop stays free, and 100 waiting jobs cost almost nothing. The `finally` block removes the temporary folder, also when the script fails or times out.

## Running jobs do not hold database connections

A job that waits on a socket does not use the database. The worker uses the connection pool for the claim and for the status writes only. The pool holds 50 connections. A worker with 100 running jobs still needs only one or two of them at a time.

## Where one number is not enough

The limit counts jobs. It does not count weight. A hundred `api_call` jobs open 100 sockets. A hundred `js_fn_call` jobs start 100 `node` processes, and each one needs its own memory.

:::caution
A queue that holds mostly script jobs can make one worker start 100 interpreter processes at once. The host can run out of memory before the limit helps. Today, lower `MAX_CONCURRENT_JOBS`, or run script jobs on their own workers. See [routing by job type](/blog/06-worker-routing/).
:::

A second, smaller limiter for script jobs would fix this. It is not built. The sketch:

```ts
const ioLimit = pLimit(100);      // api_call
const processLimit = pLimit(20);  // py_fn_call, js_fn_call
```

## Ticks overlap

The poll runs on `setInterval`, once each second. It does not wait for the previous tick to finish. A slow batch can still run when the next tick starts. So the worker cannot trust "I am idle" from one moment to the next. The [bounded-batch claim](/blog/11-bounded-batch-claim/) post shows how the worker counts its own free slots to stay safe.

## The takeaway

A semaphore is enough when every job only waits. Check that claim for each new job type. If a handler computes on the main thread, it breaks the model. Move it to a child process first. For the full note, see [Worker concurrency](/notes/worker-concurrency/).
