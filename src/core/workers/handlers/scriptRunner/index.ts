import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { JobHandler } from "../../registry";

const execFileAsync = promisify(execFile);

type Interpreter = "python3" | "node";

const SCRIPT_EXTENSION: Record<Interpreter, string> = {
    python3: "py",
    node: "js",
};

async function runScript(interpreter: Interpreter, code: string, timeoutSec: number): Promise<void> {
    const workDir = await mkdtemp(join(tmpdir(), "thorq-job-"));
    const scriptPath = join(workDir, `script.${SCRIPT_EXTENSION[interpreter]}`);

    try {
        await writeFile(scriptPath, code);
        await execFileAsync(interpreter, [scriptPath], { timeout: timeoutSec * 1000 });
    } finally {
        await rm(workDir, { recursive: true, force: true });
    }
}

export const pythonHandler: JobHandler = (job) =>
    runScript("python3", job.payload as string, job.timeoutSec);

export const nodeHandler: JobHandler = (job) => runScript("node", job.payload as string, job.timeoutSec);
