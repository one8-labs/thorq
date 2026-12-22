---
title: Using ThorQ Effectively
description: How a team or a company plans, configures, and operates ThorQ for production background work.
---

This guide is for a team that wants to run ThorQ in production. It tells you when ThorQ is a good fit and how to set it up. It also tells you how to design your jobs and how to operate ThorQ each day.

For the first steps, read [Using ThorQ](/guides/using-thorq/). For each endpoint, read the [API Reference](/api/).

## Decide If ThorQ Is The Right Tool

ThorQ runs background work outside your request path. Your service sends a job to ThorQ and replies to its user at once. A ThorQ worker then does the slow work.

### Good fits

| Use case | Why ThorQ fits |
|---|---|
| Send emails or notifications | A slow mail provider does not slow your API. A failed send retries with backoff. |
| Call webhooks of partners | A partner outage does not lose events. The retry spreads the load when the partner comes back. |
| Make reports or process uploaded files | A long job runs on a worker, not in a web request. |
| Run a task at a set time | The `run_at` field holds a job until its time. |
| Sync data between two systems | Many workers share the load. A crashed worker does not lose a job. |

### Poor fits today

| Need | Why ThorQ does not fit yet | Do this instead |
|---|---|---|
| A job that repeats on a schedule (cron) | Each job runs one time. ThorQ has no repeat schedule yet. | Use a cron tool that calls `POST /create-job`. |
| A start delay of less than one second | A worker looks for new jobs one time each second. | Run the work in the request, or use a push-based broker. |
| A strict run order | Priority, many workers, and random retry delays change the order. | Put the steps of one flow in one job. |
| Code from people you do not trust | Script jobs run with the full access of the worker. | Do not use ThorQ for this. |
| An API open to the internet | The API has no authentication. | Keep ThorQ on a private network. |

## Plan The Deployment

### Use PostgreSQL in production

ThorQ supports PostgreSQL and SQLite. Use SQLite only on one machine, for development or tests.

PostgreSQL lets many workers claim jobs at the same time with no duplicate claim. SQLite does not give this. Set the driver in `.env`:

```bash
DB_DRIVER=postgres
DATABASE_URL=postgres://thorq:secret@db.internal:5432/thorq
```

### Run the API and the workers as separate processes

Run one or two API processes and as many worker processes as your load needs.

```bash
# on the API hosts
npm run start:api

# on each worker host
npm run start:worker
```

Use `npm start` only for development. It runs the API and a worker in one process, so you cannot scale them apart.

### Size the worker fleet

- Each worker runs at most 100 jobs at the same time.
- Each process opens at most 50 database connections.
- To get more throughput, add worker processes. You do not have to change the configuration.

Calculate the number of workers from the number of jobs you must run at the same time. For example, 450 slow jobs at the same time need at least 5 workers. Add one more worker so that the fleet can lose one machine.

Make sure that the total number of database connections stays below the PostgreSQL limit (`max_connections`). Ten processes can open 500 connections.

### Keep at least one worker running at all times

The reaper finds jobs from crashed workers and returns them to the queue. Only worker processes run the reaper. If no worker runs, ThorQ does not recover any stuck job.

### Protect the API

:::danger
The API has no authentication. A `py_fn_call` or `js_fn_call` job runs its payload as code on a worker. Thus, any person who can reach the API can run code on your worker hosts. Keep the API on a private network. Let only your own services reach it.
:::

If you do not need script jobs, run workers that do not claim them:

```bash
WORKER_JOB_TYPES=api_call npm run start:worker
```

:::caution
Leave `RATE_LIMIT_ENABLED` off in production. Its limit is 4 requests in 10 minutes for each IP address. This limit is for a public demo, not for service traffic. To limit traffic, use your API gateway.
:::

## Design Your Queues

A queue is a named group of jobs. Make one queue for each business purpose, for example `emails`, `partner-webhooks`, and `reports`. Then you can read and replay the jobs of one purpose with a `queue_id` filter.

```bash
curl "http://thorq.internal:3000/jobs?queue_id=2&status=dead"
```

