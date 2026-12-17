---
title: Design
description: The problem statement and core requirements behind ThorQ.
---

## Problem statement

Build a system which can call an API with a specified payload at a particular time.

## Requirements

- Pull events for this second (needs millisecond precision).
- Execute them.
- Retry if a job fails.
- Push to a Dead Letter Queue (DLQ) if a job exceeds its maximum retries.

:::note
Retry and the Dead Letter Queue are described here but are not yet implemented. The [Distributed Engine Roadmap](/architecture/distributed-engine/) lays out how to build them.
:::
