import { PRISME_FORCE_READONLY } from "./config.js";

// Readonly mode tool sets
export const READONLY_TOOLS = new Set([
  "get_automation",
  "list_automations",
  "list_apps",
  "get_app",
  "search_events",
  "get_prisme_documentation",
  "lint_doc",
  "search_workspaces",
  "report_issue_or_feedback",
  "list_app_instances",
  "get_app_instance",
  "get_app_instance_config",
]);

export const WRITE_TOOLS = new Set([
  "create_automation",
  "update_automation",
  "delete_automation",
  "execute_automation",
  "push_workspace",
  "pull_workspace",
  "install_app_instance",
  "update_app_instance",
  "uninstall_app_instance",
  "update_app_instance_config",
  "publish_app",
  "unlock_workspace",
  "push_workspace_version",
  "pull_workspace_version",
]);

export function enforceReadonlyMode(toolName: string): void {
  if (PRISME_FORCE_READONLY && WRITE_TOOLS.has(toolName)) {
    throw new Error(
      `Tool "${toolName}" is not available in readonly mode. ` +
        `This MCP server is configured with PRISME_FORCE_READONLY=true. ` +
        `Readonly tools available: ${Array.from(READONLY_TOOLS).join(", ")}`
    );
  }
}

/**
 * Truncates JSON output if it exceeds 10,000 characters.
 * Returns an error response with the truncated content.
 */
export function truncateJsonOutput(
  data: any,
  context: string
): {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
} {
  const fullOutput = JSON.stringify(data, null, 2);
  const MAX_CHARS = 10000;

  // If output is within limits, return it normally
  if (fullOutput.length <= MAX_CHARS) {
    return {
      content: [{ type: "text", text: fullOutput }],
    };
  }

  // Output exceeds limits - truncate to MAX_CHARS
  const truncatedOutput = fullOutput.substring(0, MAX_CHARS);

  const errorMessage = `Output Size Limit Exceeded

The ${context} response is too large to display (${fullOutput.length.toLocaleString()} characters, limit: ${MAX_CHARS.toLocaleString()}).

To retrieve all results, please use pagination:
- Reduce the 'limit' parameter to fetch fewer documents per request
- Use 'page' parameter to retrieve results in chunks (search_events pages start at 0: page 0, 1, 2...)
- Use 'source' parameter to include only necessary fields
- Consider adding aggregations ('aggs') instead of retrieving all documents

TRUNCATED OUTPUT (First ${MAX_CHARS.toLocaleString()} characters):
${"-".repeat(70)}
${truncatedOutput}`;

  return {
    content: [{ type: "text", text: errorMessage }],
    isError: true,
  };
}
