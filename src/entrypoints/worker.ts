import "reflect-metadata";
import { config } from "../config/env";
import { connectWithRetry, dataSource } from "../db/dataSource";
import { startWorkerProcess } from "../core/workers";
import { logger } from "../logger";
import { installLifecycle, runEntrypoint } from "./lifecycle";

async function main(): Promise<void> {
    await connectWithRetry();
    logger.info({ driver: config.dbDriver }, "database connected");

    const worker = await startWorkerProcess(dataSource);

    installLifecycle(() => worker.stop());
}

runEntrypoint(main);
