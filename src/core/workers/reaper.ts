import type { DataSource } from "typeorm";
import { Job } from "../job/job.entity";
import { decideAfterFailure } from "../job/retryPolicy";
import { logger } from "../../logger";
import { WorkerNode } from "./workerNode.entity";

const REAP_INTERVAL_MS = 20_000;
const HEARTBEAT_STALE_MS = 30_000;

function isLeaseExpired(job: Job, now: Date): boolean {
    if (!job.lockedAt) return false;
    return job.lockedAt.getTime() + job.timeoutSec * 1000 < now.getTime();
}

async function findDeadWorkerIds(
    dataSource: DataSource,
    workerIds: string[],
    now: Date,
): Promise<Set<string>> {
    if (workerIds.length === 0) return new Set();

    const staleCutoff = new Date(now.getTime() - HEARTBEAT_STALE_MS);

    const deadWorkers = await dataSource
        .getRepository(WorkerNode)
        .createQueryBuilder("worker")
        .where("worker.id IN (:...workerIds)", { workerIds })
        .andWhere("(worker.state = :stopped OR worker.lastHeartbeatAt < :staleCutoff)", {
            stopped: "stopped",
            staleCutoff,
        })
        .getMany();

    return new Set(deadWorkers.map((worker) => worker.id));
}

export async function reapOnce(dataSource: DataSource): Promise<number> {
    const now = new Date();

    const executingJobs = await dataSource.getRepository(Job).find({ where: { status: "executing" } });
    const expiredJobs = executingJobs.filter((job) => isLeaseExpired(job, now));
    if (expiredJobs.length === 0) return 0;

    const workerIds = [
        ...new Set(expiredJobs.map((job) => job.lockedBy).filter((id): id is string => id !== null)),
    ];
    const deadWorkerIds = await findDeadWorkerIds(dataSource, workerIds, now);

    const reclaimable = expiredJobs.filter((job) => job.lockedBy && deadWorkerIds.has(job.lockedBy));
    if (reclaimable.length === 0) return 0;

    const reclaimed = await Promise.all(reclaimable.map((job) => reclaimJob(dataSource, job, now)));
    const reclaimedJobs = reclaimable.filter((_, index) => reclaimed[index]);

    if (reclaimedJobs.length > 0) {
        logger.warn(
            { jobIds: reclaimedJobs.map((job) => job.id), workerIds: [...deadWorkerIds] },
            "reclaimed jobs from dead workers",
        );
    }

    return reclaimedJobs.length;
}

// A worker that died mid-run counts as a failed attempt, so a job that keeps
// crashing its worker backs off and ends in the dead-letter queue like any other failure.
async function reclaimJob(dataSource: DataSource, job: Job, now: Date): Promise<boolean> {
    const decision = decideAfterFailure(job, now);

    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set({
            ...decision,
            lastError: `worker ${job.lockedBy} died while running the job`,
            lockedBy: null,
            lockedAt: null,
        })
        .where("id = :id", { id: job.id })
        .andWhere("status = :status", { status: "executing" })
        .andWhere("lockedBy = :lockedBy", { lockedBy: job.lockedBy })
        .execute();

    const wasReclaimed = (result.affected ?? 0) > 0;
    if (wasReclaimed && decision.status === "dead") {
        logger.error(
            { jobId: job.id, jobType: job.jobType, attempts: decision.attempts },
            "reclaimed job used its last attempt, moved to the dead-letter queue",
        );
    }

    return wasReclaimed;
}

export function startReaper(dataSource: DataSource): NodeJS.Timeout {
    return setInterval(() => {
        reapOnce(dataSource).catch((err) => logger.error({ err }, "reaper failed"));
    }, REAP_INTERVAL_MS);
}
