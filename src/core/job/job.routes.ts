import { Router } from "express";
import type { DataSource } from "typeorm";
import { CreateJobBody } from "./job.schema";
import { toJobResponse } from "./job.response";
import { createJob } from "./job.service";

export function jobRoutes(dataSource: DataSource): Router {
    const router = Router();

    router.post("/create-job", async (req, res, next) => {
        try {
            const body = CreateJobBody.parse(req.body);
            const job = await createJob(dataSource, body);
            res.status(200).json(toJobResponse(job));
        } catch (err) {
            next(err);
        }
    });

    return router;
}
