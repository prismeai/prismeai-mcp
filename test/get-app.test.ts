import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { PrismeApiClient } from '../src/api-client.js';

// An API client whose HTTP layer records each request and answers from `routes`
function fakeClient(routes: Record<string, any>) {
    const calls: string[] = [];
    const client = new PrismeApiClient({
        apiKey: 'test-token',
        workspaceId: 'own-wks',
        baseUrl: 'https://api.example.test/v2',
    } as any);
    (client as any).getClient = () =>
        axios.create({
            adapter: async (config) => {
                const call = `${(config.method || 'get').toUpperCase()} ${config.url}`;
                calls.push(call);
                if (!(call in routes)) {
                    const error: any = new Error('Request failed with status code 403');
                    error.response = { status: 403, data: { error: 'ForbiddenError' } };
                    throw error;
                }
                return { data: routes[call], status: 200, statusText: 'OK', headers: {}, config };
            },
        });
    return { client, calls };
}

test('getApp reads the app store entry only, not the publisher workspace', async () => {
    const { client, calls } = fakeClient({
        'GET /apps/Custom%20Code': {
            slug: 'Custom Code',
            workspaceId: 'publisher-wks',
            config: { block: 'https://cdn.example.test/setup.js' },
        },
    });
    const app = await client.getApp('Custom Code');
    assert.deepEqual(calls, ['GET /apps/Custom%20Code']);
    assert.equal(app.slug, 'Custom Code');
});

test('getAppInstanceAutomations reads them from the installing workspace', async () => {
    const automations = [{ slug: 'run', name: 'run', arguments: { function: { type: 'string' } } }];
    const { client, calls } = fakeClient({
        'GET /workspaces/own-wks/apps': [
            { slug: 'other', appSlug: 'Collection', automations: [] },
            { slug: 'Custom Code', appSlug: 'Custom Code', automations },
        ],
    });
    assert.deepEqual(await client.getAppInstanceAutomations('Custom Code'), automations);
    assert.equal(await client.getAppInstanceAutomations('missing'), undefined);
    assert.ok(calls.every((call) => call === 'GET /workspaces/own-wks/apps'));
});
