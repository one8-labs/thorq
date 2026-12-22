---
title: "From a switch statement to a handler registry"
description: How ThorQ went from three hard-coded job types to any job type, with one map and one line of registration.
sidebar:
    order: 5
    label: "5. Handler registry"
---

ThorQ shipped with three job types: an API call, a Node.js script, and a Python script. The first worker ran them with a `switch`. This post covers why that stopped working and what replaced it.

## The switch

```ts
switch (job.jobType) {
    case "api_call": return runApiCall(job);
    case "py_fn_call": return runPython(job);
    case "js_fn_call": return runNode(job);
}
```

It is short and clear. It has one problem. To add `send_email`, you edit the core of the worker. Every new job type touches the file that every other job type depends on.

The database never had this limit. The `job_type` column is free text. Only the worker code and the API check limited the types.

## The registry

A handler is a function that runs one job. The registry maps a job type to its handler:

```ts
export type JobHandler = (job: Job) => Promise<void>;

export class HandlerRegistry {
    private readonly handlers = new Map<string, JobHandler>();

    register(jobType: string, handler: JobHandler): this {
        this.handlers.set(jobType, handler);
        return this;
    }

    get(jobType: string): JobHandler | undefined {
        return this.handlers.get(jobType);
    }
    // has(), jobTypes() ...
}
```

All registration sits in one file, `src/core/workers/handlers/index.ts`:

```ts
return registry
    .register("api_call", apiCallHandler)
    .register("py_fn_call", pythonHandler)
    .register("js_fn_call", nodeHandler);
```

The three built-in types are now three entries in a map. They have no special status.

## Adding a job type

Take a new type, `send_email`. You write a handler in its own folder:

```ts
export const sendEmailHandler: JobHandler = async (job) => {
    const { to, subject } = job.payload as { to: string; subject: string };
    await mailer.send(to, subject);
};
```

Then you add one line to the registration file:

```ts
.register("send_email", sendEmailHandler)
```

Start a worker. Create a job with `"job_type": "send_email"`. That is the whole change. The claim, the retry engine, and the dead-letter queue need no edit.

## The handler contract

A handler has one rule for success and one for failure:

- **Return** when the job succeeded. The runner marks it `executed`.
- **Throw** when it failed. The runner stores the message in `last_error`, then retries the job or moves it to `dead`.

A handler does not touch the database. It does not set a status. The runner owns every state change, so a handler cannot get the state machine wrong. The `api_call` handler shows the pattern. A response that is not `2xx` throws:

```ts
if (!response.ok) {
    throw new Error(`api call to ${payload.url} returned status ${response.status}`);
}
```

## A mistake caught at startup

A worker can be told to handle a type it has no handler for. That is a configuration error, and the worker stops at once:

```
WORKER_JOB_TYPES has job types with no handler: send_emial
```

A failure at startup is better than a worker that silently claims nothing.

## What the registry does not solve

- **A typo in a job.** `job_type` is open text. A job created with `"send_emial"` is accepted. No worker handles it, so it waits in `pending` with no error. See [routing by job type](/blog/06-worker-routing/).
- **Handlers live in code.** You add one by editing the registration file and redeploying. There is no plugin loader.

## The takeaway

Replace a switch with a registry when the list of cases belongs to your users, not to you. The cost is one `Map`. The gain is that a new job type never touches the worker core. See [Creating a Worker](/guides/creating-a-worker/) for the full steps.
