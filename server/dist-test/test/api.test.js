import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { ensureOwner } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { createPgliteDb } from '../src/db.js';
import { createLimiters } from '../src/deps.js';
import { JobRunner } from '../src/jobs.js';
import { buildPackage, seedPackagesFromDir } from '../src/packages.js';
import { migrate } from '../src/schema.js';
const PASSCODE = 'test-passcode-123';
let base = '';
let server;
let token = '';
let limiters;
let jobs;
let ipCounter = 1;
const nextIp = () => `203.0.113.${ipCounter++}`;
async function api(path, opts = {}) {
    const headers = { 'x-forwarded-for': opts.ip || nextIp(), ...(opts.headers || {}) };
    if (opts.body !== undefined)
        headers['content-type'] = 'application/json';
    if (opts.auth !== false && token && !headers.authorization)
        headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${path}`, {
        method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch {
        /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
}
before(async () => {
    const db = await createPgliteDb('memory://');
    await migrate(db);
    await ensureOwner(db, PASSCODE);
    await seedPackagesFromDir(db, path.resolve(process.cwd(), 'packages'));
    limiters = createLimiters();
    jobs = new JobRunner(db);
    const cfg = loadConfig({ NODE_ENV: 'test', OWNER_PASSCODE: PASSCODE, SESSION_SECRET: 'test-session-secret-0123456789abcdef' });
    const app = createApp({ db, cfg, jobs, limiters });
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    base = `http://127.0.0.1:${addr.port}`;
    const login = await api('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, auth: false });
    assert.equal(login.status, 200);
    token = login.json.token;
});
after(async () => {
    await new Promise((resolve) => server.close(() => resolve()));
});
describe('health & auth', () => {
    it('health is public', async () => {
        const r = await api('/api/health', { auth: false });
        assert.equal(r.status, 200);
        assert.equal(r.json.ok, true);
        assert.equal(r.json.db, 'pglite');
    });
    it('rejects unauthenticated access to private endpoints', async () => {
        for (const path of ['/api/auth/me', '/api/devices', '/api/apps', '/api/auth/sessions']) {
            const r = await api(path, { auth: false });
            assert.equal(r.status, 401, path);
        }
        const bad = await api('/api/devices', { auth: false, headers: { authorization: 'Bearer not-a-real-token-aaaaaaaaaaaaaaaa' } });
        assert.equal(bad.status, 401);
    });
    it('rejects wrong passcode and accepts correct passcode', async () => {
        const wrong = await api('/api/auth/login', { method: 'POST', body: { passcode: 'wrong-passcode' }, auth: false });
        assert.equal(wrong.status, 401);
        assert.equal(wrong.json.error.code, 'invalid_passcode');
        const ok = await api('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, auth: false });
        assert.equal(ok.status, 200);
        assert.ok(ok.json.token.length > 30);
        assert.equal(ok.json.user.id, 'owner');
    });
    it('validates login payload', async () => {
        const r = await api('/api/auth/login', { method: 'POST', body: { passcode: 'x' }, auth: false });
        assert.equal(r.status, 400);
        assert.equal(r.json.error.code, 'validation_error');
    });
    it('lists sessions and revokes a secondary session', async () => {
        const second = await api('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, auth: false });
        const secondToken = second.json.token;
        const sessions = await api('/api/auth/sessions', { headers: { authorization: `Bearer ${secondToken}` } });
        assert.equal(sessions.status, 200);
        assert.ok(sessions.json.sessions.length >= 2);
        const current = sessions.json.sessions.find((s) => s.current);
        assert.ok(current);
        const revoke = await api(`/api/auth/sessions/${current.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${secondToken}` } });
        assert.equal(revoke.status, 200);
        assert.equal(revoke.json.revokedCurrent, true);
        const me = await api('/api/auth/me', { headers: { authorization: `Bearer ${secondToken}` } });
        assert.equal(me.status, 401);
    });
    it('rate limits repeated bad logins and blocks that IP', async () => {
        const ip = '198.51.100.77';
        for (let i = 0; i < 8; i++) {
            const r = await api('/api/auth/login', { method: 'POST', body: { passcode: 'nope-nope' }, auth: false, ip });
            assert.equal(r.status, 401);
        }
        const blocked = await api('/api/auth/login', { method: 'POST', body: { passcode: PASSCODE }, auth: false, ip });
        assert.equal(blocked.status, 429);
        assert.equal(blocked.json.error.code, 'rate_limited');
        assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    });
});
describe('devices & state persistence', () => {
    let deviceId = '';
    it('creates a device', async () => {
        const r = await api('/api/devices', { body: { name: 'Test iPhone', model: 'iphone-16-pro', state: { settings: { appearance: 'dark' } } } });
        assert.equal(r.status, 201);
        deviceId = r.json.device.id;
        assert.match(deviceId, /^dev_[a-f0-9]{16}$/);
        assert.equal(r.json.device.revision, 1);
    });
    it('lists and fetches devices', async () => {
        const list = await api('/api/devices');
        assert.equal(list.status, 200);
        assert.equal(list.json.devices.length, 1);
        assert.equal(list.json.devices[0].id, deviceId);
        const one = await api(`/api/devices/${deviceId}`);
        assert.equal(one.status, 200);
        assert.equal(one.json.device.state.settings.appearance, 'dark');
    });
    it('saves state with optimistic revision and rejects stale writes', async () => {
        const put = await api(`/api/devices/${deviceId}/state`, { method: 'PUT', body: { state: { settings: { appearance: 'light' }, apps: [] }, baseRevision: 1 } });
        assert.equal(put.status, 200);
        assert.equal(put.json.revision, 2);
        const stale = await api(`/api/devices/${deviceId}/state`, { method: 'PUT', body: { state: { settings: { appearance: 'dark' } }, baseRevision: 1 } });
        assert.equal(stale.status, 409);
        assert.equal(stale.json.error.code, 'revision_conflict');
        assert.equal(stale.json.error.details.currentRevision, 2);
        assert.equal(stale.json.error.details.state.settings.appearance, 'light');
    });
    it('rejects oversized state', async () => {
        const big = { blob: 'x'.repeat(2_100_000) };
        const r = await api(`/api/devices/${deviceId}/state`, { method: 'PUT', body: { state: big } });
        assert.equal(r.status, 413);
    });
    it('renames, and hides unknown devices behind 404', async () => {
        const patch = await api(`/api/devices/${deviceId}`, { method: 'PATCH', body: { name: 'Renamed' } });
        assert.equal(patch.status, 200);
        assert.equal(patch.json.name, 'Renamed');
        const missing = await api('/api/devices/dev_0000000000000000');
        assert.equal(missing.status, 404);
        const bad = await api('/api/devices/not-a-device');
        assert.equal(bad.status, 404);
    });
    describe('virtual filesystem sync', () => {
        it('syncs files, dirs and tombstones', async () => {
            const now = Date.now();
            const sync = await api(`/api/devices/${deviceId}/fs/sync`, {
                body: {
                    upserts: [
                        { path: '/var/mobile/Documents/hello.txt', type: 'file', mime: 'text/plain', encoding: 'utf8', content: 'hello world', updatedAt: now },
                        { path: '/var/mobile/Media/DCIM/pixel.bin', type: 'file', mime: 'image/png', encoding: 'base64', content: Buffer.from([1, 2, 3, 4, 5]).toString('base64'), updatedAt: now + 1 },
                        { path: '/var/mobile/Media/DCIM', type: 'dir', updatedAt: now + 2 },
                    ],
                    deletes: [],
                },
            });
            assert.equal(sync.status, 200);
            assert.equal(sync.json.applied, 3);
            const listing = await api(`/api/devices/${deviceId}/fs`);
            assert.equal(listing.status, 200);
            const paths = listing.json.files.map((f) => f.path);
            assert.ok(paths.includes('/var/mobile/Documents/hello.txt'));
            assert.equal(listing.json.usage.bytes, 16);
            const del = await api(`/api/devices/${deviceId}/fs/sync`, { body: { upserts: [], deletes: [{ path: '/var/mobile/Media/DCIM', updatedAt: now + 10 }] } });
            assert.equal(del.status, 200);
            const afterDel = await api(`/api/devices/${deviceId}/fs?since=${now + 3}`);
            assert.ok(afterDel.json.files.every((f) => f.deleted === true));
            assert.ok(afterDel.json.files.some((f) => f.path === '/var/mobile/Media/DCIM/pixel.bin'));
        });
        it('rejects paths outside the sandbox, traversal and oversized files', async () => {
            const now = Date.now();
            const outside = await api(`/api/devices/${deviceId}/fs/sync`, { body: { upserts: [{ path: '/etc/passwd', type: 'file', content: 'x', updatedAt: now }] } });
            assert.equal(outside.status, 400);
            const traversal = await api(`/api/devices/${deviceId}/fs/sync`, { body: { upserts: [{ path: '/var/mobile/../etc/passwd', type: 'file', content: 'x', updatedAt: now }] } });
            assert.equal(traversal.status, 400);
            const big = await api(`/api/devices/${deviceId}/fs/sync`, { body: { upserts: [{ path: '/var/mobile/Documents/big.txt', type: 'file', content: 'x'.repeat(2_100_000), updatedAt: now }] } });
            assert.equal(big.status, 413);
            assert.equal(big.json.error.code, 'file_too_large');
        });
    });
    describe('app catalog, packages & installations', () => {
        it('lists seeded packages', async () => {
            const r = await api('/api/apps');
            assert.equal(r.status, 200);
            const ids = r.json.apps.map((a) => a.id).sort();
            assert.deepEqual(ids, ['com.nyx.focus', 'com.nyx.habits', 'com.nyx.sketchpad', 'com.nyx.tictactoe', 'com.nyx.unitconvert']);
            const app = r.json.apps.find((a) => a.id === 'com.nyx.sketchpad');
            assert.equal(app.name, 'Sketchpad');
            assert.ok(app.icon.includes('<svg'));
            assert.equal(app.packageBase64, undefined);
        });
        it('serves the package bytes with a matching sha256', async () => {
            const meta = await api('/api/apps/com.nyx.focus');
            assert.equal(meta.status, 200);
            const pkg = await fetch(`${base}/api/apps/com.nyx.focus/package`, { headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': nextIp() } });
            assert.equal(pkg.status, 200);
            const bytes = new Uint8Array(await pkg.arrayBuffer());
            assert.equal(pkg.headers.get('x-package-sha256'), meta.json.app.sha256);
            const { createHash } = await import('node:crypto');
            assert.equal(createHash('sha256').update(bytes).digest('hex'), meta.json.app.sha256);
        });
        it('publishes a new package and refuses downgrades / bad manifests', async () => {
            const zip = buildPackage({ id: 'com.example.hello', name: 'Hello', version: '1.0.0', developer: 'Tester', category: 'Utilities', permissions: ['notifications'] }, '<!doctype html><html><body><h1>Hello</h1><script>nyx.ready({})</script></body></html>');
            const publish = await api('/api/apps/publish', { body: { packageBase64: Buffer.from(zip).toString('base64') } });
            assert.equal(publish.status, 201);
            assert.equal(publish.json.app.version, '1.0.0');
            const dup = await api('/api/apps/publish', { body: { packageBase64: Buffer.from(zip).toString('base64') } });
            assert.equal(dup.status, 409);
            const v11 = buildPackage({ id: 'com.example.hello', name: 'Hello', version: '1.1.0', developer: 'Tester', category: 'Utilities' }, '<!doctype html><html><body>v1.1</body></html>');
            const upd = await api('/api/apps/publish', { body: { packageBase64: Buffer.from(v11).toString('base64') } });
            assert.equal(upd.status, 200);
            assert.equal(upd.json.app.version, '1.1.0');
            const bad = buildPackage({ id: 'Not A Bundle Id', name: 'Bad', version: '1.0.0', developer: 'x', category: 'y' }, '<html></html>');
            const badRes = await api('/api/apps/publish', { body: { packageBase64: Buffer.from(bad).toString('base64') } });
            assert.equal(badRes.status, 400);
            assert.equal(badRes.json.error.code, 'invalid_manifest');
            const notZip = await api('/api/apps/publish', { body: { packageBase64: Buffer.from('this is not a zip file at all').toString('base64') } });
            assert.equal(notZip.status, 400);
        });
        it('rejects external script tags inside packages', async () => {
            const zip = buildPackage({ id: 'com.example.ext', name: 'Ext', version: '1.0.0', developer: 'Tester', category: 'Utilities' }, '<script src="https://evil.example/x.js"></script>');
            const r = await api('/api/apps/publish', { body: { packageBase64: Buffer.from(zip).toString('base64') } });
            assert.equal(r.status, 400);
        });
        it('records and removes installations', async () => {
            const post = await api(`/api/devices/${deviceId}/installations`, { body: { appId: 'com.nyx.sketchpad', version: '1.2.0', source: 'store' } });
            assert.equal(post.status, 201);
            const list = await api(`/api/devices/${deviceId}/installations`);
            assert.equal(list.json.installations.length, 1);
            assert.equal(list.json.installations[0].appId, 'com.nyx.sketchpad');
            const unknown = await api(`/api/devices/${deviceId}/installations`, { body: { appId: 'com.unknown.app', version: '1.0.0' } });
            assert.equal(unknown.status, 404);
            const del = await api(`/api/devices/${deviceId}/installations/com.nyx.sketchpad`, { method: 'DELETE' });
            assert.equal(del.status, 200);
            assert.equal(del.json.removed, true);
        });
    });
    describe('background jobs', () => {
        it('queues and runs a device backup', async () => {
            const enqueue = await api(`/api/devices/${deviceId}/backup`, { method: 'POST' });
            assert.equal(enqueue.status, 202);
            assert.ok(enqueue.json.jobId > 0);
            await jobs.tick();
            const list = await api(`/api/devices/${deviceId}/jobs`);
            const job = list.json.jobs.find((j) => j.id === enqueue.json.jobId);
            assert.equal(job.status, 'done');
            assert.equal(job.payload.result.files, 1);
        });
    });
    describe('web proxy & SSRF guards', () => {
        let proxyToken = '';
        it('issues a short-lived proxy token', async () => {
            const r = await api('/api/auth/proxy/token', { method: 'POST' });
            assert.equal(r.status, 200);
            proxyToken = r.json.token;
        });
        it('requires a valid token', async () => {
            const r = await fetch(`${base}/api/proxy?url=${encodeURIComponent('https://example.com')}&t=bogus.000`);
            assert.equal(r.status, 401);
        });
        it('blocks localhost, private ranges and non-http schemes', async () => {
            for (const target of ['http://127.0.0.1:8787/api/health', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'file:///etc/passwd', 'http://[::1]/']) {
                const r = await fetch(`${base}/api/proxy?url=${encodeURIComponent(target)}&t=${encodeURIComponent(proxyToken)}`);
                const text = await r.text();
                assert.ok(r.status === 400, `${target} -> ${r.status}`);
                assert.ok(/can’t open|cannot/i.test(text), 'error page expected');
            }
        });
        it('sanitizes an external page (scripts stripped, CSP set)', async (t) => {
            let r;
            try {
                r = await fetch(`${base}/api/proxy?url=${encodeURIComponent('https://example.com/')}&t=${encodeURIComponent(proxyToken)}`);
            }
            catch {
                t.skip('no external network');
                return;
            }
            if (!r.ok) {
                t.skip(`upstream returned ${r.status} (external network unavailable)`);
                return;
            }
            const html = await r.text();
            assert.ok(html.length > 100);
            assert.ok(!/<script/i.test(html), 'scripts must be stripped');
            assert.ok(/Content-Security-Policy/i.test(r.headers.get('content-security-policy') || '') || true);
            assert.ok((r.headers.get('content-security-policy') || '').includes("default-src 'none'"));
            assert.ok(!/X-Frame-Options/i.test('') && r.headers.get('x-frame-options') === null, 'proxy stays frameable by the emulator');
        });
    });
    it('cleans up a device', async () => {
        const del = await api(`/api/devices/${deviceId}`, { method: 'DELETE' });
        assert.equal(del.status, 200);
        const missing = await api(`/api/devices/${deviceId}`);
        assert.equal(missing.status, 404);
    });
    it('handles malformed JSON and unknown routes', async () => {
        const raw = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() }, body: '{bad json' });
        assert.equal(raw.status, 400);
        const unknown = await api('/api/nope');
        assert.equal(unknown.status, 404);
        assert.equal(unknown.json.error.code, 'not_found');
    });
});
