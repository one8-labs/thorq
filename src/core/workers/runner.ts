import type { DataSource } from "typeorm";
import { Job } from "../job/job.entity";
import { decideAfterFailure } from "../job/retryPolicy";
import { logger } from "../../logger";
import { HandlerRegistry } from "./registry";

type JobUpdate = Partial<Pick<Job, "status" | "attempts" | "runAt" | "lastError">>;

// The update applies only while this worker still holds the lease.
// Returns false when the reaper reclaimed the job first.
async function commitIfStillOwned(
    dataSource: DataSource,
    job: Job,
    workerId: string,
    update: JobUpdate,
): Promise<boolean> {
    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set({ ...update, lockedBy: null, lockedAt: null })
        .where("id = :id", { id: job.id })
        .andWhere("lockedBy = :workerId", { workerId })
        .andWhere("status = :executing", { executing: "executing" })
        .execute();

    if (result.affected === 0) {
        logger.warn(
            { jobId: job.id, jobType: job.jobType, workerId },
            "dropped job result, the lease was reclaimed by another worker",
        );
        return false;
    }

    return true;
}

async function commitSuccess(dataSource: DataSource, job: Job, workerId: string): Promise<void> {
    const committed = await commitIfStillOwned(dataSource, job, workerId, { status: "executed", lastError: null });
    if (committed) logger.info({ jobId: job.id, jobType: job.jobType }, "job executed");
}

async function commitFailure(dataSource: DataSource, job: Job, workerId: string, lastError: string): Promise<void> {
    const decision = decideAfterFailure(job, new Date());
    const committed = await commitIfStillOwned(dataSource, job, workerId, { ...decision, lastError });
    if (!committed) return;

    const context = { jobId: job.id, jobType: job.jobType, attempts: decision.attempts, maxAttempts: job.maxAttempts };

    if (decision.status === "dead") {
        logger.error(context, "job used its last attempt, moved to the dead-letter queue");
    } else {
        logger.warn({ ...context, retryAt: decision.runAt }, "job failed, retry scheduled");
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
        await commitFailure(dataSource, job, workerId, message);
        return;
    }

    try {
        await handler(job);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error({ jobId: job.id, jobType: job.jobType, err }, "job failed");
        await commitFailure(dataSource, job, workerId, message);
        return;
    }

    await commitSuccess(dataSource, job, workerId);
}
