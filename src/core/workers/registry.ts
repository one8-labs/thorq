import type { Job } from "../job/job.entity";

export type JobHandler = (job: Job) => Promise<void>;

export class HandlerRegistry {
    private readonly handlers = new Map<string, JobHandler>();

    register(jobType: string, handler: JobHandler): this {
        this.handlers.set(jobType, handler);
        return this;
    }

    get(jobType: string): JobHandler | undefined {
        return this.handlers.get(jobType);
    }

    has(jobType: string): boolean {
        return this.handlers.has(jobType);
    }

    jobTypes(): string[] {
        return [...this.handlers.keys()];
    }
}
