# Node.js Project Structure

Read this before designing or reviewing a Node.js API's folder layout, framework choice, config strategy, or layering.

## Contents
1. Organize by component, not by technical role
2. Choose the framework deliberately
3. Layer each component: entry-points, domain, data-access
4. Keep HTTP/Express concerns out of business logic
5. Config: hierarchical, environment-aware, fail-fast
6. Wrap third-party utilities behind your own package
7. TypeScript: use it for type-safety, not for OOP by accident

## 1. Organize by component, not by technical role

- Past a small app, a flat "everything shares everything" monolith turns into spaghetti: one change ripples through unrelated files, and nobody can onboard into "the whole system" at once.
- Split the codebase into self-contained business components (orders, users, payments), each with its own API, logic, and data access. Other components may only call it through its public interface, never reach into its internals.
- This is "microservices thinking" without requiring actual microservices — adopt as many of the principles as make sense. The minimum bar: one folder per business component, not shared files.
- Litmus test: does the top-level directory structure describe the business domain (orders, shipments, billing), or does it describe the framework (controllers, services, models)? If a stranger can't tell what the app *does* from the folder names, it's organized wrong.
- Grouping by technical role (`controllers/`, `services/`, `models/`) feels tidy at first but means every feature change touches three to five far-apart folders, and nothing enforces a boundary between features.

```bash
# Good — by component
my-system
├─ apps
│  ├─ orders/      (api, domain, data-access, tests)
│  ├─ users/
│  ├─ payments/
├─ libraries/       (cross-component generic code: logger, authenticator)

# Bad — by technical role
my-system
├─ controllers/ (user-, order-, payment-controller.js)
├─ services/    (user-, order-, payment-service.js)
├─ models/      (user-, order-, payment-model.js)
```

## 2. Choose the framework deliberately

The framework choice shapes development style for the project's lifetime — treat it as a real decision, not a default.

- **Express** — huge ecosystem, simplest to learn, used everywhere. But it only covers "invoke a function per URL": no native async/await ergonomics, barely maintained, leaves most other app concerns (validation, DI, jobs) to you. Pick it with an experienced architect who wants to control every piece themselves.
- **Fastify** — lean, modern, close to Node/JS idioms, official plugins cover more ground than bare Express without Nest's weight. Pick it for reasonably-sized components/microservices with a JS-fluent team.
- **Nest.js** — most batteries included (queues, scheduled jobs, DI, etc.), OOP style, excellent docs. Steep learning curve (interceptors, guards, modules) and highly opinionated. Pick it for large monoliths that can't be decomposed, teams from Java/Spring/Angular backgrounds, or when minimizing architectural decision-making matters more than flexibility.
- **Koa** — simpler and more modern than Express with async/await support, but a similarly thin feature set and smaller community than Express or Nest.
- Don't pick a framework by popularity alone — match it to team background and how much the app needs out of the box. A lightweight framework on an inexperienced team means every missing concern (validation, structure, errors) gets reinvented ad hoc.

## 3. Layer each component: entry-points, domain, data-access

Inside every component folder, split by stage-of-request rather than by abstraction depth. Three layers, no more:

```bash
apps/orders
├─ entry-points
│  ├─ api/              # REST controllers
│  ├─ message-queue/    # queue consumers
├─ domain/               # services, DTOs, business logic
├─ data-access/          # DB calls, repositories (no ORM leakage)
```

- **entry-points** — wherever a request enters (REST, GraphQL, queue message, cron job). Job is narrow: adapt the external payload into the app's internal shape, do first-pass validation, call into `domain`, shape the response. A few lines each; "controller" is really just an adapter.
- **domain** — protocol-agnostic. Accepts and returns plain JS objects, never `req`/`res` or queue-message envelopes. Holds services, entities/DTOs, and clients to external services. This is where business value lives, so it's where most development time should go.
- **data-access** — DB-only code: query builders, ORM calls, drivers. Expose a repository-style interface that returns plain objects, not DB-specific types, so domain code stays DB-agnostic.
- Payoff: once the entry-point and data-access plumbing exists, adding a feature mostly means editing `domain/` — less time on technical wiring, more on the actual logic. It also means the same domain code can serve an HTTP call, a queue message, or a scheduled job without rewriting it.
- Why 3 layers and not MVC or Clean Architecture: MVC's "C" is a few lines and "M" means "everything else" — it doesn't actually separate concerns. Clean Architecture separates more but at a steep abstraction cost. Three physical layers (entry → domain → data) is the practical middle: every request really does pass through all three, with no invented indirection.

