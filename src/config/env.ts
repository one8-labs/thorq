import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    DB_DRIVER: z.enum(["postgres", "sqlite"]).default("postgres"),
    DATABASE_URL: z
        .string()
        .default("postgres://postgres:rootadmin@localhost:5432/thorq?sslmode=disable"),
    SQLITE_PATH: z.string().default("./data/thorq.sqlite"),
    RATE_LIMIT_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((value) => value === "true"),
    WORKER_JOB_TYPES: z
        .string()
        .optional()
        .transform((value) =>
            value
                ? value
                      .split(",")
                      .map((jobType) => jobType.trim())
                      .filter(Boolean)
                : undefined,
        ),
});

function loadConfig() {
    const parsed = EnvSchema.safeParse(process.env);

    if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
        throw new Error(`Invalid environment configuration:\n${issues.join("\n")}`);
    }

    const env = parsed.data;

    return {
        nodeEnv: env.NODE_ENV,
        isProduction: env.NODE_ENV === "production",
        port: env.PORT,
        dbDriver: env.DB_DRIVER,
        databaseUrl: env.DATABASE_URL,
        sqlitePath: env.SQLITE_PATH,
        rateLimitEnabled: env.RATE_LIMIT_ENABLED,
        workerJobTypes: env.WORKER_JOB_TYPES,
    };
}

export const config = loadConfig();
export type Config = typeof config;
