import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../logger";

declare module "express-serve-static-core" {
    interface Request {
        requestId: string;
    }
}

export function requestLogger() {
    return (req: Request, res: Response, next: NextFunction) => {
        req.requestId = req.header("X-Request-ID") || randomUUID();
        res.setHeader("X-Request-ID", req.requestId);

        const startedAt = process.hrtime.bigint();

        res.on("finish", () => {
            const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

            logger.info(
                {
                    status: res.statusCode,
                    method: req.method,
                    path: req.path,
                    latencyMs,
                    requestId: req.requestId,
                },
                "request completed",
            );
        });

        next();
    };
}
