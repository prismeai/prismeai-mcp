import axios, { AxiosInstance } from 'axios';
import FormData from 'form-data';
import { createExtraCaAgent } from './tls.js';
import { setTokenCommand, type EnvironmentTarget } from './environments.js';

export interface PrismeConfig {
    workspaceId: string;
    // Decides where a call goes: URL, token and CA bundle together. Called for
    // every request; throws when no environment can be selected. The client
    // holds no URL or token of its own, so it has nothing to fall back to.
    resolveTarget: (environment?: string) => EnvironmentTarget;
    // Absolute path to the running server script (process.argv[1]); used to
    // print a copy-pasteable `set-token` CLI command in auth-failure errors.
    serverScriptPath?: string;
    // Config dir where credentials.json lives; surfaced in the CLI hint.
    configDir?: string;
}

export interface Automation {
    slug?: string;
    name: string | Record<string, string>;
    description?: string | Record<string, string>;
    do: any[];
    when?: {
        events?: string[];
        schedules?: string[];
        endpoint?: boolean | string;
    };
    arguments?: Record<string, any>;
    output?: any;
    disabled?: boolean;
    private?: boolean;
    [key: string]: any;
}

export interface SearchQuery {
    scope?: 'events';
    query: Record<string, any>;
    limit?: number;
    page?: number;
    aggs?: Record<string, any>;
    sort?: Record<string, any>[];
    source?: string[];
    track_total_hits?: boolean;
}

export interface SearchResponse {
    size: number;
    documents: any[];
    aggs?: Record<string, any>;
}

export interface ListAppsParams {
    text?: string;
    workspaceId?: string;
    page?: number;
    limit?: number;
    labels?: string;
}

export interface SearchWorkspacesParams {
    search?: string;
    name?: string;
    slug?: string;
    page?: number;
    limit?: number;
    labels?: string;
    ids?: string;
    email?: string;
    sort?: string;
}

// AI Knowledge API types
export interface AIKnowledgeQueryParams {
    method?: 'query' | 'context';
    projectId: string;
    text: string;
    filters?: Array<{ field: string; type: string; value: string | string[] }>;
    numberOfSearchResults?: number;
    history?: { id?: string; messages?: Array<{ role: string; content: string }> };
    tool_choice?: string[];
}

export interface AIKnowledgeCompletionParams {
    method: 'chat' | 'openai' | 'embeddings' | 'models';
    projectId?: string;
    // chat method
    prompt?: string;
    // openai method
    messages?: Array<{ role: string; content: string | any[] }>;
    model?: string;
    temperature?: number;
    max_tokens?: number;
    stream?: boolean;
    // embeddings method
    input?: string | string[];
    dimensions?: number;
}

export interface AIKnowledgeDocumentParams {
    method: 'get' | 'list' | 'create' | 'update' | 'delete' | 'reindex' | 'download';
    projectId: string;
    // get, update, delete, reindex, download
    id?: string;
    externalId?: string;
    // list
    page?: number;
    limit?: number;
    filters?: Array<{ field: string; type: string; value: string | string[] }>;
    includeContent?: boolean;
    includeMetadata?: boolean;
    // create, update
    name?: string;
    content?: { text?: string; url?: string };
    tags?: string[];
    parser?: 'project' | 'tika' | 'unstructured' | 'llm';
    // update
    status?: 'pending' | 'published' | 'inactive';
    // reindex
    recrawl?: boolean;
    // create
    replace?: boolean;
    flags?: string[];
}

export interface AIKnowledgeProjectParams {
    method: 'get' | 'list' | 'create' | 'update' | 'delete' | 'tools' | 'datasources' | 'categories';
    // get, update, delete, tools, datasources
    id?: string;
    // list
    page?: number;
    perPage?: number;
    search?: string;
    category?: string;
    owned?: boolean;
    public?: boolean;
    withTools?: boolean;
    withDatasources?: boolean;
    // create, update
    name?: string;
    description?: string;
    ai?: { model?: string; prompt?: string; temperature?: number };
    // categories
    all?: boolean;
}

// Auth type for AI Knowledge API
export type AIKnowledgeAuth =
    | { type: 'apiKey'; apiKey: string }
    | { type: 'bearer'; /* uses client's default auth */ };

