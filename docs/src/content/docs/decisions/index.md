---
title: Architecture Decisions
description: The record of significant architecture decisions for ThorQ, and why each was made.
---

An Architecture Decision Record (ADR) captures one significant decision. It states the context, the options, and the choice. It keeps the reasoning, so a future reader knows why the system is built this way and does not undo the decision by accident.

Each ADR has a status. `Accepted` means the decision stands today. `Superseded` means a later ADR replaced it. An ADR is not edited after it is accepted. A new decision gets a new ADR.

## The Records

- **[ADR 0001: Pull-Based Job Distribution](/decisions/0001-pull-based-distribution/)** — workers claim jobs from the database. No dispatcher sends a job to a worker.
