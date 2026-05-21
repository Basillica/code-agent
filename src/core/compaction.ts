import { type Message } from "../state/session";
const OLLAMA_HOST = "http://127.0.0.1:11434/api/chat";
const MODEL_NAME = "gemma4:latest";

interface CompactionOptions {
    maxHistoryLength: number; // Max historical interactions to keep before sniping
    preserveRecentTurns: number; // Retain the last N turns of direct context
}

export function applySnipShaper(
    history: Message[],
    options: CompactionOptions = { maxHistoryLength: 10, preserveRecentTurns: 4 },
): Message[] {
    // If history is small, don't execute structural snip manipulations
    if (history.length <= options.maxHistoryLength) {
        return history;
    }

    console.log(
        `✂️  [Compaction Layer 2]: Conversation history length (${history.length}) exceeds budget. Sniping middle history frames...`,
    );

    // Anchor the absolute beginning tasks/decisions (The original setup context bounds)
    const anchorCount = 2;
    const anchors = history.slice(0, anchorCount);

    // Isolate the immediate fresh execution contexts
    const recentTurns = history.slice(-options.preserveRecentTurns);

    // Generate a non-destructive placeholder notification informing the model of the virtual projection clip boundary
    const summaryPlaceholder: Message = {
        role: "system",
        content: `[System Context Compaction Notice: ${history.length - (anchorCount + options.preserveRecentTurns)} intermediate tool iteration rounds have been deterministically omitted here via read-time virtual projection to optimize token memory constraints.]`,
    };

    // Construct the compacted array pipeline projection
    return [...anchors, summaryPlaceholder, ...recentTurns];
}

/**
 * Layer 5: Generative Auto-Compact
 * Takes intermediate message blocks, distills them using the model,
 * and anchors them using a SystemCompactBoundaryMessage.
 */
export async function applyGenerativeAutoCompact(
    history: Message[],
    threshold = 14,
): Promise<Message[]> {
    if (history.length < threshold) {
        return history;
    }

    console.log(
        `🧠 [Compaction Layer 5]: History critical mass hit. Spawning out-of-band distillation subagent...`,
    );

    // Isolate the middle segment of conversation history to squash
    const messagesToCompress = history.slice(2, -2);
    const systemAnchor = history.slice(0, 2);
    const immediateContext = history.slice(-2);

    const distillationPrompt = `
        You are an internal system context compression engine. 
        Review the following transcript of an engineering session. Output a highly dense, bulleted summary explaining:
        1. What architectural discoveries or file reads were made.
        2. What code was successfully modified or created.
        3. What problems remain unsolved.

        Be incredibly concise. Do not include introductory boilerplate.

        Transcript to compress:
        ${JSON.stringify(messagesToCompress)}
    `;

    try {
        const response = await fetch(OLLAMA_HOST, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: MODEL_NAME,
                messages: [{ role: "user", content: distillationPrompt }],
                stream: false,
                options: { temperature: 0.0 }, // Maximum precision
            }),
        });

        if (!response.ok) throw new Error("Compactor call failed");
        const data = await response.json();
        const summaryText = data.message.content.trim();

        // Wrap the distilled summary in the designated boundary tracking block
        const compactBoundaryMessage: Message = {
            role: "system",
            content: `### 📂 SystemCompactBoundaryMessage\nBelow is a compressed summary of prior actions in this session:\n${summaryText}`,
        };

        console.log(
            `✨ [Compaction Layer 5]: Successfully compressed active memory workspace data frames.`,
        );
        return [...systemAnchor, compactBoundaryMessage, ...immediateContext];
    } catch (err: any) {
        console.error(
            `⚠️ Auto-Compact execution failed, falling back to basic history:`,
            err.message,
        );
        return history;
    }
}
