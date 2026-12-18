---
title: Installation & Setup
description: Install ThorQ, choose a database, and start the server.
---

Follow these steps to get ThorQ running locally.

## Prerequisites

- Install Node.js 20+.
- A PostgreSQL database (only if you use the `postgres` driver).
- A tool that can send HTTP requests, such as `curl`.

## Steps

1. Install Node.js 20+.
2. Copy `.env.example` to `.env` and adjust values as needed.
3. Choose a database with `DB_DRIVER`:
    - `postgres` (default) — set `DATABASE_URL`. Make sure PostgreSQL is running and the database in the URL exists (tables are created automatically on startup).
    - `sqlite` — set `SQLITE_PATH` (defaults to `./data/thorq.sqlite`). No external database required.
4. Install dependencies: `npm install`
5. Run in dev mode (auto-reload): `npm run dev`
6. Or build and run: `npm run build && npm start`

## Run the API and the worker apart

ThorQ runs as three entrypoints. The API and the worker are separate processes, so you can scale each one on its own.

| Command | What it runs |
|---|---|
| `npm start` | The API and the worker in one process. |
| `npm run start:api` | The API only. It accepts jobs but does not run them. |
| `npm run start:worker` | The worker only. It runs jobs but serves no HTTP. |

Each command has a `dev` form for auto-reload: `npm run dev`, `npm run dev:api`, and `npm run dev:worker`.

:::note
Run one `start:api` process and many `start:worker` processes to add job-running capacity without adding API capacity. On PostgreSQL the workers claim jobs safely from one database. See [Job Distribution](/tech-design/job-distribution/).
:::

## Verify the server is running

Send a request to the health endpoint:

```bash
curl http://localhost:3000/health
```

The server responds with:

```json
{ "status": "ok" }
```

## Create your first queue and job

Create a queue:

```bash
curl -X POST http://localhost:3000/create-queue \
    -H "Content-Type: application/json" \
    -d '{
        "name": "my-queue",
        "concurrency": 10,
        "rate_per_sec": 100
    }'
```

Create a job on that queue:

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

:::tip
You can use the `job_ingestor` script in the `scripts` folder to ingest many test jobs at once. See [Using ThorQ](/guides/using-thorq/) for details.
:::

For a full walkthrough of every field and job type, read the [Using ThorQ](/guides/using-thorq/) guide.