export interface WorkspaceSearchResult {
    id: string;
    name: string;
    slug?: string;
    description?: string;
}

export interface App {
    slug: string;
    name: string | Record<string, string>;
    description?: string | Record<string, string>;
    [key: string]: any;
}

export interface AppInstance {
    appSlug: string;
    appName?: string | Record<string, string>;
    appVersion?: string;
    slug?: string;
    disabled?: boolean;
    labels?: string[];
    config?: Record<string, any>;
}

export interface DetailedAppInstance extends AppInstance {
    photo?: string;
    automations?: any[];
    events?: { emit?: string[]; listen?: string[]; };
    blocks?: any[];
}

export interface PrismeFile {
    id?: string;
    name: string;
    url: string;
    mimetype: string;
    size: number;
    workspaceId: string;
    path: string;
    expiresAt?: string;
    expiresAfter?: number;
    metadata?: Record<string, any>;
    public?: boolean;
    shareToken?: string;
}

export interface UploadFileOptions {
    fileName?: string;
    contentType?: string;
    expiresAfter?: string | number;
    public?: boolean;
    shareToken?: boolean;
    metadata?: Record<string, any>;
}

export interface ListFilesParams {
    page?: number;
    limit?: number;
    query?: Record<string, any>;
    sort?: string;
}

/**
 * Derive the studio token-creation page for an environment:
 * <studio-origin>/settings/tokens. Falls back to deriving the studio origin
 * from the apiUrl (strip trailing /vN, strip leading "api." subdomain).
 */
function tokenCreationUrl(env?: { apiUrl?: string; studioUrl?: string }): string | undefined {
    if (!env) return undefined;
    if (env.studioUrl) {
        return `${env.studioUrl.replace(/\/+$/, '')}/settings/tokens`;
    }
    if (!env.apiUrl) return undefined;
    try {
        const url = new URL(env.apiUrl);
        const host = url.host.replace(/^api[.-]/, '');
        return `${url.protocol}//${host}/settings/tokens`;
    } catch {
        return undefined;
    }
}

export class PrismeApiClient {
    private workspaceId: string;
    private resolveTarget: (environment?: string) => EnvironmentTarget;
    private serverScriptPath?: string;
    private configDir?: string;

    constructor(config: PrismeConfig) {
        this.workspaceId = config.workspaceId;
        this.resolveTarget = config.resolveTarget;
        this.serverScriptPath = config.serverScriptPath;
        this.configDir = config.configDir;
    }

    /**
     * Where a request goes, with the only credentials it may carry. `apiUrl` is
     * what the caller resolved earlier in the same tool call: when it no longer
     * matches, the configuration changed in between, and the call stops.
     */
    private target(environment?: string, apiUrl?: string): EnvironmentTarget {
        const target = this.resolveTarget(environment);
        if (apiUrl && apiUrl !== target.apiUrl) {
            throw new Error(
                `Refusing to send this request: it was prepared for ${apiUrl}, but ` +
                    `${target.environment ? `environment "${target.environment}"` : 'the selected target'} ` +
                    `uses ${target.apiUrl}. Nothing was sent. Check the environment, then retry.`
            );
        }
        return target;
    }

    /** The token of this target, never another one's; throws when it has none. */
    private tokenOf(target: EnvironmentTarget): string {
        if (!target.apiKey) throw this.missingTokenError(target);
        return target.apiKey;
    }

    /**
     * The target's CA bundle. The resulting httpsAgent extends Node's built-in
     * roots with the configured PEM bundle.
     */
    private tlsOptions(target: EnvironmentTarget): { httpsAgent?: ReturnType<typeof createExtraCaAgent> } {
        const httpsAgent = createExtraCaAgent(target.nodeExtraCaCerts);
        return httpsAgent ? { httpsAgent } : {};
    }

