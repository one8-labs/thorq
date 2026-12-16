import { logger } from "../../logger";

export interface ApiCallPayload {
    url: string;
    method?: string;
    body?: unknown;
}

export async function performApiCall(payload: ApiCallPayload, timeoutSec: number): Promise<void> {
    const method = payload.method === "POST" ? "POST" : "GET";

    const response = await fetch(payload.url, {
        method,
        headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
        body: method === "POST" ? JSON.stringify(payload.body ?? {}) : undefined,
        signal: AbortSignal.timeout(timeoutSec * 1000),
    });

    logger.info({ url: payload.url, status: response.status }, "api call completed");

    if (!response.ok) {
        throw new Error(`api call to ${payload.url} returned status ${response.status}`);
    }
}
