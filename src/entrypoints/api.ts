import "reflect-metadata";
import { config } from "../config/env";
import { connectWithRetry, dataSource } from "../db/dataSource";
import { createApp } from "../http/app";
import { logger } from "../logger";
import { installLifecycle, runEntrypoint } from "./lifecycle";

async function main(): Promise<void> {
    await connectWithRetry();
    logger.info({ driver: config.dbDriver }, "database connected");

    const app = createApp(dataSource);
    const server = app.listen(config.port, () => {
        logger.info({ port: config.port, env: config.nodeEnv, role: "api" }, "api listening");
    });

    installLifecycle(() => {
        server.close();
    });
}

runEntrypoint(main);
