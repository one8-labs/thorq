import { logger } from "../../../../logger";
import type { JobHandler } from "../../registry";

interface ApiCallPayload {
    url: string;
    method?: string;
    body?: unknown;
}

export const apiCallHandler: JobHandler = async (job) => {
    const payload = job.payload as ApiCallPayload;
    const method = payload.method === "POST" ? "POST" : "GET";

    const response = await fetch(payload.url, {
        method,
        headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
        body: method === "POST" ? JSON.stringify(payload.body ?? {}) : undefined,
        signal: AbortSignal.timeout(job.timeoutSec * 1000),
    });

    logger.info({ url: payload.url, status: response.status }, "api call completed");

    if (!response.ok) {
        throw new Error(`api call to ${payload.url} returned status ${response.status}`);
    }
};
