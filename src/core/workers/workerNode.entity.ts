import { Column, Entity, PrimaryColumn } from "typeorm";

export type WorkerState = "active" | "draining" | "stopped";

@Entity({ name: "worker_nodes" })
export class WorkerNode {
    @PrimaryColumn({ type: "varchar" })
    id!: string;

    @Column()
    hostname!: string;

    @Column({ default: "active" })
    state!: WorkerState;

    @Column({ type: "int" })
    capacity!: number;

    @Column()
    startedAt!: Date;

    @Column()
    lastHeartbeatAt!: Date;
}
