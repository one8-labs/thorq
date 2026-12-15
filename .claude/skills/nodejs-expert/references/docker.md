# Docker for Node.js APIs

Read this when containerizing or reviewing a Dockerfile for a Node.js API.

## Contents
1. Small base images
2. Multi-stage builds
3. PID 1 and signal forwarding
4. Graceful shutdown in app code
5. Build cache ordering
6. .dockerignore
7. Production-only dependencies
8. Avoid leaking secrets at build time
9. Image tagging
10. Generic Dockerfile hygiene
11. Lint the Dockerfile
12. Memory limits
13. Restarts and replication belong to the orchestrator
14. Scan the final image

## 1. Small base images

- Don't default to `node:<version>` (Debian full, ~300MB+). Use `-alpine` or `-slim` instead — both land around 40MB vs. 300+MB for the full image. Smaller image = smaller attack surface, faster pulls, cheaper storage at scale.
- Alpine uses musl libc, not glibc — native modules compiled against glibc can break. If a native dependency fails on Alpine, switch to `-slim` (Debian-based, minimal) instead of fighting musl.
- Minimal images don't ship build tools (gcc, make) or debug tools (curl) by default. If you need them to compile native modules, install them in a build stage only (see multi-stage) — don't carry them into the runtime image.

```dockerfile
FROM node:20-alpine
```

## 2. Multi-stage builds

- Split "things needed to build" (TypeScript compiler, devDependencies, native build toolchain) from "things needed to run" (compiled output, production deps only). Only the final stage ships.
- Use a named build stage, then `COPY --from=<stage>` only the artifacts the runtime needs (`dist/`, `node_modules`, `package.json`).
- Pair with different base images per stage — a fuller image to build, Alpine/slim to run.

```dockerfile
FROM node:20 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/dist ./dist
RUN npm ci --omit=dev
CMD ["node", "dist/app.js"]
```

## 3. PID 1 and signal forwarding

- Never start the app with `CMD ["npm", "start"]` or a shell-string `CMD`. Both spawn an extra shell/npm process as PID 1 that does **not** forward `SIGTERM` to your Node process — so the orchestrator's shutdown signal never reaches your app, and it gets hard-killed after the grace period instead of shutting down cleanly.
- Use the exec form directly: `CMD ["node", "server.js"]`. This makes Node PID 1 and lets it receive signals directly.
- If your app spawns child processes, Node-as-PID-1 still won't reap zombies correctly. Add `tini` as the entrypoint — it's a tiny init that forwards signals and reaps children.

```dockerfile
ENV TINI_VERSION v0.19.0
ADD https://github.com/krallin/tini/releases/download/${TINI_VERSION}/tini /tini
RUN chmod +x /tini
ENTRYPOINT ["/tini", "--"]
CMD ["node", "server.js"]
```

- Process tree with `npm start` (bad): `npm` (PID1) → `sh -c node server.js` → `node server.js`. Two useless extra processes, no signal forwarding, no benefit.

## 4. Graceful shutdown in app code

- Containers die constantly for *good* reasons (rolling deploys, rescheduling, autoscaling), not just crashes. The orchestrator sends `SIGTERM` and gives ~30s before `SIGKILL`.
- On `SIGTERM` the app must: stop accepting new requests, let in-flight requests finish, close DB/queue connections, log something useful, then exit — all inside the grace period. This only works if step 3 (PID 1 correctly forwards the signal) is already handled.
- If you use Keep-Alive connections, closing the HTTP server alone isn't enough — existing keep-alive sockets will hang open. Use a library like `stoppable` to force in-flight connections to close once their current request completes.
- Minimal shape:

```js
process.on("SIGTERM", async () => {
    server.close(() => process.exit(0));
    await drainInFlightWork();
});
```

## 5. Build cache ordering

- Each Dockerfile instruction is a layer; Docker reuses cached layers until an instruction or its input files change — then every layer *after* that point is invalidated. Order instructions from least-often-changing to most-often-changing.
- Copy only `package.json` + lockfile and run install *before* copying the rest of the source. Source changes constantly; dependencies don't — this keeps the (slow) install step cached across most builds.

```dockerfile
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
```

- Install OS-level packages (`apk add`, `apt-get install`) near the top, not interleaved with app steps — you don't want to reinstall `gcc`/`make` on every build.
- Don't put anything that changes every build (build number labels, timestamps) early in the file — it busts the cache for every layer below it.
- A thorough `.dockerignore` also helps the cache: excluding logs, test reports, and other noisy files from the build context means `COPY . .` doesn't look different (and invalidate cache) when only irrelevant files changed.

## 6. .dockerignore

- The build context is copied wholesale to the builder; without a `.dockerignore`, a blanket `COPY . .` can leak `.env`, `.npmrc`, `.aws`, `.git`, and other credentials into image layers — and from there into your registry.
- Ship one as a last line of defense even if the Dockerfile is already explicit about what it copies:

```
**/node_modules/
**/.git
**/.env
**/.aws
**/.npmrc
**/coverage
**/dist
**/*.log
```

- Bonus: excluding dev-only folders shrinks the build context and improves cache reuse (see above).

## 7. Production-only dependencies

