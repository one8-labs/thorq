import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "queues" })
export class Queue {
    @PrimaryGeneratedColumn()
    id!: number;

    @Column({ unique: true })
    name!: string;

    @Column({ type: "int", default: 10 })
    concurrency!: number;

    @Column({ type: "double precision", nullable: true })
    ratePerSec!: number | null;

    @CreateDateColumn()
    createdAt!: Date;
}
