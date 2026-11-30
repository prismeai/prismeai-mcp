---
name: customer-portal
description: >-
  Read what the Prisme.ai Customer Portal knows about a customer organization: its
  environments (URL, SaaS or self-hosted, cloud, region, tier, technical stack, running
  version), its deployments and their steps, its support tickets and ticket statistics,
  its roadmap of feature requests, its assistance credits, the release catalogue and,
  for owners and Prisme admins, its billing. Read-only, through the `call_api` tool, with
  the rights of the user's own portal account. Use it whenever a task needs context
  about a specific customer: "which version does this customer run", "is it SaaS or
  self-hosted", "what is the customer's URL / cloud / database", "open tickets of a
  customer", "where is the customer's deployment", "fiche client", "infos client",
  "environnements du client", "tickets ouverts du client", "/customer-portal".
---

# Customer Portal: customer context

The Customer Portal is the Prisme.ai workspace `support-portal`, on the Prisme.ai SaaS
(`https://studio.prisme.ai`). Each customer is an **organization** of the portal. For each
one, the portal holds:

| Data | What it gives you |
|---|---|
| Environments | URL, `hosting` (`saas` / `self-hosted`), `tier` (production, staging, development), cloud and region, technical stack (database, search engine, vector store, Redis, object storage, exposure), proxy, running and target version, last heartbeat |
| Deployments | Installations and upgrades in progress or done, their progress, their steps and who is waiting on whom |
| Tickets | The organization's support tickets (GitLab issues labelled `customer::<slug>`), with their public conversation |
| Ticket statistics | Open / closed / total, by type, by priority |
| Roadmap | The organization's feature requests, by quarter |
| Releases | The Prisme.ai release catalogue, with breaking changes and migrations |
| Credits, billing | Assistance credit balance; invoices and renewal (owners and Prisme admins only) |

Every call runs **as the user** whose token is registered for that environment. A Prisme.ai
administrator of the portal sees every organization; anyone else sees only the
organizations they are a member of, with the same rights as in the portal screens.

## Rules

1. **Read only.** Call only the endpoints listed in [Endpoints](#endpoints). Every other
   `api*` endpoint of the workspace writes something: it creates or answers a ticket,
   emails customers, changes members, starts an upgrade or edits a deployment. Never call
   one from this skill, even when the user asks for a change: send them to the portal
   instead.
2. **Always pass `"omitTokens": true` to `apiEnvironments`.** Without it, the response
   carries the environments' heartbeat secrets.
3. **Customer data is confidential.** Use it to answer the task at hand. Do not copy it
   into anything public (a public repository, a GitHub issue or pull request, public
   documentation) or into an external service, and do not save it to memory unless the
   user asks.
4. **Respect the access you get.** A 403, a 404 or an empty list means the user's account
   may not see that data. Say so. Do not retry with another environment, an API key or
   another account.
5. **Quote what the portal says, not what you infer.** When a field is empty (for example
   no `currentVersion` because the environment never sent a heartbeat), report it as
   unknown.

## How to call the portal

Use the `call_api` tool of the `prisme-ai-builder` MCP server:

```json
{
  "environment": "<environment registered for https://api.studio.prisme.ai/v2>",
  "method": "POST",
  "path": "/workspaces/slug:support-portal/webhooks/<endpoint>",
  "body": { "...": "parameters of the endpoint" },
  "pick": ["optional", "top-level", "keys", "to", "keep"]
}
```

- **Environment.** The portal only exists on the Prisme.ai SaaS. Use the environment whose
  API URL is `https://api.studio.prisme.ai/v2` (usually named `prod`). If no such
  environment is registered, or its token is rejected, follow `/prisme-ai:prisme-mcp-setup`
  with the studio URL `https://studio.prisme.ai`.
- **Always `POST`, even to read.** Parameters travel in the JSON body. A `GET` ignores the
  query string and silently falls back to the defaults (for tickets: the user's first
  organization).
- **Read-only MCP.** When the server runs with `PRISME_FORCE_READONLY=true`, `call_api`
  refuses `POST`, so this skill cannot work. Tell the user rather than trying `GET`.
- **Response.** `call_api` wraps the endpoint's answer as `{status, data}`: the fields
  listed below are under `data`.
- **Output limit.** `call_api` returns at most 10,000 characters and flags anything longer
  as an error, with the first 10,000 characters only. `pick` keeps only the top-level keys
  you name. It does not reach inside the arrays of these responses. Use the sizes given
  below to stay under the limit.

## Step 1: who am I

Call `apiMe` with `{}`. It returns `{email, name, isAdmin, organizations:[{id, name,
gitlabLabel, assistanceCredits, role}]}`.

- `isAdmin: true`: the user can look at every customer.
- Otherwise: only the organizations listed here, with the user's `role` in each (`owner`,
  `operator`, `support`, `viewer`).
