import type { DataSource } from "typeorm";
import { ConflictError, NotFoundError } from "../../errors/appError";
import { Job, type JobStatus } from "./job.entity";
import type { CreateJobBody, ListJobsQuery } from "./job.schema";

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

export async function getJob(dataSource: DataSource, id: number): Promise<Job> {
    const job = await dataSource.getRepository(Job).findOneBy({ id });
    if (!job) throw new NotFoundError(`job ${id} not found`);
    return job;
}

export interface JobPage {
    jobs: Job[];
    nextCursor: number | null;
}

// Newest first, paged by id. A cursor page stays stable while new jobs arrive,
// which an offset page does not.
export async function listJobs(dataSource: DataSource, filter: ListJobsQuery): Promise<JobPage> {
    const query = dataSource.getRepository(Job).createQueryBuilder("job").orderBy("job.id", "DESC");

    if (filter.status) query.andWhere("job.status = :status", { status: filter.status });
    if (filter.queue_id) query.andWhere("job.queueId = :queueId", { queueId: filter.queue_id });
    if (filter.cursor) query.andWhere("job.id < :cursor", { cursor: filter.cursor });

    const rows = await query.take(filter.limit + 1).getMany();
    const hasMore = rows.length > filter.limit;
    const jobs = hasMore ? rows.slice(0, filter.limit) : rows;

    return { jobs, nextCursor: hasMore ? jobs[jobs.length - 1].id : null };
}

// Compare-and-set: the row changes only if it is still in one of the expected
// states. The database decides any race with the worker's claim or another request.
async function transitionJob(
    dataSource: DataSource,
    id: number,
    expected: JobStatus[],
    changes: Partial<Job>,
): Promise<boolean> {
    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set(changes)
        .where("id = :id", { id })
        .andWhere("status IN (:...expected)", { expected })
        .execute();

    return (result.affected ?? 0) > 0;
}

export async function cancelJob(dataSource: DataSource, id: number): Promise<Job> {
    const canceled = await transitionJob(dataSource, id, ["pending"], { status: "canceled" });
    const job = await getJob(dataSource, id);

    if (!canceled && job.status !== "canceled") {
        throw new ConflictError(`job ${id} is ${job.status}, only a pending job can be canceled`);
    }

    return job;
}

export async function retryJob(dataSource: DataSource, id: number): Promise<Job> {
    const retried = await transitionJob(dataSource, id, ["failed", "dead"], {
        status: "pending",
        attempts: 0,
        lastError: null,
        runAt: new Date(),
    });
    const job = await getJob(dataSource, id);

    if (!retried) {
        throw new ConflictError(`job ${id} is ${job.status}, only a failed or dead job can be retried`);
    }

    return job;
}
