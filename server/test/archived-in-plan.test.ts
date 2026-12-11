import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type TestEnv, testEnv } from './helpers.ts';

/** Rückmeldung FB-1: Archivierte Testfälle gehören nicht mehr zur Testbasis eines Plans. */
describe('Archivierte Testfälle in Plan-Kennzahlen', () => {
  let env: TestEnv;
  let planId = '';
  let cycleId = '';
  const exec = async (key: string) => (await env.call('GET', `/api/cycles/${cycleId}/executions?limit=50`)).body.items.find((e: any) => e.testCaseKey === key);
  before(async () => {
    env = await testEnv();
    await env.call('POST', '/api/projects', { key: 'AR', name: 'Archiv' });
    for (const t of ['A', 'B', 'C']) await env.call('POST', '/api/projects/AR/test-cases', { content: { title: t, steps: [{ action: 'x', expected: 'y' }] } });
    planId = (await env.call('POST', '/api/projects/AR/plans', { name: 'R1' })).body.id;
    cycleId = (await env.call('POST', '/api/projects/AR/cycles', { name: 'Lauf', planId })).body.id;
    await env.call('POST', `/api/cycles/${cycleId}/executions`, { testCaseIds: ['AR-T1', 'AR-T2', 'AR-T3'] });
    await env.call('POST', `/api/executions/${(await exec('AR-T1')).id}/result`, { status: 'PASS' });
    await env.call('POST', `/api/executions/${(await exec('AR-T2')).id}/result`, { status: 'FAIL', comment: 'Absturz' });
    await env.call('POST', '/api/references', { ownerType: 'TEST_EXECUTION', ownerId: (await exec('AR-T2')).id, provider: 'jira', externalKey: 'BUG-7', relation: 'DEFECT', status: 'Offen' });
    // AR-T2 nach dem Test geändert, dann archiviert
    assert.equal((await env.call('PUT', '/api/test-cases/AR-T2/content', { content: { title: 'B neu', steps: [{ action: 'x', expected: 'z' }] } })).status, 200);
    // Gegenprobe: vor dem Archivieren steht AR-T2 unter „geändert, nicht erneut getestet“
    assert.deepEqual((await env.call('GET', `/api/plans/${planId}/cockpit`)).body.changedNotTested.map((c: { key: string }) => c.key), ['AR-T2']);
    assert.equal((await env.call('POST', '/api/test-cases/archive', { ids: ['AR-T2'], archived: true })).status, 200);
  });
  after(() => env.close());

  it('Cockpit, Abschlussbericht und Planstatistik zählen den archivierten Testfall nicht', async () => {
    const c = (await env.call('GET', `/api/plans/${planId}/cockpit`)).body;
    assert.equal(c.current.testCases, 2);
    assert.equal(c.current.failed, 0);
    assert.deepEqual(c.problems, []);
    assert.deepEqual(c.changedNotTested, []);
    assert.equal(c.archivedTestCases, 1);
    // der verknüpfte Fehler bleibt ein offener Produktfehler, auch wenn der Testfall archiviert ist
    assert.deepEqual(c.openDefects.map((d: { key: string }) => d.key), ['BUG-7']);
    assert.equal(c.burn.reduce((a: number, d: { failed: number }) => a + d.failed, 0), 0);
    const plans = (await env.call('GET', '/api/projects/AR/plans')).body;
    assert.equal(plans.find((p: { id: string }) => p.id === planId).total, 2);
    const md = await env.app.request(`/api/reports/completion/${planId}?format=md`, { headers: { 'x-anemo-user': 'tester' } });
    assert.match(await md.text(), /1 archivierte Testfälle \(nicht Teil der Testbasis\)/);
  });

  it('im Zyklus sichtbar und markiert, aber ohne Einfluss auf den Fortschritt', async () => {
    const r = (await env.call('GET', `/api/cycles/${cycleId}/executions?limit=50`)).body;
    assert.equal(r.items.length, 3);
    assert.equal(r.items.find((e: any) => e.testCaseKey === 'AR-T2').testCaseArchived, true);
    assert.deepEqual(r.byStatus, { PASS: 1, NOT_EXECUTED: 1 });
  });

  it('archivierte Testfälle lassen sich nicht neu einplanen', async () => {
    const c2 = (await env.call('POST', '/api/projects/AR/cycles', { name: 'Lauf 2', planId })).body.id;
    const r = (await env.call('POST', `/api/cycles/${c2}/executions`, { testCaseIds: ['AR-T2'] })).body;
    assert.equal(r.added, 0);
    assert.deepEqual(r.skipped, ['AR-T2']);
  });
});
