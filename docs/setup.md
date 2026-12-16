# Setup

- Install Node.js 20+.
- Copy `.env.example` to `.env` and adjust values as needed.
- Choose a database with `DB_DRIVER`:
    - `postgres` (default) — set `DATABASE_URL`. Make sure PostgreSQL is running and the database in the URL exists (tables are created automatically on startup).
    - `sqlite` — set `SQLITE_PATH` (defaults to `./data/thorq.sqlite`). No external database required.
- Install dependencies: `npm install`
- Run in dev mode (auto-reload): `npm run dev`
- Or build and run: `npm run build && npm start`
- You can make use of the `job_ingestion` script from the `scripts` folder to ingest the jobs data.
- Create queue
    ```
    curl -X POST http://localhost:3000/create-queue \
        -H "Content-Type: application/json" \
        -d '{
            "name": "my-queue",
            "concurrency": 10,
            "rate_per_sec": 100
        }'
    ```
- Create job
    ```
    curl -X POST http://localhost:3000/create-job \
        -H "Content-Type: application/json" \
        -d '{
            "queue_id": 1,
            "job_type": "api_call",
            "payload": { "url": "https://example.com", "method": "GET" },
            "run_at": "2024-01-01T00:00:00Z"
        }'
    ```
