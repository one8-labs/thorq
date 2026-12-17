---
title: ThorQ
description: High performance job queue and worker system built with Node.js, Express, and TypeORM.
template: splash
hero:
    tagline: A high performance job queue and worker system. Schedule API calls and functions to run at a time you choose.
    actions:
        - text: Installation & Setup
          link: /getting-started/installation/
          icon: right-arrow
          variant: primary
        - text: Using ThorQ
          link: /guides/using-thorq/
          icon: open-book
---

## What is ThorQ

ThorQ is a job queue and worker system. You create a queue, add jobs to it, and ThorQ runs each job at the time you set. Timings are given in UTC.

ThorQ runs three kinds of job based on a scheduled time:

- **API calling** — send an HTTP request to a URL with a payload.
- **Function calling (Node.js)** — run a JavaScript script.
- **Function calling (Python)** — run a Python 3 script.

It is built with Node.js, Express, and TypeORM. The database is configurable: run against PostgreSQL (the default) or SQLite by switching one environment variable.

## Where to go next

- **[Installation & Setup](/getting-started/installation/)** — get ThorQ running locally.
- **[Using ThorQ](/guides/using-thorq/)** — a step-by-step guide to queues and jobs.
- **[Database Schema](/reference/database-schema/)** — the tables ThorQ uses.
- **[Distributed Engine Roadmap](/architecture/distributed-engine/)** — the plan to scale ThorQ across many worker processes.
