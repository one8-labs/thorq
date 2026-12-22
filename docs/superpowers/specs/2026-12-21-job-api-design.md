# Read / cancel / retry job API

Short design, 2026-12-21. The full design lives in `docs/src/content/docs/tech-design/job-management/`. This note records the calls that design left open.

## Endpoints

- `GET /jobs/:id` → job, or 404.
- `GET /jobs?status=&queue_id=&limit=&cursor=` → `{ jobs, next_cursor }`, newest first.
- `POST /jobs/:id/cancel` → compare-and-set `pending → canceled`.
- `POST /jobs/:id/retry` → compare-and-set `failed|dead → pending`, with `attempts = 0`, `last_error = null`, `run_at = now`.

## Calls made during the build

- **Paging:** a cursor by job ID (`id < cursor`, `ORDER BY id DESC`). Default page 50, maximum 100. An offset would shift under inserts during a backlog. Index `(status, queue_id, id)`.
- **Repeat cancel → 200, repeat retry → 409.** The design said both "zero rows → 409" and "a repeat returns the same result". A `canceled` job is what the caller asked for. A `pending` job after a retry could also be a job that never failed, so it stays a 409.
- **On zero rows the service reads the job once** to choose between 404, 409, and the 200 for a repeat cancel. The state change itself stays a single conditional update.
- `locked_by` / `locked_at` added to the job response.

## Non-goals

Bulk operations, stopping a running job, and editing the payload on retry.
