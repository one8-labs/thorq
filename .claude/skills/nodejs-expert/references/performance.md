# Node.js Performance

Read this when writing or reviewing performance-sensitive Node.js API code: route handlers, DB access, and anything on the hot request path.

## Contents
1. Don't block the event loop
2. Prefer native methods over utility libraries
3. Avoid N+1 queries
4. Stream large payloads
5. Compress responses at the right layer
6. Pool database connections
7. Avoid sync I/O and crypto on the hot path
8. Offload CPU-heavy work

## 1. Don't block the event loop

- Node runs on a small number of threads. One slow synchronous operation on the main thread stalls every concurrent request, not just the one that triggered it.
- Treat as suspects: large JSON parse/stringify, loops over big arrays, unsafe/catastrophic regex, big synchronous sorts or hashing, and any tight `while`/`for` doing real work.
- Rule of thumb: the work associated with any single client at any given time should be "small". If a handler's own logic takes more than a few ms of pure CPU time, it doesn't belong inline.
- Fix by moving the work off the main thread (`worker_threads`, a job queue, a separate service) or by chunking it so the loop gets turns between steps — not by trying to make the blocking code faster.

```javascript
// Blocks every other request for 30ms, every single call.
server.get('/', (req, res) => {
    const until = Date.now() + 30;
    while (Date.now() < until); // busy loop
    res.send({});
});
```

## 2. Prefer native methods over utility libraries

- Native `Array`/`Object`/`String` methods (`map`, `filter`, `concat`, `find`, `indexOf`, `Promise.all`, …) are implemented in the engine and consistently outperform the lodash/underscore equivalents — benchmarks show native methods roughly 50% faster on average, often more.
- Pulling in a full utility library for things the language already does natively also adds dependency weight and install/parse cost for no benefit.
- Reach for lodash/underscore only for what's genuinely missing from native JS (deep cloning, complex debounce/throttle, certain deep-equality checks) — not for `map`, `filter`, `concat`, or `find`.
- Lint for this instead of relying on memory: `eslint-plugin-you-dont-need-lodash-underscore` flags lodash/underscore calls that have a native equivalent.

```javascript
// Avoid
const _ = require('lodash');
const doubled = _.map(nums, (n) => n * 2);

// Prefer
const doubled = nums.map((n) => n * 2);
```

## 3. Avoid N+1 queries

- Looping over a result set and issuing one query per item turns a single request into N+1 round trips to the database. Latency scales with result size instead of staying flat.
- Batch with a single `WHERE id IN (...)`/`findMany`, a join, or a DataLoader-style batching layer instead.
- The same pattern applies to any network call in a loop, not just SQL — batch outbound HTTP/cache calls the same way.

```javascript
// Avoid: one query per order
for (const order of orders) {
    order.customer = await db.customers.findOne({ id: order.customerId });
}

// Prefer: one query for all of them
const customers = await db.customers.findMany({ id: { in: orders.map((o) => o.customerId) } });
```

## 4. Stream large payloads

- Buffering an entire file or large response body into memory before sending it costs memory proportional to payload size and delays the first byte until the whole thing is ready.
- Use streams (`fs.createReadStream`, `stream.pipeline`, a DB cursor) for large file transfers, exports, and proxying — pipe directly into the response instead of loading into a buffer/array first.
- Always use `stream.pipeline` (or `pipeline` from `node:stream/promises`) over manual `.pipe()` chains so errors and backpressure are handled and the stream is cleaned up.

```javascript
import { pipeline } from 'node:stream/promises';
import { createReadStream } from 'node:fs';

app.get('/export.csv', async (req, res) => {
    await pipeline(createReadStream('./large-export.csv'), res);
});
```

## 5. Compress responses at the right layer

- Enabling gzip/brotli compression (e.g. `compression` middleware) cuts transfer time for JSON/text responses, but it costs CPU per request.
- Prefer compressing at a reverse proxy/CDN/load balancer in production; only put compression middleware in the app itself when there's no such layer in front of it.
- Don't compress already-compressed payloads (images, video, zipped files) — it wastes CPU for no size benefit.

## 6. Pool database connections

- Opening a new DB connection per request adds connect/TLS/auth latency to every request and can exhaust the database's max-connections limit under load.
- Create the client/pool once at module/startup scope and reuse it across requests; size the pool to the DB's limits, not to request volume.
- This is the same "create once, reuse on warm paths" rule as initializing SDK/HTTP clients outside a Lambda handler.

## 7. Avoid sync I/O and crypto on the hot path

- `fs.readFileSync`, `fs.writeFileSync`, `crypto.pbkdf2Sync`, `execSync`, and similar sync APIs block the event loop for their full duration — fine at startup, not fine inside a request handler.
- Use the `/promises` or callback variants (`fs.promises.readFile`, `crypto.pbkdf2`) on any code path a request can reach.
- Password hashing (bcrypt/scrypt/argon2) is CPU-heavy by design — use the async API, and if the hash cost is high enough to matter, treat it like other CPU-heavy work (see below).

## 8. Offload genuinely CPU-heavy work

- Image/video processing, large-scale data transforms, report generation, and heavy cryptography are CPU-bound — no amount of `await` makes them non-blocking, since there's no I/O to wait on.
- Move this work to `worker_threads`, a background job queue (e.g. BullMQ) processed out-of-process, or a dedicated service, and have the API return quickly (202 + poll/webhook, or a job id) instead of holding the request open.
- Don't reach for `worker_threads` for I/O-bound work (DB calls, HTTP requests, file reads) — those are already non-blocking via the event loop and gain nothing from a worker thread.
