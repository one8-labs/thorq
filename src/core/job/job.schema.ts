import { z } from "zod";

export const CreateJobBody = z.object({
    queue_id: z.number().int().positive(),
    job_type: z.string().min(1),
    payload: z.unknown(),
    run_at: z.coerce.date(),
    priority: z.number().int().optional(),
    max_attempts: z.number().int().positive().optional(),
    timeout_sec: z.number().int().positive().optional(),
    idempotency_key: z.string().optional(),
    tenant_id: z.string().optional(),
});

export type CreateJobBody = z.infer<typeof CreateJobBody>;
