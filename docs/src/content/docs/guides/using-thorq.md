---
title: Using ThorQ
description: A step-by-step guide to install ThorQ, start it, create queues and jobs, and check job status.
---

This guide tells you how to install ThorQ, start it, and use it.

## What Is ThorQ

ThorQ is a distributed queue and worker engine. You create a queue. You add jobs to the queue. ThorQ runs each job at the time you set. ThorQ ships with three built-in job types: an API call, a Python script, and a Node.js script.

## Before You Start

Make sure you have these items:

- Node.js, version 20 or newer.
- A PostgreSQL database. You can skip this item if you use SQLite instead.
- A tool that can send HTTP requests, for example `curl`.

## Step 1: Install ThorQ

1. Open a terminal.
2. Go to the ThorQ project folder.
3. Run this command: `npm install`.

## Step 2: Set The Configuration

1. Copy the file `.env.example` to a new file. Name the new file `.env`.
2. Open `.env` in a text editor.
3. Set `PORT` to the port number you want. The default value is `3000`.
4. Set `DB_DRIVER` to `postgres` or `sqlite`. See the note below.
5. Set `NODE_ENV` to `development` or `production`.
6. Save the file.

:::note
If you set `DB_DRIVER` to `postgres`, set `DATABASE_URL` to your PostgreSQL connection string. The database in the URL must exist. ThorQ creates the tables for you.
:::

:::note
If you set `DB_DRIVER` to `sqlite`, set `SQLITE_PATH` to a file path, for example `./data/thorq.sqlite`. ThorQ creates this file for you. You do not need a separate database server.
:::

## Step 3: Start The Server

1. To start the server with auto-reload, run: `npm run dev`.
2. To start the server for production use, run these two commands in order:
    1. `npm run build`
    2. `npm start`
3. To make sure the server is ready, send a GET request to `/health`:

    ```bash
    curl http://localhost:3000/health
    ```

4. The server sends back this response:

    ```json
    { "status": "ok" }
    ```

## Step 4: Create A Queue

A queue is a named group for jobs. You must create a queue before you create a job.

1. Send a POST request to `/create-queue`.
2. Add a `name` field in the request body. This field is required.
3. Add a `concurrency` field if you want to limit how many jobs in this queue run at the same time. This field is not required. The default value is `10`.
4. Add a `rate_per_sec` field if you want to limit the rate of this queue. This field is not required. The default value is `100`.

Example:

```bash
curl -X POST http://localhost:3000/create-queue \
    -H "Content-Type: application/json" \
    -d '{
        "name": "my-queue",
        "concurrency": 10,
        "rate_per_sec": 100
    }'
```

The server sends back the new queue ID:

```json
{ "queue_id": 1 }
```

:::note
Write down the `queue_id` value. You need it in the next step.
:::

## Step 5: Create A Job

Send a POST request to `/create-job` to add a job to a queue. Every job needs these fields:

- `queue_id`: the ID of the queue you made in Step 4.
- `job_type`: one of `api_call`, `py_fn_call`, or `js_fn_call`.
- `payload`: the data the job needs. The shape of this field depends on `job_type`.
- `run_at`: the date and time to run the job, in UTC, for example `2026-01-01T00:00:00Z`.

A job can also take these fields. None of them are required.

- `priority`: a number. A higher number runs first. The default value is `0`.
- `max_attempts`: the most times ThorQ runs the job. After a failure, ThorQ runs the job again after a random delay that grows with each attempt. After the last attempt, the job goes to `dead`. The default value is `25`.
- `timeout_sec`: the job timeout, in seconds. The default value is `300`.
- `idempotency_key`: a unique string for this job. Use this field to stop duplicate jobs. See the note below.
- `tenant_id`: a string that identifies the owner of the job.

:::note
Each `idempotency_key` value must be unique across all jobs. If you send a key that ThorQ already has, ThorQ sends back an error and does not create the job.
:::

### Job Type: `api_call`

This job type sends an HTTP request to a URL. Set `payload` to an object with these fields:

- `url`: the address to call.
- `method`: `GET` or `POST`. The default value is `GET`.
- `body`: the request body. Set this field only when `method` is `POST`.

Example:

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "api_call",
        "payload": { "url": "https://example.com", "method": "GET" },
        "run_at": "2026-01-01T00:00:00Z"
    }'
