// Where do requests go? End-to-end checks of environment selection on the
// shipped bundle: a token or key must only ever reach the instance it belongs
// to, and a call with no selected environment must send nothing at all.
// Run with `npm test`. MCP_BUNDLE=<path> tests another build.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BUNDLE, createSandbox, readJson, startInstance, writeConfig } from "./support/harness.mjs";

let sandbox, a, b;

beforeEach(async () => {
  sandbox = createSandbox();
  [a, b] = await Promise.all([startInstance("A"), startInstance("B")]);
});

afterEach(async () => {
  sandbox.stop();
  await Promise.all([a.close(), b.close()]);
  // Invariants of every test, whatever it checks
  assert.deepEqual(sandbox.externalHosts(), [], "a process tried to reach an external host");
  assert.deepEqual(a.foreignSecrets(), [], "instance A received a secret of another instance");
  assert.deepEqual(b.foreignSecrets(), [], "instance B received a secret of another instance");
});

const nothingSent = () => assert.deepEqual([...a.requests, ...b.requests], []);

/** Two instances; `a` is the default unless said otherwise. */
function twoEnvironments(dir, extra = { defaultEnvironment: "a" }) {
  const workspaces = { main: "ws1" };
  writeConfig(
    dir,
    {
      environments: {
        a: { apiUrl: a.apiUrl, workspaces },
        b: { apiUrl: b.apiUrl, workspaces },
      },
      ...extra,
    },
    { a: a.token, b: b.token }
  );
  return dir;
}

// ---------------------------------------------------------------- all tools

// Tools that never call the selected instance, or have their own tests below
const OTHER_TOOLS = ["get_prisme_documentation", "validate_automation", "set_token"];

/** Arguments that make each tool send at least one request. `name` picks the caller's keys. */
function toolCalls(name) {
  const orgKey = `ORG_KEY_${name}`;
  const apiKey = `PROJECT_KEY_${name}`;
  const ws = { workspaceId: "ws1" };
  const push = sandbox.dir("push");
  writeFileSync(join(push, "index.yml"), "name: test\nslug: test\n");
  return {
    call_api: [
      { path: "/orgs" },
      { path: "/orgs", asSession: true },
      { path: "/orgs", apiKey: orgKey },
      { path: "/orgs", apiKey: orgKey, withUserBearer: true },
    ],
    create_automation: [{ ...ws, automation: { name: "x", slug: "x", do: [] } }],
    get_automation: [{ ...ws, automationSlug: "x" }],
    update_automation: [{ ...ws, automationSlug: "x", automation: { name: "x", do: [] } }],
    delete_automation: [{ ...ws, automationSlug: "x" }],
    list_automations: [ws],
    execute_automation: [{ ...ws, automationSlug: "x" }],
    list_apps: [{}],
    get_app: [{ appSlug: "x" }],
    publish_app: [ws],
    install_app_instance: [{ ...ws, appInstance: { appSlug: "x", slug: "x" } }],
    list_app_instances: [ws],
    get_app_instance: [{ ...ws, instanceSlug: "x" }],
    update_app_instance: [{ ...ws, instanceSlug: "x", appInstance: {} }],
    uninstall_app_instance: [{ ...ws, instanceSlug: "x" }],
    get_app_instance_config: [{ ...ws, instanceSlug: "x" }],
    update_app_instance_config: [{ ...ws, instanceSlug: "x", config: {} }],
    create_workspace: [{ workspace: { name: "x" } }],
    search_workspaces: [{ search: "x" }],
    unlock_workspace: [ws],
    pull_workspace: [{ ...ws, path: sandbox.dir("pull") }],
    push_workspace: [{ ...ws, path: push, message: "test" }],
    push_workspace_version: [{ ...ws, description: "x" }],
    pull_workspace_version: [{ ...ws, versionId: "x" }],
    search_events: [{ ...ws, query: { match_all: {} } }],
    upload_file: [{ ...ws, dataUri: "data:text/plain;base64,aGk=", fileName: "x.txt" }],
    list_files: [ws],
    get_file: [{ ...ws, fileId: "x" }],
    delete_file: [{ ...ws, fileId: "x" }],
    ai_knowledge_query: [
      { projectId: "x", text: "x", apiKey },
      { method: "context", projectId: "x", text: "x", apiKey },
    ],
    ai_knowledge_completion: [{ method: "models", projectId: "x", apiKey }],
    ai_knowledge_document: [{ method: "list", projectId: "x", apiKey }],
    ai_knowledge_project: [
      { method: "get", id: "x", apiKey },
      { method: "list", workspaceName: "main" },
    ],
  };
}

