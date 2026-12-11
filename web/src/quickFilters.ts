/**
 * Schnellfilter der Testfallliste (Rückmeldung FB-5): Zeitraum, „Meine“ und Sortierung per Spaltenkopf. In der Adresse
 * kurz gehalten (when=updated:7, mine=owner, sort=-updated), für die API in Parameter übersetzt und für „Als Abfrage
 * öffnen“ bzw. dynamische Testsets in die Abfragesprache.
 */

export type DateField = 'created' | 'updated' | 'executed';
export const DATE_FIELD_LABEL: Record<DateField, string> = { created: 'Erstellt', updated: 'Geändert', executed: 'Ausgeführt' };
const AQL_DATE: Record<DateField, string> = { created: 'erstellt', updated: 'geändert', executed: 'ausgeführt' };

/** Vorgaben im Auswahlfeld „Zeitraum“ */
export const WHEN_PRESETS: { value: string; label: string; group: string }[] = [
  ...(['created', 'updated', 'executed'] as DateField[]).flatMap((f) => [
    { value: `${f}:7`, label: `${DATE_FIELD_LABEL[f]}: letzte 7 Tage`, group: DATE_FIELD_LABEL[f] },
    { value: `${f}:30`, label: `${DATE_FIELD_LABEL[f]}: letzte 30 Tage`, group: DATE_FIELD_LABEL[f] },
    { value: `${f}:year`, label: `${DATE_FIELD_LABEL[f]}: dieses Jahr`, group: DATE_FIELD_LABEL[f] },
  ]),
  { value: 'stale:90', label: 'Seit über 90 Tagen nicht ausgeführt', group: 'Nicht ausgeführt' },
  { value: 'stale:365', label: 'Seit über einem Jahr nicht ausgeführt', group: 'Nicht ausgeführt' },
  { value: 'never', label: 'Nie ausgeführt', group: 'Nicht ausgeführt' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const de = (isoDate: string) => isoDate.split('-').reverse().join('.');

export interface ParsedWhen { field?: DateField; from?: string; to?: string; notExecutedDays?: number }

/** „updated:7“, „created:year“, „executed:2026-01-01..2026-03-31“, „stale:90“, „never“ */
export function parseWhen(when: string, today = new Date()): ParsedWhen | null {
  if (!when) return null;
  if (when === 'never') return { notExecutedDays: 0 };
  const stale = /^stale:(\d{1,4})$/.exec(when);
  if (stale) return { notExecutedDays: Number(stale[1]) };
  const m = /^(created|updated|executed):(.+)$/.exec(when);
  if (!m) return null;
  const field = m[1] as DateField;
  const v = m[2]!;
  // „letzte 7 Tage“ = heute und die 6 Tage davor
  if (/^\d{1,4}$/.test(v)) { const d = new Date(today); d.setDate(d.getDate() - Math.max(0, Number(v) - 1)); return { field, from: iso(d) }; }
  if (v === 'year') return { field, from: `${today.getFullYear()}-01-01` };
  const r = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(v);
  if (r && (r[1] || r[2])) return { field, ...(r[1] ? { from: r[1] } : {}), ...(r[2] ? { to: r[2] } : {}) };
  return null;
}

export function describeWhen(when: string): string {
  const preset = WHEN_PRESETS.find((p) => p.value === when);
  if (preset) return preset.label;
  const p = parseWhen(when);
  if (!p?.field) return when;
  return `${DATE_FIELD_LABEL[p.field]} ${p.from ? `ab ${de(p.from)}` : ''}${p.from && p.to ? ' ' : ''}${p.to ? `bis ${de(p.to)}` : ''}`;
}

/** Parameter für GET /api/projects/:key/test-cases */
export function quickParams(when: string, mine: string, sort: string): Record<string, string> {
  const out: Record<string, string> = {};
  const p = parseWhen(when);
  if (p?.field) { out.dateField = p.field; if (p.from) out.from = p.from; if (p.to) out.to = p.to; }
  if (p?.notExecutedDays !== undefined) out.notExecutedDays = String(p.notExecutedDays);
  if (mine === 'owner' || mine === 'changed') out.mine = mine;
  if (sort) out.sort = sort;
  return out;
}

export const SORT_AQL: Record<string, string> = { key: 'schlüssel', title: 'titel', status: 'status', priority: 'priorität', created: 'erstellt', updated: 'geändert', executed: 'ausgeführt' };

/** Bedingungen der Schnellfilter in der Abfragesprache (für Testsets und „Als Abfrage öffnen“) */
export function quickAql(when: string, mine: string): string[] {
  const out: string[] = [];
  const p = parseWhen(when);
  if (p?.field) {
    const f = AQL_DATE[p.field];
    // relative Zeiträume bleiben relativ (ein Testset „letzte 7 Tage“ wandert mit)
    const rel = /:(\d{1,4})$/.exec(when);
    if (rel) out.push(`${f} >= -${Math.max(0, Number(rel[1]) - 1)}d`);
    else { if (p.from) out.push(`${f} >= ${de(p.from)}`); if (p.to) out.push(`${f} <= ${de(p.to)}`); }
  }
  if (p?.notExecutedDays === 0) out.push('ausgeführt IST LEER');
  else if (p?.notExecutedDays) out.push(`(ausgeführt IST LEER ODER ausgeführt < -${p.notExecutedDays}d)`);
  if (mine === 'owner') out.push('owner = ich()');
  if (mine === 'changed') out.push('geändertvon = ich()');
  return out;
}

/** Abfrage in Bedingung und Sortierung teilen (SORTIERT NACH bzw. ORDER BY außerhalb von Anführungszeichen) */
export function splitOrder(aql: string): [string, string | undefined] {
  let quoted = false;
  for (let i = 0; i < aql.length; i++) {
    const ch = aql[i]!;
    if (ch === '\\' && quoted) { i++; continue; }
    if (ch === '"') { quoted = !quoted; continue; }
    if (quoted || (i > 0 && /[\p{L}\p{N}_]/u.test(aql[i - 1]!))) continue;
    const m = /^(SORTIERT\s+NACH|ORDER\s+BY)\b/i.exec(aql.slice(i));
    if (m) return [aql.slice(0, i), aql.slice(i + m[0].length)];
  }
  return [aql, undefined];
}

const quote = (v: string) => `"${v.replace(/"/g, '\\"')}"`;

/** Ganze Abfrage aus Auswahlfiltern, Schnellfiltern und Sortierung; eine vorhandene Abfrage wird mit UND verbunden. */
export function toAql(o: { aql?: string; status?: string; label?: string; prio?: string; when: string; mine: string; sort?: string }): string {
  const [where, order] = splitOrder(o.aql ?? '');
  const conds = [
    ...(where?.trim() ? [`(${where.trim()})`] : []),
    ...(o.status ? [`status = ${quote(o.status)}`] : []), ...(o.label ? [`label = ${quote(o.label)}`] : []), ...(o.prio ? [`priorität = ${quote(o.prio)}`] : []),
    ...quickAql(o.when, o.mine),
  ];
  const key = o.sort?.replace(/^-/, '');
  // Priorität: Rang 1 = höchste; „absteigend“ in der Liste = wichtigste zuerst = sort_order aufsteigend
  const dir = key === 'priority' ? (o.sort?.startsWith('-') ? 'AUF' : 'AB') : o.sort?.startsWith('-') ? 'AB' : 'AUF';
  const sortPart = key && SORT_AQL[key] ? `SORTIERT NACH ${SORT_AQL[key]} ${dir}` : order?.trim() ? `SORTIERT NACH ${order.trim()}` : '';
  return [conds.join(' UND '), sortPart].filter(Boolean).join(' ');
}
