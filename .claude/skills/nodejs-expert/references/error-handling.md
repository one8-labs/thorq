# Node.js API Error Handling (Operational)

Read this when designing or reviewing how a Node.js API handles, reports, documents, and recovers from errors in production — not when styling a single try/catch (see the `nodejs.md` reference for code-level error style: throwing `Error` subclasses, `{ cause }`, boundary-level catching).

## Contents
1. Operational vs programmer errors
2. One error type, not an Error subclass per case
3. Centralize handling — never inside the middleware itself
4. Document the errors an endpoint can return
5. Fail fast: validate input before doing anything else
6. Test the failure paths, not just the happy path
7. Use a structured logger, not `console.log`
8. Catch unhandled promise rejections
9. Prefer promises/async-await over callbacks
10. Don't let async code eat its own stack trace
11. Exit the process on untrusted errors
12. Use APM/monitoring to catch what error handling misses

## 1. Operational vs programmer errors

Classify every error before deciding what to do with it — the two types demand opposite responses.

- **Operational errors**: known failure modes in a working system — a downstream API timed out, invalid user input, a DB connection dropped. The app is still structurally sound. Log it, respond with an appropriate status code, keep running.
- **Programmer errors**: bugs — reading a property of `undefined`, a broken invariant, a leaked connection pool. The process may now be in an inconsistent state. There is no safe way to "continue" — the only reliable fix is to crash and let a process manager restart with a clean slate.

Mark the distinction on the error object itself so the top-level handler can decide without re-deriving it:

```js
class AppError extends Error {
  constructor(name, description, isOperational = true, cause) {
    super(description, { cause });
    this.name = name;
    this.isOperational = isOperational;
  }
}
```

Treating every error as "log and move on" eventually lets a corrupted-state bug run for hours before anyone notices. Treating every error as fatal turns routine, expected failures (bad input, a flaky upstream) into unnecessary downtime.

## 2. One error type, not an Error subclass per case

This repo's companion reference (`nodejs.md`) already covers throwing real `Error` objects and using `{ cause }` to wrap — don't re-derive that here. The operational addition: extend `Error` **once**, into a single `AppError`, and differentiate cases with a `name`/`code` argument rather than a class per failure mode (`DbError`, `HttpError`, `ValidationError` as classes). A proliferation of Error subclasses doesn't buy you much in JS — you'll mostly branch on a property, not `instanceof`, and each new class is another place to keep the constructor signature in sync. Reserve a handful of real subclasses only for errors callers are actually expected to catch and branch on by type.

Never throw a string or a plain object — it has no stack trace and breaks any code doing `instanceof Error` checks or reading `.cause`.

## 3. Centralize handling — never inside the middleware itself

A single object owns "what do we do with an error" — logging it, firing a monitoring metric, deciding whether to crash, writing the HTTP response. Every call site (HTTP router, cron job, queue consumer, `uncaughtException`) forwards errors to it instead of re-implementing the decision.

The common mistake is writing that logic straight into the Express error middleware. It works for request errors, but a scheduled job or a message-queue consumer has no middleware to pass through, so its errors silently get different treatment — or none.

```js
// error middleware: catch and forward only, don't decide anything here
app.use(async (err, req, res, next) => {
  await errorHandler.handleError(err, res); // sends the response too
});

process.on('uncaughtException', (err) => errorHandler.handleError(err));
process.on('unhandledRejection', (reason) => errorHandler.handleError(reason));

// the one place that actually knows what to do with an error
class ErrorHandler {
  async handleError(error, res) {
    await logger.logError(error);
    await fireMonitoringMetric(error);
    await crashIfUntrustedErrorOrSendResponse(error, res);
  }
}
```

Flow to check for in review: error thrown → caught at the API route (or queue/cron boundary) → forwarded to the middleware/handler → delegated to the one centralized handler object. If you find the same "log + alert + decide severity" logic duplicated across a middleware, a cron wrapper, and a queue consumer, that's the smell this practice targets.

