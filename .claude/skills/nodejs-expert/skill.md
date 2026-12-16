---
name: nodejs-expert
description: Use when designing, building, reviewing, or hardening a Node.js API or backend service — REST/GraphQL endpoints, Express/Fastify/Nest/Koa apps, microservices, workers, or anything headed to production — including project structure, error-handling architecture, testing strategy, security, performance, production readiness, and Docker. Covers architecture and operational decisions, not code formatting.
---

# Node.js API Expert

A good Node.js API isn't just correct code: it's organized around the business domain, fails safely and visibly, is observable in production, resists common attacks, and survives being killed and restarted at any moment without losing data. These references encode that, distilled from the community-curated [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices) list.

This skill covers **architecture and operational decisions**. For code-level style within a file — naming, async/await patterns, throwing `Error` subclasses, thin HTTP handlers, TypeScript shapes — read the sibling `readable-code` skill's `references/nodejs.md` instead. Read both when the task spans both levels; neither duplicates the other.

## Read the matching reference before acting

| Situation | Read |
|---|---|
| Laying out folders, picking a framework, structuring config, deciding component boundaries | `references/project-structure.md` |
| Designing how errors are classified, centralized, logged, and recovered from (not just `try/catch` style) | `references/error-handling.md` |
| Writing or reviewing unit/integration tests, naming tests, mocking, CI gates | `references/testing.md` |
| Preparing a service for production, or reviewing one already live (logging, monitoring, memory, dependencies) | `references/production.md` |
| Auth, input validation, secrets, headers, rate limiting, dependency/container security | `references/security.md` |
| Writing or reviewing code on the hot request path (DB access, streaming, CPU-bound work) | `references/performance.md` |
| Writing or reviewing a Dockerfile for a Node.js service | `references/docker.md` |

Read every reference relevant to the task at hand — a "build me a production-ready REST API" request touches most of this table, not just one row. A narrow task (e.g. "add rate limiting") only needs the one matching row.

## Quick checklist

The highest-leverage items across all seven references, for a fast gut-check before deeper review:

- **Structure**: organized by business component (`orders/`, `users/`), not technical role (`controllers/`, `services/`); config validated and fail-fast at startup; thin HTTP handlers that call into protocol-agnostic domain code.
- **Errors**: every error marked operational vs. programmer; one centralized handler reached from every entry point (HTTP, queue, cron); `unhandledRejection`/`uncaughtException` both wired to it; untrusted errors crash the process on purpose.
- **Testing**: three-part test names (unit / scenario / expectation); AAA structure; each test creates its own data — no shared global fixtures; external calls mocked at the network layer.
- **Production**: LTS Node, locked dependencies, `npm ci`; `NODE_ENV=production` set explicitly; stateless processes; structured logging with a transaction ID, routed to stdout only; CPU/memory/error-rate monitoring wired up before launch.
- **Security**: every external input validated against a schema; secrets only in env vars/a vault, never committed; passwords hashed with bcrypt/scrypt; Helmet for security headers; rate limiting (stricter on login); dependency and container image scanning in CI.
- **Performance**: nothing CPU-heavy runs synchronously on the request path; no N+1 queries; large payloads streamed, not buffered; DB connections pooled, not opened per request.
- **Docker**: small base image (alpine/slim), multi-stage build, exec-form `CMD` so signals reach the app, non-root user, explicit image tags (never bare `:latest`).

Each bullet is the one-line version — the matching reference has the reasoning, the failure mode it prevents, and a runnable example.
