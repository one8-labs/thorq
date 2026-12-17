---
title: How do you balance poll latency against database load?
description: How adaptive backoff, LISTEN/NOTIFY wake-ups, and a fallback poll keep latency low without constant database load.
sidebar:
    order: 5
    label: Polling vs push
---

A poll loop has one dial: how often a worker asks the database for jobs. A fast poll gives low latency but runs many queries, most of them empty. A slow poll runs few queries but makes a job wait. Many workers make this worse, because each one polls on its own.

You do not pick one end of the dial. You combine three techniques: adaptive backoff, a `LISTEN`/`NOTIFY` wake-up, and a fallback poll.

:::note
This note is guidance for scale. The current build uses a fixed one-second poll on every worker. It has no backoff and no `NOTIFY`. These are the changes to make when the database load grows.
:::

## The trade-off

Every empty poll costs a query on the `jobs` table. Ten workers that poll once per second run ten queries per second, even when the queue is empty. A hundred workers run a hundred. The load scales with the worker count, not the work.

So the goal is simple. Keep latency low when there is work. Cut the load to near zero when there is none.

## Adaptive backoff cuts the idle load

A worker does not need a fast poll when the queue is empty. Slow the poll down when it finds nothing. Speed it up when it finds work.

- Start at a short interval, for example one second.
- Double the interval each time a poll returns no job, up to a cap, for example fifteen seconds.
- Reset the interval to one second when a poll returns a job.

So an idle fleet backs off to one query every fifteen seconds. A busy fleet polls fast. The load follows the work.

## LISTEN/NOTIFY wakes a worker on insert

Backoff still adds latency when a job arrives during a long wait. `LISTEN`/`NOTIFY` removes that wait. The producer signals the workers the moment it inserts a job.

The producer sends a notification after it inserts a job:

```sql
NOTIFY jobs_ready;
```

Each worker listens on the same channel:

```sql
LISTEN jobs_ready;
```

A worker that gets the signal wakes at once and runs the claim. The claim is the normal `SELECT ... FOR UPDATE SKIP LOCKED`. The notification is only a wake-up. It does not carry the job, so it cannot cause a duplicate pickup.

:::note
A `NOTIFY` wakes every listening worker at once. They all run the claim together. `SKIP LOCKED` keeps this safe, but the extra workers get empty claims. A small random wait before the claim spreads this herd.
:::

## Keep a fallback poll

A `NOTIFY` is not a durable message. It reaches only the workers connected at that moment. A worker that is reconnecting misses it. A dropped connection loses it. So a worker that trusts `NOTIFY` alone can sleep through a job.

For this reason, keep a slow poll as a fallback. The poll is the safety net that catches any job a missed `NOTIFY` left behind.

:::caution
A scheduled job needs the fallback poll even more. `NOTIFY` fires when the job is inserted, not when its `run_at` arrives. A job set to run in one hour must not wake a worker now. So `NOTIFY` cannot cover a future `run_at`. The poll, or a timer set to the next `run_at`, is what runs a delayed job on time.
:::

## Putting it together

Each worker runs one loop:

1. `LISTEN` on the jobs channel.
2. Wait for one of two events: a `NOTIFY` signal, or the backoff timer.
3. Run the claim.
4. If the claim returns work, reset the backoff to the short interval. If it returns nothing, grow the backoff toward the cap.

So the fast path is the `NOTIFY` signal, with near-zero latency. The safe path is the fallback poll, which grows when idle and shrinks when busy. The database sees load that tracks the work, not the worker count.

## Summary

A fixed fast poll trades database load for latency. The design does not accept that trade. Adaptive backoff cuts the idle load to almost nothing. `LISTEN`/`NOTIFY` gives near-zero latency for a job that is due now. A fallback poll catches a missed signal and runs a job whose `run_at` is in the future. For the pull model that this poll serves, read [Job Distribution](/tech-design/job-distribution/) and [ADR 0001](/decisions/0001-pull-based-distribution/).
