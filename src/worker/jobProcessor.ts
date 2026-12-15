import type { DataSource } from "typeorm";
import { Job, JobStatus } from "../entities/job.entity";
import { logger } from "../logger";
import { ApiCallPayload, performApiCall } from "./processors/apiCallProcessor";
import { performFunctionExecution } from "./processors/functionExecutionProcessor";

export async function updateJobStatus(
    dataSource: DataSource,
    jobId: number,
    status: JobStatus,
    lastError: string | null = null,
): Promise<void> {
    await dataSource.getRepository(Job).update(jobId, { status, lastError });
}

async function runJob(job: Job): Promise<void> {
    switch (job.jobType) {
        case "api_call":
            await performApiCall(job.payload as ApiCallPayload, job.timeoutSec);
            return;
        case "py_fn_call":
            await performFunctionExecution("python3", job.payload as string, job.timeoutSec);
            return;
        case "js_fn_call":
            await performFunctionExecution("node", job.payload as string, job.timeoutSec);
            return;
    }
}

export async function processJob(dataSource: DataSource, job: Job): Promise<void> {
    try {
        await runJob(job);
        await updateJobStatus(dataSource, job.id, "executed");
        logger.info({ jobId: job.id, jobType: job.jobType }, "job executed");
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error({ jobId: job.id, jobType: job.jobType, err }, "job failed");
        await updateJobStatus(dataSource, job.id, "failed", message);
    }
}
