import pLimit from "p-limit";
import type { DataSource } from "typeorm";
import { config } from "../../config/env";
import { Job } from "../job/job.entity";
import { logger } from "../../logger";
import { registerHandlers } from "./handlers";
import { createWorkerId, deregisterNode, registerNode, startHeartbeat } from "./nodeRegistry";
import { HandlerRegistry } from "./registry";
import { startReaper } from "./reaper";
import { runJob } from "./runner";

const POLL_INTERVAL_MS = 1_000;
const MAX_CONCURRENT_JOBS = 100;

export interface WorkerHandle {
    id: string;
    stop: () => Promise<void>;
}

function freeCapacity(limit: ReturnType<typeof pLimit>, cap: number): number {
    return Math.max(0, cap - limit.activeCount - limit.pendingCount);
}

async function fetchReadyJobs(
    dataSource: DataSource,
    now: Date,
    jobTypes: string[],
    workerId: string,
    capacity: number,
): Promise<Job[]> {
    return dataSource.transaction(async (manager) => {
        const query = manager
            .createQueryBuilder(Job, "job")
            .where("job.status = :status", { status: "pending" })
            .andWhere("job.runAt <= :now", { now })
            .andWhere("job.jobType IN (:...jobTypes)", { jobTypes })
            .orderBy("job.priority", "DESC")
            .addOrderBy("job.runAt", "ASC")
            .limit(capacity);

        if (config.dbDriver === "postgres") {
            query.setLock("pessimistic_write").setOnLocked("skip_locked");
        }

        const jobs = await query.getMany();

        if (jobs.length > 0) {
            await manager
                .createQueryBuilder()
                .update(Job)
                .set({ status: "executing", lockedBy: workerId, lockedAt: now })
                .whereInIds(jobs.map((job) => job.id))
                .execute();
        }

        return jobs;
    });
}

async function tick(
    dataSource: DataSource,
    registry: HandlerRegistry,
    jobTypes: string[],
    workerId: string,
    limit: ReturnType<typeof pLimit>,
): Promise<void> {
    const capacity = freeCapacity(limit, MAX_CONCURRENT_JOBS);
    if (capacity === 0) return;

    try {
        const jobs = await fetchReadyJobs(dataSource, new Date(), jobTypes, workerId, capacity);
        await Promise.allSettled(jobs.map((job) => limit(() => runJob(dataSource, registry, job, workerId))));
    } catch (err) {
        logger.error({ err }, "failed to fetch ready jobs");
    }
}

export function startWorker(
    dataSource: DataSource,
    registry: HandlerRegistry,
    jobTypes: string[],
    workerId: string,
): NodeJS.Timeout {
    logger.info({ jobTypes, workerId }, "worker started");
    const limit = pLimit(MAX_CONCURRENT_JOBS);

    return setInterval(() => {
        void tick(dataSource, registry, jobTypes, workerId, limit);
    }, POLL_INTERVAL_MS);
}

function resolveWorkerJobTypes(registry: HandlerRegistry): string[] {
    const requested = config.workerJobTypes ?? registry.jobTypes();
    const withoutHandler = requested.filter((jobType) => !registry.has(jobType));

    if (withoutHandler.length > 0) {
        throw new Error(`WORKER_JOB_TYPES has job types with no handler: ${withoutHandler.join(", ")}`);
    }

    return requested;
}

export async function startWorkerProcess(dataSource: DataSource): Promise<WorkerHandle> {
    const registry = registerHandlers(new HandlerRegistry());
    const jobTypes = resolveWorkerJobTypes(registry);

    const id = createWorkerId();
    await registerNode(dataSource, id, MAX_CONCURRENT_JOBS);

    const pollTimer = startWorker(dataSource, registry, jobTypes, id);
    const heartbeatTimer = startHeartbeat(dataSource, id);
    const reaperTimer = startReaper(dataSource);

    logger.info({ workerId: id, jobTypes }, "worker registered");

    return {
        id,
        stop: async () => {
            clearInterval(pollTimer);
            clearInterval(heartbeatTimer);
            clearInterval(reaperTimer);
            await deregisterNode(dataSource, id);
        },
    };
}
