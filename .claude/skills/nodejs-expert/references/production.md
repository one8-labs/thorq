# Node.js Production Readiness

Read this before deploying a Node.js API to production, hardening one already running there, or reviewing a PR that touches deployment/ops config.

## Contents
1. Node version and dependency locking
2. NODE_ENV and environment config
3. Statelessness
4. Process guarding and multi-core
5. Reverse proxy: offload what Node is bad at
6. Logging: structure, routing, transaction IDs
7. Monitoring and APM
8. Memory: measure and cap it
9. Maintenance endpoint
10. Dependency vulnerabilities
11. Production code checklist

## 1. Node version and dependency locking

- Run an LTS release (even major version: 18, 20, 22...) in production, not a "Current" release. LTS gets 18+ months of security/bugfix backports without churn; Current ships breaking changes on a short cycle.
- Lock dependency versions so `npm install` can't silently pull a newer transitive dependency that introduces a bug. Commit `package-lock.json`. Optionally force exact versions project-wide:

```npmrc
save-exact=true
```

- In CI/CD and production installs, use `npm ci`, not `npm install`:
  - Fails loudly if `package.json` and `package-lock.json` are out of sync (catches a manually hand-edited `package.json`).
  - Wipes `node_modules` first, so you get a clean, reproducible install.
  - ~2x faster than `npm install`.

## 2. NODE_ENV and environment config

- Set `NODE_ENV=production` explicitly in every production deployment. Many frameworks and libraries (Express included) gate perf optimizations and verbose diagnostics behind this flag — omitting it has been measured to cost up to 3x throughput.
- Don't scatter `if (process.env.NODE_ENV === 'test')` branches through app logic to special-case environments in tests — keep the code path identical and make the test environment resemble production instead (e.g. via Docker Compose).

```js
if (process.env.NODE_ENV === 'production') useCaching = true;
```

## 3. Statelessness

- Treat every server as disposable — a process that can be killed and respawned at any moment with zero data loss. This is what lets you scale by adding/removing instances and stop worrying about per-server drift.
- Common violations to grep for before shipping:
  - Saving uploaded files to local disk (`multer({ dest: 'uploads/' })`) instead of object storage (S3, Blob Storage).
  - Storing sessions in a local file/memory store instead of Redis or another shared store.
  - Caching or mutating state on the Node `global` object.
- If killing any one instance at random would lose data or break another request, it isn't stateless yet.

## 4. Process guarding and multi-core

- Never run `node server.js` directly in production — a crash takes you offline until someone notices and restarts it manually. Guard the process with a supervisor:
  - No containers: PM2 (or systemd if you own the ops).
  - Containers: your orchestrator (ECS, Kubernetes) already restarts dead containers, but it's still common to run `pm2-docker` as a fast first-tier restart layer inside the container for Node-specific features (graceful-restart signaling, etc).
- Node is single-threaded by default — one process pins one core. Don't pay for an 8-core box and use one core. Options, cheapest first:
  - Node's built-in `cluster` module — forks one worker per core, round-robins requests. Note: OS scheduling can unbalance this badly (observed: 70% of connections landing on 2 of 8 workers).
  - PM2 cluster mode — same idea, much less boilerplate, plus monitoring.
  - For heavier needs: replicate the process externally and load-balance with nginx, or let a container orchestrator (ECS/Kubernetes) handle replication and balancing.

## 5. Reverse proxy: offload what Node is bad at

- Node's event loop is tuned for short async tasks, not CPU-bound or I/O-heavy networking chores. Don't use Express middleware for gzip compression, SSL termination, rate limiting, or serving static files — each of these blocks the single thread under load and degrades every other request in flight.
- Push these to a dedicated reverse proxy (nginx, HAProxy) or a CDN/object store (S3, Blob Storage) for static assets:

```nginx
gzip on;
gzip_comp_level 6;

server {
    listen 443 ssl;
    ssl_certificate /path/to/cert.crt;

    location ~ ^/(images/|js/|css/|static/|favicon.ico) {
        root /var/www/public;
        expires max;
    }
}
```

- Same logic applies to frontend assets: don't serve them via `express.static` or `res.sendFile()` (per-request filesystem reads, no `sendfile` syscall optimization) — hand them to nginx or a CDN/cloud storage bucket instead.

## 6. Logging: structure, routing, transaction IDs

- **Structure it.** Use a real logging library (Winston, Bunyan, pino), not `console.log`. Emit JSON with contextual fields (user id, operation, duration) so log aggregators can query by field, not grep by substring.
- **Don't route logs yourself.** The application should only write to `stdout`/`stderr`. Picking the destination (file, Mongo, Splunk) is an infrastructure concern, not application code — if you hardcode a destination, changing it later requires a code deploy, and it breaks the moment your "server" is an ephemeral container. Let the execution environment (Docker log driver, k8s log collector) pick the stream up and route it.

