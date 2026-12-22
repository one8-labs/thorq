---
title: "Cancel and retry as one conditional update"
description: How a single UPDATE with a status condition lets users change a job's state while the workers do the same, and what the race test showed.
sidebar:
    order: 14
    label: "14. Job API & compare-and-set"
---

A user clicks "Cancel" on a job. In the same millisecond, a worker claims that job. One of them must win. The job cannot be both canceled and running.

## Four endpoints

| Endpoint | What it does |
|---|---|
| `GET /jobs/:id` | Read one job |
| `GET /jobs` | Read a page, filtered by `status` and `queue_id` |
| `POST /jobs/:id/cancel` | Cancel a `pending` job |
| `POST /jobs/:id/retry` | Run a `failed` or `dead` job again |

The reads are simple. The two writes carry the problem.

## The wrong way: read, check, write

```ts
const job = await getJob(id);
if (job.status === "pending") {
    await update(id, { status: "canceled" });
}
```

Between the check and the write, the worker can claim the job. The code then cancels a job that is already running. This is the same race as in the [atomic claim](/blog/01-atomic-claim/) post.

## The right way: put the check in the update

```ts
async function transitionJob(dataSource, id, expected: JobStatus[], changes: Partial<Job>) {
    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set(changes)
        .where("id = :id", { id })
        .andWhere("status IN (:...expected)", { expected })
        .execute();

    return (result.affected ?? 0) > 0;
}
```

This is compare-and-set. The `WHERE status IN (...)` is the compare. The `SET` is the set. The database does both in one step. One row changed means you won. Zero rows means someone else got there first.

Cancel expects `pending`. Retry expects `failed` or `dead`. The worker's claim uses the same gate: it takes only `pending` rows.

## Answering a loss

When the update changes zero rows, the service reads the job once to pick the answer:

| Situation | Response |
|---|---|
| No job has this ID | `404` |
| Cancel, and the job is already `canceled` | `200`, no change |
| Any other state | `409`, with the current state in the message |

The `409` message is plain: `job 2 is dead, only a pending job can be canceled`.

A repeated cancel returns `200` because `canceled` is what the caller asked for. A repeated retry returns `409`. After the first retry, the job is `pending`, and a `pending` job may never have failed. A `200` could mislead.

## The race test

A test ran on PostgreSQL. It created 200 jobs that were all due now. Then it sent 200 cancel requests, 50 at a time, while the worker claimed the same jobs.

| Result | Count |
|---|---|
| Cancel returned `200`, job stayed `canceled`, never ran | 100 |
| Cancel returned `409`, worker had claimed it, job ran | 100 |
| Jobs both canceled and run | 0 |

The database decided every race. No job did both. The test was a throwaway script. The repository has no test suite for this yet.

## Paging with a cursor

`GET /jobs` returns newest first, at most 100 per page. It pages by job ID, not by page number:

```json
{ "jobs": [ ... ], "next_cursor": 5 }
```

Send `cursor=5` to get jobs with an ID below 5. When `next_cursor` is `null`, you read the last page.

An offset would shift when new jobs arrive during a read. A job ID does not shift. An index on `(status, queue_id, id)` serves the filter and the sort.

## What it leaves out

- **No stop for a running job.** Cancel works only before the claim. Stopping a job that runs needs the worker to check a flag.
- **No bulk actions.** One job at a time.
- **No payload change on retry.** A retry runs the same payload. To change it, create a new job.

## The takeaway

When two actors can change the same row, put the expected state in the `WHERE` clause. Do not read the state and decide in code. The database settles the race, and your API only has to explain the result. See [Job Management](/tech-design/job-management/) and the [API Reference](/api/).