    /**
     * Build the actionable "no credentials" error. It recommends the out-of-band
     * CLI command (which keeps the token out of the chat / off the wire to the
     * LLM provider) and mentions the `set_token` tool as a fallback with the
     * network-exposure caveat.
     */
    private missingTokenError(target: EnvironmentTarget): Error {
        const name = target.environment;
        if (!name) {
            return new Error(
                `No credentials for ${target.apiUrl} (PRISME_API_BASE_URL): set PRISME_API_KEY next to it, ` +
                    `or register an environment with the \`set-token\` CLI.`
            );
        }
        const tokenUrl = tokenCreationUrl(target);
        const createLine = tokenUrl
            ? `Create a token at ${tokenUrl}`
            : `Create a token in the Prisme.ai studio (Settings > Access Tokens)`;
        const cliCommand = setTokenCommand(name, {
            scriptPath: this.serverScriptPath,
            configDir: this.configDir,
        });

        return new Error(
            `No credentials for environment \`${name}\`.\n\n` +
                `Recommended (keeps your token private — it never enters this chat or reaches the LLM provider):\n` +
                `1. ${createLine}\n` +
                `2. Run this in your OWN terminal as one shell command. Copy the next line exactly; do not insert line breaks inside quoted paths. The CLI prompts for the token with hidden input, the Prisme API and Studio URLs, and an optional NODE_EXTRA_CA_CERTS PEM path:\n\n` +
                `   ${cliCommand}\n\n` +
                `3. Re-run your request.\n\n` +
                `Alternative: paste the token to me and I will call the \`set_token\` tool — but be aware the token would then be sent over the network to the LLM provider as part of this conversation.`
        );
    }

