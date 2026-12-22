---
title: "One codebase, three ways to start: API, worker, or both"
description: Why ThorQ splits the API and the worker into separate processes, and how each one starts and stops.
sidebar:
    order: 7
    label: "7. API and worker split"
---

ThorQ began as one server that took requests and ran jobs. That is easy to start and hard to scale. This post covers the split into separate processes, and the shared shutdown code that keeps them tidy.

## Why split

The API and the worker have opposite load shapes. The API is light. It validates a request and writes one row. The worker is heavy. It runs 100 jobs at once and starts child processes.

In one process, a burst of jobs slows the API. A burst of API traffic competes with the workers for the same event loop. You also cannot add more workers without adding more APIs.

## Three entrypoints

| Command | File | What runs |
|---|---|---|
| `npm run start:api` | `entrypoints/api.ts` | The HTTP server only |
| `npm run start:worker` | `entrypoints/worker.ts` | The worker only |
| `npm start` | `entrypoints/all.ts` | Both, in one process |

The API entrypoint is short:

```ts
await connectWithRetry();
const app = createApp(dataSource);
const server = app.listen(config.port);
installLifecycle(() => { server.close(); });
```

The worker entrypoint connects, registers the worker, and starts the timers:

```ts
await connectWithRetry();
const worker = await startWorkerProcess(dataSource);
installLifecycle(() => worker.stop());
```

`all.ts` does both. Use it for development. In production, run the two roles apart, so you can scale them apart.

## They share nothing but the database

The API and the worker never talk to each other. The API writes a job row. The worker finds it on its next poll. No queue, no socket, no shared memory sits between them.

That has two effects. Either side can restart without the other noticing. And any number of each can run. Three API processes behind a load balancer and ten workers is a valid layout.

## One lifecycle for every process

The same helper, `installLifecycle`, wraps every entrypoint. It handles two kinds of event:

- **`SIGTERM` and `SIGINT`.** Call the stop function, close the database connection, exit with code 0.
- **An unexpected error.** An error the code expected, such as a bad request, is logged and the process continues. An error it did not expect stops the process with exit code 1, so the supervisor restarts it.

```ts
process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
```

`connectWithRetry` helps at startup. It tries the database five times, two seconds apart. A worker that boots before its database does not need a manual restart.

## What the split did not fix

:::caution
A worker that gets `SIGTERM` stops its timers and marks itself `stopped`. It does not wait for the jobs it is running. Those jobs stay `executing` until the [reaper](/blog/10-lease-and-reaper/) finds them. Each interrupted job also counts as a failed attempt.
:::

A clean drain needs three steps: stop claiming, wait for running jobs up to a limit, then exit. The note on [making ThorQ truly distributed](/notes/making-thorq-distributed/) lists it as a fix.

## The takeaway

Split processes by load shape, and let the database be the only meeting point. Then each part scales and restarts on its own. Run `start:api` and `start:worker` in production. Keep `npm start` for your laptop.
