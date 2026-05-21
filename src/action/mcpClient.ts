import { Client, StdioClientTransport } from "@modelcontextprotocol/client";

export class McpClientManager {
    private client: Client;
    private transport: StdioClientTransport;

    constructor(serverModulePath: string, serverArgs: string[] = []) {
        // Instantiate our official protocol client adapter
        this.client = new Client(
            { name: "agentic-harness-client", version: "1.0.0" },
            { capabilities: {} },
        );

        // Establish process boundaries for the targeted local child process server node
        this.transport = new StdioClientTransport({
            command: "node",
            args: [serverModulePath, ...serverArgs],
        });
    }

    public async connectServer() {
        console.log(`🔌 Initializing connection to external MCP Server process...`);
        await this.client.connect(this.transport);
        console.log(`✅ MCP Server connection established successfully.`);
    }

    // Queries the child server to discover what custom capabilities it possesses
    public async getAvailableMcpTools() {
        const response = await this.client.listTools();
        return response.tools || [];
    }

    // Routes an authorized tool request from the agent directly to the MCP execution bridge
    public async executeMcpTool(name: string, args: any) {
        try {
            const result = await this.client.callTool({
                name,
                arguments: args,
            });
            return JSON.stringify(result.content);
        } catch (err: any) {
            return `Error executing MCP tool: ${err.message}`;
        }
    }

    public async shutdown() {
        await this.client.close();
    }
}