async function forEachToolCall(server, name, run) {
  for (const [tool, variants] of Object.entries(toolCalls(name))) {
    for (const args of variants) {
      const label = `${tool} ${JSON.stringify(args)}`;
      const before = [a.requests.length, b.requests.length];
      await run(tool, args, label, () => ({
        a: a.requests.length - before[0],
        b: b.requests.length - before[1],
      }));
    }
  }
}

describe("every tool", () => {
  test("is covered by this file", async () => {
    const server = await sandbox.server(twoEnvironments(sandbox.dir("config")));
    const covered = [...Object.keys(toolCalls("A")), ...OTHER_TOOLS];
    assert.deepEqual((await server.tools()).sort(), covered.sort());
  });

  test("reaches the environment it names, and no other", async () => {
    const server = await sandbox.server(twoEnvironments(sandbox.dir("config")));
    await forEachToolCall(server, "B", async (tool, args, label, sent) => {
      const { text } = await server.call(tool, { ...args, environment: "b" });
      assert.ok(sent().b > 0, `${label} sent nothing to B: ${text}`);
      assert.equal(sent().a, 0, `${label} reached A`);
    });
  });

  test("reaches the default environment when it names none", async () => {
    const server = await sandbox.server(twoEnvironments(sandbox.dir("config")));
    await forEachToolCall(server, "A", async (tool, args, label, sent) => {
      const { text } = await server.call(tool, args);
      assert.ok(sent().a > 0, `${label} sent nothing to A: ${text}`);
      assert.equal(sent().b, 0, `${label} reached B`);
    });
  });

  for (const [title, setup, environment, env] of [
    ["an unknown environment", (dir) => twoEnvironments(dir), "typo"],
    ["a catalog name that is not configured", (dir) => twoEnvironments(dir), "prod"],
    ["no environment among several without default", (dir) => twoEnvironments(dir, {})],
    ["no environment on an empty config", (dir) => dir],
    ["no environment, with PRISME_API_KEY but no URL", (dir) => dir, undefined, { PRISME_API_KEY: "TOKEN_A" }],
  ]) {
    test(`sends nothing for ${title}`, async () => {
      const server = await sandbox.server(setup(sandbox.dir("config")), env);
      await forEachToolCall(server, "A", async (tool, args, label) => {
        const { isError } = await server.call(tool, environment ? { ...args, environment } : args);
        assert.ok(isError, `${label} did not fail`);
        assert.deepEqual(sandbox.externalHosts(), [], `${label} tried to reach an external host`);
        nothingSent();
      });
    });
  }
});

// ------------------------------------------------- changes while it runs