    /**
     * Validate a token against an environment with a cheap authenticated call
     * (GET /me). Returns the authenticated user on success; throws on 401/403
     * or network failure. Nothing is persisted here.
     */
    async probeToken(apiUrl: string, token: string, nodeExtraCaCerts?: string): Promise<any> {
        const httpsAgent = createExtraCaAgent(nodeExtraCaCerts);
        const probeClient = axios.create({
            baseURL: apiUrl,
            timeout: 15000,
            ...(httpsAgent ? { httpsAgent } : {}),
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
        const response = await probeClient.get('/me');
        return response.data;
    }

    // Client for one request: URL, token and CA bundle of the same target
    private getClient(apiUrl?: string, environment?: string): AxiosInstance {
        const target = this.target(environment, apiUrl);
        return axios.create({
            baseURL: target.apiUrl,
            ...this.tlsOptions(target),
            headers: {
                'Authorization': `Bearer ${this.tokenOf(target)}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Generic authenticated call to any Prisme.ai REST endpoint.
     * The Bearer token is injected server-side per environment and is NEVER
     * exposed to the caller. `path` is relative to the environment's apiUrl base
     * (which already includes /v2), e.g. "/orgs", "/me", "/workspaces/<id>".
     */
    async callApi(params: {
        method?: string;
        path: string;
        query?: Record<string, any>;
        body?: any;
        environment?: string;
        pick?: string[];
        asSession?: boolean;
        apiKey?: string;
        withUserBearer?: boolean;
    }): Promise<{ status: number; data: any }> {
        // One target for the three modes below, including the key-only one: a
        // caller-provided key must not go to a host nobody selected either.
        const target = this.target(params.environment);
        const method = (params.method || 'GET').toUpperCase();
        const url = params.path.startsWith('/') ? params.path : `/${params.path}`;
        let response;
        if (params.apiKey) {
            // Org/app key mode: authenticate with x-prismeai-api-key. By default NO
            // Bearer is sent, so the gateway resolves the org from the key without a
            // membership check (acting for an org you are not a member of).
            // With `withUserBearer`, ALSO send the user Bearer: combines a real user
            // identity (e.g. superadmin) with the org key's org context, so the
            // gateway can take the admin/owner path while the key selects the org.
            const headers: Record<string, string> = {
                'x-prismeai-api-key': params.apiKey,
                'Content-Type': 'application/json',
            };
            if (params.withUserBearer) {
                headers['Authorization'] = `Bearer ${this.tokenOf(target)}`;
            }
            response = await axios.request({
                baseURL: target.apiUrl,
                url,
                method: method as any,
                params: params.query,
                data: params.body,
                headers,
                ...this.tlsOptions(target),
            });
        } else if (params.asSession) {
            // Session mode: send the token as the `access-token` cookie (NOT as a
            // Bearer access token). Some endpoints (e.g. PUT /user/active-org) are
            // session-only and reject access tokens; cookie auth makes the call be
            // treated as a browser session, and the session (incl. active org) is
            // preserved across calls that reuse the same token.
            const effectiveApiKey = this.tokenOf(target);
            response = await axios.request({
                baseURL: target.apiUrl,
                url,
                method: method as any,
                params: params.query,
                data: params.body,
                headers: {
                    Cookie: `access-token=${effectiveApiKey}`,
                    'Content-Type': 'application/json',
                },
                ...this.tlsOptions(target),
            });
        } else {
            const client = this.getClient(target.apiUrl, target.environment);
            response = await client.request({
                url,
                method: method as any,
                params: params.query,
                data: params.body,
            });
        }
        let data = response.data;
        // Optional field projection — keeps large list endpoints usable by trimming
        // each item (or each entry of a `results`/`items` array) to the picked keys.
        if (params.pick && params.pick.length) {
            const proj = (o: any) =>
                o && typeof o === 'object' && !Array.isArray(o)
                    ? Object.fromEntries(
                          params.pick!.filter((k) => k in o).map((k) => [k, o[k]])
                      )
                    : o;
            if (Array.isArray(data)) {
                data = data.map(proj);
            } else if (data && Array.isArray(data.results)) {
                data = { ...data, results: data.results.map(proj) };
            } else if (data && Array.isArray(data.items)) {
                data = { ...data, items: data.items.map(proj) };
            } else {
                data = proj(data);
            }
        }
        return { status: response.status, data };
    }

    // Automation CRUD operations
    async createAutomation(automation: Automation, workspaceId?: string, apiUrl?: string, environment?: string): Promise<Automation> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/automations`,
            automation
        );
        return response.data;
    }

    async getAutomation(automationSlug: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<Automation> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}/automations/${automationSlug}`
        );
        return response.data;
    }

    async updateAutomation(automationSlug: string, automation: Partial<Automation>, workspaceId?: string, apiUrl?: string, environment?: string): Promise<Automation> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.patch(
            `/workspaces/${wsId}/automations/${automationSlug}`,
            automation
        );
        return response.data;
    }

    async deleteAutomation(automationSlug: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<{ slug: string }> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.delete(
            `/workspaces/${wsId}/automations/${automationSlug}`
        );
        return response.data;
    }

    async listAutomations(workspaceId?: string, apiUrl?: string, environment?: string): Promise<Record<string, any>> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}`
        );
        return response.data.automations || {};
    }

    // Automation execution
    async testAutomation(automationSlug: string, payload?: any, workspaceId?: string, apiUrl?: string, environment?: string): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/test/${automationSlug}`,
            { payload }
        );
        return response.data;
    }

    // Search events
    async search(query: SearchQuery, workspaceId?: string, apiUrl?: string, environment?: string): Promise<SearchResponse> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/search`,
            query
        );
        return response.data;
    }

    async listApps(params?: ListAppsParams, apiUrl?: string, environment?: string): Promise<App[]> {
        const client = this.getClient(apiUrl, environment);
        const response = await client.get('/apps', { params });
        return response.data;
    }

    async getApp(appSlug: string, apiUrl?: string, environment?: string): Promise<any> {
        const client = this.getClient(apiUrl, environment);
        const appResponse = await client.get(`/apps/${appSlug}`);
        const app = appResponse.data;

        if (app.workspaceId) {
            const workspaceResponse = await client.get(`/workspaces/${app.workspaceId}`);
            app.automations = workspaceResponse.data.automations || {};
        }

        return app;
    }

