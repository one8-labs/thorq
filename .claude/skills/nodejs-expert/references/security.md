# Node.js API Security

Read this when designing, implementing, or reviewing security for a Node.js API — auth, input handling, secrets, headers, dependencies, or container/infra setup.

## Contents
1. Common security checklist
2. Input validation
3. Output escaping (XSS)
4. Avoid eval, child_process, unsafe RegEx
5. Rate limiting
6. Request payload size limits
7. Secret management
8. Passwords
9. JWT and session handling
10. Hiding errors from clients
11. Secure HTTP headers
12. Safe module loading and redirects
13. Sandboxing untrusted code
14. Database access (ORM/ODM, injection)
15. Non-root containers
16. Dependency vulnerability scanning
17. Security linting

## 1. Common security checklist

Baseline items that apply regardless of framework:

- **TLS everywhere.** Terminate HTTPS at the app or a reverse proxy (nginx, HAProxy); use free certs (Let's Encrypt). Never accept plaintext HTTP for anything carrying auth or user data.
- **Timing-safe comparisons.** Use `crypto.timingSafeEqual(a, b)` for comparing secrets/HMACs/tokens. Regular `===` short-circuits on first mismatching byte, leaking information via response timing.
- **Cryptographic randomness.** Use `crypto.randomBytes(size)` for tokens, session IDs, reset codes — never a hand-rolled PRNG or `Math.random()`, which is predictable and crackable.
- **Auth (OWASP A2):** require MFA for privileged accounts, enforce strong password policy, no default credentials, rate-limit login attempts, return a generic "invalid credentials" message (never reveal whether the username or password was wrong), prefer OAuth/OIDC over rolling your own.
- **Access control (OWASP A5):** least privilege per component/service account; never run infra as root/console account; assign permissions to groups, not individual users.
- **Misconfiguration (OWASP A6):** no direct public exposure of internal services (SSH/internal network only); cookies `Secure` + `SameSite` + `HttpOnly`; restrict VPC/subnet access explicitly.
- **Sensitive data (OWASP A3):** TLS-only, `Strict-Transport-Security` enforced, secrets in a vault (AWS KMS / HashiCorp Vault / GCP KMS), never log secrets, never store or render plaintext passwords.
- **Known vulnerabilities (OWASP A9):** scan container images, auto-patch OS/runtime, issue short-lived access tokens + refresh tokens, audit cloud API calls (e.g. CloudTrail).
- **Logging & monitoring (OWASP A10):** alert on login, user creation, permission changes, and bursts of auth failures; stamp DB writes with who/when.
- **PII:** encrypt personally identifiable data at rest, know which data-protection law applies (GDPR, etc).
- Publish a `/.well-known/security.txt` or repo `SECURITY.md` so researchers have a disclosure channel — otherwise you just won't hear about vulnerabilities until they're exploited.

## 2. Input validation

- Validate every external input (body, query, params, headers) against an explicit schema before any handler logic runs — reject anything that doesn't match shape, type, or bounds. This narrows the attack surface for injection, DoS (oversized/malformed payloads), and insecure deserialization.
- Use a schema library (`joi`, `jsonschema`, `yup`, `zod`) rather than ad-hoc `if` checks; run it as early middleware, not inside the route body.
- Fail with 400 on validation failure; never let unvalidated data reach DB queries, shell commands, or templates.
- Prerequisite, easy to miss: `req.body` is `undefined` until a body-parsing middleware (`express.json()`, `express.urlencoded()`) is registered. Confirm one is wired up before assuming validation even runs on it.

```javascript
router.post('/products', validator(Product.validate), async (req, res) => {
  // body is now guaranteed to match schema
});
```

## 3. Output escaping (XSS)

- Any untrusted data that flows back into HTML, JS, CSS, or a URL context must be escaped for *that* context — HTML entity escaping alone does not make data safe inside `<script>`, inline event handlers, `<style>`, or a URL attribute.
- Prefer templating engines that auto-escape by design (EJS, Pug, React, Angular) over manual string concatenation into HTML.
- Use a dedicated encoding library (e.g. `escape-html`) rather than hand-written escaping — it's easy to miss an edge case (e.g. forgetting to escape the escape character itself).
- Defense in depth: set a Content-Security-Policy (see §11) so that even a missed escape has reduced blast radius.

```html
<!-- never interpolate untrusted data directly into any of these -->
<script>...UNTRUSTED...</script>
<div attr=...UNTRUSTED.../>
<style>...UNTRUSTED...</style>
```

## 4. Avoid eval, child_process, unsafe RegEx

- **Never pass user input to `eval()`, `new Function()`, `setTimeout(str)`, or `setInterval(str)`.** These execute arbitrary strings as code — any input that reaches them is remote code execution.
- **`child_process.exec`/`spawn` with shell input**: sanitize or avoid user input entirely. Shell metacharacters (`&&`, `;`, `|`) let an attacker chain arbitrary commands.
  ```javascript
  exec('"/path/someScript.sh" --someOption ' + input); // input = "&& rm -rf /" → disaster
  ```
  Checklist: avoid user input in child process args; if unavoidable, validate/sanitize strictly; drop privileges (run child as a restricted user); isolate in a sandbox/container as a last line of defense.
- **ReDoS (regex denial of service):** Node is single-threaded — a catastrophic-backtracking regex (e.g. `(a|aa)+`, `([a-zA-Z]+)*`) run against crafted input can peg the CPU and freeze the whole process for every concurrent request. Avoid hand-written regex for things like email/URL validation; use `validator.js` instead, or check patterns with `safe-regex` before using them.

```javascript
const safeRegex = require('safe-regex');
safeRegex(/^([a-zA-Z0-9])(([\-.]|[_]+)?...)*$/); // false → vulnerable, don't use

const validator = require('validator');
validator.isEmail('user@example.com'); // use a vetted validator instead
```

## 5. Rate limiting

- **General rate limiting** protects every endpoint from being overwhelmed (accidental or DDoS). Prefer doing it at the edge (nginx, load balancer) when possible; otherwise use middleware.

```javascript
const RateLimit = require('express-rate-limit');
app.enable('trust proxy'); // required behind a proxy so req.ip is correct
app.use('/user/', new RateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
```

For non-Express/raw `http`, use `rate-limiter-flexible` backed by Redis so limits apply across all app instances, not just in-process:

```javascript
const rateLimiter = new RateLimiterRedis({ storeClient: redisClient, points: 20, duration: 1 });
await rateLimiter.consume(req.socket.remoteAddress); // throws → respond 429
```

- **Login/auth endpoints need stricter, separate limits** — `/login`, `/admin`, password-reset — because they're the target of brute-force and credential-stuffing attacks. Track by two keys together: consecutive failures per `(username, IP)` pair (tight limit, e.g. 10) and total failures per IP per day (looser limit, e.g. 100, with a long block). A flat per-IP limit alone is both too loose (distributed attacks) and too tight (shared corporate IPs).

```javascript
const limiterConsecutiveFailsByUsernameAndIP = new RateLimiterRedis({
  keyPrefix: 'login_fail_consecutive_username_and_ip',
  points: 10, duration: 60 * 60 * 24 * 90, blockDuration: 60 * 60,
});
```

## 6. Request payload size limits

- Unbounded request bodies let an attacker DoS the app via memory/CPU exhaustion during parsing, even before your validation logic runs. Always cap payload size at the parser.
- Set it in the body parser itself and, if you have one, redundantly in the reverse proxy.

```javascript
app.use(express.json({ limit: '300kb' })); // default body-parser cap is 100kb
```

```nginx
client_max_body_size 1m;   # same idea at the nginx layer, per server/location block
```

## 7. Secret management

- Secrets (API keys, DB credentials, signing keys) belong in environment variables (`process.env.X`), never hardcoded or committed to source. Litmus test: could this repo go open-source right now without leaking a credential?
- Env vars over config files: trivial to change per-deploy without a code change, OS/language agnostic, and far less likely to be accidentally committed than a `config.json`.
- For secrets that genuinely must live in source control (rare), encrypt them with a package like `cryptr` rather than storing plaintext.
- Use `git-secrets` (or similar pre-commit hook) to block commits containing credential-shaped strings before they ever reach the remote.
- **Don't accidentally publish secrets via npm.** `.npmignore` overrides `.gitignore` for what gets published — a secret excluded from git via `.gitignore` can still ship in the npm tarball if `.npmignore` doesn't also exclude it. Prefer the `files` whitelist in `package.json`, and always sanity-check with `npm publish --dry-run` before publishing.

```javascript
const apiKey = process.env.AZURE_STORAGE_KEY; // never a string literal
```

## 8. Passwords

- **Never store passwords as plaintext or with reversible encryption — always hash with a slow, salted KDF.** A fast general-purpose hash (MD5, SHA-256) is crackable at billions of guesses/sec on commodity GPUs; the point of these functions is to make each guess expensive.
- **`bcrypt`** — the default choice for most apps. Cost factor minimum `12`; max password length 64 chars (longer input is silently truncated — pre-hash with SHA-256 first if you need to support longer passwords).

```javascript
const hash = await bcrypt.hash('myPassword', 12);
const match = await bcrypt.compare('attempt', hash);
```

- **`crypto.scrypt`** — native alternative, no extra dependency, supports unlimited-length passwords, memory-hard (harder to brute-force on GPU/ASIC). Minimums: `N:32768, r:8, p:1`.
- **`PBKDF2`** — use only when FIPS/government compliance requires it; weaker guarantees than bcrypt/scrypt for the same cost. Minimums: `iterations: 10000`.
- Always add a per-user salt (unique per user+system) before hashing — defeats rainbow tables and cross-site hash matching. Let the hashing function manage this (bcrypt/scrypt do it for you); don't hand-roll salt generation with `Math.random()`.
- Prefer `bcrypt`/`scrypt` over DIY — "hashed" is not "encrypted"; there's no decrypt step, only re-hash-and-compare.

## 9. JWT and session handling

- **JWTs are stateless by design** — once signed, a token is valid until it expires, and there's no built-in way to revoke a leaked one early. If your app needs logout/revocation, maintain a blacklist (e.g. `express-jwt-blacklist`) backed by an external store like Redis — not in-memory, or revocation won't propagate across processes.

```javascript
blacklist.configure({ tokenId: 'jti', store: { type: 'memcached', host: '127.0.0.1' } });
app.use(jwt({ secret: 'my-secret', isRevoked: blacklist.isRevoked }));
app.get('/logout', (req, res) => { blacklist.revoke(req.user); res.sendStatus(200); });
```

- Keep access tokens short-lived and pair them with a longer-lived refresh token, rather than one long-lived token — limits the exposure window if a token leaks.
- **Session cookies**: don't ship defaults. Change the session cookie `name` away from framework defaults (e.g. `connect.sid` for `express-session`) — the default name fingerprints your framework/stack to an attacker. Set `cookie.secure: true` (HTTPS only), `httpOnly: true` (blocks client-JS/XSS access to the cookie), and a bounded `maxAge`.

```javascript
app.use(session({
  secret: 'youruniquesecret',
  name: 'youruniquename',          // not connect.sid
  cookie: { httpOnly: true, secure: true, maxAge: 60000 * 60 * 24 },
}));
```

## 10. Hiding errors from clients

- Stack traces leak file paths, dependency versions, and internal structure — information an attacker can use to target known CVEs. Never return them to the client in production.
- With Express, a custom error-handling middleware (4-arg signature, registered last) replaces the built-in handler, which otherwise leaks stack traces whenever `NODE_ENV !== 'production'`.

```javascript
app.use((err, req, res, next) => {
  res.status(err.status || 500);
  res.render('error', { message: err.message, error: {} }); // no stack
});
```

- Log the full error server-side; return only a status code and a generic message to the client.

## 11. Secure HTTP headers

- Set security headers on every response. Don't hand-roll them — use **Helmet** (`koa-helmet` for Koa), which sets sane defaults for all of the below in one line (`app.use(helmet())`).
- **`Strict-Transport-Security`** (HSTS): forces browsers to use HTTPS only for this origin going forward, blocking protocol-downgrade and cookie-hijacking attacks. `max-age=2592000; includeSubDomains`.
- **`X-Frame-Options: deny`**: blocks your pages from being embedded in an iframe elsewhere — mitigates clickjacking.
- **`X-Content-Type-Options: nosniff`**: stops the browser from guessing (sniffing) a different content type than what you declared, which can turn an upload into executable content.
- **`Content-Security-Policy`**: restricts which origins scripts/styles/resources may load from — the strongest defense-in-depth against XSS. Start with `script-src 'self'` and extend deliberately.
- **`Referrer-Policy`**: controls how much of your URL leaks to third-party sites via the `Referer` header on outbound links/requests; `no-referrer` or `same-origin` are safe defaults for sensitive apps.
- **`X-XSS-Protection`**: legacy browser XSS filter toggle (`1; mode=block`); largely superseded by CSP but cheap to set for older browsers.
- HPKP (`Public-Key-Pins`) and `Expect-CT` are certificate-pinning/transparency mechanisms — more advanced, easy to misconfigure (HPKP in particular can lock out your own domain), evaluate before adopting.

```javascript
const helmet = require('helmet');
app.use(helmet()); // sets HSTS, X-Frame-Options, X-Content-Type-Options, etc.
```

## 12. Safe module loading and redirects

- **Never `require()`/`import()` a path built from user input or any other dynamic/untrusted variable** — same risk class as `eval`, since it lets an attacker point the require resolver at arbitrary files. Same caution applies to `fs.readFile()` and friends with a dynamic path.

```javascript
const uploadHelpers = require(helperPath);   // insecure if helperPath can be influenced by input
const uploadHelpers = require('./helpers/upload'); // secure: static, literal path
```

- **Validate redirect targets server-side.** An open redirect (`res.redirect(req.query.url)` with no check) lets attackers craft links that appear to point at your trusted domain but bounce the user to a phishing site. Either don't accept a redirect URL from user input at all, or validate against a whitelist/same-origin check before redirecting.

```javascript
function getValidRedirect(url) {
  if (url.match(/^\/(?!\/)/)) return 'https://example.com' + url; // relative path → prefix our own origin
  return whitelist[url] ? url : '/';                              // otherwise must be an approved absolute URL
}
res.redirect(getValidRedirect(req.query.url));
```

## 13. Sandboxing untrusted code

- If your app must execute JavaScript it didn't author (plugin systems, user-submitted scripts, dynamic build loaders), isolate that execution — a malicious or buggy plugin shouldn't be able to crash the host process or read its environment.
- Options, roughly in order of isolation strength vs. convenience:
  - **A dedicated child process** — strong isolation, but you own timeout enforcement, crash recovery, and resource limits.
  - **A serverless/FaaS invocation** — ticks every isolation box, but dynamic deployment/invocation adds real operational complexity.
  - **`vm2`** (not Node's built-in `vm`, which is not a security boundary) — one-line isolation for simple cases; weaker guarantees than a process/FaaS boundary, treat as defense-in-depth rather than a hard sandbox.
- Whatever you pick, bound execution time (kill runaways) and restrict what globals/APIs the sandboxed code can reach (e.g. no `process`, no filesystem).

## 14. Database access (ORM/ODM, injection)

- Hand-written queries concatenated with user input are the direct path to SQL/NoSQL injection. Use an ORM/ODM (TypeORM, Sequelize, Knex, Objection.js, Mongoose) or a query builder that parameterizes values by default, plus a validation library (`joi`/`yup`) on the input before it ever reaches the query layer.
- NoSQL is not immune — operators like MongoDB's `$where` accept arbitrary JS and can be injected with the same carelessness as string-built SQL:

```javascript
// if userInput is attacker-controlled, this both DoSes (busy-loop) and can leak data
db.balances.find({ active: true, $where: (obj) => obj.credits - obj.debits < userInput });
```

- Rule of thumb: always validate what you're about to store or query with, and let the data-mapping library handle escaping/parameterization — don't build queries from raw string interpolation in either SQL or NoSQL.

## 15. Non-root containers

- Docker containers run as root by default — if the app inside is compromised, the attacker inherits root *inside the container*, which is a much larger blast radius than a scoped user, and depending on container config can be a path toward host compromise.
- Node apps almost never need root: binding to a privileged port (80/443) is the one legitimate reason, and the fix is a reverse proxy (nginx) or port-forwarding (iptables) in front of the app on a non-privileged port (e.g. 3000), not running Node as root.
- Explicitly set a non-root user in the Dockerfile — the official `node` image ships a `node` user for exactly this. Full Dockerfile example and the exec-form `CMD`/multi-stage context it sits in: `docker.md` §10.

## 16. Dependency vulnerability scanning

- Most Node apps are mostly third-party code by line count — a vulnerable transitive dependency is as much your attack surface as your own code (OWASP A9). Scan continuously, not just at audit time.
- **`npm audit`** — built into npm@6+, free, zero setup; run it in CI and fail the build on high/critical findings.
- **Snyk** — CLI + GitHub integration; beyond flagging vulnerabilities, it opens PRs with the fix applied once a patched version exists.
- **Greenkeeper** (or Dependabot/Renovate today) — watches `package.json`, opens a branch per dependency bump, runs CI against it, and files an issue if the bump breaks something — keeps you continuously on patched versions instead of batching updates.
- Also scan built Docker images for OS-level package vulnerabilities, not just npm packages.

## 17. Security linting

- Static analysis catches unsafe patterns (eval, dynamic require, unsafe regex, non-literal filesystem paths) before they reach review — cheaper than catching them in a pentest.
- **`eslint-plugin-security`** flags things like:

```javascript
crypto.pseudoRandomBytes(5);          // detect-pseudoRandomBytes — not cryptographically secure
fs.readFile(req.body.userinput);      // detect-non-literal-fs-filename
eval(req.body.userinput);             // detect-eval-with-expression
new RegExp('(x+x+)+y');               // detect-non-literal-regexp — possible ReDoS
```

- Add a pre-commit/pre-push hook (e.g. `pre-git`) to enforce these rules — and to block secrets — before code reaches a shared remote, not just in CI after the fact.
