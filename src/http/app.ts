import express, { type Express } from "express";
import helmet from "helmet";
import type { DataSource } from "typeorm";
import { config } from "../config/env";
import { healthRoutes } from "./health.routes";
import { jobRoutes } from "../core/job/job.routes";
import { queueRoutes } from "../core/queue/queue.routes";
import { workerRoutes } from "../core/workers/workerNode.routes";
import { errorMiddleware, notFoundMiddleware } from "../middleware/errorHandler";
import { rateLimiter } from "../middleware/rateLimiter";
import { requestLogger } from "../middleware/requestLogger";

const MAX_BODY_SIZE = "300kb";

export function createApp(dataSource: DataSource): Express {
    const app = express();

    app.use(helmet());
    app.use(express.json({ limit: MAX_BODY_SIZE }));
    app.use(requestLogger());

    if (config.rateLimitEnabled) {
        app.use(["/create-queue", "/create-job"], rateLimiter());
    }

    app.use(healthRoutes());
    app.use(queueRoutes(dataSource));
    app.use(jobRoutes(dataSource));
    app.use(workerRoutes(dataSource));

    app.use(notFoundMiddleware());
    app.use(errorMiddleware());

    return app;
}
