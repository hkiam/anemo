import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type TestEnv, testEnv } from './helpers.ts';

/** Rückmeldung FB-3: Vier-Augen-Prinzip bei der Testfall-Freigabe je Projekt abschaltbar – Selbstfreigaben bleiben sichtbar. */
describe('Projektregel Vier-Augen-Prinzip', () => {
  let env: TestEnv;
  const solo = (m: string, p: string, b?: unknown) => env.call(m, p, b, 'solo');
  before(async () => {
    env = await testEnv();
    await solo('POST', '/api/projects', { key: 'FE', name: 'Einzelbetrieb' });
    for (const t of ['A', 'B', 'C']) await solo('POST', '/api/projects/FE/test-cases', { content: { title: t, steps: [{ action: 'x', expected: 'y' }] } });
  });
  after(() => env.close());

  it('Standard an: eigene Versionen werden nicht freigegeben', async () => {
    assert.equal((await solo('GET', '/api/projects/FE')).body.fourEyesApproval, true);
    const r = await solo('POST', '/api/projects/FE/test-cases/approve', { ids: ['FE-T1'] });
    assert.deepEqual([r.body.approved, r.body.skipped.own], [0, ['FE-T1']]);
    await solo('PATCH', '/api/test-cases/FE-T2', { status: 'READY' });
    const own = await solo('PATCH', '/api/test-cases/FE-T2', { status: 'APPROVED' });
    assert.equal(own.status, 400);
    assert.match(own.body.detail, /Vier-Augen-Prinzip/);
  });

  it('aus: Selbstfreigabe (einzeln und als Masse) erlaubt, gekennzeichnet und protokolliert', async () => {
    assert.equal((await solo('PUT', '/api/projects/FE/settings', { fourEyesApproval: false })).body.fourEyesApproval, false);
    const [rule] = await env.db`select payload from domain_event where type = 'ProjectRulesChanged' order by seq desc limit 1`;
    assert.match(JSON.stringify(rule!.payload), /fourEyesApproval/);
    const r = await solo('POST', '/api/projects/FE/test-cases/approve', { ids: ['FE-T1'] });
    assert.deepEqual([r.body.approved, r.body.selfApproved], [1, ['FE-T1']]);
    assert.equal((await solo('PATCH', '/api/test-cases/FE-T2', { status: 'APPROVED' })).status, 200);
    for (const k of ['FE-T1', 'FE-T2']) {
      const tc = (await solo('GET', `/api/test-cases/${k}`)).body;
      assert.deepEqual([tc.approvedBy, tc.selfApproved], ['solo', true], k);
    }
    const ev = await env.db`select payload from domain_event where type = 'TestCaseMetaChanged' and payload->'approval'->>'selfApproval' = 'true'`;
    assert.equal(ev.length, 2);
    // Freigabe durch eine zweite Person ist keine Selbstfreigabe
    await env.call('PATCH', '/api/test-cases/FE-T3', { status: 'READY' }, 'solo');
    await env.call('PATCH', '/api/test-cases/FE-T3', { status: 'APPROVED' }, 'lead');
    assert.equal((await solo('GET', '/api/test-cases/FE-T3')).body.selfApproved, false);
  });

  it('Release-Cockpit weist Selbstfreigaben getrennt als Restrisiko aus', async () => {
    const planId = (await solo('POST', '/api/projects/FE/plans', { name: 'R1' })).body.id;
    const cycleId = (await solo('POST', '/api/projects/FE/cycles', { name: 'Lauf', planId })).body.id;
    await solo('POST', `/api/cycles/${cycleId}/executions`, { testCaseIds: ['FE-T1', 'FE-T2', 'FE-T3'] });
    const c = (await solo('GET', `/api/plans/${planId}/cockpit`)).body;
    assert.equal(c.selfApproved, 2);
    assert.ok(c.risks.some((x: string) => /2 Testfälle ohne zweite Person freigegeben/.test(x)), JSON.stringify(c.risks));
  });
});
