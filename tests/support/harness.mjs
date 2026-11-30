// Mock Prisme.ai instances, plus runners for the shipped bundle (CLI + server).
import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const BUNDLE =
  process.env.MCP_BUNDLE ?? join(here, "..", "..", "plugin", "build", "index.js");
const BLOCK_NETWORK = join(here, "block-network.cjs");

/** A mock instance that records every request. It only accepts its own token on /me. */
export async function startInstance(name) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      const auth = req.headers.authorization;
      const rejected = req.url.startsWith("/v2/me") && auth && auth !== `Bearer TOKEN_${name}`;
      res.writeHead(rejected ? 401 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(rejected ? { error: "rejected" } : { id: "x", email: `user@${name}` }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    name,
    port,
    apiUrl: `http://127.0.0.1:${port}/v2`,
    token: `TOKEN_${name}`,
    requests,
    /** Requests carrying a secret that belongs to another instance. */
    foreignSecrets: () =>
      requests.filter((r) =>
        (JSON.stringify(r).match(/(?:TOKEN|ORG_KEY|PROJECT_KEY)_[A-Z]+/g) ?? []).some(
          (secret) => !secret.endsWith(`_${name}`)
        )
      ),
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export function createSandbox() {
  const root = mkdtempSync(join(tmpdir(), "prisme-mcp-test-"));
  const netlog = join(root, "network.log");
  const home = join(root, "home");
  mkdirSync(home);

  const baseEnv = { ...process.env, HOME: home, USERPROFILE: home, NETLOG: netlog };
  for (const key of Object.keys(baseEnv)) {
    if (/^PRISME_|_proxy$|^NODE_OPTIONS$|^NODE_USE_ENV_PROXY$/i.test(key)) delete baseEnv[key];
  }
  baseEnv.PRISME_DISABLE_FEEDBACK_TOOLS = "true";

  const running = new Set();
  const launch = (script, args, env) => {
    // cwd: the server loads a .env file from its working directory
    const child = spawn(process.execPath, ["--require", BLOCK_NETWORK, script, ...args], {
      cwd: root,
      env: { ...baseEnv, ...env },
    });
    running.add(child);
    child.on("close", () => running.delete(child));
    return child;
  };

  const sandbox = {
    root,
    home,
    dir(name) {
      const path = join(root, name);
      mkdirSync(path, { recursive: true });
      return path;
    },
    /** Host names any process tried to resolve. */
    externalHosts: () =>
      existsSync(netlog) ? readFileSync(netlog, "utf8").trim().split("\n") : [],

    cli(args, { env = {}, script = BUNDLE } = {}) {
      return new Promise((resolve) => {
        const child = launch(script, args, env);
        let out = "";
        child.stdout.on("data", (data) => (out += data));
        child.stderr.on("data", (data) => (out += data));
        child.stdin.end();
        child.on("close", (code) => resolve({ code, out }));
      });
    },
    setToken(name, instance, configDir, ...flags) {
      return sandbox.cli(
        ["set-token", name, "--api-url", instance.apiUrl, "--config-dir", configDir, ...flags],
        { env: { PRISME_TOKEN: instance.token } }
      );
    },

    async server(configDir, env = {}) {
      const child = launch(BUNDLE, [], { PRISME_CONFIG_DIR: configDir, ...env });
      child.stderr.resume();
      const pending = new Map();
      let buffer = "";
      let lastId = 0;
      child.stdout.on("data", (data) => {
        buffer += data;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const message = JSON.parse(line);
          pending.get(message.id)?.(message);
          pending.delete(message.id);
        }
      });
      const send = (method, params) =>
        new Promise((resolve, reject) => {
          const id = ++lastId;
          const timer = setTimeout(() => reject(new Error(`no answer to ${method}`)), 15000);
          pending.set(id, (message) => {
            clearTimeout(timer);
            resolve(message);
          });
          child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        });
      await send("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "test", version: "0" },
      });
      return {
        tools: async () => (await send("tools/list", {})).result.tools.map((tool) => tool.name),
        call: async (name, args = {}) => {
          const { result, error } = await send("tools/call", { name, arguments: args });
          return {
            isError: Boolean(error || result.isError),
            text: error ? error.message : result.content.map((c) => c.text).join("\n"),
          };
        },
      };
    },
    stop() {
      for (const child of running) child.kill();
    },
  };
  return sandbox;
}

export const readJson = (dir, file) =>
  existsSync(join(dir, file)) ? JSON.parse(readFileSync(join(dir, file), "utf8")) : undefined;

export function writeConfig(dir, config, tokens = {}) {
  writeFileSync(join(dir, "config.json"), JSON.stringify(config));
  writeFileSync(
    join(dir, "credentials.json"),
    JSON.stringify(Object.fromEntries(Object.entries(tokens).map(([k, token]) => [k, { token }])))
  );
}
