import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";

export type JobType = string;
// "failed" is kept for rows written before retries existed. New failures go back
// to "pending" with a backoff delay, or to "dead" after the last attempt.
export const JOB_STATUSES = ["pending", "executing", "executed", "failed", "dead", "canceled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

@Entity({ name: "jobs" })
@Index(["status", "runAt"])
@Index(["status", "queueId", "id"])
export class Job {
    @PrimaryGeneratedColumn()
    id!: number;

    @Column()
    queueId!: number;

    @Column()
    jobType!: JobType;

    @Column({ type: "simple-json" })
    payload!: unknown;

    @Column({ type: "int", default: 0 })
    priority!: number;

    @Column({ default: "pending" })
    status!: JobStatus;

    @Column()
    runAt!: Date;

    @CreateDateColumn()
    insertedAt!: Date;

    @UpdateDateColumn()
    updatedAt!: Date;

    @Column({ type: "int", default: 0 })
    attempts!: number;

    @Column({ type: "int", default: 25 })
    maxAttempts!: number;

    @Column({ type: "text", nullable: true })
    lastError!: string | null;

    @Column({ type: "int", default: 300 })
    timeoutSec!: number;

    @Column({ type: "varchar", nullable: true, unique: true })
    idempotencyKey!: string | null;

    @Column({ type: "varchar", nullable: true })
    tenantId!: string | null;

    @Column({ type: "varchar", nullable: true })
    lockedBy!: string | null;

    @Column({ type: Date, nullable: true })
    lockedAt!: Date | null;
}
