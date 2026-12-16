import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors/appError";
import { logger } from "../logger";

function toAppError(err: unknown): AppError {
    if (err instanceof AppError) return err;

    if (err instanceof ZodError) {
        const message = err.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(", ");
        return new AppError("ValidationError", message, 400);
    }

    const message = err instanceof Error ? err.message : "Unknown error";
    return new AppError("InternalError", message, 500, false, { cause: err });
}

export function handleError(err: unknown, res?: Response): AppError {
    const appError = err instanceof AppError ? err : toAppError(err);

    logger.error({ name: appError.name, status: appError.status, err: appError }, appError.message);

    if (res && !res.headersSent) {
        res.status(appError.status).json({ success: false, error: appError.message });
    }

    return appError;
}

export function errorMiddleware() {
    return (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
        handleError(err, res);
    };
}

export function notFoundMiddleware() {
    return (_req: Request, res: Response) => {
        res.status(404).json({ success: false, error: "Not found" });
    };
}
