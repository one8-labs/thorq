import { Router } from "express";
import type { DataSource } from "typeorm";
import { CreateJobBody, JobIdParams, ListJobsQuery } from "./job.schema";
import { toJobResponse } from "./job.response";
import { cancelJob, createJob, getJob, listJobs, retryJob } from "./job.service";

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

    router.get("/jobs", async (req, res, next) => {
        try {
            const filter = ListJobsQuery.parse(req.query);
            const page = await listJobs(dataSource, filter);
            res.status(200).json({ jobs: page.jobs.map(toJobResponse), next_cursor: page.nextCursor });
        } catch (err) {
            next(err);
        }
    });

    router.get("/jobs/:id", async (req, res, next) => {
        try {
            const { id } = JobIdParams.parse(req.params);
            res.status(200).json(toJobResponse(await getJob(dataSource, id)));
        } catch (err) {
            next(err);
        }
    });

    router.post("/jobs/:id/cancel", async (req, res, next) => {
        try {
            const { id } = JobIdParams.parse(req.params);
            res.status(200).json(toJobResponse(await cancelJob(dataSource, id)));
        } catch (err) {
            next(err);
        }
    });

    router.post("/jobs/:id/retry", async (req, res, next) => {
        try {
            const { id } = JobIdParams.parse(req.params);
            res.status(200).json(toJobResponse(await retryJob(dataSource, id)));
        } catch (err) {
            next(err);
        }
    });

    return router;
}
