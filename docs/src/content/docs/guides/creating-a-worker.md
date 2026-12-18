---
title: Creating a Worker
description: How to run a specialized worker and how to add a new job type with its own handler.
---

A worker claims jobs and runs them. ThorQ ships with handlers for three job types: `api_call`, `py_fn_call`, and `js_fn_call`. You create a worker in one of two ways:

- **Run a specialized worker** for the job types that already have handlers. This needs no code.
- **Add a new job type** with your own handler. This needs a small amount of code.

For the design behind this, read [Job Types & Routing](/tech-design/job-types/).

## Run a specialized worker

A general worker handles every registered job type. A specialized worker handles only the types you name. Use `WORKER_JOB_TYPES` to name them.

1. Set `WORKER_JOB_TYPES` to a comma-separated list of job types.
2. Start the server.

```bash
# this worker claims only api_call and js_fn_call jobs
WORKER_JOB_TYPES=api_call,js_fn_call npm start
```

Leave `WORKER_JOB_TYPES` unset to run a general worker that handles every type.

:::note
A worker refuses to start if `WORKER_JOB_TYPES` names a type with no handler. This stops a worker from claiming jobs it cannot run. Register the handler first, then name the type.
:::

## Add a new job type

A new job type needs a handler. A handler is a function that runs one job type.

Each handler lives in its own folder under `src/core/workers/handlers/`, as an `index.ts` that exports one handler. A list in `handlers/index.ts` registers them. You add a job type with two small changes.

### Step 1: Write the handler

Create a folder in `src/core/workers/handlers/` with an `index.ts`. Export a `JobHandler`. It reads the job's payload, does the work, and returns when the work is done.

```ts
// src/core/workers/handlers/sendEmail/index.ts
import type { JobHandler } from "../../registry";

export const sendEmailHandler: JobHandler = async (job) => {
    const payload = job.payload as { to: string; subject: string; body: string };
    await sendEmail(payload.to, payload.subject, payload.body);
};
```

### Step 2: Register the handler

Add one line in `src/core/workers/handlers/index.ts`:

```ts
import { sendEmailHandler } from "./sendEmail";

export function registerHandlers(registry: HandlerRegistry): HandlerRegistry {
    return registry
        .register("api_call", apiCallHandler)
        .register("py_fn_call", pythonHandler)
        .register("js_fn_call", nodeHandler)
        .register("send_email", sendEmailHandler); // your own type
}
```

The worker now handles `send_email` jobs, with the built-in types.

### Step 3: Run the worker

Start a general worker, or a worker for the new type only. The worker runs as its own process, so you can start it without the API:

```bash
# worker that handles send_email and the three built-in types
npm run start:worker

# worker that handles send_email only
WORKER_JOB_TYPES=send_email npm run start:worker
```

### Step 4: Add a job of the new type

Send a job with the new `job_type`:

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "send_email",
        "payload": { "to": "user@example.com", "subject": "Hi", "body": "Welcome" },
        "run_at": "2026-01-01T00:00:00Z"
    }'
```

## The handler contract

A handler must obey four rules:

- **It reads the job's payload.** The `payload` field is the data you sent at enqueue time. Cast it to the shape your handler expects.
- **It returns when the work is done.** ThorQ then marks the job `executed`.
- **It throws on a failure.** ThorQ catches the error, marks the job `failed`, and records the error message in `last_error`.
- **It bounds its own time.** The job's `timeoutSec` field is the time limit. Use it to stop a call that runs too long, for example with `AbortSignal.timeout(job.timeoutSec * 1000)`.

:::caution
A handler can run more than once for one job, through a retry or a reclaim. Make the handler idempotent, so a repeat run does not cause a repeat effect, such as a double charge. See [What delivery guarantee does the system provide?](/notes/delivery-guarantee/).
:::

## Make sure a worker handles the type

A job with a job type that no worker handles does not fail. It waits as `pending`, with no error.

:::caution
After you add a new job type, make sure at least one running worker registers its handler. If no worker handles the type, its jobs stall with no sign of a problem.
:::

For how a worker claims only its own job types, read [Job Distribution](/tech-design/job-distribution/).
