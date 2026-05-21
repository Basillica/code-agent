import { McpClientManager } from "../action/mcpClient";
import { PermissionGate, type PermissionMode } from "../action/permissions";
import { toolRegistry } from "../action/tools";
import type { SessionContext } from "../state/session";
import { AgentDashboard } from "../ui/dashboard";
import { applyGenerativeAutoCompact, applySnipShaper } from "./compaction";
import { CodebaseIndexer } from "./indexer";

const dashboard = new AgentDashboard();

const OLLAMA_HOST = "http://127.0.0.1:11434/api/chat";
const MODEL_NAME = "gemma4:latest";

interface AgentResponse {
    thought: string;
    tool_call?: {
        name: string;
        arguments: any;
    };
    task_completed: boolean;
    final_summary?: string;
}

export async function queryLoop(
    userPrompt: string,
    session: SessionContext,
    mode: PermissionMode = "default",
    mcpManager?: McpClientManager,
) {
    // session.appendMessage("user", userPrompt);
    session.reloadWorkspaceContext();
    const permissionGate = new PermissionGate(mode);
    // Generate the fast structural index of the project
    const indexData = CodebaseIndexer.scanWorkspace(process.cwd());

    const indexTextBlock = `
        === CURRENT WORKSPACE STRUCTURAL INDEX ===
        Discovered Code Files:
        ${indexData.fileTree.map((f) => `- ${f}`).join("\n")}

        Structural Declarations mapped across active code modules:
        ${Object.entries(indexData.structuralSignatures)
            .map(([file, sigs]) => `[${file}]:\n  ${sigs.join("\n  ")}`)
            .join("\n")}
    ==========================================
    `;

    let isRunning = true;
    let turns = 0;
    const MAX_TURNS = 50;

    let externalMcpToolsText = "";
    if (mcpManager) {
        const mcpTools = await mcpManager.getAvailableMcpTools();
        externalMcpToolsText = mcpTools
            .map(
                (t: any) =>
                    `- MCP[${t.name}]: ${t.description}. Schema: ${JSON.stringify(t.inputSchema)}`,
            )
            .join("\n");
    }

    const systemPrompt = `
    You are an autonomous engineering agent executing tasks in a local workspace.
    Current Workspace Status: ${indexTextBlock}

    Current Project Instructions and Style Guidelines (from CLAUDE.md):
    ${session.projectInstructions}

    Accumulated Project Memory & History: ${session.autoMemory}

    You operate in a strict step-by-step loop: Reason, Call Tool if needed, Observe outcome, Repeat.
    Available tools:
    ${Object.values(toolRegistry)
        .map(
            (t) =>
                `- ${t.name}: ${t.description}. Schema: ${JSON.stringify(t.input_schema)}`,
        )
        .join("\n")}
    ${externalMcpToolsText}

    CRITICAL EXECUTION POLICIES:
    1. Use dedicated tools ('glob', 'grep', 'read_file', 'edit_file') to find and edit code files.
    2. Use the 'bash' tool ONLY to run commands like database migrations, installing packages, or testing code. Never run interactive background tasks like 'runserver' that block indefinitely.
    3. Always think step-by-step and use tools iteratively to explore the codebase and make incremental changes. Don't try to do everything in one turn.
    4. If you are unsure about the workspace state, use the 'glob' and 'read_file' tools to gather more information before making edits.
    5. Follow the project guidelines from CLAUDE.md closely to match the coding style and architectural preferences.
    6. If you complete the task, respond with {"task_completed": true, "final_summary": "your summary here"} to signal successful completion.
    7. If you need to ask the user for clarification or permission, respond with {"tool_call": {"name": "null", "arguments": {"question": "your question here"}}} and wait for the user's response in the next turn.
    8. Always return a JSON object matching the specified schema in every response, even if no tool calls are needed. This ensures consistent communication with the system.

    CRITICAL: You must reply ONLY with a single JSON object matching this schema. Do not include markdown code block formatting (like \`\`\`json) outside the object. Just return raw JSON.

    Schema:
    {
    "thought": "Your internal logic planning step",
    "tool_call": {
        "name": "tool_name_here_or_null",
        "arguments": {}
    },
    "task_completed": false,
    "final_summary": "Describe final result only if task_completed is true"
    }
    `;

    while (isRunning && turns < MAX_TURNS) {
        turns++;
        console.log(`\n🔄 [Turn ${turns}] Compiling history & context...`);

        // --- CONTEXT ENGINEERING LAYER INTERCEPTORS ---
        // First apply Generative Layer 5 if history is bloated
        session.history = await applyGenerativeAutoCompact(session.history, 10);
        const optimizedHistory = applySnipShaper(session.history, {
            maxHistoryLength: 38, // 8
            preserveRecentTurns: 4,
        });

        // Prepare payload for Ollama
        const messagesPayload = [
            { role: "system", content: systemPrompt },
            ...optimizedHistory,
        ];

        console.log(`🧠 Querying local model (${MODEL_NAME}) via Ollama...`);

        // Note: This is where Layer 1-5 Compaction (Snip, Microcompact, etc.) intercepts 'session.history'

        console.log(`🧠 Querying reasoning model...`);

        try {
            const response = await fetch(OLLAMA_HOST, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    model: MODEL_NAME,
                    messages: messagesPayload,
                    stream: false,
                    format: "json", // Forces Ollama to strictly output valid JSON
                    options: {
                        temperature: 0.1, // Low temperature for high deterministic compliance
                    },
                }),
            });

            if (!response.ok) {
                throw new Error(`Ollama HTTP Error: ${response.statusText}`);
            }

            const data = await response.json();
            const rawText = data.message.content.trim();
            const agentDecision: AgentResponse = JSON.parse(rawText);

            console.log(`\n💭 Agent Thought: ${agentDecision.thought}`);
            session.appendMessage("assistant", rawText);

            // Check for completion exit flag
            if (agentDecision.task_completed) {
                console.log(
                    `✅ Task marked completed! Summary: ${agentDecision.final_summary}`,
                );
                isRunning = false;
                break;
            }

            // Action Layer execution logic
            if (
                agentDecision.tool_call &&
                agentDecision.tool_call.name !== "null" &&
                agentDecision.tool_call.name
            ) {
                const { name, arguments: toolArgs } = agentDecision.tool_call;
                if (toolRegistry[name]) {
                    const isAuthorized = await permissionGate.checkPermission(
                        name,
                        toolArgs,
                    );
                    if (!isAuthorized) {
                        session.appendMessage(
                            "system",
                            `User rejected execution authorization context for tool '${name}'.`,
                        );
                        continue;
                    }

                    console.log(`🏃 Executing internal tool: ${name}`);
                    const result = await toolRegistry[name].execute(toolArgs);
                    session.appendMessage(
                        "system",
                        `Observation from internal tool '${name}':\n${result}`,
                    );
                } else if (mcpManager) {
                    const isAuthorized = await permissionGate.checkPermission(
                        name,
                        toolArgs,
                    );
                    if (!isAuthorized) {
                        session.appendMessage(
                            "system",
                            `User rejected execution authorization context for MCP tool '${name}'.`,
                        );
                        continue;
                    }
                    console.log(
                        `🏃 Executing external MCP tool bridge connection: ${name}`,
                    );
                    const result = await mcpManager.executeMcpTool(name, toolArgs);
                    session.appendMessage(
                        "system",
                        `Observation from MCP tool '${name}':\n${result}`,
                    );
                } else {
                    session.appendMessage(
                        "system",
                        `Error: Tool '${name}' cannot be found in runtime registries.`,
                    );
                }
            } else {
                console.log(`⚠️ Agent did not request any tool execution this turn.`);
            }
        } catch (error: any) {
            console.error(`💥 Error encountered during reasoning loop:`, error.message);
            isRunning = false;
        }
    }
    if (turns >= MAX_TURNS) {
        console.log(`🛑 Reached safety ceiling maximum limit of ${MAX_TURNS} turns.`);
    }
}

async function runAgentWorkflow(userPrompt: string) {
    dashboard.startTask(userPrompt);

    let taskCompleted = false;

    while (!taskCompleted) {
        // 1. Send conversation history to Ollama / Gemma 4
        // (Let's pretend the model returns a tool call intent here)
        const toolCall = {
            name: "bash",
            arguments: { command: "python manage.py migrate" },
        };

        // 2. Update our beautiful status line before executing
        dashboard.updateStatus(toolCall.name, toolCall.arguments.command);

        // 3. Execute the tool dynamically
        let tool = toolRegistry[toolCall.name];
        if (!tool) {
            dashboard.failTask(
                `Requested tool '${toolCall.name}' not found in registry.`,
            );
            return;
        }

        const result = await tool.execute(toolCall.arguments);

        // 4. If the tool ran a verification or hit a success checkpoint, flash it cleanly
        if (result.includes("healthy") || result.includes("Success")) {
            dashboard.logVerification(
                `Step Checkpoint: ${toolCall.arguments.command} executed flawlessly.`,
            );
        }

        // Break loop once model returns final answer text instead of tool calls
        taskCompleted = true;
    }

    dashboard.completeTask();
}
