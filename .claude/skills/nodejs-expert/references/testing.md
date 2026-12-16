# Node.js Testing

Read this when writing or reviewing tests for a Node.js API — unit, middleware, or component-level.

## Contents
1. Name tests with three parts
2. Structure tests with AAA
3. Test the five possible outcomes
4. Test middleware and routes in isolation
5. Avoid global fixtures and shared state
6. Mock external services at the network level
7. Randomize ports for parallel test runs
8. Enforce quality gates in CI
9. Bump versions and changelogs deliberately
10. Refactor only after green tests

## 1. Name tests with three parts

A test name is a requirements statement for someone who has never read the code: the reviewer, the on-call engineer, future-you. Pack three things into every test name:

1. **Unit under test** — the function/class/module (`describe` block).
2. **Scenario** — the specific input or condition.
3. **Expectation** — the observable result.

```javascript
describe('Products Service', () => {
  describe('Add new product', () => {
    it('When no price is specified, then status is pendingApproval', () => {
      const newProduct = new ProductService().add(/* no price */);
      expect(newProduct.status).toBe('pendingApproval');
    });
  });
});
```

- Anti-pattern: `it('Should return the right status')` — tells you nothing without reading the body.
- If you can't summarize the scenario and expectation in the title, the test is probably checking too much at once — split it.

## 2. Structure tests with AAA