```

### Job Type: `py_fn_call`

This job type runs a Python 3 script. Set `payload` to a string of Python code.

:::caution
ThorQ runs this code on the host machine with no sandbox. Untrusted code can damage data or the host system. Send code only from a source you trust.
:::

Example:

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "py_fn_call",
        "payload": "print(1 + 1)",
        "run_at": "2026-01-01T00:00:00Z"
    }'
```

### Job Type: `js_fn_call`

This job type runs a Node.js script. Set `payload` to a string of JavaScript code.

:::caution
ThorQ runs this code on the host machine with no sandbox. Untrusted code can damage data or the host system. Send code only from a source you trust.
:::

Example:

```bash
curl -X POST http://localhost:3000/create-job \
    -H "Content-Type: application/json" \
    -d '{
        "queue_id": 1,
        "job_type": "js_fn_call",
        "payload": "console.log(1 + 1)",
        "run_at": "2026-01-01T00:00:00Z"
    }'
```

## Step 6: Check A Job's Status

Send a `GET` request to `/jobs/:id`. Use the `id` from the `create-job` response.

```bash
curl http://localhost:3000/jobs/1
```

ThorQ sends back the full job. Read the `status` field. A job has one of these status values:

- `pending`: the job is in the queue. ThorQ has not started it, or the job failed and waits for its next attempt. If `attempts` is more than `0`, read the `last_error` field for the last failure.
- `executing`: a worker picked up the job and is running it now.
- `executed`: the job ran, and it did not report an error.
- `dead`: the job failed on all of its `max_attempts` attempts. ThorQ does not run it again. Read the `last_error` field for the reason.
- `failed`: an old status. Only jobs from before automatic retries can have it.
- `canceled`: you canceled the job before it ran. ThorQ does not run it.

To read many jobs, send a `GET` request to `/jobs`. All query fields are optional:

- `status`: show only jobs with this status, for example `dead`.
- `queue_id`: show only jobs on this queue.
- `limit`: the page size. The default value is `50`. The maximum value is `100`.
- `cursor`: the `next_cursor` value from the last page.

```bash
curl "http://localhost:3000/jobs?status=dead&queue_id=1&limit=20"
```

ThorQ sends back `{ "jobs": [...], "next_cursor": 20 }`, newest job first. To get the next page, send the same request with `cursor=20`. When `next_cursor` is `null`, there are no more pages.

## Step 7: Cancel Or Retry A Job (Optional)

To cancel a job, send a `POST` request to `/jobs/:id/cancel`. You can cancel a job only while it is `pending`.

```bash
curl -X POST http://localhost:3000/jobs/1/cancel
```

To run a `dead` job again, send a `POST` request to `/jobs/:id/retry`. ThorQ sets `attempts` to `0` and runs the job now.

```bash
curl -X POST http://localhost:3000/jobs/1/retry
```

:::caution
A retry runs the whole job again, from the start. A `dead` job can stop part of the way through its work. Make sure the job is safe to run again before you retry it.
:::

If the job is in the wrong state for the operation, ThorQ sends back `409`. The `error` field gives the job's current state.

## Step 8: Send Many Jobs At Once (Optional)

ThorQ comes with a script that sends many test jobs to the API. Use it to load-test your setup.

1. Install the script's dependency: `pip install requests`.
2. Run the script: `python scripts/job_ingestor.py`.
3. The script sends 1000 `api_call` jobs and 1000 function-call jobs to queue ID `1`.

## Common Errors

| HTTP status | Meaning | What to do |
|---|---|---|
| `400` | The request body failed validation. | Read the `error` field. Fix the named field and send the request again. |
| `404` | The route does not exist, or no job has the ID. | Check the URL path, the HTTP method, and the job ID. |
| `409` | The job is in the wrong state for a cancel or a retry. | Read the `error` field for the job's current state. Do not send the request again. |
| `429` | You sent too many requests. ThorQ returns this status only when `RATE_LIMIT_ENABLED` is `true`. | Wait, then send the request again. |
| `500` | ThorQ failed to complete the request. | Read the `error` field. Check the server log for more detail. |

:::note
Rate limiting is off by default. To turn it on, set `RATE_LIMIT_ENABLED` to `true` in `.env` and restart the server.
:::
