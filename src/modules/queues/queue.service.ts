import type { DataSource } from "typeorm";
import { Queue } from "../../entities/queue.entity";

const DEFAULT_CONCURRENCY = 10;
const DEFAULT_RATE_PER_SEC = 100;

export async function createQueue(
    dataSource: DataSource,
    input: { name: string; concurrency?: number; ratePerSec?: number },
): Promise<Queue> {
    const repository = dataSource.getRepository(Queue);

    const queue = repository.create({
        name: input.name,
        concurrency: input.concurrency ?? DEFAULT_CONCURRENCY,
        ratePerSec: input.ratePerSec ?? DEFAULT_RATE_PER_SEC,
    });

    return repository.save(queue);
}