Tests are read far more often than written — keep them declarative, not imperative. Use Arrange-Act-Assert (equivalent to XUnit's Setup/Exercise/Verify):

- **Arrange** — build the scenario: instantiate the unit, seed data, set up stubs/mocks.
- **Act** — invoke the unit under test. Usually one line.
- **Assert** — check the result. Usually one line.

```javascript
test('When customer spent more than $500, classified as premium', () => {
  // Arrange
  const customer = { spent: 505, joined: new Date(), id: 1 };
  sinon.stub(dataAccess, 'getCustomer').resolves({ id: 1, classification: 'regular' });

  // Act
  const result = customerClassifier.classify(customer);

  // Assert
  expect(result).toBe('premium');
});
```

- Don't merge the three into one unlabeled block of statements — the reader has to reverse-engineer which lines are setup vs. the actual check.
- Writing the Assert first is a useful trick when stuck: ask "suppose it worked, how would I tell?", then fill in Act and Arrange backward from there.
- One Act, one logical Assert per test. Multiple unrelated assertions in one test means it's really multiple tests.

## 3. Test the five possible outcomes

For any action (typically an API call), there are up to five categories of observable outcome. Decide up front which apply, and write a test per outcome you claim to cover — don't stop at the response:

1. **Response** — status code, payload shape, data correctness.
2. **State change** — did the underlying data actually get persisted/updated? (Checking only the response and never the DB/state is the most common gap.)
3. **External calls** — did the app call out (email, SMS, payment gateway, another service) with the right payload?
4. **Message queue events** — did the flow publish the message downstream consumers expect?
5. **Observability** — on failure, did it log/emit metrics correctly, with the right error type? Errors that should crash the process vs. errors that should be handled gracefully need different tests.

A test suite that only asserts on the HTTP response is systematically blind to broken state writes, silent failures to notify external systems, and missing error telemetry.

## 4. Test middleware and routes in isolation

Don't skip middleware tests because "it's a small piece of a live Express server." A middleware is a pure function over `{req, res, next}` — invoke it directly, no running server required.

```javascript
const unitUnderTest = require('./middleware');
const httpMocks = require('node-mocks-http');

test('Request without auth header returns 403', () => {
  const request = httpMocks.createRequest({ method: 'GET', url: '/user/42', headers: { authentication: '' } });
  const response = httpMocks.createResponse();

  unitUnderTest(request, response);

  expect(response.statusCode).toBe(403);
});
```

- Use a spy/mock library (Sinon, `node-mocks-http`) to assert on how `req`/`res` were manipulated rather than booting a real server.
- This scales down the same way to route handlers: isolate the handler from the transport layer wherever the logic doesn't genuinely need a live socket.

## 5. Avoid global fixtures and shared state

Shared, pre-seeded test data ("fixtures" loaded once in a global `before`/`beforeAll`) is a performance shortcut that creates coupling: tests start assuming records exist, and one test mutating that data breaks unrelated tests that run later.

- Each test should **create the exact data it needs**, then act only on that data.
- Tests must be able to run in any order, and alone, without failing.

```javascript
// Good — self-contained
it('When updating site name, get successful confirmation', async () => {
  const site = await SiteService.addSite({ name: 'siteForUpdateTest' });
  const result = await SiteService.changeName(site, 'newName');
  expect(result).toBe(true);
});
```

```javascript
// Anti-pattern — depends on a global seed, breaks when order changes
before(() => DB.addSeedDataFromJson('seed.json'));

it('updates site name', async () => {
  const site = await SiteService.getSiteByName('Portal'); // "I saw it in seed.json"
  await SiteService.changeName(site, 'newName');
});

it('queries by site name', async () => {
  const site = await SiteService.getSiteByName('Portal');
  expect(site.name).toBe('Portal'); // fails — previous test renamed it
});
```

- If seeding is truly needed for performance, limit it to read-only query suites that never mutate the seeded rows — never to suites that write.

## 6. Mock external services at the network level

Isolate the component under test by intercepting outgoing HTTP calls rather than stubbing your own code's HTTP client. Acting at the network level (e.g. with Nock) keeps the test black-box — production code paths stay untouched, and the test exercises the real request-building logic, not a bypass of it.

```javascript
beforeEach(() => {
  nock('http://localhost/user/').get('/1').reply(200, { id: 1, name: 'John' });
});
```

- Simulate failure scenarios deliberately — a good test harness manufactures storms, not just clear skies:

```javascript
test('When the user does not exist, return http 404', async () => {
  nock('http://localhost/user/').get('/7').reply(404, { code: 'nonExisting' });
  const result = await axiosAPIClient.post('/order', { userId: 7, productId: 2 });
  expect(result.status).toBe(404);
});
```

- Lock down the sandbox so nothing silently escapes to the real network:

```javascript
beforeAll(() => {
  nock.disableNetConnect();
  nock.enableNetConnect('127.0.0.1'); // allow only the app under test
});
```

- Assert on outgoing request payloads too, not just the response — this catches a broken integration with a collaborator service:

```javascript
test('When order fails, send mail to admin', async () => {
  let emailPayload;
  nock('http://mailer.com').post('/send', (body) => ((emailPayload = body), true)).reply(202);

  await axiosAPIClient.post('/order', { userId: 1, productId: 2, mode: 'approved' });

  expect(emailPayload).toMatchObject({ subject: expect.any(String), recipientAddress: expect.any(String) });
});
```

- Downside: network-level mocking can't detect when the real collaborator's contract changes. Compensate with a small number of contract or E2E tests — don't rely on mocks alone for integration confidence.

## 7. Randomize ports for parallel test runs

Component/integration tests should start the web server in-process (enables mocking, coverage, etc.). A multi-process test runner then starts multiple server instances concurrently — if they all bind the same fixed port, they collide.

- In production, bind a fixed configured port.
- In tests, bind port `0` (ephemeral) and let the OS assign a free one.

```javascript
// api-under-test.js
const initializeWebServer = () =>
  new Promise((resolve) => {
    const port = process.env.PORT || 0; // 0 → OS picks a free port in tests
    const app = express();
    app.listen(port, () => resolve(app));
  });
```

- Never hardcode a port number inside a test — read it back from the server instance after it starts.

## 8. Enforce quality gates in CI

Linting catches style (indentation, missing semicolons). It generally won't catch duplicated code, long methods, high cyclomatic complexity, or cross-file duplication — that's the job of a static-analysis tool (SonarQube, CodeClimate, or equivalent).

- Wire static analysis into CI as a hard gate, not an optional report: fail the build when it crosses a complexity/duplication threshold, and surface the specific violation to the author.
- Treat this as complementary to ESLint/Prettier, not a replacement — keep both running.
- Track trends over time (complexity, duplication, coverage), not just pass/fail on the current diff — regressions creep in gradually.

## 9. Bump versions and changelogs deliberately

- Follow semantic versioning: patch for bug fixes, minor for backward-compatible features, major for breaking changes.
- Bump the version and update the changelog as part of the same change that warrants it, not as a separate afterthought commit days later.
- Prefer automating this (`npm version`, `standard-version`, `changesets`, or similar) over hand-editing — manual bumps drift and get forgotten under deadline pressure.
- A changelog entry should say what changed for a consumer of the package/API, not restate the commit log verbatim.

## 10. Refactor only after green tests

Refactoring (removing duplicated code, long methods, long parameter lists) is a distinct activity from adding behavior — mixing the two makes it impossible to tell whether a test failure is a regression or an intentional behavior change.

- Never refactor on red. Get to a passing test suite first, then refactor with the tests as your safety net, rerunning them after each change.
- If a refactor requires changing test expectations, that's a sign you changed behavior, not just structure — pause and confirm that's intended.
- Small, test-covered refactors beat large rewrites: each step should leave the suite green before you take the next one.
