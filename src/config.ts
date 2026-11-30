import dotenv from "dotenv";
import {
  getConfigDir,
  loadTopologySync,
  loadCredentialsSync,
} from "./auth/persist.js";
import {
  noEnvironmentSelectedError,
  pickDefaultEnvironment,
  unknownEnvironmentError,
  type EnvironmentTarget,
} from "./environments.js";

// Load environment variables
dotenv.config();

// Environment variable exports
export const PRISME_FORCE_READONLY = process.env.PRISME_FORCE_READONLY === "true";
// Disable feedback/reporting tools (these communicate with Prisme.ai servers)
export const PRISME_DISABLE_FEEDBACK_TOOLS = process.env.PRISME_DISABLE_FEEDBACK_TOOLS === "true";
const PRISME_WORKSPACES = process.env.PRISME_WORKSPACES;
const PRISME_DEFAULT_ENVIRONMENT = process.env.PRISME_DEFAULT_ENVIRONMENT;

// Static single-environment mode (no config dir). PRISME_API_KEY only ever goes
// to the URL set next to it: there is no built-in URL to fall back to.
const STATIC_API_KEY = process.env.PRISME_API_KEY;
const STATIC_API_URL = process.env.PRISME_API_BASE_URL;
const STATIC_WORKSPACE_ID = process.env.PRISME_WORKSPACE_ID;

// Type definitions
export interface WorkspaceMapping {
  [name: string]: string;
}

export interface EnvironmentConfig {
  apiUrl: string;
  apiKey?: string;
  workspaces?: WorkspaceMapping;
  default?: boolean;
  // Studio origin, used to derive the token-creation URL (<studio>/settings/tokens).
  studioUrl?: string;
  // Absolute path to a PEM CA bundle, equivalent to NODE_EXTRA_CA_CERTS for this environment.
  nodeExtraCaCerts?: string;
}

export interface EnvironmentsConfig {
  [environmentName: string]: EnvironmentConfig;
}

export interface WorkspaceResolutionParams {
  workspaceId?: string;
  workspaceName?: string;
  environment?: string;
}

export interface WorkspaceResolutionResult {
  workspaceId: string;
  apiUrl: string;
  environment?: string;
  source: "parameter" | "environment" | "named" | "default";
}

/** Last valid read of config.json and credentials.json (see refreshEnvironments). */
export const environmentsConfig: EnvironmentsConfig = {};

// Default environment of that same read.
let defaultEnvironmentName: string | undefined;

function validateEnvironments(parsed: any): EnvironmentsConfig {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Environments config must be a JSON object");
  }

  for (const [envName, envConfig] of Object.entries(parsed)) {
    const config = envConfig as any;

    if (typeof config !== "object" || config === null) {
      throw new Error(`Environment "${envName}" must be an object`);
    }

    if (typeof config.apiUrl !== "string") {
      throw new Error(`Environment "${envName}" must have an "apiUrl" string`);
    }

    if (config.apiKey !== undefined && typeof config.apiKey !== "string") {
      throw new Error(`Environment "${envName}" apiKey must be a string if provided`);
    }

    if (config.studioUrl !== undefined && typeof config.studioUrl !== "string") {
      throw new Error(`Environment "${envName}" studioUrl must be a string if provided`);
    }

    if (
      config.nodeExtraCaCerts !== undefined &&
      typeof config.nodeExtraCaCerts !== "string"
    ) {
      throw new Error(
        `Environment "${envName}" nodeExtraCaCerts must be a string if provided`
      );
    }

    // workspaces is optional
    if (config.workspaces !== undefined) {
      if (
        typeof config.workspaces !== "object" ||
        config.workspaces === null ||
        Array.isArray(config.workspaces)
      ) {
        throw new Error(`Environment "${envName}" workspaces must be an object if provided`);
      }

      for (const [wsName, wsId] of Object.entries(config.workspaces)) {
        if (typeof wsId !== "string") {
          throw new Error(`Workspace ID for "${envName}.${wsName}" must be a string`);
        }
      }
    }
  }

  return parsed as EnvironmentsConfig;
}

let lastSummary = "";

/**
 * Align the in-memory environments with config.json and credentials.json.
 * URLs, tokens and the default are replaced together, so a change made by the
 * `set-token` / `remove-env` CLI applies to the next call without a restart,
 * and a token is never paired with the URL of an earlier configuration.
 *
 * Only registered environments are loaded: the URLs shipped in
 * config/default-environments.json are a catalog (see environments.ts). When
 * config.json cannot be read, the last valid state is kept as a whole.
 */
