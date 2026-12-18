import { Router } from "express";
import type { DataSource } from "typeorm";
import { WorkerNode } from "./workerNode.entity";

export function workerRoutes(dataSource: DataSource): Router {
    const router = Router();

    router.get("/workers", async (_req, res, next) => {
        try {
            const workers = await dataSource.getRepository(WorkerNode).find({
                order: { lastHeartbeatAt: "DESC" },
            });
            res.status(200).json(workers);
        } catch (err) {
            next(err);
        }
    });

    return router;
}
