import { z } from "zod";
import { queryLoop } from "../core/loop";
import { SessionContext } from "../state/session";

// export interface SubagentTaskArgs {
//     subtask_objective: string;
//     context_hint: string;
// }

export const SubagentTaskSchema = z.object({
    subtask_objective: z.string(),
    context_hint: z.string(),
});

export type SubagentTaskArgs = z.infer<typeof SubagentTaskSchema>;

export class SubagentOrchestrator {
    /**
     * Spawns an isolated sidechain session to handle noisy or exploratory subtasks.
     * Protects parent agent context frames from explosion.
     */
    public static async runSubtask(
        args: SubagentTaskArgs,
        projectRoot: string,
    ): Promise<string> {
        console.log(
            `\n🤖 [Subagent Spawn]: Initializing isolated subagent workspace runtime...`,
        );
        console.log(`🎯 Subtask Objective: "${args.subtask_objective}"`);

        // Create an entirely isolated session memory stack
        const subagentSession = new SessionContext(projectRoot);

        // Inject specialized context constraints directly into the subagent's playground memory
        subagentSession.appendMessage(
            "system",
            `
      You are an isolated Subagent worker. Your job is to execute a tightly scoped subtask.
      Context provided by parent agent: ${args.context_hint}
      When finished, summarize your findings concisely. Your final summary will be passed back to the lead engineer agent.
    `,
        );

        // Run the query loop on the sub-session.
        // We pass 'dontAsk' as the permission mode so the subagent can read files autonomously
        // without interrupting the main developer prompt loop, keeping it non-blocking.
        subagentSession.appendMessage("user", args.subtask_objective);
        await queryLoop(args.subtask_objective, subagentSession, "dontAsk");

        // Extract the final conversational states to parse the subagent's conclusion
        const lastMessage = subagentSession.history[subagentSession.history.length - 1];

        if (lastMessage && lastMessage.role === "assistant") {
            try {
                console.log(
                    lastMessage.content,
                    "lastMessage.contentlastMessage.contentlastMessage.content",
                );
                const parsed = JSON.parse(lastMessage.content);
                return (
                    parsed.final_summary ||
                    parsed.thought ||
                    "Subtask completed, but no explicit summary was provided."
                );
            } catch {
                return lastMessage.content;
            }
        }

        return "Subagent finished processing, but returned an empty structural execution frame.";
    }
}
