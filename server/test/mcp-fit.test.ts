import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fitResult } from '../src/modules/mcp/index.ts';

/** Rückmeldung FB-2: lange MCP-Antworten bleiben gültiges JSON und lassen sich weiterblättern. */
describe('MCP: Antworten begrenzen ohne kaputtes JSON', () => {
  const row = (i: number) => ({ key: `AB-T${i}`, title: `Testfall ${i} `.repeat(20) });
  const len = (v: unknown) => JSON.stringify(v, null, 1).length;

  it('kleine Antworten bleiben unverändert', () => {
    const d = { items: [row(1)], total: 1 };
    assert.equal(fitResult(d), d);
  });

  it('Suchergebnis {total, items}: an Datensatzgrenze gekürzt, mit nextOffset', () => {
    const items = Array.from({ length: 400 }, (_, i) => row(i + 101));
    const r = fitResult({ total: 900, items }, 100) as any;
    assert.ok(len(r) <= 60_000);
    assert.equal(r.truncated, true);
    assert.equal(r.total, 900);
    assert.equal(r.nextOffset, 100 + r.items.length);
    assert.ok(r.items.length > 50 && r.items.length < 400);
    assert.deepEqual(r.items.at(-1), items[r.items.length - 1]);
  });

  it('reine Liste wird zu {items, total, nextOffset}', () => {
    const r = fitResult(Array.from({ length: 500 }, (_, i) => row(i))) as any;
    assert.ok(len(r) <= 60_000);
    assert.equal(r.total, 500);
    assert.equal(r.nextOffset, r.items.length);
  });

  it('Objekt mit mehreren Listen (z. B. Test-Health): größte Listen gekürzt und vermerkt', () => {
    const d = { neverRun: Array.from({ length: 300 }, (_, i) => row(i)), flaky: Array.from({ length: 200 }, (_, i) => row(i)), counts: { a: 1 } };
    const r = fitResult(d) as any;
    assert.ok(len(r) <= 60_000);
    assert.deepEqual(r.counts, { a: 1 });
    assert.equal(r.truncated.neverRun.total, 300);
    assert.equal(r.truncated.neverRun.kept, r.neverRun.length);
    assert.match(r.hint, /gekürzt/);
  });
});

describe('MCP: Grenzfälle der Kürzung (Review)', () => {
  const len = (v: unknown) => JSON.stringify(v, null, 1).length;
  it('einzelner zu großer Datensatz: Platzhalter, Blättern kommt voran', () => {
    const r = fitResult({ total: 2, items: [{ key: 'X-1', comment: 'x'.repeat(70_000) }, { key: 'X-2' }] }, 0) as any;
    assert.ok(len(r) <= 60_000);
    assert.deepEqual([r.items[0].key, r.items[0].tooLarge, r.nextOffset], ['X-1', true, 1]);
  });
  it('ohne Blättern kein nextOffset; Rückfall-Text hält die Grenze auch bei viel Maskierung', () => {
    const r = fitResult(Array.from({ length: 2000 }, (_, i) => ({ i, t: 'a "b" \\ c\n'.repeat(5) })), 0, false) as any;
    assert.equal(r.nextOffset, undefined);
    const quotes = fitResult({ a: '"'.repeat(200_000) }) as any;
    assert.ok(len(quotes) <= 60_000);
    assert.equal(quotes.truncated, true);
  });
});
