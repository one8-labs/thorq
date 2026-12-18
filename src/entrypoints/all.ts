import "reflect-metadata";
import { config } from "../config/env";
import { connectWithRetry, dataSource } from "../db/dataSource";
import { startWorkerProcess } from "../core/workers";
import { createApp } from "../http/app";
import { logger } from "../logger";
import { installLifecycle, runEntrypoint } from "./lifecycle";

async function main(): Promise<void> {
    await connectWithRetry();
    logger.info({ driver: config.dbDriver }, "database connected");

    const worker = await startWorkerProcess(dataSource);

    const app = createApp(dataSource);
    const server = app.listen(config.port, () => {
        logger.info({ port: config.port, env: config.nodeEnv, role: "all" }, "api listening");
    });

    installLifecycle(async () => {
        server.close();
        await worker.stop();
    });
}

runEntrypoint(main);
