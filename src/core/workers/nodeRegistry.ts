import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { DataSource } from "typeorm";
import { logger } from "../../logger";
import { WorkerNode } from "./workerNode.entity";

const HEARTBEAT_INTERVAL_MS = 10_000;

export function createWorkerId(): string {
    return `${hostname()}-${randomUUID()}`;
}

export async function registerNode(
    dataSource: DataSource,
    id: string,
    capacity: number,
): Promise<void> {
    const now = new Date();
    await dataSource.getRepository(WorkerNode).save({
        id,
        hostname: hostname(),
        state: "active",
        capacity,
        startedAt: now,
        lastHeartbeatAt: now,
    });
}

export async function heartbeat(dataSource: DataSource, id: string): Promise<void> {
    await dataSource.getRepository(WorkerNode).update(id, { lastHeartbeatAt: new Date() });
}

export async function deregisterNode(dataSource: DataSource, id: string): Promise<void> {
    await dataSource.getRepository(WorkerNode).update(id, { state: "stopped" });
}

export function startHeartbeat(dataSource: DataSource, id: string): NodeJS.Timeout {
    return setInterval(() => {
        heartbeat(dataSource, id).catch((err) =>
            logger.error({ err, workerId: id }, "heartbeat failed"),
        );
    }, HEARTBEAT_INTERVAL_MS);
}