- devDependencies bloat both image size and attack surface — several real npm supply-chain compromises originated in dev tooling (e.g. compromised `eslint-scope`, `event-stream`). Don't ship them.
- Use `npm ci` over `npm install` in CI/Docker: it requires a lockfile, does a clean reproducible install, and is stricter and faster. Install production deps only with `npm ci --omit=dev` (the modern form of the deprecated `--production` flag).
- Clean the package manager cache afterward in the same `RUN` layer to avoid shipping tens of MB of now-useless cache: `npm cache clean --force`. Not needed if using multi-stage and you don't install anything new in the final stage.
- If you need devDependencies to build (TypeScript, bundlers), install everything in a build stage, then in the final stage either copy over only the production `node_modules`, or run `npm prune --production` after copying.

```dockerfile
RUN npm ci --omit=dev && npm cache clean --force
```

## 8. Avoid leaking secrets at build time

- A Docker image is layers, and layers are forensically inspectable. Passing a private-registry token as a plain `ARG` or `ENV` and using it in a `RUN` step leaves it recoverable from image history, the local Docker daemon, or the registry — even if you `rm` the file in a later instruction in the same layer it was created in, it's still present in that layer's diff.
- Best option: BuildKit's `--mount=type=secret`, which mounts a file during build only and never touches any layer or image history.

```dockerfile
# syntax = docker/dockerfile:1
RUN --mount=type=secret,id=npm,target=/root/.npmrc npm ci
```

- Fallback: multi-stage build where the secret-using `RUN` happens in an intermediate build stage that's never copied into the final image. It still lingers in the local Docker daemon's dangling images, so periodically prune those.
- Never do this: write the secret via `ARG`/`ENV` and consume it in the same final stage that ships, "cleaning up" with `rm` afterward — the secret is still extractable from that layer.

## 9. Image tagging

- `:latest` is just Docker's default tag, not "the newest version" — any `docker build` without an explicit tag silently overwrites it. Don't rely on `:latest` to mean anything in production.
- Tag explicitly and deliberately (semver, git SHA, build number) and pin that exact tag in deployment manifests, so "what's running" is unambiguous and rollbacks are just re-pointing to an older tag.

```bash
docker build -t company/api:1.4.2 .
# don't deploy off company/api:latest
```

## 10. Generic Dockerfile hygiene

- Prefer `COPY` over `ADD`. `ADD` does extra things (remote URL fetches, auto-extracting archives) that are easy to misuse and surprising to a reviewer; `COPY` only ever copies local files.
- Don't run `apt-get update`/`apk update` style OS upgrades during build — it makes every build non-reproducible (today's "latest" packages differ from tomorrow's) and usually needs elevated privileges you don't actually need. Pull from base images that are refreshed upstream instead.
- Add labels (maintainer, build date, source commit) so ops can identify an image's provenance without guessing.
- Don't run as root. Official Node images ship a non-root `node` user — switch to it with `USER node` and use `COPY --chown=node:node` so the app can't do anything it doesn't need to.
- Inspect the final image before shipping it (tools like `dive`) to catch leaked secrets or unnecessary files that crept in during the build.

```dockerfile
FROM node:20-alpine
USER node
WORKDIR /home/node/app
COPY --chown=node:node . .
```

## 11. Lint the Dockerfile

- Treat the Dockerfile like application code: lint it. `hadolint` catches structural problems — copying from a non-existent stage, pulling from an untrusted registry, running as root, and other Docker anti-patterns — before they reach production.
- Run it in CI, not just locally.

```bash
hadolint Dockerfile
hadolint --ignore DL3003 --ignore DL3006 Dockerfile   # suppress specific rules
hadolint --trusted-registry my-company.com:5000 Dockerfile
```

## 12. Memory limits

- Set the limit in **both** places — they solve different problems:
  - Docker/orchestrator `--memory` (or k8s `resources.limits.memory`): tells the scheduler how to place containers and triggers an OOM-kill when exceeded. This is the one with real cluster-wide context (bin-packing, swap policy, when to tolerate a burst vs. kill).
  - V8's `--max-old-space-size`: without it, V8 doesn't start aggressive GC as it approaches the container's actual memory ceiling, and the process can crash at only 50-60% of the limit instead of using it.
- Rule of thumb: set V8's limit to 75-100% of the Docker/k8s memory limit, leaving headroom for non-heap memory (buffers, native modules).

```bash
docker run --memory 512m my-node-app
# inside the container / in CMD:
node --max-old-space-size=400 index.js
```

## 13. Restarts and replication belong to the orchestrator

- Don't bake process management into the image (PM2, the `cluster` module, custom restart-on-crash loops) to handle scaling or crash recovery. A local tool only sees its own container — it has no visibility into zone placement, other nodes' health, or cluster capacity.
- Let Kubernetes (or whatever orchestrator) restart failed containers and replicate instances across zones — it makes placement decisions (spreading replicas across failure domains, rescheduling on node loss) that an in-container process manager fundamentally cannot.
- `CMD ["node", "index.js"]` directly; don't wrap it in `CMD ["pm2-runtime", "index.js"]` unless you have a specific reason the orchestrator can't cover.

## 14. Scan the final image

- Code-level dependency scanning (e.g. `npm audit`) doesn't catch OS-level vulnerabilities (shell, OpenSSL, tarball utilities) or anything injected after the code scan ran (supply-chain attacks during build). Scan the assembled image itself, right before it ships — treat it like an E2E test for security.
- Tools: Trivy, Anchore, Snyk (container scanning). Most run as a CI step against the built image tag.
- These scanners report a lot of findings by default; set a severity threshold (e.g. fail only on HIGH/CRITICAL) or you'll drown in noise.

```bash
trivy image company/api:1.4.2
```
