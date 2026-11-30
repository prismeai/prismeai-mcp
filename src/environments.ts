import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { StoredEnvironment, StoredTopology } from "./auth/persist.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Prisme.ai environments known in advance, shipped in
 * config/default-environments.json. They are a catalog, not a configuration:
 * they only suggest the API and Studio URLs when an environment of the same
 * name is registered. An environment exists once it is in config.json, so a
 * customer install never inherits sandbox/staging/prod, nor a default flag.
 */
export function loadEnvironmentCatalog(): Record<string, StoredEnvironment> {
  // From the bundled layout (plugin/build/index.js) the file is at ../config;
  // from the tsc/tsx layouts (build/*.js, src/*.ts) it is at <repo>/plugin/config.
  const candidates = [
    join(__dirname, "..", "config", "default-environments.json"),
    join(__dirname, "..", "plugin", "config", "default-environments.json"),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const parsed = JSON.parse(readFileSync(path, "utf-8")) as StoredTopology;
      const catalog: Record<string, StoredEnvironment> = {};
      for (const [name, env] of Object.entries(parsed.environments ?? {})) {
        if (typeof env?.apiUrl !== "string") continue;
        const { default: _default, workspaces: _workspaces, ...urls } = env;
        catalog[name] = urls;
      }
      return catalog;
    } catch {
      // An unreadable catalog only loses the URL suggestions.
    }
  }
  return {};
}

/**
 * Settings kept when an environment is registered again, or taken from the
 * catalog for a new one. A Studio URL belongs to one API URL: carried over to
 * another instance, it would send users to the wrong place to create the token
 * they then register here.
 */
export function inheritedSettings<T extends StoredEnvironment>(
  existing: T | undefined,
  known: StoredEnvironment | undefined,
  apiUrl: string
): Partial<T> | Partial<StoredEnvironment> {
  if (!existing) return known?.apiUrl === apiUrl ? known : {};
  if (existing.apiUrl === apiUrl) return existing;
  const { studioUrl: _studioUrl, ...rest } = existing;
  return rest as Partial<T>;
}

/**
 * Where a call goes, and the only credentials it may carry there. The URL, the
 * token and the CA bundle come from one read of the configuration and travel
 * together: picking them separately is how a token reaches the wrong host.
 */
export interface EnvironmentTarget {
  /** Configured environment name; undefined for the static PRISME_API_BASE_URL target. */
  environment?: string;
  apiUrl: string;
  apiKey?: string;
  studioUrl?: string;
  nodeExtraCaCerts?: string;
  workspaces?: Record<string, string>;
}

/**
 * The environment reached by a call that names none: a `default: true` entry,
 * else the declared defaults in order (config.json's defaultEnvironment, then
 * the server's PRISME_DEFAULT_ENVIRONMENT), else the only configured
 * environment. With several and none chosen there is no default.
 */
export function pickDefaultEnvironment(
  environments: Record<string, { default?: boolean }>,
  ...declared: Array<string | undefined>
): string | undefined {
  const names = Object.keys(environments);
  const flagged = names.filter((name) => environments[name].default === true);
  if (flagged.length > 0) return flagged[flagged.length - 1];
  const chosen = declared.find((name) => name !== undefined && names.includes(name));
  if (chosen) return chosen;
  return names.length === 1 ? names[0] : undefined;
}

export interface SetupCommandContext {
  /** Absolute path of the server script, to print a runnable command. */
  scriptPath?: string;
  /** Config dir the running server reads, passed as --config-dir. */
  configDir?: string;
}

/** The out-of-band `set-token` command, as one copyable shell line. */
export function setTokenCommand(
  environment: string,
  context: SetupCommandContext,
  apiUrl?: string
): string {
  const script = context.scriptPath ?? "<plugin>/build/index.js";
  return (
    `node "${script}" set-token ${environment}` +
    (apiUrl ? ` --api-url ${apiUrl}` : "") +
    (context.configDir ? ` --config-dir "${context.configDir}"` : "")
  );
}

/**
 * Error for a call naming an environment that is not configured. It lists the
 * configured names and the exact command that registers the requested one.
 */
export function unknownEnvironmentError(
  environment: string,
  available: string[],
  context: SetupCommandContext
): Error {
  // Never put the catalog URL in the command: an environment called "prod" on a
  // customer workstation is usually the customer's, and the CLI sends the token
  // to the URL it is given.
  const known = loadEnvironmentCatalog()[environment];
  const knownHint = known
    ? `"${environment}" is also the name of a Prisme.ai SaaS environment (${known.apiUrl}): ` +
      `ask the user whether they mean that one or their own instance, and never assume. `
    : "";
  return new Error(
    `Unknown environment: "${environment}". ` +
      `Available: ${available.length > 0 ? available.join(", ") : "none configured"}. ` +
      `If you meant "${environment}", configure it before retrying. ${knownHint}` +
      `Create an API token in the target Prisme.ai studio and find its API URL ` +
      `(for example https://studio.prisme.ai uses https://api.studio.prisme.ai/v2). ` +
      `Then run this as one shell command ` +
      `(copy it exactly; do not insert line breaks inside quoted paths). ` +
      `You may also omit --api-url and enter the API URL when the CLI prompts:\n\n` +
      `   ${setTokenCommand(environment, context, "<api-url>")}\n\n` +
      `Agents should use the /prisme-ai:setup skill for the setup workflow.`
  );
}

/**
 * Error for a call with no `environment` when no default can be chosen:
 * nothing is configured yet, or several environments are and none is marked
 * as the default. Guessing one would send the call to the wrong instance.
 */
export function noEnvironmentSelectedError(
  available: string[],
  context: SetupCommandContext,
  hasKeyWithoutUrl = false
): Error {
  if (hasKeyWithoutUrl) {
    return new Error(
      `No environment selected. PRISME_API_KEY is set without PRISME_API_BASE_URL, so there is no URL to send it to: ` +
        `set both, or register an environment` +
        (available.length > 0 ? ` (configured: ${available.join(", ")})` : "") +
        `:\n\n   ${setTokenCommand("<environment>", context, "<api-url>")}`
    );
  }
  if (available.length === 0) {
    return new Error(
      `No Prisme.ai environment is configured yet. Ask the user which environment to use and its API URL, ` +
        `then have them create an API token in its studio and run this in their own terminal as one shell command ` +
        `(copy it exactly; do not insert line breaks inside quoted paths):\n\n` +
        `   ${setTokenCommand("<environment>", context, "<api-url>")}\n\n` +
        `Agents should use the /prisme-ai:setup skill for the setup workflow.`
    );
  }
  return new Error(
    `No environment given, and no default environment is configured. ` +
      `Pass \`environment\` with one of: ${available.join(", ")}. ` +
      `If the request does not say which one, ask the user.`
  );
}