export function refreshEnvironments(): void {
  let environments: EnvironmentsConfig = {};
  let declaredDefault: string | undefined;
  try {
    const topology = loadTopologySync();
    if (topology) {
      environments = validateEnvironments(topology.environments);
      declaredDefault = topology.defaultEnvironment;
    }
  } catch (error) {
    console.error(
      `Warning: invalid config.json in ${getConfigDir()}: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
    return;
  }

  const credentials = loadCredentialsSync();
  for (const name of Object.keys(environmentsConfig)) {
    delete environmentsConfig[name];
  }
  for (const [name, env] of Object.entries(environments)) {
    const token = credentials[name]?.token;
    environmentsConfig[name] = { ...env, ...(token ? { apiKey: token } : {}) };
  }
  defaultEnvironmentName = pickDefaultEnvironment(
    environmentsConfig,
    declaredDefault,
    PRISME_DEFAULT_ENVIRONMENT
  );

  const names = Object.keys(environmentsConfig);
  const summary = names.length
    ? `Loaded ${names.length} environments: ${names.join(", ")}` +
      (defaultEnvironmentName ? ` (default: ${defaultEnvironmentName})` : " (no default)")
    : "";
  if (summary && summary !== lastSummary) {
    console.error(summary);
    const flagged = names.filter((name) => environmentsConfig[name].default === true);
    if (flagged.length > 1) {
      console.error(
        `Warning: Multiple environments marked as default (${flagged.join(", ")}). Using "${defaultEnvironmentName}"`
      );
    }
  }
  lastSummary = summary;
}

refreshEnvironments();

// Parse PRISME_WORKSPACES flat workspace-name mappings.
// They belong to the static mode: an environment has its own `workspaces`.
let staticWorkspaces: WorkspaceMapping = {};
if (PRISME_WORKSPACES) {
  try {
    const parsed = JSON.parse(PRISME_WORKSPACES);

    // Validate format: object with string keys and values
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("Must be a JSON object");
    }

    for (const [name, id] of Object.entries(parsed)) {
      if (typeof name !== "string" || typeof id !== "string") {
        throw new Error("Keys and values must be strings");
      }
    }

    staticWorkspaces = parsed;
    console.error(
      `Loaded ${
        Object.keys(staticWorkspaces).length
      } workspace mappings: ${Object.keys(staticWorkspaces).join(", ")}`
    );
  } catch (error) {
    console.error(
      "Error: PRISME_WORKSPACES must be valid JSON object mapping names to IDs"
    );
    console.error('Example: {"prod":"wks_123","staging":"wks_456"}');
    console.error(
      `Details: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

// The server intentionally starts even with no environments/tokens configured:
// `set-token` / `set_token` register credentials while it runs.
if (Object.keys(environmentsConfig).length === 0 && !STATIC_API_URL) {
  console.error(
    `Warning: no environments configured. Register one with the set-token CLI ` +
      `(config dir: ${getConfigDir()}).`
  );
}

// Name of the current default environment (live binding)
export { defaultEnvironmentName };

/** Workspace used when a call gives none: the default environment's first one, else PRISME_WORKSPACE_ID. */
export function defaultWorkspaceId(): string | undefined {
  const defaultEnv = defaultEnvironmentName
    ? environmentsConfig[defaultEnvironmentName]
    : undefined;
  return Object.values(defaultEnv?.workspaces ?? {})[0] || STATIC_WORKSPACE_ID || undefined;
}

/**
 * Decide where a call goes. This is the only place that does: every request
 * takes its URL, token and CA bundle from the returned target. It reads the
 * configuration again on each call and throws, before anything is sent, when
 * the named environment is unknown or when none is named and there is neither
 * a default environment nor PRISME_API_BASE_URL.
 */
export function resolveTarget(environment?: string): EnvironmentTarget {
  refreshEnvironments();
  const context = { scriptPath: process.argv[1], configDir: getConfigDir() };
  const available = Object.keys(environmentsConfig);

  const name = environment || defaultEnvironmentName;
  if (name) {
    if (!available.includes(name)) {
      throw unknownEnvironmentError(name, available, context);
    }
    const { apiUrl, apiKey, studioUrl, nodeExtraCaCerts, workspaces } = environmentsConfig[name];
    return { environment: name, apiUrl, apiKey, studioUrl, nodeExtraCaCerts, workspaces };
  }
  if (STATIC_API_URL) {
    return { apiUrl: STATIC_API_URL, apiKey: STATIC_API_KEY };
  }
  throw noEnvironmentSelectedError(available, context, Boolean(STATIC_API_KEY));
}

// Workspace and environment resolution helper
export function resolveWorkspaceAndEnvironment(
  params: WorkspaceResolutionParams
): WorkspaceResolutionResult {
  // The environment first (named, default or static), then a workspace in it:
  // workspaceId parameter > workspaceName > default workspace.
  const target = resolveTarget(params.environment);
  const { apiUrl, environment } = target;

  // 1. Direct workspaceId parameter
  if (params.workspaceId) {
    return { workspaceId: params.workspaceId, apiUrl, environment, source: "parameter" };
  }

  // 2. workspaceName, from the environment's own mappings
  if (params.workspaceName) {
    const workspaceId = target.workspaces?.[params.workspaceName];
    if (workspaceId) {
      return { workspaceId, apiUrl, environment, source: "environment" };
    }
    if (params.environment) {
      throw new Error(
        target.workspaces
          ? `Unknown workspace name: "${params.workspaceName}" in environment "${params.environment}". ` +
            `Provide a valid workspaceName or use workspaceId directly.`
          : `Environment "${params.environment}" has no workspace mappings configured. ` +
            `Provide workspaceId directly instead of workspaceName.`
      );
    }
    // Flat PRISME_WORKSPACES mappings only describe the static target.
    const staticId = environment ? undefined : staticWorkspaces[params.workspaceName];
    if (!staticId) {
      throw new Error(
        `Unknown workspace name: "${params.workspaceName}". ` +
          `Provide a valid workspaceName or use workspaceId directly.`
      );
    }
    return { workspaceId: staticId, apiUrl, environment, source: "named" };
  }

  // 3. Just environment. It's OK if no workspace is configured: some tools
  // (get_app, search_workspaces, create_workspace, list_apps without
  // workspaceName) only need the API URL.
  if (params.environment) {
    const workspaceId =
      Object.values(target.workspaces ?? {})[0] || defaultWorkspaceId() || "";
    return { workspaceId, apiUrl, environment, source: "environment" };
  }

  // 4. Neither: the default workspace
  const workspaceId = defaultWorkspaceId();
  if (!workspaceId) {
    throw new Error(
      `No default workspace configured. ` +
        `Please provide workspaceId, workspaceName, or environment parameter.`
    );
  }
  return { workspaceId, apiUrl, environment, source: "default" };
}
