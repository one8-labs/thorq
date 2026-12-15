import "reflect-metadata";
import type { Server } from "node:http";
import { createApp } from "./app";
import { config } from "./config/env";
import { connectWithRetry, dataSource } from "./db/dataSource";
import { handleError } from "./middleware/errorHandler";
import { logger } from "./logger";
import { startWorker } from "./worker/worker";

function shutdown(server: Server, workerTimer: NodeJS.Timeout, exitCode: number): void {
    clearInterval(workerTimer);
    server.close(() => {
        dataSource
            .destroy()
            .catch((err) => logger.error({ err }, "error closing database connection"))
            .finally(() => process.exit(exitCode));
    });
}

async function main(): Promise<void> {
    await connectWithRetry();
    logger.info({ driver: config.dbDriver }, "database connected");

    const workerTimer = startWorker(dataSource);
    const app = createApp(dataSource);

    const server = app.listen(config.port, () => {
        logger.info({ port: config.port, env: config.nodeEnv }, "server listening");
    });

    process.on("uncaughtException", (err) => {
        const appError = handleError(err);
        if (!appError.isOperational) shutdown(server, workerTimer, 1);
    });

    process.on("unhandledRejection", (reason) => {
        const appError = handleError(reason);
        if (!appError.isOperational) shutdown(server, workerTimer, 1);
    });

    process.on("SIGTERM", () => shutdown(server, workerTimer, 0));
    process.on("SIGINT", () => shutdown(server, workerTimer, 0));
}

main().catch((err) => {
    logger.error({ err }, "failed to start server");
    process.exitCode = 1;
});