Whatever `crashIfUntrustedErrorOrSendResponse` sends to the client, never include `error.stack` or the raw error object — that's a client-facing security concern, not just a logging one. See `security.md` §10 for why and the correct response shape.

## 4. Document the errors an endpoint can return

A caller can't handle an error it doesn't know exists. Every endpoint's documentation should state which error status codes it can return and what each one means — e.g. "409 means the customer name already exists" — so the client can render the right UX instead of a generic failure screen. Use OpenAPI/Swagger's `responses` section for REST, since it's the part of the spec most commonly left blank. For GraphQL, the error shape is already part of the spec (`errors[]` alongside `data`); supplement it with schema comments describing what each error-producing field can fail with.

When reviewing a new endpoint, check whether its non-2xx responses are documented at all, not just its success shape.

## 5. Fail fast: validate input before doing anything else

Check arguments at the top of a function and throw immediately if they're invalid — don't let garbage input travel deep into the call stack before something breaks in a confusing place. Hand-rolled validation of anything beyond a couple of fields (nested objects, email formats, date ranges) gets skipped under time pressure, so use a schema library (Joi, Zod, etc.) to make it cheap enough to actually do everywhere.

```js
const memberSchema = Joi.object({
  password: Joi.string().regex(/^[a-zA-Z0-9]{3,30}$/),
  birthyear: Joi.number().integer().min(1900).max(2013),
  email: Joi.string().email(),
});

function addNewMember(newMember) {
  Joi.assert(newMember, memberSchema); // throws synchronously on bad input
  // business logic only below this line
}
```

A function that silently proceeds with a missing/negative parameter (e.g. redirecting a user based on an undefined `discount`) produces a bug that's much harder to trace back than one that throws on entry.

## 6. Test the failure paths, not just the happy path

Error-handling code is still code — if it's never exercised by a test, you don't actually know it's correct. Cover at minimum:

- A thrown exception surfaces as the expected error type/class.
- A REST call that fails returns the right HTTP status and the right error body shape.
- The logger is called with the fields you depend on later (status, name, stack) when a request fails.
- An `uncaughtException`/`unhandledRejection` is actually picked up by your centralized handler — simulate it directly with `process.emit(...)` in a test rather than assuming the listener works.

```js
test("failed order save returns 500 and logs mandatory fields", async () => {
  sinon.stub(OrderRepository.prototype, "addOrder")
    .rejects(new AppError("saving-failed", "Order could not be saved"));
  const loggerSpy = sinon.stub(logger, "error");

  const res = await axiosAPIClient.post("/order", { userId: 1, productId: 2 });

  expect(res.status).toBe(500);
  expect(loggerSpy.lastCall.firstArg).toMatchObject({ name: "saving-failed", stack: expect.any(String) });
});
```

If testing every inner function's exceptions is too much, at minimum cover the HTTP-boundary error contract — that's what external callers actually depend on.

## 7. Use a structured logger, not `console.log`