describe("configuration changed while the server runs", () => {
  test("fresh install: the first registered environment works without naming it", async () => {
    const dir = sandbox.dir("config");
    const server = await sandbox.server(dir);
    assert.match((await server.call("call_api", { path: "/me" })).text, /No Prisme\.ai environment is configured yet/);

    assert.equal((await sandbox.setToken("myenv", a, dir)).code, 0);
    const answer = await server.call("call_api", { path: "/me" });
    assert.match(answer.text, /user@A/);
  });

  for (const [tool, args] of [
    ["call_api", { path: "/orgs" }],
    ["call_api", { path: "/orgs", asSession: true }],
    ["call_api", { path: "/orgs", apiKey: "ORG_KEY_B" }],
    ["ai_knowledge_query", { projectId: "x", text: "x", apiKey: "PROJECT_KEY_B" }],
    ["ai_knowledge_project", { method: "list" }],
    ["search_workspaces", { search: "x" }],
  ]) {
    test(`a new environment is reached by its very first call: ${tool} ${JSON.stringify(args)}`, async () => {
      const dir = twoEnvironments(sandbox.dir("config"));
      const server = await sandbox.server(dir);
      await sandbox.setToken("late", b, dir);
      b.requests.length = 0; // drop the CLI's own validation request
      await server.call(tool, { ...args, environment: "late" });
      assert.ok(b.requests.length > 0);
      assert.equal(a.requests.length, 0);
    });
  }

  test("an environment registered again on another URL takes its URL and token together", async () => {
    const dir = sandbox.dir("config");
    await sandbox.setToken("client", a, dir);
    const server = await sandbox.server(dir);
    assert.match((await server.call("call_api", { path: "/me", environment: "client" })).text, /user@A/);

    a.requests.length = 0;
    await sandbox.setToken("client", b, dir);
    for (const environment of ["client", undefined]) {
      assert.match((await server.call("call_api", { path: "/me", environment })).text, /user@B/);
    }
    assert.equal(a.requests.length, 0);
  });

  test("a declared environment without token takes the URL registered with its token", async () => {
    const dir = sandbox.dir("config");
    writeConfig(dir, { environments: { client: { apiUrl: a.apiUrl } } });
    const server = await sandbox.server(dir);
    assert.match((await server.call("call_api", { path: "/me" })).text, /No credentials for environment `client`/);

    await sandbox.setToken("client", b, dir);
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@B/);
    assert.equal(a.requests.length, 0);
  });

  test("--default and remove-env apply to the next call", async () => {
    const dir = twoEnvironments(sandbox.dir("config"));
    const server = await sandbox.server(dir);
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@A/);

    await sandbox.setToken("b", b, dir, "--default");
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@B/);

    await sandbox.cli(["remove-env", "b", "--config-dir", dir]);
    assert.match((await server.call("call_api", { path: "/me", environment: "b" })).text, /Unknown environment: "b"/);
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@A/);
  });

  test("an unreadable config.json keeps the last valid URL and token together", async () => {
    const dir = twoEnvironments(sandbox.dir("config"));
    const server = await sandbox.server(dir);
    writeFileSync(join(dir, "config.json"), "{ not json");
    writeFileSync(join(dir, "credentials.json"), JSON.stringify({ a: { token: b.token } }));
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@A/);
  });
});

// ------------------------------------------------------- other selection rules

describe("target selection", () => {
  test("PRISME_API_KEY goes to PRISME_API_BASE_URL", async () => {
    const server = await sandbox.server(sandbox.dir("config"), {
      PRISME_API_KEY: a.token,
      PRISME_API_BASE_URL: a.apiUrl,
    });
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@A/);
  });

  test("PRISME_API_KEY never goes to a configured environment without token", async () => {
    const dir = sandbox.dir("config");
    writeConfig(dir, { environments: { b: { apiUrl: b.apiUrl } } });
    const server = await sandbox.server(dir, {
      PRISME_API_KEY: a.token,
      PRISME_API_BASE_URL: a.apiUrl,
    });
    assert.match((await server.call("call_api", { path: "/me" })).text, /No credentials for environment `b`/);
    nothingSent();
  });

  test("PRISME_WORKSPACES names the workspaces of PRISME_API_BASE_URL", async () => {
    const server = await sandbox.server(sandbox.dir("config"), {
      PRISME_API_KEY: a.token,
      PRISME_API_BASE_URL: a.apiUrl,
      PRISME_WORKSPACES: JSON.stringify({ main: "ws42" }),
    });
    await server.call("list_automations", { workspaceName: "main" });
    assert.ok(a.requests.length > 0);
    assert.ok(a.requests.every((request) => request.url.includes("/workspaces/ws42")));
  });

  test("a path cannot redirect a call to another host", async () => {
    const server = await sandbox.server(twoEnvironments(sandbox.dir("config")));
    for (const path of [`//127.0.0.1:${a.port}/v2/me`, `${a.apiUrl}/me`]) {
      await server.call("call_api", { path, environment: "b" });
      await server.call("call_api", { path, environment: "b", apiKey: "ORG_KEY_B" });
    }
    assert.equal(a.requests.length, 0);
  });

  test("PRISME_DEFAULT_ENVIRONMENT chooses among several environments", async () => {
    const server = await sandbox.server(twoEnvironments(sandbox.dir("config"), {}), {
      PRISME_DEFAULT_ENVIRONMENT: "b",
    });
    assert.match((await server.call("call_api", { path: "/me" })).text, /user@B/);
  });
});

