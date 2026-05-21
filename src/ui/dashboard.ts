import ora from "ora";

export class AgentDashboard {
    private spinner = ora({ text: "Agent initialization...", color: "cyan" });

    public startTask(taskDescription: string) {
        console.log(`\n🚀 [Agent Objective]: ${taskDescription}\n`);
        this.spinner.start("Initializing reasoning engine...");
    }

    public updateStatus(toolName: string, detail: string) {
        // Dynamically update the spinner text based on what tool the agent is firing
        this.spinner.text = `🔧 Executing [${toolName}] -> ${detail}`;
    }

    public logVerification(message: string) {
        // Temporarily pause the spinner to log a clean success checkpoint
        this.spinner.stop();
        console.log(`✨ ${message}`);
        this.spinner.start();
    }

    public failTask(reason: string) {
        this.spinner.fail(`Agent encountered an issue: ${reason}`);
    }

    public completeTask() {
        this.spinner.succeed("Objective achieved successfully! Codebase is ready.");
    }
}
