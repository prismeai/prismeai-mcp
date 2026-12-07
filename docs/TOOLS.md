# Available Tools

All tools are prefixed with `mcp__prisme-ai-builder__` when used in Claude.

## Automation Management

| Tool | Description |
|------|-------------|
| `create_automation` | Create a new automation (inline object or local YAML/JSON file via `path`) |
| `get_automation` | Get a specific automation by slug |
| `update_automation` | Update an existing automation (inline object or local YAML/JSON file via `path`; slug defaults to the file's) |
| `delete_automation` | Delete an automation |
| `list_automations` | List all automations in a workspace |
| `execute_automation` | Execute/test an automation with payload |

## Workspace Management

| Tool | Description |
|------|-------------|
| `pull_workspace` | Download workspace to local directory |
| `push_workspace` | Upload local workspace to Prisme.ai |
| `push_workspace_version` | Push workspace version to git or create local version |
| `pull_workspace_version` | Pull workspace version from git or roll back to version |
| `search_workspaces` | Search workspaces by name/description |

## Events & Search

| Tool | Description |
|------|-------------|
| `search_events` | Query events using Elasticsearch DSL |

## App Store

| Tool | Description |
|------|-------------|
| `list_apps` | Browse Prisme.ai app store |
| `get_app` | Get app details and configuration schema (automations: see `get_app_instance`) |

## Documentation

| Tool | Description |
|------|-------------|
| `get_prisme_documentation` | Get Prisme.ai documentation by section |
| `lint_doc` | Get automation linting rules |

## Authentication

| Tool | Description |
|------|-------------|
| `set_token` | Register (or rotate) a user-created API token for an environment (`environment` + `token`, plus `apiUrl` for a new one). Probe-validated before persisting to the config dir. **Prefer the out-of-band `set-token` CLI** (`node <plugin>/build/index.js set-token …`) so the token never enters the chat / reaches the LLM provider; use this tool only if the user opts to paste the token. See [ENVIRONMENTS.md](./ENVIRONMENTS.md#authentication-api-tokens). |

## AI Knowledge

| Tool | Description |
|------|-------------|
| `ai_knowledge_query` | Query an AI Knowledge agent (RAG or context only) |
| `ai_knowledge_completion` | Direct LLM completion without RAG |
| `ai_knowledge_document` | Document CRUD operations |
| `ai_knowledge_project` | Project/Agent management |

## Tool Parameters

Workspace-scoped tools take these parameters:

| Parameter | Description |
|-----------|-------------|
| `workspace` | The workspace slug or its id (required). `search_workspaces` returns both. |
| `environment` | Environment name (`sandbox`, `staging`, `prod`). Optional: defaults to the default environment. |

See [Workspace Resolution](./ENVIRONMENTS.md#workspace-resolution) for how a slug or an id is resolved, and for the migration from `workspaceName` / `workspaceId`.

## Examples

### List Automations

```typescript
{
  "environment": "sandbox",
  "workspace": "my-workspace"
}
```

### Create Automation

```typescript
{
  "automation": {
    "name": "My Automation",
    "do": [
      { "log": "Hello World" }
    ],
    "when": {
      "endpoint": true
    }
  },
  "workspace": "my-workspace"
}
```

### Search Events

```typescript
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "type": "runtime.automations.executed" } },
        { "term": { "source.automationSlug": "my-automation" } }
      ]
    }
  },
  "limit": 10,
  "sort": [{ "@timestamp": { "order": "desc" } }],
  "workspace": "my-workspace"
}
```

### Execute Automation

```typescript
{
  "automationSlug": "my-automation",
  "payload": { "key": "value" },
  "environment": "sandbox",
  "workspace": "my-workspace"
}
```

---

**Next:** [Environment Configuration](./ENVIRONMENTS.md) | [Development Guide](./DEVELOPMENT.md)
