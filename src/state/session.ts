import * as fs from "fs";
import * as path from "path";

export interface Message {
    role: "user" | "assistant" | "system";
    content: string;
}

export class SessionContext {
    public history: Message[] = [];
    public projectRoot: string;
    public projectInstructions: string = "";
    public autoMemory: string = "";

    constructor(projectRoot: string) {
        this.projectRoot = projectRoot;
        this.reloadWorkspaceContext();
        // this.loadClaudeMd();
    }

    /**
     * Dynamically loads workspace configuration states.
     * Forces the model to absorb real-time engineering rules on every turn iteration.
     */
    public reloadWorkspaceContext() {
        // 1. Look for CLAUDE.md guidelines file in project root
        const claudeMdPath = path.join(this.projectRoot, "CLAUDE.md");
        if (fs.existsSync(claudeMdPath)) {
            this.projectInstructions = fs.readFileSync(claudeMdPath, "utf-8");
            console.log(
                "successfully added CLAUDE.md file into context --------------------",
            );
        } else {
            this.projectInstructions = `No active CLAUDE.md file discovered in workspace root. 
                Guideline Defaults: Prefer modern clean implementations. Write comprehensive tests.`;
            console.log(
                "was not able to find CLAUDE.md file. skipping ---------------------",
            );
        }

        // 2. Look for persistent Auto-Memory (MEMORY.md)
        const memoryMdPath = path.join(this.projectRoot, "MEMORY.md");
        if (fs.existsSync(memoryMdPath)) {
            // Load first 200 lines to protect context limits
            const rawMemory = fs.readFileSync(memoryMdPath, "utf-8");
            this.autoMemory = rawMemory.split("\n").slice(0, 200).join("\n");
        } else {
            this.autoMemory =
                "No accumulated persistent memories saved yet for this directory location.";
        }
    }

    public appendMessage(role: "system" | "user" | "assistant", content: string) {
        this.history.push({ role, content });
    }

    /**
     * Persists historical learnings across distinct terminal execution invocations.
     */
    public savePersistentMemory(newLearning: string) {
        const memoryMdPath = path.join(this.projectRoot, "MEMORY.md");
        const timestamp = new Date().toISOString().split("T")[0];
        const updatedLine = `\n- [${timestamp}] ${newLearning}`;

        fs.appendFileSync(memoryMdPath, updatedLine, "utf-8");
        this.reloadWorkspaceContext();
    }

    // // Traverses up or reads local root for CLAUDE.md
    // private loadClaudeMd() {
    //     const claudePath = path.join(this.projectRoot, "CLAUDE.md");
    //     if (fs.existsSync(claudePath)) {
    //         this.projectInstructions = fs.readFileSync(claudePath, "utf-8");
    //     } else {
    //         this.projectInstructions =
    //             "# Project Guidelines\nAdhere to clean code standards.";
    //     }
    // }
}