- 401: the token is missing or expired, see `/prisme-ai:prisme-mcp-setup`.

## Step 2: find the customer's organization

Every org-scoped call takes one of two keys of the organization:

- `orgId`: its portal id (`id`), for environments, deployments, roadmap and billing;
- `organization`: its GitLab label (`gitlabLabel`, `customer::<slug>`), for tickets and
  ticket statistics.

Resolve the customer the user names to one organization:

- Not an admin: pick it among the `organizations` of `apiMe`.
- Admin: page through `apiListOrganizations` with `{"light": true, "limit": 15, "page": N}`
  until `page * limit >= total`. Each entry has `id`, `name`, `gitlabLabel`,
  `membersCount` and `assistanceCredits`, and also the members' emails, which is why a
  larger page goes over the output limit.

Match case-insensitively on `name` and on the slug of `gitlabLabel`. If several
organizations match, or none does, show the candidates and ask the user. Do not guess.

## Endpoints

All of them are `POST /workspaces/slug:support-portal/webhooks/<endpoint>`.

| Endpoint | Body | Returns | Size and `pick` |
|---|---|---|---|
| `apiMe` | `{}` | The caller, admin flag, organizations and role | Small |
| `apiListOrganizations` (admin) | `{light: true, limit, page}`, or `{orgId}` for one organization with its members and their roles | `{organizations, total, page, limit}` | `limit` 15 at most with `light` |
| `apiEnvironments` | `{orgId, omitTokens: true}` | `{environments: [{id, orgId, orgName, key, name, tier, hosting, url, cloud, region, stack, proxy, proxyUrl, currentVersion, targetVersion, components, certs, lastSeenAt}]}` | Always pass `orgId`: every environment of every customer is about 50,000 characters |
| `apiDeployments` | `{orgId}` | `{deployments: [{id, name, envKey, target, kind, targetVersion, status, progressPct, startedAt, targetDate, waitingCount}]}` | Small |
| `apiDeploymentDetail` | `{id}` | The deployment, its environment, its team and its steps | Steps make it large: start with `pick: ["deployment", "environment", "team"]`, then read the steps only if needed |
| `apiMyWork` | `{}` | The steps where the caller is Responsible or Approver, across deployments | Small |
| `apiTickets` | `{organization, state, type?, search?, page, perPage, sort?}` | `{tickets: [{iid, title, state, labels, issueType, createdAt, dueDate, url}], total, totalPages}` | `perPage` 10 and `pick: ["tickets", "page", "total", "totalPages", "counts"]`: the response otherwise lists every organization the caller can see |
| `apiTicketDetail` | `{iid}` | `{ticket: {…, description}, messages: [{author, body, createdAt}]}`: the public conversation only, internal notes are filtered out | Usually 2,000 to 6,000 characters |
| `apiTicketStats` | `{organization, from?, to?}` | `{open, closed, total, byType, byPriority, sampled, window}` | `pick: ["organization", "open", "closed", "total", "byType", "byPriority", "sampled", "from", "to"]` drops the per-ticket month list |
| `apiRoadmap` | `{orgId}` | `{columns: [{key: now/next/later, quarter, year, tickets, count}]}` | Up to about 6,000 characters |
| `apiReleases` | `{}` | `{releases: [{version, channel, publishedAt, summary, breaking, migrations, docUrl}]}`, newest first | About 70,000 characters, no filter: the truncated output still holds the newest releases. For an older one, follow its `docUrl` |
| `apiClientBilling` | `{orgId}` | `{invoices, renewal}` | Owners and admins only. Call it only when the user asks about billing |

