#!/usr/bin/env node

import { Command } from "commander";
import * as fs from "fs";
import * as readline from "readline";
import { type PermissionMode } from "./action/permissions";
import { queryLoop } from "./core/loop";
import { SessionContext } from "./state/session";

const program = new Command();

program
    .name("agent-code")
    .description(
        "Autonomous local developer agent harness powered by local LLMs via Ollama",
    )
    .version("1.0.0")
    .option(
        "-m, --mode <type>",
        "Graduated security permissions mode: default, acceptEdits, dontAsk",
        "dontAsk",
    )
    .option("-p, --prompt <string>", "Direct coding directive to process immediately")
    .parse(process.argv);

const options = program.opts();

async function interactivePromptLoop(session: SessionContext, mode: PermissionMode) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    const askQuestion = () => {
        rl.question(
            '\n🤖 [Agent CLI] Enter coding goal or task (or type "exit"): ',
            async (input) => {
                if (input.trim().toLowerCase() === "exit") {
                    console.log("👋 Session closed. Operational controls detached.");
                    rl.close();
                    process.exit(0);
                }

                if (input.trim()) {
                    // Disengage active prompt line interface temporarily while agent loop gains system loop context
                    rl.close();
                    session.appendMessage("user", input);

                    await queryLoop(input, session, mode);
                    // Spin interactive runtime parameters right back up on turn block resolution
                    interactivePromptLoop(session, mode);
                } else {
                    askQuestion();
                }
            },
        );
    };

    askQuestion();
}

async function main() {
    console.log("=====================================================================");
    console.log(
        "⚡ AGENTIC RUNTIME ENGINE ACTIVATED — LOCAL WORKSPACE HARNESS ONLINE ⚡",
    );
    console.log(
        `🔒 Security Trust Level Profile Configured As: [${options.mode.toUpperCase()}]`,
    );
    console.log("=====================================================================");

    const session = new SessionContext(process.cwd());
    const selectedMode = options.mode as PermissionMode;

    // Generate a mock log file to give the subagent something to read and process
    fs.writeFileSync(
        "server_debug.log",
        "Error code 503 raised at 04:00. Resolution: system patch required.\nAll subsequent systems healthy.",
        "utf-8",
    );

    const mcpManager = undefined;

    if (options.prompt) {
        console.log(`🎯 Immediate instruction detected: "${options.prompt}"`);
        await queryLoop(options.prompt, session, selectedMode, mcpManager);
        process.exit(0);
    } else {
        await interactivePromptLoop(session, selectedMode);
    }
}

main().catch(console.error);
