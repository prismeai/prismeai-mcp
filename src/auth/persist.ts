import { promises as fs, existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join, resolve, sep } from "path";

export const CONFIG_FILE = "config.json";
export const CREDENTIALS_FILE = "credentials.json";

export interface StoredEnvironment {
  apiUrl: string;
  studioUrl?: string;
  /** Absolute path to a PEM CA bundle, with NODE_EXTRA_CA_CERTS semantics. */
  nodeExtraCaCerts?: string;
  workspaces?: Record<string, string>;
  default?: boolean;
}

export interface StoredTopology {
  environments: Record<string, StoredEnvironment>;
  defaultEnvironment?: string;
}

export interface StoredCredential {
  token: string;
  updatedAt?: string;
}

export type StoredCredentials = Record<string, StoredCredential>;

/**
 * Resolve the directory where the MCP persists its config + credentials.
 *
 * Plugins set PRISME_CONFIG_DIR to the host's per-plugin data directory
 * (${PLUGIN_DATA} in Codex, ${CLAUDE_PLUGIN_DATA} in Claude Code). When a
 * variable is unset — or was not expanded by the host (still contains "${") —
 * fall back to a stable per-user directory so manual `node build/index.js`
 * runs keep working.
 */
export function getConfigDir(): string {
  return configDirFromEnv() ?? homeConfigDir();
}

/** The directory set by the host through PRISME_CONFIG_DIR / PRISME_CLAUDE_CONFIG_DIR, if any. */
export function configDirFromEnv(): string | undefined {
  const fromEnv = process.env.PRISME_CONFIG_DIR;
  if (fromEnv && !fromEnv.includes("${")) {
    return fromEnv;
  }
  const fromClaudeEnv = process.env.PRISME_CLAUDE_CONFIG_DIR;
  if (fromClaudeEnv && !fromClaudeEnv.includes("${")) {
    return fromClaudeEnv;
  }
  return undefined;
}

export function homeConfigDir(): string {
  return join(homedir(), ".prisme-ai-mcp");
}

/**
 * Claude Code runs the plugin from
 *   <claude>/plugins/cache/<marketplace>/<plugin>/<version>/build/index.js
 * and passes it <claude>/plugins/data/<plugin>-<marketplace> as
 * CLAUDE_PLUGIN_DATA (the "plugin@marketplace" id with other characters
 * replaced by "-"). A `set-token` started from the user's own terminal has no
 * such variable, so derive the directory from the script path instead of
 * writing to ~/.prisme-ai-mcp, which that server never reads. Only an existing
 * directory is returned: a wrong guess must not create one.
 */
export function claudePluginDataDir(scriptPath: string | undefined): string | undefined {
  if (!scriptPath) return undefined;
  const parts = resolve(scriptPath).split(sep);
  const cache = parts.lastIndexOf("cache");
  if (cache < 1 || parts[cache - 1] !== "plugins" || parts.length < cache + 6) {
    return undefined;
  }
  const marketplace = parts[cache + 1];
  const plugin = parts[cache + 2];
  const id = `${plugin}@${marketplace}`.replace(/[^a-zA-Z0-9_-]/g, "-");
  const dir = [...parts.slice(0, cache), "data", id].join(sep);
  return existsSync(dir) ? dir : undefined;
}

function readJsonSync<T>(path: string): T | undefined {
  let raw: string;
  try {
    raw = readFileSync(path, "utf-8");
  } catch (err: any) {
    if (err.code === "ENOENT") return undefined;
    throw err;
  }
  return JSON.parse(raw) as T;
}

/** Read the environment topology from <configDir>/config.json (sync, startup). */
export function loadTopologySync(): StoredTopology | undefined {
  const topology = readJsonSync<StoredTopology>(join(getConfigDir(), CONFIG_FILE));
  if (topology && (typeof topology.environments !== "object" || topology.environments === null)) {
    throw new Error(`${CONFIG_FILE} must contain an "environments" object`);
  }
  return topology;
}

/** Read stored tokens from <configDir>/credentials.json (sync, startup). */
export function loadCredentialsSync(): StoredCredentials {
  try {
    return readJsonSync<StoredCredentials>(join(getConfigDir(), CREDENTIALS_FILE)) ?? {};
  } catch (err) {
    console.error(
      `Warning: could not read ${CREDENTIALS_FILE}: ${err instanceof Error ? err.message : String(err)}`
    );
    return {};
  }
}

async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  await fs.mkdir(getConfigDir(), { recursive: true });
  const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  await fs.rename(tmpPath, path);
}

/**
 * Persist (or rotate) the API token for one environment in credentials.json.
 * Returns the path written. File mode is 600.
 */
export async function persistToken(environment: string, token: string): Promise<string> {
  const path = join(getConfigDir(), CREDENTIALS_FILE);
  let creds: StoredCredentials = {};
  try {
    creds = readJsonSync<StoredCredentials>(path) ?? {};
  } catch {
    // Corrupt credentials file: rewrite it from scratch.
  }
  creds[environment] = { token, updatedAt: new Date().toISOString() };
  await writeJsonAtomic(path, creds);
  return path;
}

/**
 * Remove the token of one environment from credentials.json.
 * Returns false when no token was stored for it.
 */
export async function removeToken(environment: string): Promise<boolean> {
  const path = join(getConfigDir(), CREDENTIALS_FILE);
  const creds = readJsonSync<StoredCredentials>(path);
  if (!creds || !(environment in creds)) return false;
  delete creds[environment];
  await writeJsonAtomic(path, creds);
  return true;
}

/**
 * Persist the environment topology (no tokens) to config.json.
 * Returns the path written.
 */
export async function persistTopology(topology: StoredTopology): Promise<string> {
  const path = join(getConfigDir(), CONFIG_FILE);
  await writeJsonAtomic(path, topology);
  return path;
}

/**
 * Save an environment and its token. A running server may read both files
 * between two writes, so no intermediate state may pair a token with a URL it
 * was not issued for: the old token goes first when the URL changes, then the
 * topology is written, then the new token.
 */
export async function persistRegistration(
  topology: StoredTopology,
  environment: string,
  token: string
): Promise<string> {
  const previous = loadTopologySync()?.environments[environment];
  if (previous?.apiUrl !== topology.environments[environment].apiUrl) {
    try {
      await removeToken(environment);
    } catch (error) {
      // An unparsable file holds no usable token; persistToken rewrites it.
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  await persistTopology(topology);
  return persistToken(environment, token);
}

/**
 * Derive the studio page where the user creates API tokens for an environment:
 * <studio-origin>/settings/tokens.
 *
 * Uses studioUrl when configured; otherwise derives the studio origin from the
 * apiUrl by stripping the trailing /vN path and the leading "api." (or "api-")
 * subdomain, e.g. https://api.sandbox.prisme.ai/v2 -> https://sandbox.prisme.ai.
 */
export function deriveTokenUrl(env: { apiUrl?: string; studioUrl?: string }): string | undefined {
  if (env.studioUrl) {
    return `${env.studioUrl.replace(/\/+$/, "")}/settings/tokens`;
  }
  if (!env.apiUrl) return undefined;
  try {
    const url = new URL(env.apiUrl);
    const host = url.host.replace(/^api[.-]/, "");
    return `${url.protocol}//${host}/settings/tokens`;
  } catch {
    return undefined;
  }
}
