import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { extractWorkspaceArchive, isInside } from '../src/workspace-archive.js';

function archive(entries: Record<string, string>): Buffer {
    const zip = new AdmZip();
    for (const [name, content] of Object.entries(entries)) {
        zip.addFile(name, Buffer.from(content));
    }
    // addFile normalizes some names; force the raw name a crafted export would carry.
    zip.getEntries().forEach((entry, i) => {
        entry.entryName = Object.keys(entries)[i];
    });
    return zip.toBuffer();
}

function withTmp(run: (dir: string) => void) {
    const base = mkdtempSync(join(tmpdir(), 'ws-archive-'));
    try {
        run(base);
    } finally {
        rmSync(base, { recursive: true, force: true });
    }
}

test('the current/ entries are written under the target folder', () => {
    withTmp((base) => {
        const target = join(base, 'ws');
        const written = extractWorkspaceArchive(
            archive({
                'current/index.yml': 'name: demo',
                'current/automations/hello.yml': 'slug: hello',
                'versions/1/index.yml': 'ignored',
            }),
            target,
        );
        assert.deepEqual(written.sort(), ['automations/hello.yml', 'index.yml']);
        assert.equal(readFileSync(join(target, 'automations/hello.yml'), 'utf8'), 'slug: hello');
        assert.equal(existsSync(join(target, 'versions')), false);
    });
});

test('an entry escaping the target folder rejects the archive and writes nothing', () => {
    withTmp((base) => {
        const target = join(base, 'ws');
        assert.throws(
            () =>
                extractWorkspaceArchive(
                    archive({
                        'current/index.yml': 'name: demo',
                        'current/../../escaped.txt': 'pwned',
                    }),
                    target,
                ),
            /outside/,
        );
        assert.equal(existsSync(join(base, 'escaped.txt')), false);
        assert.equal(existsSync(join(target, 'index.yml')), false);
    });
});

test('isInside refuses parent, sibling and absolute paths', () => {
    assert.equal(isInside('/a/ws', '/a/ws/x/y.yml'), true);
    assert.equal(isInside('/a/ws', '/a/ws'), false);
    assert.equal(isInside('/a/ws', '/a/ws-evil/x'), false);
    assert.equal(isInside('/a/ws', '/a/x'), false);
    assert.equal(isInside('/a/ws', '/etc/passwd'), false);
});

test('a name starting with two dots stays inside', () => {
    assert.equal(isInside('/a/ws', '/a/ws/..hidden.yml'), true);
});
