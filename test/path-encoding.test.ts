import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { encodePathSegment } from '../src/path-encoding.js';
import { PrismeApiClient } from '../src/api-client.js';

test('a slug with slashes becomes one path segment', () => {
    assert.equal(encodePathSegment('v1/agents/agent_id'), 'v1%2Fagents%2Fagent_id');
});

test('a slug without reserved characters is unchanged', () => {
    assert.equal(encodePathSegment('my-automation_1'), 'my-automation_1');
});

test('an already encoded slug is not encoded twice', () => {
    assert.equal(encodePathSegment('v1%2Fmodels%2Fmodel_id'), 'v1%2Fmodels%2Fmodel_id');
    assert.equal(encodePathSegment('v1%2fmodels/model_id'), 'v1%2Fmodels%2Fmodel_id');
});

test('spaces and other reserved characters are encoded', () => {
    assert.equal(encodePathSegment('My automation?#'), 'My%20automation%3F%23');
});

test('a "%" that is not an escape is encoded as-is', () => {
    assert.equal(encodePathSegment('100%done'), '100%25done');
});

test('the API client sends slugs as one path segment', async () => {
    const calls: string[] = [];
    const client = new PrismeApiClient({
        apiKey: 'test-token',
        workspaceId: 'wks',
        baseUrl: 'https://api.example.test/v2',
    } as any);
    // Replace the HTTP layer: record the request path, return an empty body.
    (client as any).getClient = () => {
        const instance = axios.create({
            adapter: async (config) => {
                calls.push(`${(config.method || 'get').toUpperCase()} ${config.url}`);
                return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
            },
        });
        return instance;
    };

    const slug = 'v1/agents/agent_id';
    const encoded = 'v1%2Fagents%2Fagent_id';
    await client.getAutomation(slug);
    await client.updateAutomation(slug, {} as any);
    await client.deleteAutomation(slug);
    await client.testAutomation(slug, {});
    await client.getAutomation(encoded);
    await client.getApp('Some/App');
    await client.getAppInstance('Some/Instance');
    await client.getAppInstanceConfig('Some/Instance');

    assert.deepEqual(calls, [
        `GET /workspaces/wks/automations/${encoded}`,
        `PATCH /workspaces/wks/automations/${encoded}`,
        `DELETE /workspaces/wks/automations/${encoded}`,
        `POST /workspaces/wks/test/${encoded}`,
        `GET /workspaces/wks/automations/${encoded}`,
        'GET /apps/Some%2FApp',
        'GET /workspaces/wks/apps/Some%2FInstance',
        'GET /workspaces/wks/apps/Some%2FInstance/config',
    ]);
});
