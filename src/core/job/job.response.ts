import type { Job } from "./job.entity";

export function toJobResponse(job: Job) {
    return {
        id: job.id,
        queue_id: job.queueId,
        job_type: job.jobType,
        payload: job.payload,
        priority: job.priority,
        status: job.status,
        run_at: job.runAt,
        inserted_at: job.insertedAt,
        updated_at: job.updatedAt,
        attempts: job.attempts,
        max_attempts: job.maxAttempts,
        last_error: job.lastError,
        timeout_sec: job.timeoutSec,
        idempotency_key: job.idempotencyKey,
        tenant_id: job.tenantId,
        locked_by: job.lockedBy,
        locked_at: job.lockedAt,
    };
}
