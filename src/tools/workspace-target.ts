import type { PrismeApiClient, WorkspaceSearchResult } from "../api-client.js";
import {
  PRISME_WORKSPACE_ID,
  defaultEnvironmentName,
  resolveWorkspaceAndEnvironment,
} from "../config.js";
import { tools } from "./definitions.js";

/**
 * A workspace-scoped tool takes one `workspace` argument: the workspace slug
 * or its id. This module turns it into a workspace id before the tool runs.
 *
 * The platform resolves a `slug:<slug>` path segment on some routes only, and
 * a slug cannot be told from an id by its shape, so the value is looked up
 * against the workspaces list of the target environment:
 *   - a workspace has this id            -> that workspace (an id always wins,
 *                                           it cannot be chosen by a user);
 *   - else a workspace has this slug     -> that workspace;
 *   - else                               -> sent as an id, and a 403/404 from
 *                                           the API is reported as "workspace
 *                                           not found" (see explainFailure).
 * A `slug:` prefix forces the slug reading.
 */

const SLUG_PREFIX = "slug:";
const CACHE_TTL_MS = 60_000;

// Tool name -> whether its schema requires `workspace`.
const WORKSPACE_TOOLS = new Map<string, boolean>();
for (const tool of tools) {
  const property = (tool.inputSchema.properties as Record<string, any> | undefined)
    ?.workspace;
  if (property?.type === "string") {
    WORKSPACE_TOOLS.set(
      tool.name,
      ((tool.inputSchema.required as string[] | undefined) ?? []).includes(
        "workspace"
      )
    );
  }
}

export interface WorkspaceTarget {
  /** Tool arguments, with `workspaceId` holding the resolved workspace id. */
  args: any;
  /** Appended to the tool result when a deprecated argument was used. */
  notice?: string;
  /** Turns an API failure into a "workspace not found" error when it is one. */
  explainFailure: (error: unknown) => unknown;
}

const cache = new Map<string, { id: string; expires: number }>();

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : undefined;
}

function searchHint(environmentLabel: string): string {
  return (
    `Call search_workspaces (environment: "${environmentLabel}") to find the workspace, ` +
    `then pass its slug or its id as "workspace".`
  );
}

async function findWorkspaces(
  apiClient: PrismeApiClient,
  filter: { slug: string } | { ids: string },
  apiUrl: string,
  environment: string | undefined
): Promise<WorkspaceSearchResult[]> {
  try {
    const found = await apiClient.searchWorkspaces(
      { ...filter, limit: 2 },
      apiUrl,
      environment
    );
    return Array.isArray(found) ? found : [];
  } catch (error) {
    // An HTTP refusal other than 401 only means the lookup gave nothing: the
    // tool call itself decides. A rejected token or a network failure is the
    // real problem, so report it as it is.
    const status = (error as any)?.response?.status;
    if (status && status !== 401) {
      return [];
    }
    throw error;
  }
}

export async function resolveWorkspaceTarget(
  toolName: string,
  rawArgs: any,
  apiClient: PrismeApiClient
): Promise<WorkspaceTarget> {
  const passthrough: WorkspaceTarget = {
    args: rawArgs,
    explainFailure: (error) => error,
  };
  if (!WORKSPACE_TOOLS.has(toolName) || !rawArgs || typeof rawArgs !== "object") {
    return passthrough;
  }

  const { workspace, workspaceId, workspaceName, ...rest } = rawArgs;
  if (workspace !== undefined && typeof workspace !== "string") {
    throw new Error(`"workspace" must be a string: the workspace slug or its id.`);
  }

  // `workspaceId` and `workspaceName` are the arguments of earlier versions.
  // They are read the same way as `workspace`, and reported as deprecated.
  const legacyId = nonEmptyString(workspaceId);
  const legacyName = nonEmptyString(workspaceName);
  const ref = nonEmptyString(workspace) ?? legacyId ?? legacyName;
  const usedLegacy = !nonEmptyString(workspace) && ref !== undefined;
  const notice =
    workspaceId !== undefined || workspaceName !== undefined
      ? `Note: "workspaceId" and "workspaceName" are deprecated and will be removed. ` +
        `Pass "workspace" (the workspace slug or its id) instead.`
      : undefined;

  const { apiUrl, environment } = resolveWorkspaceAndEnvironment({
    environment: rest.environment,
  });
  const environmentLabel = rest.environment ?? defaultEnvironmentName ?? "default";

  if (!ref) {
    if (!WORKSPACE_TOOLS.get(toolName)) {
      return { ...passthrough, args: rest, notice };
    }
    if (PRISME_WORKSPACE_ID) {
      return { ...passthrough, args: { ...rest, workspaceId: PRISME_WORKSPACE_ID }, notice };
    }
    throw new Error(
      `Missing "workspace": pass the workspace slug or its id. ${searchHint(environmentLabel)}`
    );
  }

  const cacheKey = `${apiUrl}\n${ref}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return { ...passthrough, args: { ...rest, workspaceId: cached.id }, notice };
  }

  const forcedSlug = ref.startsWith(SLUG_PREFIX);
  const value = forcedSlug ? ref.slice(SLUG_PREFIX.length) : ref;
  const [byId, bySlug] = await Promise.all([
    forcedSlug
      ? Promise.resolve([])
      : findWorkspaces(apiClient, { ids: value }, apiUrl, environment),
    findWorkspaces(apiClient, { slug: value }, apiUrl, environment),
  ]);
  const id =
    byId.find((found) => found.id === value)?.id ??
    bySlug.find((found) => found.slug === value)?.id;

  if (id) {
    cache.set(cacheKey, { id, expires: Date.now() + CACHE_TTL_MS });
    return { ...passthrough, args: { ...rest, workspaceId: id }, notice };
  }

  const legacyNameHint =
    usedLegacy && !legacyId
      ? ` "workspaceName" no longer resolves configured aliases: it is read as a workspace slug or id.`
      : "";

  if (forcedSlug) {
    throw new Error(
      `Workspace not found: no workspace visible to your token has the slug "${value}" ` +
        `in environment "${environmentLabel}".${legacyNameHint} ${searchHint(environmentLabel)}`
    );
  }

  // Neither a listed id nor a listed slug. The list only holds the workspaces
  // the token can read, and some calls are allowed without that right, so the
  // value is still tried as an id.
  return {
    args: { ...rest, workspaceId: value },
    notice,
    explainFailure: (error) => {
      const response = (error as any)?.response;
      if (!response || ![403, 404].includes(response.status)) {
        return error;
      }
      return new Error(
        `Workspace not found: "${value}" matches no workspace slug and no workspace id ` +
          `visible to your token in environment "${environmentLabel}". It was sent as a workspace id ` +
          `and the API answered ${response.status}: ${JSON.stringify(response.data ?? null).slice(0, 300)}.` +
          `${legacyNameHint} ${searchHint(environmentLabel)}`
      );
    },
  };
}
