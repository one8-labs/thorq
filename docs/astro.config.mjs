import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
    site: "https://thorq.example.com",
    integrations: [
        starlight({
            title: "ThorQ",
            description: "High performance job queue and worker system.",
            social: [
                {
                    icon: "github",
                    label: "GitHub",
                    href: "https://github.com/your-org/thorq",
                },
            ],
            sidebar: [
                {
                    label: "Start Here",
                    items: [
                        { label: "Overview", slug: "index" },
                        { label: "Installation & Setup", slug: "getting-started/installation" },
                    ],
                },
                {
                    label: "Guides",
                    items: [{ label: "Using ThorQ", slug: "guides/using-thorq" }],
                },
                {
                    label: "Reference",
                    items: [
                        { label: "Database Schema", slug: "reference/database-schema" },
                        { label: "PostgreSQL Commands", slug: "reference/postgresql" },
                    ],
                },
                {
                    label: "Tech Design",
                    items: [
                        { label: "Overview", slug: "tech-design/overview" },
                        { label: "Job Distribution", slug: "tech-design/job-distribution" },
                        {
                            label: "Job Management",
                            items: [
                                { label: "Overview", slug: "tech-design/job-management" },
                                { label: "Job Lifecycle", slug: "tech-design/job-management/lifecycle" },
                                { label: "Operations", slug: "tech-design/job-management/operations" },
                                { label: "The jobs Table", slug: "tech-design/job-management/data-model" },
                                { label: "Architecture", slug: "tech-design/job-management/architecture" },
                                {
                                    label: "The Safe State Change",
                                    slug: "tech-design/job-management/safe-state-changes",
                                },
                                { label: "Trade-offs & Gaps", slug: "tech-design/job-management/trade-offs" },
                            ],
                        },
                        {
                            label: "Queue Management",
                            items: [
                                { label: "Overview", slug: "tech-design/queue-management" },
                                { label: "Queue States", slug: "tech-design/queue-management/states" },
                                { label: "Operations", slug: "tech-design/queue-management/operations" },
                                { label: "The queues Table", slug: "tech-design/queue-management/data-model" },
                                { label: "Architecture", slug: "tech-design/queue-management/architecture" },
                                {
                                    label: "The Settings Reach Every Claim",
                                    slug: "tech-design/queue-management/settings-propagation",
                                },
                                { label: "Trade-offs & Gaps", slug: "tech-design/queue-management/trade-offs" },
                            ],
                        },
                        {
                            label: "Worker Management",
                            items: [
                                { label: "Overview", slug: "tech-design/worker-management" },
                                { label: "Worker States", slug: "tech-design/worker-management/states" },
                                { label: "Operations", slug: "tech-design/worker-management/operations" },
                                { label: "The worker_nodes Table", slug: "tech-design/worker-management/data-model" },
                                { label: "Architecture", slug: "tech-design/worker-management/architecture" },
                                {
                                    label: "Tell Dead Apart From Slow",
                                    slug: "tech-design/worker-management/failure-detection",
                                },
                                { label: "Trade-offs & Gaps", slug: "tech-design/worker-management/trade-offs" },
                            ],
                        },
                    ],
                },
                {
                    label: "Architecture Decisions",
                    items: [
                        { label: "Overview", slug: "decisions" },
                        {
                            label: "ADR 0001: Pull-Based Job Distribution",
                            slug: "decisions/0001-pull-based-distribution",
                        },
                    ],
                },
                {
                    label: "Architecture",
                    items: [
                        { label: "Design", slug: "architecture/design" },
                        { label: "Distributed Engine Roadmap", slug: "architecture/distributed-engine" },
                    ],
                },
            ],
        }),
    ],
});
