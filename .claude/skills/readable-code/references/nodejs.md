# Node.js

Read this whenever the code is server-side JavaScript or TypeScript running on Node: APIs (Express, Fastify, Nest, Hono), workers, CLIs, Lambda handlers, and scripts. It adds Node-specific habits on top of the general rules in SKILL.md. For browser UI code, read react.md instead.

## Contents
1. Modules and layout
2. TypeScript and data shapes
3. Async code
4. Errors
5. HTTP handlers
6. Configuration
7. Logging
8. Lambda and scripts
9. Before / after

## 1. Modules and layout

- **Indent with 4 spaces**, never 2 and never tabs. This applies to JS/TS logic, JSX, object literals, and union types alike. If the repo has a Prettier, ESLint, or `.editorconfig` setting, match it. When setting up a new project, configure Prettier with `"tabWidth": 4, "useTabs": false` so the formatter enforces it.
- Use ES modules (`import`/`export`) unless the project is CommonJS. Don't mix the two.
- Prefer named exports over default exports, so the name stays the same at every import site.
- Import Node built-ins with the `node:` prefix (`import { readFile } from "node:fs/promises"`), so it's obvious what's built in.
- Organize by feature (`orders/`, `shipments/`), not by technical layer (`controllers/`, `services/`, `models/`), unless the framework requires layers.
- Keep handlers thin. A route handler parses input, calls a well-named function that does the work, and shapes the response. Business logic shouldn't know about `req` and `res`.
- Avoid `utils.ts` / `helpers.js` dumping grounds. Put a helper next to its caller, or in a module named for what it does (`money.ts`, `pincode.ts`).

## 2. TypeScript and data shapes

- Type every exported function's parameters and return value. Let inference handle locals.
- Use string-literal unions over enums for simple sets: `type ShipmentStatus = "created" | "in_transit" | "delivered"`.
- Never use `any`. Use `unknown` at boundaries, then narrow it with a schema.
- Validate external input once at the edge (request body, queue message, env, third-party response) with a schema library such as Zod, and derive the type from the schema. Inside the app, trust it.

```ts
const CreateShipmentBody = z.object({
    orderId: z.string(),
    weightKg: z.number().positive(),
    express: z.boolean().default(false),
});
type CreateShipmentBody = z.infer<typeof CreateShipmentBody>;
```

- Use an options object instead of positional arguments once a function takes more than two parameters or any boolean: `createShipment({ orderId, weightKg, express })`.

## 3. Async code

- Use `async`/`await` throughout. Don't mix in `.then()` chains or callbacks. Wrap callback APIs with `util.promisify`, or use their `/promises` variants.
- Run independent work concurrently with `Promise.all`. A sequential `await` in a loop reads as "order matters", so use it only when it does.
- Use `Promise.allSettled` when partial failure is acceptable, and handle the rejected results explicitly.
- For large batches, limit concurrency (for example with `p-limit`) instead of firing thousands of requests at once.
- Never leave a floating promise. Either `await` it, or mark a deliberate fire-and-forget with `void` and attach its error handling.
- Use `AbortSignal.timeout(ms)` for timeouts on `fetch` and other abortable calls.

## 4. Errors

- Throw `Error` objects (or subclasses), never strings or plain objects.
- Define a few domain errors that callers actually branch on (`NotFoundError`, `ValidationError`, `CarrierUnavailableError`). Don't create one per function.
- Pass `{ cause }` when wrapping an error, so the original stack survives:

```ts
throw new CarrierUnavailableError(`Rate lookup failed for ${shipment.id}`, { cause: err });
```

- Catch errors at boundaries: the HTTP error middleware, the worker loop, or the CLI entry point. Map them to responses or exit codes in one place. Don't use `try/catch` in every function.
- Never swallow an error with an empty `catch {}`. If ignoring one is genuinely correct, that's deliberate code that looks like a bug, so it's one of the few places a one-line comment is justified.
- No JSDoc on internal functions. TypeScript types replace `@param` and `@returns`. JSDoc is only for the documented API of a published package.

## 5. HTTP handlers

- A handler reads like four lines: validate, call, respond, and let errors fall through to the error middleware.
- Use correct status codes and specific error messages. Don't use `200` with `{ success: false }`.
- Keep response shapes typed and consistent across endpoints.
- With Express 4, wrap async handlers (or use Express 5 or Fastify) so rejected promises reach the error handler instead of hanging the request.

## 6. Configuration

- Read `process.env` in exactly one module. Validate it at startup and export a typed `config` object. Fail fast with a clear message if something is missing.
- Never scatter `process.env.X || "default"` through the codebase.
- Name config values with units: `requestTimeoutMs`, `maxBatchSize`.

## 7. Logging

- Use a structured logger (pino, winston) that the project already has. Don't leave `console.log` calls in server code.
- Write log messages as constant strings, with variable data in fields: `logger.info({ orderId, carrier }, "shipment created")`. That keeps logs searchable.
- Log an error once, where it's handled. Don't log and rethrow at every layer.

## 8. Lambda and scripts

- Create clients and parse config outside the Lambda handler so warm invocations reuse them. Keep the handler body itself thin, like an HTTP handler.
- Use `@aws-sdk` v3 modular clients, with one client per service at module scope.
- Scripts and CLIs get a `main()` function and a single top-level call that handles failure:

```ts
main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
```

- Parse CLI arguments with `node:util` `parseArgs` or the project's CLI library, not by indexing into `process.argv` by hand.

## 9. Before / after

Before:

```js
app.post("/shipments", async (req, res) => {
    try {
        // check body
        if (!req.body.orderId || !req.body.weight) {
            return res.status(200).json({ success: false, msg: "bad input" });
        }
        // get order
        const order = await db.orders.findOne({ id: req.body.orderId });
        if (!order) return res.json({ success: false, msg: "error" });
        // get rates from all carriers
        let rates = [];
        for (const c of carriers) {
            const r = await c.getRate(order, req.body.weight);
            rates.push(r);
        }
        // pick cheapest
        rates.sort((a, b) => a.price - b.price);
        const s = await db.shipments.insert({ orderId: order.id, carrier: rates[0].carrier, price: rates[0].price });
        console.log("created " + s.id);
        res.json({ success: true, data: s });
    } catch (e) {
        console.log(e);
        res.json({ success: false });
    }
});
```

After:

```ts
app.post("/shipments", async (req, res) => {
    const body = CreateShipmentBody.parse(req.body);
    const shipment = await createShipmentAtCheapestRate(body);
    res.status(201).json(shipment);
});

async function createShipmentAtCheapestRate({ orderId, weightKg }: CreateShipmentBody) {
    const order = await findOrderOrThrow(orderId);
    const cheapestRate = await findCheapestRate(order, weightKg);

    const shipment = await db.shipments.insert({
        orderId: order.id,
        carrier: cheapestRate.carrier,
        priceCents: cheapestRate.priceCents,
    });
    logger.info({ shipmentId: shipment.id, carrier: cheapestRate.carrier }, "shipment created");
    return shipment;
}

async function findCheapestRate(order: Order, weightKg: number) {
    const rates = await Promise.all(carriers.map((carrier) => carrier.getRate(order, weightKg)));
    return minBy(rates, (rate) => rate.priceCents);
}
```

Validation errors and `NotFoundError` now flow to one error middleware that maps them to 400 and 404 responses. The carrier lookups run in parallel. Every comment was replaced by a function name.