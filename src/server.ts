import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { PrismeApiClient } from "./api-client.js";
import {
  PRISME_DISABLE_FEEDBACK_TOOLS,
  environmentsConfig,
  defaultEnvironmentName,
  defaultWorkspaceId,
  resolveTarget,
} from "./config.js";
import { getConfigDir } from "./auth/persist.js";
import { tools } from "./tools/definitions.js";
import { handleToolCall } from "./tools/handlers.js";

export async function startServer(): Promise<void> {
  const apiClient = new PrismeApiClient({
    workspaceId: defaultWorkspaceId() ?? "",
    resolveTarget,
    serverScriptPath: process.argv[1],
    configDir: getConfigDir(),
  });

  // Create MCP server
  const server = new Server(
    {
      name: "prisme-ai-builder",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Feedback-related tool names (these communicate with Prisme.ai servers)
  const FEEDBACK_TOOL_NAMES = [
    "report_issue_or_feedback",
    "update_report",
    "get_reports",
  ];

  // Register tool list handler
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    // Filter out feedback tools if disabled
    const availableTools = PRISME_DISABLE_FEEDBACK_TOOLS
      ? tools.filter((tool) => !FEEDBACK_TOOL_NAMES.includes(tool.name))
      : tools;
    return { tools: availableTools };
  });

  // Register tool call handler
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    // Block feedback tools if disabled
    if (PRISME_DISABLE_FEEDBACK_TOOLS && FEEDBACK_TOOL_NAMES.includes(name)) {
      return {
        content: [
          {
            type: "text",
            text: `Tool "${name}" is disabled. Feedback reporting tools are disabled via PRISME_DISABLE_FEEDBACK_TOOLS setting.`,
          },
        ],
        isError: true,
      };
    }

    try {
      return await handleToolCall(name, args, apiClient);
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      const axiosError = error as any;

      // Check for workspace/environment resolution errors
      if (
        errorMessage.includes("Unknown workspace name") ||
        errorMessage.includes("Unknown environment")
      ) {
        return {
          content: [
            {
              type: "text",
              text: `Resolution Error: ${errorMessage}`,
            },
          ],
          isError: true,
        };
      }

      // Check for readonly mode violations
      if (errorMessage.includes("readonly mode")) {
        return {
          content: [
            {
              type: "text",
              text: `Access Denied: ${errorMessage}`,
            },
          ],
          isError: true,
        };
      }

      // Include API error details if available
      if (axiosError.response) {
        // Name the environment this call used, not the default one: a token
        // re-registered under another name would be sent to that other host.
        const named = (args as { environment?: string } | undefined)?.environment;
        const rejectedEnvironment =
          named && Object.keys(environmentsConfig).includes(named)
            ? named
            : defaultEnvironmentName;
        const expiredHint =
          axiosError.response.status === 401
            ? `\n\nThe stored token was rejected (expired or revoked). Recommended: re-register it WITHOUT exposing it in this chat — run the next line in your own terminal as one shell command (copy it exactly; do not insert line breaks inside quoted paths). The CLI prompts for the token, the Prisme API and Studio URLs, and an optional NODE_EXTRA_CA_CERTS PEM path:\n\n   node "${process.argv[1]}" set-token ${rejectedEnvironment ?? "<environment>"} --config-dir "${getConfigDir()}"\n\nThen re-run your request. (You can instead paste a fresh token for me to register with the \`set_token\` tool, but it would be sent to the LLM provider.)`
            : "";
        return {
          content: [
            {
              type: "text",
              text: `API Error: ${axiosError.response.status} - ${JSON.stringify(
                axiosError.response.data,
                null,
                2
              )}${expiredHint}`,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `Error: ${errorMessage}`,
          },
        ],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Prisme.ai Builder MCP server running on stdio");
}
