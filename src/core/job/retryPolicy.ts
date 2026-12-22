import { config } from "../../config/env";
import type { Job } from "./job.entity";

export type RetryDecision =
    | { status: "pending"; attempts: number; runAt: Date }
    | { status: "dead"; attempts: number };

export interface BackoffSettings {
    baseSec: number;
    capSec: number;
}

const defaultBackoff: BackoffSettings = {
    baseSec: config.retryBaseSec,
    capSec: config.retryCapSec,
};

// Full jitter: a random delay between zero and the capped exponential ceiling,
// so jobs that fail together do not retry together.
export function backoffDelayMs(
    attempts: number,
    backoff: BackoffSettings = defaultBackoff,
    random: () => number = Math.random,
): number {
    const ceilingSec = Math.min(backoff.baseSec * 2 ** attempts, backoff.capSec);
    return Math.floor(random() * ceilingSec * 1000);
}

export function decideAfterFailure(job: Pick<Job, "attempts" | "maxAttempts">, now: Date): RetryDecision {
    const attempts = job.attempts + 1;

    if (attempts >= job.maxAttempts) {
        return { status: "dead", attempts };
    }

    return { status: "pending", attempts, runAt: new Date(now.getTime() + backoffDelayMs(attempts)) };
}
