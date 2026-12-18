import "reflect-metadata";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DataSource } from "typeorm";
import { SnakeNamingStrategy } from "typeorm-naming-strategies";
import { config } from "../config/env";
import { Job } from "../core/job/job.entity";
import { Queue } from "../core/queue/queue.entity";
import { WorkerNode } from "../core/workers/workerNode.entity";
import { logger } from "../logger";

const entities = [Queue, Job, WorkerNode];
const logging = config.isProduction ? (["error"] as const) : (["error", "warn"] as const);

function buildDataSource(): DataSource {
    if (config.dbDriver === "sqlite") {
        mkdirSync(dirname(config.sqlitePath), { recursive: true });

        return new DataSource({
            type: "better-sqlite3",
            database: config.sqlitePath,
            namingStrategy: new SnakeNamingStrategy(),
            entities,
            synchronize: true,
            logging: [...logging],
        });
    }

    return new DataSource({
        type: "postgres",
        url: config.databaseUrl,
        namingStrategy: new SnakeNamingStrategy(),
        entities,
        synchronize: true,
        logging: [...logging],
        poolSize: 50,
        extra: {
            idleTimeoutMillis: 30 * 60 * 1000,
            connectionTimeoutMillis: 10_000,
        },
    });
}

export const dataSource = buildDataSource();

const CONNECT_ATTEMPTS = 5;
const CONNECT_RETRY_DELAY_MS = 2_000;

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectWithRetry(): Promise<DataSource> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt++) {
        try {
            return await dataSource.initialize();
        } catch (err) {
            lastError = err;
            logger.warn({ attempt, err }, "database connection failed, retrying");
            await sleep(CONNECT_RETRY_DELAY_MS);
        }
    }

    throw new Error(`failed to connect to database after ${CONNECT_ATTEMPTS} attempts`, {
        cause: lastError,
    });
}
