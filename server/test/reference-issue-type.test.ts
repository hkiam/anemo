import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { applyReferenceUpdates } from '../src/modules/integrations/refs.ts';
import { type TestEnv, testEnv } from './helpers.ts';

/** Rückmeldung FB-4: Vorgangstyp des Tickets am Verweis, abgeglichen und in der Abfragesprache filterbar. */
describe('Verweise: Vorgangstyp (tickettyp)', () => {
  let env: TestEnv;
  const keys = async (aql: string) => {
    const r = await env.call('GET', `/api/projects/TT/test-cases?aql=${encodeURIComponent(aql)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items.map((t: { key: string }) => t.key);
  };
  before(async () => {
    env = await testEnv();
    await env.call('POST', '/api/projects', { key: 'TT', name: 'Typen' });
    const ids: string[] = [];
    for (const t of ['A', 'B', 'C']) ids.push((await env.call('POST', '/api/projects/TT/test-cases', { content: { title: t } })).body.id);
    await env.call('POST', '/api/references', { ownerType: 'TEST_CASE', ownerId: ids[0], provider: 'jira', externalKey: 'FAB-1', relation: 'DEFECT' });
    await env.call('POST', '/api/references', { ownerType: 'TEST_CASE', ownerId: ids[1], provider: 'jira', externalKey: 'FAB-2', relation: 'STORY' });
    await env.call('POST', '/api/references', { ownerType: 'TEST_CASE', ownerId: ids[2], provider: 'jira', externalKey: 'FAB-3', relation: 'REQUIREMENT', issueType: 'Epic' });
  });
  after(() => env.close());

  it('Abgleich übernimmt den Vorgangstyp; Verweis liefert ihn aus', async () => {
    const r = await applyReferenceUpdates(env.db, 'jira', [
      { key: 'FAB-1', title: 'Absturz', status: 'Offen', url: null, issueType: 'Bug' },
      { key: 'FAB-2', title: 'Anmeldung', status: 'Offen', url: null, issueType: 'Story' },
      { key: 'FAB-3', title: 'Zielbild', status: 'Offen', url: null },
    ]);
    assert.equal(r.updated, 3);
    const ref = (await env.call('GET', '/api/references/by-key/jira/FAB-1')).body;
    assert.equal(JSON.stringify(ref).includes('"issueType":"Bug"'), true, JSON.stringify(ref));
    // ohne Typ im Abgleich bleibt der bekannte erhalten
    const [x] = await env.db`select issue_type from external_reference where external_key = 'FAB-3'`;
    assert.equal(x!.issueType, 'Epic');
  });

  it('AQL: tickettyp = / IN / != / IST LEER, auch als verweis.typ', async () => {
    assert.deepEqual(await keys('tickettyp = bug'), ['TT-T1']);
    assert.deepEqual(await keys('tickettyp IN (Story, Epic)'), ['TT-T2', 'TT-T3']);
    assert.deepEqual(await keys('tickettyp != Bug'), ['TT-T2', 'TT-T3']);
    assert.deepEqual(await keys('vorgangstyp ~ sto'), ['TT-T2']);
    assert.deepEqual(await keys('verweis.typ = Bug'), ['TT-T1']);
  });

  it('Release-Cockpit gruppiert die Testfälle nach Tickettyp', async () => {
    const planId = (await env.call('POST', '/api/projects/TT/plans', { name: 'R1' })).body.id;
    const cycleId = (await env.call('POST', '/api/projects/TT/cycles', { name: 'Lauf', planId })).body.id;
    await env.call('POST', `/api/cycles/${cycleId}/executions`, { testCaseIds: ['TT-T1', 'TT-T2', 'TT-T3'] });
    const ex = (await env.call('GET', `/api/cycles/${cycleId}/executions?limit=10`)).body.items;
    await env.call('POST', `/api/executions/${ex.find((e: any) => e.testCaseKey === 'TT-T1').id}/result`, { status: 'FAIL', comment: 'kaputt' });
    await env.call('POST', `/api/executions/${ex.find((e: any) => e.testCaseKey === 'TT-T2').id}/result`, { status: 'PASS' });
    const c = (await env.call('GET', `/api/plans/${planId}/cockpit`)).body;
    assert.deepEqual(c.byIssueType, [
      { type: 'Bug', testCases: 1, failed: 1, open: 0 }, { type: 'Epic', testCases: 1, failed: 0, open: 1 }, { type: 'Story', testCases: 1, failed: 0, open: 0 },
    ]);
  });
});
