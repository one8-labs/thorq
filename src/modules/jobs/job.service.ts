import type { DataSource } from "typeorm";
import { Job } from "../../entities/job.entity";
import type { CreateJobBody } from "./job.schema";

const DEFAULT_PRIORITY = 0;
const DEFAULT_MAX_ATTEMPTS = 25;
const DEFAULT_TIMEOUT_SEC = 300;

export async function createJob(dataSource: DataSource, input: CreateJobBody): Promise<Job> {
    const repository = dataSource.getRepository(Job);

    const job = repository.create({
        queueId: input.queue_id,
        jobType: input.job_type,
        payload: input.payload,
        runAt: input.run_at,
        status: "pending",
        priority: input.priority ?? DEFAULT_PRIORITY,
        attempts: 0,
        maxAttempts: input.max_attempts ?? DEFAULT_MAX_ATTEMPTS,
        lastError: null,
        timeoutSec: input.timeout_sec ?? DEFAULT_TIMEOUT_SEC,
        idempotencyKey: input.idempotency_key ?? null,
        tenantId: input.tenant_id ?? null,
    });

    return repository.save(job);
}
