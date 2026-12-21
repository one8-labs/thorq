import type { DataSource } from "typeorm";
import { Job, JobStatus } from "../job/job.entity";
import { logger } from "../../logger";
import { HandlerRegistry } from "./registry";

async function commitResult(
    dataSource: DataSource,
    job: Job,
    workerId: string,
    status: JobStatus,
    lastError: string | null,
): Promise<void> {
    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set({ status, lastError, lockedBy: null, lockedAt: null })
        .where("id = :id", { id: job.id })
        .andWhere("lockedBy = :workerId", { workerId })
        .andWhere("status = :executing", { executing: "executing" })
        .execute();

    if (result.affected === 0) {
        logger.warn(
            { jobId: job.id, jobType: job.jobType, workerId },
            "dropped job result, the lease was reclaimed by another worker",
        );
    }
}

export async function runJob(
    dataSource: DataSource,
    registry: HandlerRegistry,
    job: Job,
    workerId: string,
): Promise<void> {
    const handler = registry.get(job.jobType);

    if (!handler) {
        const message = `no handler registered for job type ${job.jobType}`;
        logger.error({ jobId: job.id, jobType: job.jobType }, message);
        await commitResult(dataSource, job, workerId, "failed", message);
        return;
    }

    try {
        await handler(job);
        await commitResult(dataSource, job, workerId, "executed", null);
        logger.info({ jobId: job.id, jobType: job.jobType }, "job executed");
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error({ jobId: job.id, jobType: job.jobType, err }, "job failed");
        await commitResult(dataSource, job, workerId, "failed", message);
    }
}
