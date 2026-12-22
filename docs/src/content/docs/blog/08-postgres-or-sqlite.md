---
title: "One codebase, two databases: PostgreSQL and SQLite"
description: How one environment variable switches ThorQ between PostgreSQL and SQLite, and the bug that only the second database could find.
sidebar:
    order: 8
    label: "8. PostgreSQL or SQLite"
---

A new contributor wants to try ThorQ. Setting up a PostgreSQL server first is a barrier. So ThorQ runs on SQLite too, with one line in `.env`:

```bash
DB_DRIVER=sqlite
```

The default is `postgres`. This post covers what the switch changes, what it forces on the code, and a bug it hid for a day.

## What the switch does

`src/db/dataSource.ts` builds one of two TypeORM data sources:

| | PostgreSQL | SQLite |
|---|---|---|
| Driver | `pg` | `better-sqlite3` |
| Setting | `DATABASE_URL` | `SQLITE_PATH`, default `./data/thorq.sqlite` |
| Connections | pool of 50 | one file |
| Row locks for the claim | `FOR UPDATE SKIP LOCKED` | none |
| Workers | any number | one |

Both use the same entities, the same services, and the same routes. Only the claim query differs, and it differs in two lines:

```ts
if (config.dbDriver === "postgres") {
    query.setLock("pessimistic_write").setOnLocked("skip_locked");
}
```

SQLite allows one writer at a time. That makes one worker safe without row locks. It does not make two workers safe, so use PostgreSQL for a fleet. See the [atomic claim](/blog/01-atomic-claim/) post.

## Portable types

A column type must work on both databases. The entities follow three rules:

- **Status is a string.** `status` is a plain `varchar`, not a PostgreSQL enum. SQLite has no enums.
- **The payload is text.** `payload` uses `simple-json`. TypeORM stores it as text and parses it on read. PostgreSQL's `jsonb` does not exist on SQLite.
- **Dates use the `Date` type.** TypeORM maps it to the right column on each driver.

The cost is that PostgreSQL cannot index inside the payload, because it is text and not `jsonb`. For a queue that filters on `status` and `run_at`, that is a fair price.

## Portable logic too

A feature must not depend on one database's SQL either. The retry delay shows this. The delay is random and grows with each attempt. PostgreSQL could compute it in SQL with `random()` and `power()`. SQLite has different functions. So the worker computes the delay in TypeScript and writes a plain `run_at`:

```ts
const ceilingSec = Math.min(baseSec * 2 ** attempts, capSec);
return Math.floor(random() * ceilingSec * 1000);
```

The same code runs on both. See [retry, backoff, and jitter](/blog/12-retry-backoff-jitter/).

## The bug that SQLite could not show

When the lease was added, the `jobs` table got a `locked_at` column. It was first declared like this:

```ts
@Column({ type: "datetime", nullable: true })
lockedAt!: Date | null;
```

SQLite accepts `datetime`. The lease and the reaper worked, and the checks passed. But those checks ran only on SQLite.

Later, the first run on PostgreSQL failed. PostgreSQL has no column type named `datetime`, so it rejected the table definition. The fix was to pass the `Date` constructor, which each driver maps to its own type:

```ts
@Column({ type: Date, nullable: true })
lockedAt!: Date | null;
```

The bug had been in the code for the whole lease and reaper work. A passing test on one database proved nothing about the other.

## What still differs

- **Time zones.** PostgreSQL columns are `timestamp without time zone`. In a test, the driver wrote the local time of the process. SQLite stores text. A process in another time zone can read the same value as a different moment. See [making ThorQ truly distributed](/notes/making-thorq-distributed/).
- **Schema changes.** Both data sources set `synchronize: true`, so each process alters the schema at startup. This is fine on a laptop. It is risky on a fleet that starts 10 workers at once.

## The takeaway

Support a second database only if you test on both, every time. Use the second one for what it is good at: SQLite for a first run and for tests, PostgreSQL for production. Keep the differences in one place, and keep database-specific SQL out of your features. See [Installation & Setup](/getting-started/installation/) for both setups.
