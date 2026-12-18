import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";

export type JobType = string;
export type JobStatus = "pending" | "executing" | "executed" | "failed";

@Entity({ name: "jobs" })
@Index(["status", "runAt"])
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

    @Column({ type: "datetime", nullable: true })
    lockedAt!: Date | null;
}