`console.log` has no levels, no timestamps, no machine-readable structure, and nowhere to redirect output per severity. For anything beyond a throwaway script, use a real logger (Pino is the current recommendation; see the repo's note on why Winston dropped off the list) and:

- Log at the right level (`debug`/`info`/`warn`/`error`) — don't make everything `info`.
- Attach context as structured fields, not string-interpolated into the message, so logs stay queryable:

```js
logger.error({ orderId, err }, 'order save failed');
```

- Feed logs into something queryable in production (the logger's own query API, or an aggregator like an ELK/Splunk stack) — a log line nobody can search when debugging an incident at 2am isn't much better than no log line.
- Log an error once, at the point it's actually handled — don't log-and-rethrow at every layer on the way up, which produces the same failure duplicated N times in the log stream.

## 8. Catch unhandled promise rejections

A `throw` inside a `.then()` handler, or a rejected promise nobody attached a `.catch` to, does **not** reach `uncaughtException` — it vanishes (older Node versions) or prints a deprecation warning (recent Node) while the process keeps running in a state nobody is accounting for.

```js
DAL.getUserById(1).then((user) => {
  if (!user.isAlive) throw new Error('ahhh'); // never caught by anything below
});
```

Don't rely purely on developer discipline to always add `.catch`. Back it with a process-level fallback so a missed `.catch` still reaches the same centralized handler as everything else:

```js
process.on('unhandledRejection', (reason) => { throw reason; }); // escalate to uncaughtException
process.on('uncaughtException', (error) => {
  errorHandler.handleError(error);
  if (!errorHandler.isTrustedError(error)) process.exit(1);
});
```

## 9. Prefer promises/async-await over callbacks

Node-style `(err, result) =>` callbacks force manual error-checking at every nesting level, and a missed check silently swallows the error. Promises (and `async`/`await` on top of them) restore `throw`/`catch`/`return` as the error-propagation mechanism, so one `.catch()` (or one `try/catch`) covers an entire chain instead of one per step.

```js
async function executeAsyncTask() {
  try {
    const a = await functionA();
    const b = await functionB(a);
    return await functionC(b);
  } catch (err) {
    logger.error(err);
  } finally {
    await alwaysRunThis();
  }
}
```

If you're reviewing code and find a new callback-style async API being introduced where a promise-based one is available, flag it — it's reintroducing exactly the error-handling gap promises were adopted to close.

## 10. Don't let async code eat its own stack trace

`return somePromise()` (without `await`) inside an `async` function pops that function off the stack before the promise settles — V8's "zero-cost async stacktraces" only extend the chain through an `await`. The result: if the promise rejects, the function that returned it (and anywhere interesting the bug actually came from) is missing from the stack trace you get to debug with.

```js
// bad: caller frame missing if throwAsync() rejects
async function wrapper() {
  return throwAsync('oops');
}

// good: full stack preserved
async function wrapper() {
  return await throwAsync('oops');
}
```

Rule of thumb: always `return await` inside an `async` function when the returned value is a promise, and mark a function `async` if it returns another function's promise — even if it does no other awaiting itself. The extra microtask cost is negligible next to network/DB latency; don't "optimize" this away.

## 11. Exit the process on untrusted errors

When an error reaches the top uncaught, the real question is whether the process is safe to keep running. By the nature of `throw` in JS, there's usually no way to "pick up where you left off" without risking leaked references or corrupted shared state (a singleton that lost its state, a connection pool in a bad spot). For an error not already marked `isOperational` (see §1), the safest move is: log it, stop accepting new work, and exit — then let a process manager (PM2, Kubernetes, systemd, Forever) restart with a clean slate.

```js
process.on('uncaughtException', (error) => {
  errorHandler.handleError(error);
  if (!errorHandler.isTrustedError(error)) {
    process.exit(1); // let the restarter bring up a clean process
  }
});
```

For an HTTP server specifically, prefer a graceful variant over an abrupt `process.exit`: stop the listener so no new connections are accepted, let in-flight requests finish, then exit — rather than cutting off requests that have nothing to do with the error that was thrown.

## 12. Use APM/monitoring to catch what error handling misses

Not every production problem is a thrown exception. A slow DB query, an endpoint silently returning 5xx at a low rate, a memory leak creeping toward the container limit — none of these necessarily throw anything your code catches. An APM/monitoring layer catches this class of "error" proactively instead of waiting for a stack trace:

- **Uptime/API monitoring** (Pingdom, UptimeRobot, New Relic synthetic checks) — external, black-box checks that something still responds.
- **Code instrumentation** (New Relic, AppDynamics, Datadog APM) — in-process agents reporting slow transactions, exception rates, and resource usage.
- **Operational dashboards** (Datadog, Splunk, Grafana/Prometheus) — aggregate logs/metrics from everywhere into one view ops actually watches.

At minimum, track: error rate, response time, throughput, and saturation (how close the service is to its resource ceiling) — these four tell you whether the service is actually healthy, independent of whether any specific error was ever caught and logged.
