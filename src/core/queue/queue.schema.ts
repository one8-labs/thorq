import { z } from "zod";

export const CreateQueueBody = z.object({
    name: z.string().min(1),
    concurrency: z.number().int().positive().optional(),
    rate_per_sec: z.number().positive().optional(),
});

export type CreateQueueBody = z.infer<typeof CreateQueueBody>;