## 4. Keep HTTP/Express concerns out of business logic

- A route handler (or Fastify/Nest equivalent) should stay thin: validate input, call one well-named domain function, send the response. If a handler has branching business logic inline, that logic is untestable without spinning up HTTP and unreachable from a queue consumer or CLI script.
- Domain functions should never take `req`/`res` as parameters. Pass plain data in, get plain data or a thrown domain error out; let the entry-point layer translate both directions.

```js
// Thin handler — correct shape
app.post("/orders", async (req, res) => {
    const body = CreateOrderBody.parse(req.body);
    const order = await createOrder(body);
    res.status(201).json(order);
});
```

- This is also what makes "swap Express for Fastify" or "add a queue-triggered version of the same flow" cheap: only the entry-point layer changes.

## 5. Config: hierarchical, environment-aware, fail-fast

A config setup needs to satisfy several pulls at once, not just "read `process.env`":

- **Files + env overrides, not one or the other.** Pure env vars are tedious past a handful of keys and give DevOps no file to read; pure files mean ops can't override behavior without a code change. Use a library (`convict`, `nconf`, `config`, `rc`) that layers a base config file with env-var overrides.
- **Hierarchical, not flat.** A flat JSON of 100 keys is unsearchable. Group by module/concern so related settings sit together.

```json5
{
  "Customer": {
    "dbConfig": { "host": "localhost", "port": 5984, "dbName": "customers" },
    "credit": { "initialLimit": 100, "initialDays": 1 }
  }
}
```

- **Secrets never committed in plaintext.** Either encrypt config files at rest, encrypt specific entries at commit time, or omit the real value entirely and inject it only via environment variable at deploy time.
- **Fail fast on missing/invalid config.** Validate required keys at startup (e.g., with `convict`'s schema validation) so a missing `DB_PASSWORD` crashes immediately at boot with a clear message — not three requests later with a cryptic null-pointer.
- Read `process.env` in exactly one place and export a typed, validated config object; don't scatter `process.env.X || "default"` across the codebase — that hides what's actually configurable and makes it impossible to see every required key in one place.

## 6. Wrap third-party utilities behind your own package

- Once more than one component/server consumes the same utility code (a logger, an auth helper, a rate client), copy-pasting it everywhere means every bugfix has to be repeated by hand across every copy.
- Wrap the third-party package behind your own thin interface and publish *that* as an internal npm package (private registry, npm private modules, or local/linked packages all work). Components depend on your wrapper, not directly on the vendor package.
- Two paybacks: normal npm dependency management (versioning, single source of truth) for code that would otherwise be duplicated, and a single swap point if the underlying vendor library is ever replaced — callers never notice.

## 7. TypeScript: use it for type-safety, not for OOP by accident

- TypeScript's real, measured benefit is type-safety: research shows roughly 15% of public bugs caught by static types (Flow/TS), better editor completion, safer refactors. That's the case for adopting it.
- TypeScript separately offers heavyweight OOP/design constructs — abstract classes, interfaces-as-contracts, namespaces, decorators. These are a *different, independent* offering, not a consequence of "using TypeScript for safety."
- The trap: teams adopt TS for type-safety, then reach for abstract classes and interface hierarchies simply because the tool makes them available ("law of the instrument" — if there's a hammer in the box, everything looks like a nail), without deciding that OOP is actually the right design for this codebase.
- Default to plain functions and objects decorated with primitive/union types unless the team has deliberately and explicitly chosen an OOP design style for a specific reason. Reach for `abstract class`/`interface`-heavy patterns only when that choice was made on purpose, not because TypeScript made it available.
- Don't treat TypeScript as a substitute for runtime validation, linting, or tests — it still misses a large share of real bugs (things like null network responses or bad external input aren't caught by the type checker), so those other layers stay necessary regardless of TS adoption.
