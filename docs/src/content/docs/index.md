---
title: ThorQ
description: A distributed queue and worker engine built with Node.js, Express, and TypeORM.
template: splash
hero:
    tagline: A distributed queue and worker engine. Run background jobs across many workers, now or at a time you schedule.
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

ThorQ is a distributed queue and worker engine. You create a queue, add jobs to it, and ThorQ runs each job across many workers. A job runs now or at a time you set. Timings are given in UTC.

A job has a type. ThorQ ships with three built-in job types:

- **API call** — send an HTTP request to a URL with a payload.
- **Node.js script** — run a JavaScript script.
- **Python script** — run a Python 3 script.

The type system is open by design. A worker pulls the job types it handles, so you can add your own types and route them to the right workers. See [Job Types & Routing](/tech-design/job-types/).

It is built with Node.js, Express, and TypeORM. The database is configurable: run against PostgreSQL (the default) or SQLite by switching one environment variable.

## Where to go next

- **[Installation & Setup](/getting-started/installation/)** — get ThorQ running locally.
- **[Using ThorQ](/guides/using-thorq/)** — a step-by-step guide to queues and jobs.
- **[Database Schema](/reference/database-schema/)** — the tables ThorQ uses.
- **[Tech Design](/tech-design/overview/)** — the architecture and the delivery guarantee behind ThorQ.
