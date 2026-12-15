import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type Interpreter = "python3" | "node";

const SCRIPT_EXTENSION: Record<Interpreter, string> = {
    python3: "py",
    node: "js",
};

export async function performFunctionExecution(
    interpreter: Interpreter,
    code: string,
    timeoutSec: number,
): Promise<string> {
    const workDir = await mkdtemp(join(tmpdir(), "thorq-job-"));
    const scriptPath = join(workDir, `script.${SCRIPT_EXTENSION[interpreter]}`);

    try {
        await writeFile(scriptPath, code);
        const { stdout } = await execFileAsync(interpreter, [scriptPath], {
            timeout: timeoutSec * 1000,
        });
        return stdout;
    } finally {
        await rm(workDir, { recursive: true, force: true });
    }
}
