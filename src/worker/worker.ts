import pLimit from "p-limit";
import type { DataSource } from "typeorm";
import { config } from "../config/env";
import { Job } from "../entities/job.entity";
import { logger } from "../logger";
import { processJob } from "./jobProcessor";

const POLL_INTERVAL_MS = 1_000;
const MAX_CONCURRENT_JOBS = 100;

async function fetchReadyJobs(dataSource: DataSource, now: Date): Promise<Job[]> {
    return dataSource.transaction(async (manager) => {
        const query = manager
            .createQueryBuilder(Job, "job")
            .where("job.status = :status", { status: "pending" })
            .andWhere("job.runAt <= :now", { now })
            .orderBy("job.priority", "DESC")
            .addOrderBy("job.runAt", "ASC");

        if (config.dbDriver === "postgres") {
            query.setLock("pessimistic_write").setOnLocked("skip_locked");
        }

        const jobs = await query.getMany();

        if (jobs.length > 0) {
            await manager
                .createQueryBuilder()
                .update(Job)
                .set({ status: "executing" })
                .whereInIds(jobs.map((job) => job.id))
                .execute();
        }

        return jobs;
    });
}

async function tick(dataSource: DataSource, limit: ReturnType<typeof pLimit>): Promise<void> {
    try {
        const jobs = await fetchReadyJobs(dataSource, new Date());
        await Promise.allSettled(jobs.map((job) => limit(() => processJob(dataSource, job))));
    } catch (err) {
        logger.error({ err }, "failed to fetch ready jobs");
    }
}

export function startWorker(dataSource: DataSource): NodeJS.Timeout {
    logger.info("worker started");
    const limit = pLimit(MAX_CONCURRENT_JOBS);

    return setInterval(() => {
        void tick(dataSource, limit);
    }, POLL_INTERVAL_MS);
}
