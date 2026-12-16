import { Router } from "express";
import type { DataSource } from "typeorm";
import { CreateQueueBody } from "./queue.schema";
import { createQueue } from "./queue.service";

export function queueRoutes(dataSource: DataSource): Router {
    const router = Router();

    router.post("/create-queue", async (req, res, next) => {
        try {
            const body = CreateQueueBody.parse(req.body);

            const queue = await createQueue(dataSource, {
                name: body.name,
                concurrency: body.concurrency,
                ratePerSec: body.rate_per_sec,
            });

            res.status(200).json({ queue_id: queue.id });
        } catch (err) {
            next(err);
        }
    });

    return router;
}
