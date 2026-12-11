import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseWhen, quickParams, splitOrder, toAql } from '../../web/src/quickFilters.ts';
import { type TestEnv, testEnv } from './helpers.ts';

/** Rückmeldung FB-5: Testfallliste nach Spalten sortieren, nach Zeitraum und „Meine“ filtern – auch als Abfrage. */
describe('Testfallliste: Sortierung und Schnellfilter', () => {
  let env: TestEnv;
  const list = async (params: Record<string, string>, user = 'anna') => {
    const r = await env.call('GET', `/api/projects/QF/test-cases?${new URLSearchParams(params)}`, undefined, user);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items as { key: string; changedAt: string; lastExecutedAt: string | null }[];
  };
  const keys = async (params: Record<string, string>, user = 'anna') => (await list(params, user)).map((t) => t.key);
  before(async () => {
    env = await testEnv();
    await env.call('POST', '/api/projects', { key: 'QF', name: 'Schnellfilter' }, 'anna');
    for (const [t, prio] of [['Bravo', 'Kritisch'], ['Alpha', 'Trivial'], ['Charlie', 'Kritisch']]) {
      await env.call('POST', '/api/projects/QF/test-cases', { content: { title: t, priority: prio } }, 'anna');
    }
    // QF-T3 gehört Bert und wurde von ihm geändert; QF-T1 ist alt (vor 100 Tagen angelegt und geändert)
    await env.call('PATCH', '/api/test-cases/QF-T3', { owner: 'bert' }, 'anna');
    assert.equal((await env.call('PUT', '/api/test-cases/QF-T3/content', { content: { title: 'Charlie neu', priority: 'Kritisch' } }, 'bert')).status, 200);
    await env.db`update test_case set created_at = now() - interval '100 days' where key = 'QF-T1'`;
    await env.db`update test_case_version set created_at = now() - interval '100 days' where test_case_id = (select id from test_case where key = 'QF-T1')`;
    // QF-T2 heute ausgeführt, QF-T1 vor 200 Tagen
    const cycle = (await env.call('POST', '/api/projects/QF/cycles', { name: 'Lauf' }, 'anna')).body.id;
    await env.call('POST', `/api/cycles/${cycle}/executions`, { testCaseIds: ['QF-T1', 'QF-T2'] }, 'anna');
    const ex = (await env.call('GET', `/api/cycles/${cycle}/executions?limit=10`)).body.items;
    for (const e of ex) await env.call('POST', `/api/executions/${e.id}/result`, { status: 'PASS' }, 'anna');
    await env.db`update test_execution set executed_at = now() - interval '200 days' where test_case_id = (select id from test_case where key = 'QF-T1')`;
  });
  after(() => env.close());

  it('Sortieren per Spalte: Titel, Datum, Priorität, Schlüssel – auf- und absteigend', async () => {
    assert.deepEqual(await keys({ sort: 'title' }), ['QF-T2', 'QF-T1', 'QF-T3']);
    assert.deepEqual(await keys({ sort: '-title' }), ['QF-T3', 'QF-T1', 'QF-T2']);
    assert.deepEqual((await keys({ sort: '-updated' }))[2], 'QF-T1');
    assert.deepEqual(await keys({ sort: '-executed' }), ['QF-T2', 'QF-T1', 'QF-T3']);
    assert.equal((await keys({ sort: '-priority' })).at(-1), 'QF-T2');
    assert.deepEqual(await keys({ sort: '-key' }), ['QF-T3', 'QF-T2', 'QF-T1']);
    const items = await list({});
    assert.ok(items.every((t) => t.changedAt));
    assert.equal(items.find((t) => t.key === 'QF-T3')!.lastExecutedAt, null);
    assert.equal((await env.call('GET', '/api/projects/QF/test-cases?sort=bogus')).status, 400);
  });

  it('Zeitraum, „nie / lange nicht ausgeführt“ und „Meine“', async () => {
    assert.deepEqual(await keys(quickParams('created:7', '', '')), ['QF-T2', 'QF-T3']);
    assert.deepEqual(await keys(quickParams('updated:30', '', '')), ['QF-T2', 'QF-T3']);
    assert.deepEqual(await keys(quickParams('never', '', '')), ['QF-T3']);
    assert.deepEqual(await keys(quickParams('stale:90', '', '')), ['QF-T1', 'QF-T3']);
    const today = new Date().toISOString().slice(0, 10);
    assert.deepEqual(await keys(quickParams(`executed:${today}..${today}`, '', '')), ['QF-T2']);
    assert.deepEqual(await keys(quickParams('', 'owner', ''), 'bert'), ['QF-T3']);
    assert.deepEqual(await keys(quickParams('', 'changed', ''), 'anna'), ['QF-T1', 'QF-T2']);
  });

  it('„Als Abfrage öffnen“ liefert dieselben Treffer und Reihenfolge', async () => {
    for (const [when, mine, sort] of [['created:7', '', '-title'], ['stale:90', '', 'key'], ['never', '', ''], ['updated:30', 'changed', '-updated'], ['', '', '-priority']]) {
      const aql = toAql({ when: when!, mine: mine!, sort: sort!, prio: '' });
      const direct = await keys({ ...quickParams(when!, mine!, sort!) });
      const viaAql = await keys(aql ? { aql } : {});
      assert.deepEqual(viaAql, direct, `${aql}`);
    }
    assert.match(toAql({ aql: 'label = smoke SORTIERT NACH titel AUF', when: 'updated:7', mine: '', status: 'APPROVED' }),
      /^\(label = smoke\) UND status = "APPROVED" UND geändert >= -6d SORTIERT NACH titel AUF$/);
    assert.deepEqual(parseWhen('created:year', new Date('2026-12-11')), { field: 'created', from: '2026-01-01' });
    assert.deepEqual(parseWhen('created:7', new Date(2026, 11, 11)), { field: 'created', from: '2026-12-05' }, 'heute und 6 Tage davor');
    assert.deepEqual(splitOrder('titel ~ "sortiert nach x" ORDER BY titel'), ['titel ~ "sortiert nach x" ', ' titel']);
    assert.match(toAql({ aql: 'label = smoke order by titel', when: '', mine: 'owner' }), /^\(label = smoke\) UND owner = ich\(\) SORTIERT NACH titel$/);
  });
});
