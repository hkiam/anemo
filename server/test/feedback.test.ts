import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type TestEnv, testEnv } from './helpers.ts';

/** 1×1-PNG */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Rückmeldungen: melden, bewerten, beantworten – auch durch Agenten', () => {
  let env: TestEnv;
  const PW = 'Sehr-geheim-12345';
  const cookies = new Map<string, string>();
  const tokens = new Map<string, string>();
  const uid: Record<string, string> = {};
  let n = 0;
  const req = async (user: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await env.app.request(path, { method, headers: { 'content-type': 'application/json', host: 'anemo.test', ...(user && cookies.has(user) ? { cookie: cookies.get(user)! } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const type = res.headers.get('content-type') ?? '';
    if (type.startsWith('image/')) return { status: res.status, body: Buffer.from(await res.arrayBuffer()), type, setCookie: null };
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, type, setCookie: res.headers.get('set-cookie') };
  };
  const login = async (u: string) => { const r = await req(null, 'POST', '/api/auth/login', { username: u, password: PW }); cookies.set(u, r.setCookie!.split(';')[0]!); };
  const tool = async (user: string, name: string, args: object) => {
    const r = await req(null, 'POST', '/api/mcp', { jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }, { authorization: `Bearer ${tokens.get(user)}` });
    const result = r.body.result;
    return { error: !!result.isError, text: result.content[0].text as string, content: result.content as { type: string; mimeType?: string; data?: string }[], data: result.structuredContent };
  };

  before(async () => {
    env = await testEnv({ authMode: 'on' });
    process.env.ANEMO_ADMIN_PASSWORD = PW;
    const { bootstrapAdmin } = await import('../src/modules/auth/index.ts');
    await bootstrapAdmin(env.db, '/dev/null', () => {});
    delete process.env.ANEMO_ADMIN_PASSWORD;
    await login('admin');
    for (const u of ['rita', 'tria']) {
      const r = await req('admin', 'POST', '/api/admin/users', { username: u, displayName: u, password: PW });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      uid[u] = r.body.id;
      await login(u);
    }
    for (const key of ['GEH', 'ZU']) {
      assert.equal((await req('admin', 'POST', '/api/projects', { key, name: key })).status, 201);
      assert.equal((await req('admin', 'PUT', `/api/projects/${key}/visibility`, { visibility: 'restricted' })).status, 204);
    }
    await req('admin', 'PUT', '/api/projects/GEH/members', { principalType: 'user', principalId: uid.rita, role: 'TESTER' });
    assert.equal((await req('admin', 'PUT', '/api/admin/permissions', { principalType: 'user', principalId: uid.tria, permission: 'FEEDBACK_TRIAGE', granted: true })).status, 204);
    for (const u of ['admin', 'tria', 'rita']) tokens.set(u, (await req(u, 'POST', '/api/auth/tokens', { name: 'mcp', expiresDays: 1 })).body.token);
  });
  after(() => env.close());

  it('jeder Angemeldete meldet mit Kontext, Bildschirmfoto und Protokoll und sieht seine Rückmeldungen', async () => {
    const r = await req('rita', 'POST', '/api/feedback', {
      kind: 'BUG', title: 'Spalte lässt sich nicht verbreitern', description: 'Ziehen am Rand tut nichts',
      projectKey: 'GEH', context: { route: '#/p/GEH/repo', viewport: '1440×900' }, log: [{ level: 'error', message: 'TypeError: x is undefined' }],
      screenshot: `data:image/png;base64,${PNG}`,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.key, 'FB-1');
    // Projekt, das Rita nicht sehen darf: keine Zuordnung (sonst ließe sich die Sichtbarkeit steuern)
    assert.equal((await req('rita', 'POST', '/api/feedback', { kind: 'FEATURE', title: 'Dunkles Thema', projectKey: 'ZU' })).status, 201);
    const two = await env.db`select project_id from feedback where number = 2`;
    assert.equal(two[0]!.projectId, null);
    const mine = await req('rita', 'GET', '/api/feedback/mine');
    assert.deepEqual(mine.body.map((f: { key: string; status: string }) => [f.key, f.status]), [['FB-2', 'NEW'], ['FB-1', 'NEW']]);
    const own = await req('rita', 'GET', '/api/feedback/FB-1');
    assert.equal(own.body.log[0].message, 'TypeError: x is undefined');
    assert.equal(own.body.assessment, undefined);
    const img = await req('rita', 'GET', '/api/feedback/FB-1/screenshot');
    assert.equal(img.type, 'image/png');
    assert.deepEqual(img.body, Buffer.from(PNG, 'base64'));
  });

  it('ungültige Eingaben werden abgewiesen', async () => {
    assert.equal((await req('rita', 'POST', '/api/feedback', { kind: 'BUG', title: ' ' })).status, 400);
    assert.equal((await req('rita', 'POST', '/api/feedback', { kind: 'BUG', title: 'x', screenshot: 'data:text/html;base64,PGI+' })).status, 400);
    assert.equal((await req(null, 'POST', '/api/feedback', { kind: 'BUG', title: 'x' })).status, 401);
  });

  it('ohne Recht „Rückmeldungen bearbeiten“: keine fremden Rückmeldungen, keine Bewertung', async () => {
    assert.equal((await req('rita', 'GET', '/api/feedback')).status, 403);
    assert.equal((await req('rita', 'PATCH', '/api/feedback/FB-1', { status: 'DONE' })).status, 403);
    assert.equal((await req('tria', 'GET', '/api/feedback/mine')).body.length, 0);
    await req('tria', 'POST', '/api/feedback', { kind: 'QUESTION', title: 'Wie exportiere ich?' });
    assert.equal((await req('rita', 'GET', '/api/feedback/FB-3')).status, 404);
  });

  it('Bearbeitung: Liste, Bildschirmfoto nur bei Leserecht am Projekt, Bewertung und Antwort', async () => {
    const list = await req('tria', 'GET', '/api/feedback?status=open');
    assert.deepEqual(list.body.map((f: { key: string }) => f.key), ['FB-3', 'FB-2', 'FB-1']);
    const fb1 = list.body.find((f: { key: string }) => f.key === 'FB-1');
    assert.equal(fb1.hasScreenshot, false, 'Tria sieht Projekt GEH nicht');
    const detail = await req('tria', 'GET', '/api/feedback/FB-1');
    assert.equal(detail.body.log, null);
    assert.match(detail.body.withheld, /nicht sehen/);
    assert.equal((await req('tria', 'GET', '/api/feedback/FB-1/screenshot')).status, 404);
    assert.equal((await req('admin', 'GET', '/api/feedback/FB-1/screenshot')).status, 200);
    assert.equal((await req('tria', 'GET', '/api/feedback?q=verbreitern')).body.length, 1);

    const upd = await req('tria', 'PATCH', '/api/feedback/FB-1', { status: 'ACCEPTED', priority: 'HIGH', labels: ['spalten', 'spalten', 'ui'], assessment: 'Ursache: Griff zu schmal', response: 'Danke, wir kümmern uns.' });
    assert.equal(upd.status, 200, JSON.stringify(upd.body));
    assert.deepEqual([upd.body.status, upd.body.priority, upd.body.labels, upd.body.handledBy], ['ACCEPTED', 'HIGH', ['spalten', 'ui'], 'tria']);
    const seen = await req('rita', 'GET', '/api/feedback/FB-1');
    assert.equal(seen.body.response, 'Danke, wir kümmern uns.');
    assert.equal(seen.body.assessment, undefined, 'Bewertung bleibt intern');
    assert.equal((await req('rita', 'DELETE', '/api/feedback/FB-1')).status, 409, 'in Bearbeitung: nicht mehr zurückziehen');
    const dup = await req('tria', 'PATCH', '/api/feedback/FB-2', { duplicateOf: 'FB-1' });
    assert.deepEqual([dup.body.status, dup.body.duplicateOf], ['DUPLICATE', 1]);
    assert.equal((await req('tria', 'PATCH', '/api/feedback/FB-2', { duplicateOf: 'FB-2' })).status, 400);
    assert.deepEqual((await req('tria', 'GET', '/api/feedback?status=open')).body.map((f: { key: string }) => f.key), ['FB-3', 'FB-1']);
    assert.equal((await req('tria', 'GET', '/api/feedback?label=ui')).body.length, 1);
    const events = await env.db`select type from domain_event where aggregate_type = 'Feedback' order by seq`;
    assert.ok(events.some((e) => e.type === 'FeedbackUpdated'));
  });

  it('Agenten über MCP: auflisten, mit Bildschirmfoto lesen, bewerten', async () => {
    const list = await tool('admin', 'list_feedback', {});
    assert.equal(list.error, false, list.text);
    assert.deepEqual(list.data.items.map((f: { key: string }) => f.key), ['FB-3', 'FB-1']);
    const one = await tool('admin', 'get_feedback', { key: 'FB-1' });
    assert.equal(one.error, false, one.text);
    assert.equal(one.data.title, 'Spalte lässt sich nicht verbreitern');
    assert.deepEqual(one.content[1], { type: 'image', mimeType: 'image/png', data: PNG });
    const upd = await tool('admin', 'update_feedback', { key: 'FB-1', status: 'DONE', fixedIn: '0.9.5', response: 'Behoben in 0.9.5' });
    assert.equal(upd.error, false, upd.text);
    assert.deepEqual([upd.data.status, upd.data.fixedIn], ['DONE', '0.9.5']);
    // ohne Leserecht am Projekt kein Bild, ohne Recht gar nichts
    assert.equal((await tool('tria', 'get_feedback', { key: 'FB-1' })).content.length, 1);
    assert.match((await tool('rita', 'list_feedback', {})).text, /^403/);
  });

  it('eigene, noch neue Rückmeldung zurückziehen', async () => {
    const r = await req('rita', 'POST', '/api/feedback', { kind: 'QUESTION', title: 'Versehentlich' });
    assert.equal((await req('rita', 'DELETE', `/api/feedback/${r.body.key}`)).status, 204);
    assert.equal((await req('rita', 'GET', `/api/feedback/${r.body.key}`)).status, 404);
  });
});
