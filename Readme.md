# ThorQ

A distributed queue and worker engine.

You create a queue and add jobs to it. ThorQ runs each job across many workers, now or at a time you schedule. The timings must be in UTC.

A job has a type. ThorQ ships with three built-in job types:

- API call
- Function call (Node.js & Python)

The type system is open by design. A worker pulls the job types it handles, so you can add your own job types and route them to the right workers.

The API and the worker run as separate processes. Start both with `npm start`, or scale them apart with `npm run start:api` and `npm run start:worker`.

Built with Node.js, Express, and TypeORM. The database is configurable: run against PostgreSQL (default) or SQLite by switching one environment variable.

## Documentation

The documentation is an [Astro Starlight](https://starlight.astro.build/) site in the [`docs/`](/docs) directory. To run it locally:

```bash
cd docs
npm install
npm run dev
```

It covers installation and setup, a step-by-step usage guide, the database schema, and the distributed-engine roadmap.

What exactly are we building?

Imagine you have multiple applications that need to execute background tasks.

Examples:
- Send 100,000 emails.
- Process uploaded Excel files.
- Generate PDF reports.
- Run AI document processing.
- Sync data between two databases.
- Process webhook events.
- Execute scheduled jobs.

Instead of making your API execute these tasks synchronously, it submits jobs to your queue engine.


- **Job Management**: Create, retrieve, cancel, retry, and inspect jobs.
- **Queue Management**: Create queues, configure priorities, and control queue states.
- **Worker Management**: Register workers, track heartbeats, and manage worker capacity.
- **Concurrency Control**: Execute multiple jobs simultaneously without duplicate claims.
- **Retry Engine**: Retry failed jobs with configurable backoff strategies.
- **Idempotency**: Prevent duplicate job execution and duplicate business effects.
- **Scheduling Engine**: Execute delayed, recurring, and cron-based jobs.
- **Lock Management**: Manage job ownership, leases, timeouts, and stalled jobs.
- **Dead Letter Queue**: Isolate jobs that exhaust their retry attempts.
- **Event System**: Publish job lifecycle events and execution results.
- **Monitoring**: Expose queue metrics, worker health, and execution statistics.
- **Admin Dashboard**: Inspect jobs, queues, workers, retries, and failures.