// ---------------------------------------------------------------- guidance

describe("messages that lead to registering a token", () => {
  test("an unknown catalog name never comes with a ready-made SaaS command", async () => {
    const dir = sandbox.dir("config");
    const server = await sandbox.server(dir);
    const { text } = await server.call("search_workspaces", { environment: "prod", search: "x" });
    assert.match(text, /set-token prod --api-url <api-url>/);
    assert.ok(text.includes(`--config-dir "${dir}"`));
    assert.match(text, /ask the user whether they mean that one or their own instance/);
  });

  test("a rejected token is reported for the environment that was called", async () => {
    const dir = twoEnvironments(sandbox.dir("config"));
    writeFileSync(
      join(dir, "credentials.json"),
      JSON.stringify({ a: { token: a.token }, b: { token: "expired" } })
    );
    const server = await sandbox.server(dir);
    const { text } = await server.call("call_api", { path: "/me", environment: "b" });
    assert.match(text, /401/);
    assert.match(text, /set-token b --config-dir/);
  });

  test("the set_token tool never guesses a URL from a catalog name", async () => {
    const dir = sandbox.dir("config");
    const server = await sandbox.server(dir);
    const { isError, text } = await server.call("set_token", { environment: "prod", token: a.token });
    assert.ok(isError);
    assert.match(text, /Pass `apiUrl`/);
    assert.equal(readJson(dir, "credentials.json"), undefined);
  });
});

// -------------------------------------------------------------- registration

describe("set_token tool", () => {
  test("writes its environment only and keeps the other fields", async () => {
    const dir = twoEnvironments(sandbox.dir("config"));
    const server = await sandbox.server(dir);
    const args = { environment: "late", token: b.token, apiUrl: b.apiUrl };
    assert.equal((await server.call("set_token", args)).isError, false);

    const config = readJson(dir, "config.json");
    assert.deepEqual(Object.keys(config.environments), ["a", "b", "late"]);
    assert.equal(config.defaultEnvironment, "a");
    assert.ok(!JSON.stringify(config).includes("TOKEN_"));
    assert.match((await server.call("call_api", { path: "/me", environment: "late" })).text, /user@B/);
  });

  test("drops the Studio URL when the API URL changes", async () => {
    const dir = sandbox.dir("config");
    writeConfig(dir, { environments: { prod: { apiUrl: a.apiUrl, studioUrl: "https://studio.prisme.ai" } } });
    const server = await sandbox.server(dir);
    await server.call("set_token", { environment: "prod", token: b.token, apiUrl: b.apiUrl });
    assert.deepEqual(readJson(dir, "config.json").environments.prod, { apiUrl: b.apiUrl });
  });
});

