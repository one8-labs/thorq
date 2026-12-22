import { z } from "zod";
import { JOB_STATUSES } from "./job.entity";

export const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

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

export const JobIdParams = z.object({
    id: z.coerce.number().int().positive(),
});

export const ListJobsQuery = z.object({
    status: z.enum(JOB_STATUSES).optional(),
    queue_id: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    cursor: z.coerce.number().int().positive().optional(),
});

export type ListJobsQuery = z.infer<typeof ListJobsQuery>;
