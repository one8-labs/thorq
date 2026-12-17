---
title: The Safe State Change
description: How cancel, retry, and the worker's claim stay correct with one compare-and-set rule.
---

This page is the reason for the whole section. Cancel, Retry, and the worker's claim all change `status`. They can run at the same moment. The design makes the database decide the winner, not the application code.

The rule is simple. Every state change is one conditional update. The update changes the row only if the row is still in the state you expect.

## Cancel

Cancel uses this update:

```sql
UPDATE jobs SET status = 'canceled'
WHERE id = :id AND status = 'pending';
```

- If the update changes one row, the cancel won. The job was still `pending`.
- If the update changes zero rows, the cancel lost. The worker already moved the job to `executing`. The service returns a conflict (HTTP `409`).

The worker's claim uses the same gate. It changes the job only when `status = 'pending'`. The database holds a row lock during each update. For this reason, only one of the two updates can win. The job either runs or is canceled. It cannot do both. This solves NFR 1.

## Retry

Retry uses the same method, with a different expected state:

```sql
UPDATE jobs SET status = 'pending', attempts = 0, last_error = NULL, run_at = now()
WHERE id = :id AND status IN ('failed', 'dead');
```

- If the update changes one row, the retry won.
- If the update changes zero rows, the job was not in a retryable state. The service returns a conflict (HTTP `409`).

## Safe to repeat

This method also makes the operations safe to repeat.

A user can send Cancel two times. The second request finds the job already `canceled`. It changes zero rows and returns the same result.

A user can send Retry two times. The second request finds the job already `pending`. It changes zero rows and does not make a second run.

This solves NFR 2 and NFR 4.

:::note
This method is "compare-and-set." The `WHERE ... AND status = :expected` clause is the compare. The `SET status = :new` clause is the set. The database does both in one atomic step. The application code never reads the status and then writes it as two separate steps. Two separate steps would open the exact race this design must close.
:::

Read next: **[Trade-offs & Gaps](/tech-design/job-management/trade-offs/)**.