describe("set-token and remove-env commands", () => {
  test("register only what the user adds, and report the default", async () => {
    const dir = sandbox.dir("config");
    const first = await sandbox.setToken("client-hprd", a, dir);
    assert.equal(first.code, 0, first.out);
    assert.ok(first.out.includes(`Config dir: ${dir} (--config-dir)`));
    assert.match(first.out, /Default environment: client-hprd/);

    const second = await sandbox.setToken("prod", b, dir);
    assert.match(second.out, /No default environment: each request must name one of client-hprd, prod/);
    // Named like a SaaS environment, on another URL: nothing comes from the catalog
    assert.deepEqual(readJson(dir, "config.json"), {
      environments: { "client-hprd": { apiUrl: a.apiUrl }, prod: { apiUrl: b.apiUrl } },
    });

    const third = await sandbox.setToken("prod", b, dir, "--default");
    assert.match(third.out, /Default environment: prod/);
    assert.equal(readJson(dir, "config.json").defaultEnvironment, "prod");
  });

  test("drop the Studio URL when the API URL changes, keep it otherwise", async () => {
    const dir = sandbox.dir("config");
    const studioUrl = "https://studio.example.test";
    writeConfig(dir, { environments: { prod: { apiUrl: a.apiUrl, studioUrl } } });
    await sandbox.setToken("prod", a, dir);
    assert.equal(readJson(dir, "config.json").environments.prod.studioUrl, studioUrl);
    await sandbox.setToken("prod", b, dir);
    assert.equal(readJson(dir, "config.json").environments.prod.studioUrl, undefined);
  });

  test("keep the environments and default of a config made by 2.0.2", async () => {
    const dir = sandbox.dir("config");
    const saas = (host) => ({ apiUrl: `https://api.${host}/v2` });
    writeConfig(dir, {
      environments: {
        sandbox: { ...saas("sandbox.prisme.ai"), default: true },
        prod: saas("studio.prisme.ai"),
      },
      defaultEnvironment: "sandbox",
    });
    const { out } = await sandbox.setToken("client", a, dir);
    assert.match(out, /Default environment: sandbox \(configured: sandbox, prod, client\)/);
  });

  test("save nothing when the token is rejected or config.json is invalid", async () => {
    const dir = sandbox.dir("config");
    const args = ["set-token", "x", "--api-url", a.apiUrl, "--config-dir", dir];
    const rejected = await sandbox.cli(args, { env: { PRISME_TOKEN: "expired" } });
    assert.equal(rejected.code, 1);
    assert.match(rejected.out, /\(HTTP 401\)\. Nothing was saved/);
    assert.equal(readJson(dir, "config.json"), undefined);

    writeFileSync(join(dir, "config.json"), "{ not json");
    assert.equal((await sandbox.setToken("x", a, dir)).code, 1);
    assert.equal(existsSync(join(dir, "credentials.json")), false);
  });

  test("--default takes no value", async () => {
    const { code, out } = await sandbox.cli(["set-token", "x", "--default", "y"]);
    assert.equal(code, 1);
    assert.match(out, /--default takes no value/);
  });

  test("remove-env deletes the environment, its token and the default pointing to it", async () => {
    const dir = twoEnvironments(sandbox.dir("config"));
    const removed = await sandbox.cli(["remove-env", "a", "--config-dir", dir]);
    assert.equal(removed.code, 0, removed.out);
    assert.match(removed.out, /Default environment: b/);
    assert.deepEqual(Object.keys(readJson(dir, "config.json").environments), ["b"]);
    assert.equal(readJson(dir, "config.json").defaultEnvironment, undefined);
    assert.deepEqual(Object.keys(readJson(dir, "credentials.json")), ["b"]);

    const unknown = await sandbox.cli(["remove-env", "nope", "--config-dir", dir]);
    assert.equal(unknown.code, 1);
    assert.match(unknown.out, /Configured: b\./);
  });

  test("use the plugin data dir from a terminal, when it exists", async () => {
    const plugins = sandbox.dir("claude/plugins");
    const plugin = join(plugins, "cache", "prismeai-mcp", "prisme-ai", "9.9.9");
    const script = join(plugin, "build", "index.js");
    mkdirSync(dirname(script), { recursive: true });
    copyFileSync(BUNDLE, script);
    cpSync(join(dirname(BUNDLE), "..", "config"), join(plugin, "config"), { recursive: true });
    const run = (env = {}) =>
      sandbox.cli(["set-token", "x", "--api-url", a.apiUrl], {
        script,
        env: { PRISME_TOKEN: a.token, ...env },
      });

    const home = join(sandbox.home, ".prisme-ai-mcp");
    assert.ok((await run()).out.includes(`Config dir: ${home} (default)`));

    const data = join(plugins, "data", "prisme-ai-prismeai-mcp");
    mkdirSync(data, { recursive: true });
    assert.ok((await run()).out.includes(`Config dir: ${data} (Claude Code plugin data dir)`));
    assert.ok(existsSync(join(data, "credentials.json")));

    const chosen = sandbox.dir("chosen");
    const { out } = await run({ PRISME_CONFIG_DIR: chosen });
    assert.ok(out.includes(`Config dir: ${chosen} (environment variable)`));
  });
});