```js
// Anti-pattern: app code owns the destination
const logger = createLogger({ transports: [new transports.File({ filename: 'combined.log' })] });

// Correct: app only writes to stdout; routing is infra's job
const logger = createLogger({ transports: [new transports.Console()] });
```

- **Tag every line with a transaction/correlation ID.** In a concurrent, multi-request, possibly multi-service system, a bare error line is useless without knowing which request produced it. Generate or propagate one ID per request (header `x-transaction-id` in, same header out to downstream calls), and have the logger attach it automatically via `AsyncLocalStorage` (Node ≥14) or a wrapper like `cls-rtracer` — don't thread it manually through every function signature.

```js
const asyncLocalStorage = new AsyncLocalStorage();

app.use((req, res, next) => {
    asyncLocalStorage.run(new Map(), () => {
        const id = req.headers['x-transaction-id'] || uuid();
        asyncLocalStorage.getStore().set('transactionId', id);
        next();
    });
});

function logInfo(msg) {
    console.log(msg, asyncLocalStorage.getStore()?.get('transactionId'));
}
```

## 7. Monitoring and APM

- Baseline, before anything fancier: get alerted (email/Slack) automatically on CPU, server RAM, Node process RAM (flag if it approaches ~1.4GB), error count/minute, process restart count, and average response time. If you'd only find out about an incident from a user complaint, you don't have monitoring yet.
- No single tool covers both hardware metrics and in-process behavior: cloud dashboards (CloudWatch, StackDriver) see hardware but not app internals; log-based tools (ElasticSearch) see app internals but not hardware. Pair one of each, or adopt an agent (Elastic Beat) that reports both.
- APM products (Datadog, New Relic) go further — they trace a single transaction across services/tiers and report end-user experience, not just exceptions. Worth the cost for complex, distributed, high-scale systems; overkill for a single small API.

## 8. Memory: measure and cap it

- Memory leaks are a known Node footgun, not a hypothetical — budget for watching this in production, not just fixing it reactively.
- Use a real alerting monitor (CloudWatch, Datadog, etc.) rather than relying on someone to manually run `node-inspector`/`memwatch` and notice a trend.
- Prevention habits while writing code: never cache on `global`, stream large/variable-size payloads instead of buffering them in memory, scope variables tightly with `let`/`const` instead of leaking them to outer closures.
- Node defaults to ~1.5GB of usable heap; on constrained hosts, cap it explicitly so the process gets OOM-killed cleanly (and your supervisor restarts it) rather than thrashing on GC:

```sh
node --max-old-space-size=400 server.js
```

## 9. Maintenance endpoint

- Expose a private, admin-only HTTP endpoint for things generic monitoring tools can't give you: a heap snapshot, a memory-leak report, a REPL hook. Use it only where off-the-shelf tooling genuinely falls short — prefer buying/using proper monitoring first.
- Gate it hard. An unauthenticated maintenance endpoint (especially one that dumps the heap) is a DDoS and data-leak target.

```js
router.get('/ops/heapdump', (req, res) => {
    if (!isAuthorized(req)) return res.status(403).send('Forbidden');
    heapdump.writeSnapshot((err, filename) => {
        fs.readFile(filename, 'utf-8', (err, data) => res.end(data));
    });
});
```

## 10. Dependency vulnerabilities

- A production app with hundreds of transitive dependencies is only as secure as the weakest one. Run automated vulnerability scanning as a standing check, not a one-time audit:
  - `npm audit` — built into npm, zero setup.
  - Snyk — continuous scanning with fix suggestions, better for ongoing CI integration.
- Wire one of these into CI so a newly-disclosed CVE in a dependency fails the build, not just "someone notices eventually."

## 11. Production code checklist

Fast pass before calling an API production-ready:

- Stateless (see §3), cached aggressively but never *failing* on a cache miss.
- Named functions, not anonymous inline callbacks — a memory profiler attributes usage by function name, and anonymous callbacks show up as noise.
- CI gate includes lint (catch undefined vars / reference errors) and a sync-I/O check (`--trace-sync-io`) to catch blocking calls that slipped in.
- Every log line carries contextual fields + transaction ID (see §6), not a bare string.
- Dev/test environment mirrors production infra (Docker Compose, same services) rather than special-cased code branches.
- Error handling strategy is deliberate: decide up front which errors should crash the process (so the supervisor restarts clean) versus which should be caught and handled — don't let a process limp along in a corrupted state because every error was swallowed.
