import { dataSource } from "../db/dataSource";
import { handleError } from "../middleware/errorHandler";
import { logger } from "../logger";

export function installLifecycle(stop: () => void | Promise<void>): void {
    const shutdown = (exitCode: number): void => {
        Promise.resolve(stop())
            .catch((err) => logger.error({ err }, "error during shutdown"))
            .finally(() => {
                dataSource
                    .destroy()
                    .catch((err) => logger.error({ err }, "error closing database connection"))
                    .finally(() => process.exit(exitCode));
            });
    };

    process.on("uncaughtException", (err) => {
        const appError = handleError(err);
        if (!appError.isOperational) shutdown(1);
    });

    process.on("unhandledRejection", (reason) => {
        const appError = handleError(reason);
        if (!appError.isOperational) shutdown(1);
    });

    process.on("SIGTERM", () => shutdown(0));
    process.on("SIGINT", () => shutdown(0));
}

export function runEntrypoint(main: () => Promise<void>): void {
    main().catch((err) => {
        logger.error({ err }, "failed to start process");
        process.exitCode = 1;
    });
}
