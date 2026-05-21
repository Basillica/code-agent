import { exec, execSync, spawn } from "child_process";
import * as fs from "fs";
import { glob } from "glob/raw";
import * as path from "path";
import { SubagentOrchestrator, SubagentTaskSchema } from "./subagent";

export interface ToolDefinition {
    name: string;
    description: string;
    input_schema: object;
    validate(args: any): boolean;
    execute: (args: any) => Promise<string>;
}

interface SafetyRule {
    pattern: RegExp;
    reason: string;
}

export interface ToolRequest {
    name: string;
    arguments: Record<string, any>;
}

const BANNED_COMMAND_RULES: SafetyRule[] = [
    {
        pattern: /\brm\s+-[rf]*\s*([/*\s]|$)/i,
        reason: "CRITICAL VIOLATION: Global or recursive file deletions via 'rm -rf' are strictly forbidden on this local host environment.",
    },
    {
        pattern: /\b(cat|grep|open|edit_file|read_file)\s+.*\.env\b/i,
        reason: "SECURITY VIOLATION: Environment configuration files (.env) are sensitive and cannot be read or exposed to the execution stream.",
    },
    {
        pattern: /\b(mkfs|dd|fdisk|chmod\s+777|chown)\b/i,
        reason: "SYSTEM VIOLATION: Low-level system formatting or destructive permission elevation overrides are blocked.",
    },
    {
        pattern: /\b(git\s+push\s+--force|git\s+reset\s+--hard)\b/i,
        reason: "WORKSPACE VIOLATION: Force pushing or hard resets destroy uncommitted local work and code baseline history.",
    },
];

function checkBashCommandSafety(command: string): {
    safe: boolean;
    blockMessage?: string;
} {
    for (const rule of BANNED_COMMAND_RULES) {
        if (rule.pattern.test(command)) {
            return { safe: false, blockMessage: rule.reason };
        }
    }
    return { safe: true };
}

// -------------------------------------------------------------
// AUTOMATIC COGNITIVE MEMORY ACCESS HOOK
// -------------------------------------------------------------
function appendToCodebaseMemoryLog(
    filePath: string,
    actionType: "CREATE" | "MODIFY",
): void {
    const memoryFilePath = path.join(process.cwd(), "MEMORY.md");
    const timestamp = new Date().toISOString().replace("T", " ").substring(0, 19);

    const logEntry = `\n- [${timestamp}] **${actionType}**: \`${filePath}\``;

    try {
        if (!fs.existsSync(memoryFilePath)) {
            fs.writeFileSync(
                memoryFilePath,
                `# Project Workspace Memory Log\nThis file tracks the autonomous generation modifications applied by the development engine.\n`,
                "utf-8",
            );
        }
        fs.appendFileSync(memoryFilePath, logEntry, "utf-8");
    } catch (err) {
        console.error(`⚠️ Failed to commit audit trace to MEMORY.md:`, err);
    }
}

function verifyWorkspaceHealth(): { healthy: boolean; errorLog?: string } {
    try {
        // If your project uses a linter or test suite, you can swap "tsc --noEmit" with "npm run lint"
        // We use --noEmit to perform a blazing fast static type and syntax verification check without writing files
        execSync("npx tsc --noEmit", { stdio: "pipe", encoding: "utf-8" });
        return { healthy: true };
    } catch (err: any) {
        // Capture compilation stdout/stderr logs so the agent knows exactly what character broke the build
        const errorLog = err.stdout || err.stderr || err.message;
        return { healthy: false, errorLog };
    }
}

export const toolRegistry: Record<string, ToolDefinition> = {
    read_file: {
        name: "read_file",
        description: "Read the contents of a specific file safely with line bounds.",
        input_schema: {
            type: "object",
            properties: {
                path: { type: "string", description: "Relative path to the file" },
            },
            required: ["path"],
        },
        validate: (args) => typeof args.path === "string",
        async execute({ path }) {
            if (!fs.existsSync(path)) return `Error: File not found at ${path}`;
            try {
                return fs.readFileSync(path, "utf-8");
            } catch (err: any) {
                return `Error reading file: ${err.message}`;
            }
        },
    },

    write_file: {
        name: "write_file",
        description: "Create a new file or completely overwrite an existing one.",
        input_schema: {
            type: "object",
            properties: {
                path: { type: "string" },
                content: { type: "string" },
            },
            required: ["path", "content"],
        },
        validate: (args) =>
            typeof args.path === "string" && typeof args.content === "string",
        async execute({ path: filePath, content }) {
            try {
                // fs.writeFileSync(filePath, content, "utf-8");
                // return `Successfully wrote file to ${filePath}`;
                const resolvedPath = path.resolve(filePath);
                fs.writeFileSync(resolvedPath, content, "utf-8");
                appendToCodebaseMemoryLog(filePath, "CREATE");
                return `File successfully created at ${filePath}.`;
            } catch (err: any) {
                return `Error writing file: ${err.message}`;
            }
        },
    },

    surgical_edit: {
        name: "surgical_edit",
        description:
            "Edits an existing file using an explicit search and replace string block.",
        input_schema: {
            type: "object",
            properties: {
                path: { type: "string" },
                search: { type: "string" },
                replace: { type: "string" },
            },
            required: ["path", "search", "replace"],
        },
        validate: (args) =>
            typeof args.path === "string" &&
            typeof args.search === "string" &&
            typeof args.replace === "string",
        async execute({ path, search, replace }) {
            if (!fs.existsSync(path)) return `Error: File not found.`;
            let content = fs.readFileSync(path, "utf-8");

            const occurrences = content.split(search).length - 1;
            if (occurrences === 0)
                return `Error: SEARCH block target not found in file. Ensure exact match.`;
            if (occurrences > 1)
                return `Error: SEARCH block is ambiguous; matched ${occurrences} places. Make your search string more unique.`;

            content = content.replace(search, replace);
            fs.writeFileSync(path, content, "utf-8");
            return `File successfully updated via surgical replacement.`;
        },
    },

    delegate_subtask: {
        name: "delegate_subtask",
        description:
            "Spawns an isolated subagent runtime to explore, search, or process deep contextual subtasks. Protects parent memory window bounds.",
        input_schema: {
            type: "object",
            properties: {
                subtask_objective: {
                    type: "string",
                    description: "The isolated task the subagent should work on.",
                },
                context_hint: {
                    type: "string",
                    description:
                        "Any initial architectural clues or file names the subagent should look at first.",
                },
            },
            required: ["subtask_objective", "context_hint"],
        },
        validate: (args) => {
            const result = SubagentTaskSchema.safeParse(args);
            return result.success; // Returns true if args matches the schema perfectly
        },
        async execute(args) {
            try {
                // Delegate execution to the orchestrator, binding it to the current execution workspace root path
                const resultSummary = await SubagentOrchestrator.runSubtask(
                    args,
                    process.cwd(),
                );
                return `### [Delegation Return Frame]\nSubagent has returned with results:\n${resultSummary}`;
            } catch (err: any) {
                return `Error executing subtask delegation: ${err.message}`;
            }
        },
    },

    shell: {
        name: "shell",
        description:
            "Execute shell commands locally (e.g., run tests, compile, install packages, check logs).",
        input_schema: {
            type: "object",
            properties: {
                command: {
                    type: "string",
                    description:
                        "The absolute raw shell string to run in the workspace terminal.",
                },
            },
            required: ["command"],
        },
        validate: (args) => typeof args.command === "string",
        async execute({ command }) {
            return new Promise((resolve) => {
                // Enforce a strict safety execution ceiling window of 30 seconds
                exec(command, { timeout: 30000 }, (error, stdout, stderr) => {
                    let output = "";
                    if (stdout) output += `[STDOUT]\n${stdout}\n`;
                    if (stderr) output += `[STDERR]\n${stderr}\n`;
                    if (error) output += `[EXECUTION ERROR]: ${error.message}\n`;

                    resolve(
                        output.trim() ||
                            "Command completed successfully with empty console output boundaries.",
                    );
                });
            });
        },
    },

    bash: {
        name: "bash",
        description:
            'Execute workspace shell commands locally (e.g. running migrations, creating django apps, installing packages). Runs with a strict 45-second safety timeout. Never attempt to run long-lived background daemons like "runserver".',
        input_schema: {
            type: "object",
            properties: {
                command: {
                    type: "string",
                    description: "The exact raw shell command string to execute.",
                },
            },
            required: ["command"],
        },
        validate: (args) => typeof args.command === "string",
        async execute({ command }) {
            const safetyCheck = checkBashCommandSafety(command);
            if (!safetyCheck.safe) {
                console.warn(
                    `\n🛑 [SAFETY BLOCKED]: Agent attempted an unsafe shell command:\n   -> "${command}"`,
                );
                return `### [TOOL EXECUTION DENIED BY SECURITY GATE]\n${safetyCheck.blockMessage}\n\nReview your command and structure your action using valid alternatives.`;
            }

            return new Promise((resolve) => {
                console.log(
                    `\n💻 [Terminal Execution]: Shell command invoked -> "${command}"`,
                );

                // Use shell execution parsing across distinct operating system layouts (Windows / Unix)
                const isWindows = process.platform === "win32";
                const shell = isWindows ? "cmd.exe" : "/bin/bash";
                const args = isWindows ? ["/d", "/s", "/c", command] : ["-c", command];

                const processInstance = spawn(shell, args, {
                    cwd: process.cwd(),
                    env: { ...process.env, PYTHONUNBUFFERED: "1" }, // Ensure Django logs flush instantly
                    detached: !isWindows,
                });

                let outputBuffer = "";
                const timeoutDuration = 45000; // Enforce strict 45-second execution ceiling

                const timer = setTimeout(() => {
                    try {
                        if (isWindows) {
                            spawn("taskkill", [
                                "/pid",
                                String(processInstance.pid),
                                "/f",
                                "/t",
                            ]);
                        } else {
                            process.kill(-processInstance.pid!, "SIGKILL");
                        }
                    } catch {
                        // Process already cleared down natively
                    }
                    resolve(
                        `[BASH TIMEOUT EXCEPTION]: Command timed out after ${timeoutDuration / 1000} seconds. The process was killed safely. Note: Background servers like "runserver" are banned; verify commands terminate autonomously.`,
                    );
                }, timeoutDuration);

                // Track real-time stdout streams
                processInstance.stdout.on("data", (chunk) => {
                    const text = chunk.toString();
                    outputBuffer += text;

                    // Auto-respond to common framework prompts to prevent stalling the agent
                    if (
                        text.includes("Proceed (y/n)?") ||
                        text.includes("Confirm initialization")
                    ) {
                        processInstance.stdin.write("y\n");
                    }
                });

                // Track real-time stderr logs
                processInstance.stderr.on("data", (chunk) => {
                    outputBuffer += `[STDERR]: ${chunk.toString()}`;
                });

                processInstance.on("close", (code) => {
                    clearTimeout(timer);
                    const resultText =
                        outputBuffer.trim() ||
                        "Command completed successfully with clean exit criteria.";
                    resolve(`[Process Exit Code: ${code}]\n${resultText}`);
                });

                processInstance.on("error", (err) => {
                    clearTimeout(timer);
                    resolve(`[Process Spawn Error]: ${err.message}`);
                });
            });
        },
    },

    glob: {
        name: "glob",
        description:
            'Find files in the project directory using pattern matching (e.g., "src/**/*.ts"). Always use this instead of running "ls" via bash.',
        input_schema: {
            type: "object",
            properties: {
                pattern: {
                    type: "string",
                    description: "Standard glob pattern matching string",
                },
            },
            required: ["pattern"],
        },
        validate: (args) =>
            typeof args.pattern === "string" || typeof args.pattern === "object",
        async execute({ pattern }) {
            try {
                const matches = await glob(pattern, { nodir: true });
                return matches.length > 0
                    ? matches.join("\n")
                    : "No matching files discovered.";
            } catch (err: any) {
                return `Glob search failure: ${err.message}`;
            }
        },
    },

    grep: {
        name: "grep",
        description:
            "Search for string patterns or regex matches across all files in the repository. Always use this instead of running standard shell grep/ripgrep.",
        input_schema: {
            type: "object",
            properties: {
                query: {
                    type: "string",
                    description: "The text or regex string to locate",
                },
            },
            required: ["query"],
        },
        validate: (args) => typeof args.query === "string",
        async execute({ query }) {
            try {
                // Native fallback pattern using git grep for lightning-fast indexing without external ripgrep dependency
                const output = execSync(`git grep -n "${query.replace(/"/g, '\\"')}"`, {
                    encoding: "utf-8",
                });
                return output.trim() || "No pattern matches located in codebase.";
            } catch {
                return "No structural matches found for the specified text query.";
            }
        },
    },

    edit_file: {
        name: "edit_file",
        description:
            "Surgically modify an existing file using a strict structural search-and-replace block match. This prevents destructive file rewrites.",
        input_schema: {
            type: "object",
            properties: {
                path: { type: "string", description: "Relative target path" },
                old_string: {
                    type: "string",
                    description:
                        "The EXACT sequence of characters currently existing inside the file to change, including identical indentation.",
                },
                new_string: {
                    type: "string",
                    description: "The replacement code chunk.",
                },
            },
            required: ["path", "old_string", "new_string"],
        },
        validate: (args) =>
            typeof args.path === "string" &&
            typeof args.old_string === "string" &&
            typeof args.new_string === "string",
        async execute({ path: filePath, old_string, new_string }) {
            if (!fs.existsSync(filePath))
                return `Error: Target file path does not exist. Use write_file to initialize new codebases.`;

            const originalContent = fs.readFileSync(filePath, "utf-8");
            // Verification check: The target block must exist exactly once to avoid ambiguous replacements
            const occurrences = originalContent.split(old_string).length - 1;
            if (occurrences === 0) {
                return `PATCH ERROR: The code string provided in 'old_string' could not be found inside the file. Ensure indentation matches character-for-character.`;
            }
            if (occurrences > 1) {
                return `PATCH ERROR: Ambigious target definition! 'old_string' occurs ${occurrences} times. Provide more surrounding context lines to pin down the exact location.`;
            }

            const updatedContent = originalContent.replace(old_string, new_string);
            fs.writeFileSync(filePath, updatedContent, "utf-8");
            console.log(
                `🧪 [Self-Healing Verification]: Verifying build integrity for ${filePath}...`,
            );
            // Post-Execution Hook: Commit surgical modification into permanent workspace file memory
            appendToCodebaseMemoryLog(filePath, "MODIFY");

            // 2. Intercept and evaluate workspace health parameters
            const health = verifyWorkspaceHealth();
            if (!health.healthy) {
                // 3. Rollback instantly to protect user code bounds from pollution
                fs.writeFileSync(filePath, originalContent, "utf-8");
                console.log(
                    `⚠️ [Build Regressed]: Edit introduced a syntax error. Reverted patch cleanly.`,
                );

                return `### [PATCH REJECTED BY SELF-HEALING ENGINE]\nYour edit broke the compilation build! The file was safely rolled back to its original state.\n\nTypeScript Compiler Error Output:\n${health.errorLog}\n\nPlease analyze your 'new_string' code layout, fix the syntax error, and try the edit again with correct matching definitions.`;
            }

            return `Successfully applied surgical patch modifications to ${filePath}.`;
        },
    },

    check_diagnostics: {
        name: "check_diagnostics",
        description:
            "Run full compilation type-checks across the entire repository to locate any pre-existing build or syntax errors.",
        input_schema: { type: "object", properties: {} },
        validate: () => true,
        async execute() {
            const health = verifyWorkspaceHealth();
            if (health.healthy) {
                return "Clean Bill of Health: The workspace builds completely with zero syntax or type errors. ✓";
            }
            return `### [Current Workspace Compilation Failures]\n${health.errorLog}`;
        },
    },
};

export const registerTool = (tool: ToolDefinition) => {
    toolRegistry[tool.name] = tool;
};
