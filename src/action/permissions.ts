import * as readline from "readline";
import type { ToolRequest } from "./tools";

export type PermissionMode =
    | "plan"
    | "default"
    | "acceptEdits"
    | "auto"
    | "dontAsk"
    | "bypassPermissions"
    | "bubble";

export const log = {
    info: (...a: any[]) => console.info("[INFO]", ...a),
    warn: (...a: any[]) => console.warn("[WARN]", ...a),
    error: (...a: any[]) => console.error("[ERR ]", ...a),
};

export class PermissionGate {
    constructor(private mode: PermissionMode = "default") {}

    /**
     * Evaluates if an action is safe to run or requires prompting the operator.
     * Follows a strict deny-first posture.
     */
    public async checkPermission(toolName: string, args: any): Promise<boolean> {
        // 1. Identify risk profile of the requested action
        const isWriteOperation = ["write_file", "surgical_edit"].includes(toolName);
        const isShellOperation = ["bash", "execute_command"].includes(toolName);

        // 2. Resolve against current graduated mode configurations
        if (this.mode === "dontAsk") {
            return true; // Fully permissive environment mode
        }

        if (this.mode === "acceptEdits" && isWriteOperation) {
            console.log(
                `🔓 [Permission Gate: acceptEdits] Auto-approving structural write: ${toolName}`,
            );
            return true;
        }

        if (isShellOperation || isWriteOperation || this.mode === "default") {
            // Prompt the developer interactively for explicit execution authority
            return await this.promptUserApproval(toolName, args);
        }

        return true; // Read tools are allowed by default
    }

    public async authorize(req: ToolRequest): Promise<boolean> {
        const readTools = ["read", "grep", "search", "view_file"];
        const editTools = [...readTools, "edit", "write", "write_file", "surgical_edit"];

        switch (this.mode) {
            case "plan": {
                // STRICTLY read-only. No prompting allowed, hard deny on everything else.
                const ok = readTools.includes(req.name);
                if (!ok)
                    log.warn(
                        `[Plan Mode] Denied execution of mutation tool: ${req.name}`,
                    );
                return ok;
            }

            case "bypassPermissions":
            case "dontAsk":
            case "auto": {
                // Fully autonomous/permissive environments
                return true;
            }

            case "acceptEdits": {
                // Auto-approves reading and file mutations. Prompts user if running shell/bash commands.
                if (editTools.includes(req.name)) {
                    console.log(
                        `🔓 [Gate: acceptEdits] Auto-approving file operations: ${req.name}`,
                    );
                    return true;
                }
                log.info(
                    `[Gate: acceptEdits] Shell action requires manual intervention for: ${req.name}`,
                );
                return await this.promptUserApproval(req.name, req.arguments);
            }

            case "default": {
                // Auto-approves simple safely marked reads, but intercepts ALL file/shell modifications via prompt.
                if (readTools.includes(req.name)) {
                    return true;
                }
                log.info(`[Gate: default] Intercepting modification action: ${req.name}`);
                return await this.promptUserApproval(req.name, req.arguments);
            }

            case "bubble": {
                // Placeholder for bubble-up context execution patterns (can be modified later)
                log.warn(
                    `[Gate: bubble] Mode context not fully detailed. Intercepting safely.`,
                );
                return await this.promptUserApproval(req.name, req.arguments);
            }

            default: {
                // Catch-all strict defensive deny fallback safety net
                log.error(
                    `[Gate Critical] Unknown security mode active: "${this.mode}". Hard block applied.`,
                );
                return false;
            }
        }
    }

    private promptUserApproval(toolName: string, args: any): Promise<boolean> {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });

        return new Promise((resolve) => {
            console.log(`\n⚠️  [GATE INTERVENTION REQUIRED]`);
            console.log(`👉 Tool Request: "${toolName}"`);
            console.log(`👉 Parameters:   ${JSON.stringify(args, null, 2)}`);

            rl.question(`Allow execution? (y/N): `, (answer) => {
                rl.close();
                const approved = answer.trim().toLowerCase() === "y";
                if (approved) {
                    console.log(`✅ Action authorized by user.`);
                    resolve(true);
                } else {
                    console.log(
                        `❌ Action denied by user. Aborting tool call execution.`,
                    );
                    resolve(false);
                }
            });
        });
    }
}