:::note
ThorQ stores the `concurrency` and `rate_per_sec` values of a queue. No worker uses them yet. Thus, a queue does not yet limit its load on a downstream service. Today, use job types and specialized workers to keep two kinds of work apart. See [Separate Slow Work From Fast Work](#separate-slow-work-from-fast-work).
:::

Use the `tenant_id` field to record the owner of each job, for example a customer ID. ThorQ does not filter by `tenant_id` yet, but the value is in every job for your logs and your queries.

## Design Your Jobs

### Make every job safe to run two times

ThorQ runs each job at least one time. In some failures, it runs a job two times. For example:

- A worker sends an email, then crashes before it records the result. The reaper then gives the job to a different worker.
- A deploy stops a worker while a job runs. The job runs again from the start.

So every job must be safe to run again. Use one of these methods:

- **Check before you act.** Before the job sends an email, it checks if the email was sent.
- **Send a unique key downstream.** Put a unique ID in the request body. The downstream service then ignores a second request with the same ID.
- **Use an operation that is safe to repeat.** For example, "set the status to paid" is safe to repeat. "Add 10 to the balance" is not safe to repeat.

### Stop duplicate jobs at the source

Set `idempotency_key` on each job. Use a key that comes from your business event, for example `welcome-email-user-42`. If your service sends the same job two times, ThorQ makes only the first one.

```json
{
    "queue_id": 1,
    "job_type": "api_call",
    "payload": { "url": "https://mail.internal/send", "method": "POST", "body": { "user_id": 42, "request_id": "welcome-email-user-42" } },
    "run_at": "2026-01-01T00:00:00Z",
    "idempotency_key": "welcome-email-user-42"
}
```

:::caution
A duplicate key gives HTTP `500`, not `409`. ThorQ still makes only one job. Do not treat this `500` as a reason to send the job again with a different key.
:::

### Set a real timeout

Set `timeout_sec` to the longest time that one run of the job can take. The default value is 300 seconds.

- If a worker crashes, the reaper waits until `timeout_sec` ends. Then it runs the job again. A timeout that is too long makes this wait long.
- A timeout that is too short stops a slow run that is correct.

### Keep payloads small

The API accepts a request body of at most 300 KB. Put large data, such as a file, in your own storage. Put only its ID or URL in the payload.

### Know the limits of the `api_call` job type

The built-in `api_call` type sends only `GET` or `POST`. It sends no custom headers. Thus, it cannot call an API that needs an `Authorization` header.

For an API that needs headers or a token, write your own job type. See [Creating a Worker](/guides/creating-a-worker/).

## Choose `max_attempts` For Each Job

After a failure, ThorQ waits a random time, then runs the job again. The longest possible wait doubles after each attempt, up to one hour. After `max_attempts` runs, the job goes to `dead`.

The table shows the total wait across all retries, with the default `RETRY_BASE_SEC=1` and `RETRY_CAP_SEC=3600`. The average total wait is about half of the longest total wait.

| `max_attempts` | Longest total wait | Use it for |
|---|---|---|
| `3` | 6 seconds | Work that a user waits for. Fail fast and show an error. |
| `5` | 30 seconds | Short notifications, such as a sign-in email. |
| `10` | about 17 minutes | Most API calls to your own services. |
| `15` | about 4 hours | Webhooks to partners that can have a long outage. |
| `25` (default) | about 14 hours | Work that must finish in the same day. |

:::caution
ThorQ retries every failure the same way. A request that is not correct, such as an HTTP `400`, fails on each attempt. It uses all of its attempts before it goes to `dead`. For a job that can fail in this way, use a low `max_attempts`.
:::

`RETRY_BASE_SEC` and `RETRY_CAP_SEC` apply to all jobs. To make all retries slower, increase `RETRY_BASE_SEC`. To stop very long waits, decrease `RETRY_CAP_SEC`.

## Separate Slow Work From Fast Work

All workers claim from the same table. A flood of slow jobs can fill every worker. Fast jobs then wait behind them.

To prevent this, give each kind of work its own job type and its own workers.

1. Give the slow work its own job type, for example `generate_report`. See [Creating a Worker](/guides/creating-a-worker/).
2. Start workers that claim only the fast job types:

    ```bash
    WORKER_JOB_TYPES=api_call,send_email npm run start:worker
    ```

3. Start other workers that claim only the slow job type:

    ```bash
    WORKER_JOB_TYPES=generate_report npm run start:worker
    ```

:::caution
ThorQ does not check that a worker exists for each job type. A job with no worker for its type stays `pending` with no error. Before you add a new job type, make sure that at least one worker claims it.
:::

## Operate ThorQ Each Day

### Check the dead-letter queue

A `dead` job failed on all of its attempts. Check the dead-letter queue each day, or alert on it.

```bash
curl "http://thorq.internal:3000/jobs?status=dead&limit=100"
```

To replay a dead job, do these steps:

1. Read the `last_error` field of the job.
2. Find the cause and repair it. For example, repair the downstream service or the configuration.
3. Make sure that the job is safe to run again. A dead job can stop part of the way through its work.
4. Send the retry:

    ```bash
    curl -X POST http://thorq.internal:3000/jobs/42/retry
    ```

5. Get the job again later, and check its `status`.

A retry gives the job its full `max_attempts` again. If you replay a job before you repair the cause, the job fails again and goes back to `dead`.

### Check the worker fleet

```bash
curl http://thorq.internal:3000/workers
```

A live worker updates `lastHeartbeatAt` each 10 seconds. A worker with `state` `active` and a `lastHeartbeatAt` more than 30 seconds old is dead. Find out why its process stopped.

### Watch the backlog

Count the jobs that wait to run:

```sql
SELECT count(*) FROM jobs WHERE status = 'pending' AND run_at <= now();
```

If this number grows for a long time, the workers cannot keep up. Add more worker processes.

### Deploy workers with care

When a worker stops, it does not wait for its running jobs to end. The jobs stop in the middle of their work. The reaper runs them again after their `timeout_sec` ends. Each stop counts as one attempt.

To decrease the effect of a deploy:

1. Deploy at a time of low load.
2. Restart the workers one at a time, not all at the same time.
3. Keep `timeout_sec` short, so that the reaper runs stopped jobs again soon.

### Remove old rows

ThorQ does not delete jobs. Rows with the status `executed`, `dead`, and `canceled` stay in the `jobs` table. A large table makes the claim query slower.

:::caution
A `DELETE` cannot be undone. Back up the table before the first time you remove rows. Do not remove `dead` jobs that you plan to replay.
:::

Remove old finished jobs on a schedule, for example each night:

```sql
DELETE FROM jobs
WHERE status IN ('executed', 'canceled')
  AND updated_at < now() - interval '30 days';
```

## Example: An Online Shop

An online shop uses ThorQ for three kinds of work:

| Work | Queue | Job type | `max_attempts` | Workers |
|---|---|---|---|---|
| Order confirmation emails | `emails` | `api_call` to the internal mail service | `5` | Fast pool, 2 workers |
| Order events to the warehouse partner | `partner-webhooks` | `api_call` to the partner | `15` | Fast pool, 2 workers |
| Monthly sales reports | `reports` | `generate_report`, a custom type | `3` | Slow pool, 1 worker |

The shop does these things:

- The checkout service sends each email job with `idempotency_key` set to `order-<id>-confirmation`. A second click on "Pay" does not send two emails.
- The mail service ignores a second request with the same `request_id`. A retry after a crash does not send two emails.
- The report job writes its file to storage and puts the file ID in its result. A replay writes the same file again, with no other effect.
- An on-call engineer checks `GET /jobs?status=dead` each morning, repairs the cause, and replays the jobs.
- The ThorQ API runs on the private network. Only the checkout service and the admin team can reach it.

## Checklist

Before you go to production, make sure that:

- [ ] `DB_DRIVER` is `postgres`.
- [ ] The API and the workers run as separate processes.
- [ ] At least one worker runs at all times.
- [ ] Only your own services can reach the API.
- [ ] Workers do not claim script jobs, if you do not use them.
- [ ] Every job is safe to run two times.
- [ ] Every job has an `idempotency_key` from its business event.
- [ ] Every job has a `timeout_sec` that matches its longest run.
- [ ] Every job type has a `max_attempts` that matches its use.
- [ ] Every job type has at least one worker that claims it.
- [ ] A person or an alert checks the dead-letter queue each day.
- [ ] A scheduled task removes old finished jobs.
