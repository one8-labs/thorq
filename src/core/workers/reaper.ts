import type { DataSource } from "typeorm";
import { Job } from "../job/job.entity";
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

    const result = await dataSource
        .createQueryBuilder()
        .update(Job)
        .set({ status: "pending", lockedBy: null, lockedAt: null, attempts: () => "attempts + 1" })
        .whereInIds(reclaimable.map((job) => job.id))
        .andWhere("status = :status", { status: "executing" })
        .execute();

    const reclaimedCount = result.affected ?? 0;
    if (reclaimedCount > 0) {
        logger.warn(
            { jobIds: reclaimable.map((job) => job.id), workerIds: [...deadWorkerIds] },
            "reclaimed jobs from dead workers",
        );
    }

    return reclaimedCount;
}

export function startReaper(dataSource: DataSource): NodeJS.Timeout {
    return setInterval(() => {
        reapOnce(dataSource).catch((err) => logger.error({ err }, "reaper failed"));
    }, REAP_INTERVAL_MS);
}