    // App Instance CRUD operations
    async installAppInstance(appInstance: AppInstance, workspaceId?: string, apiUrl?: string, environment?: string): Promise<DetailedAppInstance> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/apps`,
            appInstance
        );
        return response.data;
    }

    async listAppInstances(workspaceId?: string, apiUrl?: string, environment?: string): Promise<DetailedAppInstance[]> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}/apps`
        );
        return response.data;
    }

    async getAppInstance(instanceSlug: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<DetailedAppInstance> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}/apps/${instanceSlug}`
        );
        return response.data;
    }

    async updateAppInstance(instanceSlug: string, appInstance: Partial<AppInstance>, workspaceId?: string, apiUrl?: string, environment?: string): Promise<DetailedAppInstance> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.patch(
            `/workspaces/${wsId}/apps/${instanceSlug}`,
            appInstance
        );
        return response.data;
    }

    async uninstallAppInstance(instanceSlug: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<{ slug: string }> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.delete(
            `/workspaces/${wsId}/apps/${instanceSlug}`
        );
        return response.data;
    }

    async getAppInstanceConfig(instanceSlug: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<Record<string, any>> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}/apps/${instanceSlug}/config`
        );
        return response.data;
    }

    async updateAppInstanceConfig(instanceSlug: string, config: Record<string, any>, workspaceId?: string, apiUrl?: string, environment?: string): Promise<Record<string, any>> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.patch(
            `/workspaces/${wsId}/apps/${instanceSlug}/config`,
            config
        );
        return response.data;
    }

    async publishApp(body: { workspaceId: string; slug?: string; name?: string; description?: string | Record<string, string>; workspaceVersion?: string }, apiUrl?: string, environment?: string): Promise<any> {
        const client = this.getClient(apiUrl, environment);
        const response = await client.post('/apps', body);
        return response.data;
    }

    async unlockWorkspace(workspaceId?: string, apiUrl?: string, environment?: string): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.delete(`/workspaces/${wsId}/writeLock`);
        return response.data;
    }

    async createWorkspace(workspace: { name: string; description?: string | Record<string, string>; photo?: string; slug?: string; labels?: string[] }, apiUrl?: string, environment?: string): Promise<any> {
        const client = this.getClient(apiUrl, environment);
        const response = await client.post('/workspaces', workspace);
        return response.data;
    }

    async searchWorkspaces(params?: SearchWorkspacesParams, apiUrl?: string, environment?: string): Promise<WorkspaceSearchResult[]> {
        const client = this.getClient(apiUrl, environment);
        const response = await client.get('/workspaces', { params });
        return response.data;
    }

    async publishVersion(name: string, description: string, workspaceId?: string, apiUrl?: string, environment?: string): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/versions`,
            { name, description }
        );
        return response.data;
    }

    async getWorkspace(workspaceId?: string, apiUrl?: string, environment?: string): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(`/workspaces/${wsId}`);
        return response.data;
    }

    async pushWorkspaceVersion(
        body: {
            description: string | Record<string, string>;
            name?: string;
            repository?: { id: string };
        },
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(`/workspaces/${wsId}/versions`, body);
        return response.data;
    }

    async pullWorkspaceVersion(
        versionId: string,
        body?: {
            repository?: { id: string };
        },
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const encodedVersionId = encodeURIComponent(versionId);
        const response = await client.post(
            `/workspaces/${wsId}/versions/${encodedVersionId}/pull`,
            body || {}
        );
        return response.data;
    }

    async exportWorkspace(workspaceId?: string, apiUrl?: string, environment?: string): Promise<Buffer> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.post(
            `/workspaces/${wsId}/versions/current/export`,
            {},
            { responseType: 'arraybuffer' }
        );
        return Buffer.from(response.data);
    }

    async importWorkspace(archive: Buffer, prune: boolean = true, workspaceId?: string, apiUrl?: string, environment?: string): Promise<any> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const formData = new FormData();
        formData.append('archive', archive, { filename: 'workspace.zip', contentType: 'application/zip' });

        const response = await client.post(
            `/workspaces/${wsId}/import?prune=${prune}`,
            formData,
            {
                headers: formData.getHeaders(),
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
            }
        );
        return response.data;
    }

    // File CRUD operations
    async uploadFile(
        fileContent: Buffer,
        options: UploadFileOptions,
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<PrismeFile[]> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const formData = new FormData();
        formData.append('file', fileContent, {
            filename: options.fileName || 'upload',
            contentType: options.contentType || 'application/octet-stream',
        });
        if (options.expiresAfter !== undefined) {
            formData.append('expiresAfter', String(options.expiresAfter));
        }
        if (options.public !== undefined) {
            formData.append('public', String(options.public));
        }
        if (options.shareToken) {
            formData.append('shareToken', 'true');
        }
        if (options.metadata && Object.keys(options.metadata).length > 0) {
            formData.append('metadata', JSON.stringify(options.metadata));
        }

        const response = await client.post(
            `/workspaces/${wsId}/files`,
            formData,
            {
                headers: formData.getHeaders(),
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
            }
        );
        return response.data;
    }

    async listFiles(
        params?: ListFilesParams,
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<PrismeFile[]> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const queryParams: Record<string, any> = {};
        if (params?.page !== undefined) queryParams.page = params.page;
        if (params?.limit !== undefined) queryParams.limit = params.limit;
        if (params?.sort) queryParams.sort = params.sort;
        if (params?.query && Object.keys(params.query).length > 0) {
            queryParams.query = JSON.stringify(params.query);
        }
        const response = await client.get(
            `/workspaces/${wsId}/files`,
            { params: queryParams }
        );
        return response.data;
    }

    async getFile(
        fileId: string,
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<PrismeFile> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.get(
            `/workspaces/${wsId}/files/${encodeURIComponent(fileId)}`
        );
        return response.data;
    }

    async deleteFile(
        fileId: string,
        workspaceId?: string,
        apiUrl?: string,
        environment?: string
    ): Promise<{ id: string }> {
        const wsId = workspaceId || this.workspaceId;
        const client = this.getClient(apiUrl, environment);
        const response = await client.delete(
            `/workspaces/${wsId}/files/${encodeURIComponent(fileId)}`
        );
        return response.data;
    }

    // AI Knowledge API methods
    // AI Knowledge workspace IDs per environment
    private static readonly AIK_WORKSPACE_IDS: Record<string, string> = {
        'sandbox': 'gQxyd2S',
        'staging': '2AZ1OCD',
        'prod': 'wW3UZla',
    };

    // Helper to get the AI Knowledge workspace ID of a target from its API URL
    private getAIKnowledgeWorkspaceId(apiUrl: string): string {
        if (apiUrl.includes('sandbox.prisme.ai')) {
            return PrismeApiClient.AIK_WORKSPACE_IDS['sandbox'];
        }
        if (apiUrl.includes('staging.prisme.ai')) {
            return PrismeApiClient.AIK_WORKSPACE_IDS['staging'];
        }
        // Default to prod for studio.prisme.ai or any other
        return PrismeApiClient.AIK_WORKSPACE_IDS['prod'];
    }

    // Client for the AI Knowledge webhooks of one target. URL format:
    // <apiUrl>/workspaces/{aikWorkspaceId}/webhooks
    private createAIKnowledgeClient(target: EnvironmentTarget, auth: Record<string, string>): AxiosInstance {
        const wsId = this.getAIKnowledgeWorkspaceId(target.apiUrl);
        return axios.create({
            baseURL: `${target.apiUrl}/workspaces/${wsId}/webhooks`,
            ...this.tlsOptions(target),
            headers: { ...auth, 'Content-Type': 'application/json' },
        });
    }

    // AI Knowledge client with a project API key instead of the Bearer token
    private getAIKnowledgeClient(apiKey: string, environment?: string): AxiosInstance {
        return this.createAIKnowledgeClient(this.target(environment), {
            'knowledge-project-apikey': apiKey,
        });
    }

    async aiKnowledgeQuery(params: AIKnowledgeQueryParams, apiKey: string, environment?: string): Promise<any> {
        const client = this.getAIKnowledgeClient(apiKey, environment);
        const { method = 'query', ...rest } = params;

        if (method === 'context') {
            // For context method, rename text to userQuery
            const { text, ...contextRest } = rest;
            const response = await client.post('/retrieve-context', {
                userQuery: text,
                ...contextRest,
            });
            return response.data;
        } else {
            const response = await client.post('/query', rest);
            return response.data;
        }
    }

    async aiKnowledgeCompletion(params: AIKnowledgeCompletionParams, apiKey: string, environment?: string): Promise<any> {
        const client = this.getAIKnowledgeClient(apiKey, environment);
        const { method, ...rest } = params;

        switch (method) {
            case 'chat':
                const chatResponse = await client.post('/chat-completion', rest);
                return chatResponse.data;
            case 'openai':
                const openaiResponse = await client.post('/v1/chat/completions', rest);
                return openaiResponse.data;
            case 'embeddings':
                const embeddingsResponse = await client.post('/v1/embeddings', rest);
                return embeddingsResponse.data;
            case 'models':
                const modelsResponse = await client.get('/v1/models');
                return modelsResponse.data;
            default:
                throw new Error(`Unknown completion method: ${method}`);
        }
    }

    async aiKnowledgeDocument(params: AIKnowledgeDocumentParams, apiKey: string, environment?: string): Promise<any> {
        const client = this.getAIKnowledgeClient(apiKey, environment);
        const { method, projectId, id, externalId, page, limit, filters, includeContent, includeMetadata,
                name, content, tags, parser, status, recrawl, replace, flags } = params;

        switch (method) {
            case 'get':
                const getResponse = await client.get('/document', {
                    params: { projectId, id, externalId }
                });
                return getResponse.data;
            case 'list':
                const listResponse = await client.get('/documents', {
                    params: { projectId, page, limit, includeContent, includeMetadata,
                             filters: filters ? JSON.stringify(filters) : undefined }
                });
                return listResponse.data;
            case 'create':
                const createResponse = await client.post('/document', {
                    projectId, name, content, tags, parser, replace, flags, externalId
                });
                return createResponse.data;
            case 'update':
                const updateResponse = await client.patch('/document', {
                    name, content, tags, status
                }, {
                    params: { projectId, id, externalId }
                });
                return updateResponse.data;
            case 'delete':
                const deleteResponse = await client.delete('/document', {
                    params: { projectId, id, externalId }
                });
                return deleteResponse.data;
            case 'reindex':
                const reindexResponse = await client.post('/reindexFile', {
                    id, recrawl
                });
                return reindexResponse.data;
            case 'download':
                const downloadResponse = await client.get('/download', {
                    params: { id }
                });
                return downloadResponse.data;
            default:
                throw new Error(`Unknown document method: ${method}`);
        }
    }

    async aiKnowledgeProject(params: AIKnowledgeProjectParams, auth: AIKnowledgeAuth, environment?: string): Promise<any> {
        const { method, id, page, perPage, search, category, owned, public: isPublic,
                withTools, withDatasources, name, description, ai, all } = params;

        // Methods that use Bearer token (user auth) vs apiKey (project auth)
        const usesBearerToken = ['list', 'create', 'categories'].includes(method);

        let client: AxiosInstance;
        if (usesBearerToken) {
            if (auth.type !== 'bearer') {
                throw new Error(`Method "${method}" requires Bearer token auth (use workspaceName), not apiKey`);
            }
            const target = this.target(environment);
            client = this.createAIKnowledgeClient(target, {
                'Authorization': `Bearer ${this.tokenOf(target)}`,
            });
        } else {
            if (auth.type !== 'apiKey') {
                throw new Error(`Method "${method}" requires project apiKey, not Bearer token`);
            }
            client = this.getAIKnowledgeClient(auth.apiKey, environment);
        }

        switch (method) {
            case 'get':
                const getResponse = await client.get('/projects', { params: { id } });
                return getResponse.data;
            case 'list':
                const listResponse = await client.get('/projects', {
                    params: { page, perPage, search, category, owned, public: isPublic, withTools, withDatasources }
                });
                return listResponse.data;
            case 'create':
                const createResponse = await client.post('/projects', {
                    name, description, ai
                });
                return createResponse.data;
            case 'update':
                const updateResponse = await client.patch('/projects', {
                    id, name, description, ai
                });
                return updateResponse.data;
            case 'delete':
                const deleteResponse = await client.delete('/projects', { params: { id } });
                return deleteResponse.data;
            case 'tools':
                const toolsResponse = await client.get('/getProjectTools', { params: { projectId: id } });
                return toolsResponse.data;
            case 'datasources':
                const datasourcesResponse = await client.get('/getProjectDatasources', { params: { projectId: id } });
                return datasourcesResponse.data;
            case 'categories':
                const categoriesResponse = await client.get('/categories', { params: { all, owned, public: isPublic, search } });
                return categoriesResponse.data;
            default:
                throw new Error(`Unknown project method: ${method}`);
        }
    }
}