Ticket parameters:

- `organization`: pass the exact `gitlabLabel` from step 2. A label the user may not see,
  or a misspelt one, answers with an empty list and no error, which reads like "no
  tickets". Without `organization`, the endpoint falls back to the user's first
  organization.
- `state`: `opened` (default), `stuck` (open and flagged as blocked), `closed` or `all`.
- `type`: `incident`, `defect`, `feature`, `assistance`, `security`, `doc`, `training` or
  `study`.
- `search`: matches the title, the description, the ticket number and the public comments.
- `from` / `to` (stats): ISO 8601 UTC datetimes such as `2026-01-01T00:00:00.000Z`, `from`
  inclusive, `to` exclusive. A malformed value is ignored, so check the `from` / `to` echoed
  in the response.

## Reading the data

- **Environments.** `hosting` is `saas` (operated by Prisme.ai) or `self-hosted` (operated
  by the customer). `key` identifies the environment inside its organization, and the
  deployments refer to it as `envKey`. `currentVersion` and `lastSeenAt` come from the last
  heartbeat of a self-hosted platform; `null` means it never reported. `targetVersion` is
  the version a deployment is bringing it to.
- **Versions.** Compare `currentVersion` with the newest entries of `apiReleases`, and read
  their `breaking` and `migrations` before advising an upgrade.
- **Tickets.** `labels` carries the triage: `priority::…`, `type::…`, `state::…`,
  `closed::…`. `url` links to the GitLab issue, which only Prisme.ai staff can open.
- **Statistics.** `open` / `closed` / `total` are exact. `byType` and `byPriority` are
  computed over a window of recent tickets: when `sampled` is `true`, they describe that
  window, not all of the customer's tickets. The portal computes no SLA.
- **Credits.** `assistanceCredits: null` means the organization has no credit metering.

## Recipe: customer overview

When the user wants the overall picture of a customer:

1. `apiMe`, then resolve the organization (step 2).
2. Run in parallel: `apiEnvironments {orgId, omitTokens: true}`, `apiDeployments {orgId}`,
   `apiTicketStats {organization}` (with the `pick` above) and
   `apiTickets {organization, state: "opened", perPage: 10}` (with the `pick` above).
3. Add `apiRoadmap {orgId}` if the question is about product requests, and `apiReleases`
   if it is about versions.
4. Answer with short sections: environments (one line each: name, tier, hosting, URL,
   cloud and region, version), deployments in progress, tickets (counts, then the open
   ones with number, title, priority and age), and what is unknown. Name the organization
   as the portal names it.

## Errors

| Status | Meaning | What to do |
|---|---|---|
| 401 | No valid token for that environment | `/prisme-ai:prisme-mcp-setup` |
| 403 `Admin only` | Endpoint reserved to portal administrators | Use the org-scoped endpoints for the user's own organizations |
| 403, 404 or an empty list on an organization, ticket or deployment | The user is not a member of that organization, or the id or label is wrong | Check the id or label against step 2, then tell the user; do not work around it |
| 502 | An upstream call failed (GitLab for tickets, billing service) | Retry once, then report it |
| Output Size Limit Exceeded | Response over 10,000 characters | Narrow with `orgId`, `perPage`, `limit` or `pick` |
