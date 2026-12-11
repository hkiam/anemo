/**
 * Modul feedback: Rückmeldungen aus der Oberfläche (Fehler, Funktionswünsche, Fragen) – mit Kontext der Ansicht,
 * optional Bildschirmfoto und Protokoll. Gesammelt für die Bearbeitung durch Menschen oder Agenten (über MCP):
 * bewerten (Einschätzung, Priorität, Labels), Status führen, dem Meldenden antworten.
 *
 * Rechte: Melden darf jeder Angemeldete; die eigenen Rückmeldungen sieht man mit Status und Antwort. Alle sehen und
 * bearbeiten darf, wer das Recht „Rückmeldungen bearbeiten“ hat (Systemadministration immer). Bildschirmfoto und
 * Protokoll stammen aus einer Projektansicht – sie sieht nur, wer dieses Projekt sehen darf (Agenten nur bei Projekten
 * ohne gesperrte externe Dienste).
 */
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { type Db, inTx } from '../../platform/db.ts';
import { badRequest, HttpError, notFound, route } from '../../platform/http.ts';
import { hasPermission, principalOf, requirePermission, visibleProjects } from '../auth/index.ts';
import { EventTypes, recordEvent } from '../events/index.ts';

const KINDS = ['BUG', 'FEATURE', 'QUESTION'] as const;
const STATUSES = ['NEW', 'ACCEPTED', 'PLANNED', 'IN_PROGRESS', 'DONE', 'REJECTED', 'DUPLICATE'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const MAX_SCREENSHOT = 8 * 1024 * 1024;

interface Row {
  id: string; number: number; kind: string; title: string; description: string; author: string; projectId: string | null; projectKey: string | null;
  context: Record<string, unknown> | null; log: unknown[] | null; screenshotType: string | null; hasScreenshot: boolean;
  status: string; priority: string | null; labels: string[]; assessment: string | null; response: string | null;
  duplicateOf: number | null; fixedIn: string | null; handledBy: string | null; createdAt: Date; updatedAt: Date;
}

const COLUMNS = (db: Db) => db`f.id, f.number, f.kind, f.title, f.description, f.author, f.project_id, p.key as project_key, f.context, f.log,
  f.screenshot_type, f.screenshot is not null as has_screenshot, f.status, f.priority, f.labels, f.assessment, f.response,
  (select d.number from feedback d where d.id = f.duplicate_of) as duplicate_of, f.fixed_in, f.handled_by, f.created_at, f.updated_at`;

/** „FB-12“, „12“ oder die UUID */
function refWhere(db: Db, ref: string) {
  const n = /^(?:FB-)?(\d{1,9})$/i.exec(ref.trim());
  if (n) return db`f.number = ${Number(n[1])}`;
  if (/^[0-9a-f-]{36}$/i.test(ref)) return db`f.id = ${ref}`;
  throw badRequest(`Unbekannte Rückmeldung „${ref}“ (erwartet FB-12, 12 oder die ID)`);
}

const isTriage = (c: Context) => { const p = principalOf(c); return !!p && hasPermission(p, 'FEEDBACK_TRIAGE'); };
/** Darf der Aufrufer Inhalte aus der Projektansicht (Bildschirmfoto, Protokoll, Kontext) sehen? */
function seesProject(c: Context, projectId: string | null): boolean {
  if (!projectId) return true;
  const visible = visibleProjects(c);
  return visible === null || visible.includes(projectId);
}

async function load(db: Db, c: Context, ref: string, actor: string): Promise<Row> {
  const [f] = await db<Row[]>`select ${COLUMNS(db)} from feedback f left join project p on p.id = f.project_id where ${refWhere(db, ref)}`;
  if (!f || (f.author !== actor && !isTriage(c))) throw notFound('Rückmeldung', ref);
  return f;
}

/** Ausgabe: interne Bewertung nur für die Bearbeitung; Projektinhalte nur bei Leserecht am Projekt. */
function present(c: Context, f: Row, actor: string) {
  const triage = isTriage(c);
  const sees = f.author === actor || seesProject(c, f.projectId);
  const { projectId: _p, screenshotType: _t, ...rest } = f;
  return {
    ...rest, key: `FB-${f.number}`,
    context: sees ? f.context : null, log: sees ? f.log : null, hasScreenshot: f.hasScreenshot && sees,
    ...(sees ? {} : { withheld: 'Bildschirmfoto, Protokoll und Kontext stammen aus einem Projekt, das Sie nicht sehen dürfen (bzw. das für KI-Agenten gesperrt ist).' }),
    assessment: triage ? f.assessment : undefined, handledBy: triage ? f.handledBy : undefined,
  };
}

const ContextSchema = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 20_000, 'Kontext zu groß (max. 20 KB)');
const LogSchema = z.array(z.record(z.string(), z.unknown())).max(200).refine((v) => JSON.stringify(v).length <= 200_000, 'Protokoll zu groß (max. 200 KB)');

export function feedbackRoutes(app: Hono, db: Db): void {
  const tag = 'Rückmeldungen';

  route(app, {
    method: 'post', path: '/api/feedback', tag, status: 201,
    summary: 'Rückmeldung senden: Fehler, Funktionswunsch oder Frage – optional mit Kontext der Ansicht, Bildschirmfoto (data:-URL) und Protokoll',
    body: z.object({
      kind: z.enum(KINDS), title: z.string().trim().min(1).max(200), description: z.string().max(20_000).default(''),
      projectKey: z.string().max(40).nullish(), context: ContextSchema.nullish(), log: LogSchema.nullish(),
      screenshot: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Bildschirmfoto als data:-URL (PNG, JPEG oder WebP)').nullish(),
    }),
  }, ({ c, body, actor }) => inTx(db, async (tx) => {
    let projectId: string | null = null;
    if (body.projectKey) {
      const [p] = await tx<{ id: string }[]>`select id from project where key = ${body.projectKey}`;
      // Nur Projekte, die der Meldende sehen darf – sonst ließe sich die Zuordnung (und damit die Sichtbarkeit) steuern
      if (p && seesProject(c, p.id)) projectId = p.id;
    }
    let shot: Buffer | null = null, shotType: string | null = null;
    if (body.screenshot) {
      const [head, data] = body.screenshot.split(',', 2) as [string, string];
      shot = Buffer.from(data, 'base64');
      if (shot.length > MAX_SCREENSHOT) throw new HttpError(413, 'Bildschirmfoto zu groß (max. 8 MB)');
      shotType = /^data:([^;]+)/.exec(head)![1]!;
    }
    const [f] = await tx<{ id: string; number: number }[]>`insert into feedback(kind, title, description, author, project_id, context, log, screenshot, screenshot_type)
      values (${body.kind}, ${body.title}, ${body.description}, ${actor}, ${projectId}, ${body.context ? tx.json(body.context as never) : null},
              ${body.log ? tx.json(body.log as never) : null}, ${shot}, ${shotType}) returning id, number`;
    await recordEvent(tx, { type: EventTypes.FeedbackSubmitted, aggregateType: 'Feedback', aggregateId: f!.id, actor,
      payload: { key: `FB-${f!.number}`, kind: body.kind, title: body.title } });
    return { id: f!.id, number: f!.number, key: `FB-${f!.number}` };
  }));

  route(app, { method: 'get', path: '/api/feedback/mine', tag, summary: 'Eigene Rückmeldungen mit Status und Antwort (neueste zuerst)' }, ({ actor }) =>
    db`select f.number, 'FB-' || f.number as key, f.kind, f.title, f.status, f.response, f.fixed_in, f.created_at, f.updated_at
       from feedback f where f.author = ${actor} order by f.created_at desc limit 100`);

  route(app, {
    method: 'get', path: '/api/feedback', tag,
    summary: 'Alle Rückmeldungen filtern (Recht „Rückmeldungen bearbeiten“): Status (Komma-getrennt, „open“ = nicht erledigt/abgelehnt/Duplikat), Art, Label, Text',
    query: z.object({ status: z.string().optional(), kind: z.enum(KINDS).optional(), label: z.string().optional(), q: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0) }),
  }, async ({ c, query }) => {
    requirePermission(c, 'FEEDBACK_TRIAGE');
    const statuses = query.status === 'open' ? ['NEW', 'ACCEPTED', 'PLANNED', 'IN_PROGRESS'] : query.status?.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const needle = query.q?.trim() ? `%${query.q.trim().replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await db<(Row & { descriptionExcerpt: string })[]>`select f.id, f.number, f.kind, f.title, left(f.description, 300) as description_excerpt, f.author,
        f.project_id, p.key as project_key, f.screenshot is not null as has_screenshot, f.log is not null as has_log, f.status, f.priority, f.labels,
        f.assessment is not null as assessed, (select d.number from feedback d where d.id = f.duplicate_of) as duplicate_of, f.fixed_in, f.handled_by, f.created_at, f.updated_at
      from feedback f left join project p on p.id = f.project_id
      where ${statuses?.length ? db`f.status = any(${statuses}::text[])` : db`true`}
        and ${query.kind ? db`f.kind = ${query.kind}` : db`true`}
        and ${query.label ? db`${query.label} = any(f.labels)` : db`true`}
        and ${needle ? db`(f.title ilike ${needle} or f.description ilike ${needle} or coalesce(f.assessment, '') ilike ${needle})` : db`true`}
      order by f.created_at desc limit ${query.limit} offset ${query.offset}`;
    return rows.map(({ projectId, ...r }) => ({ ...r, key: `FB-${r.number}`, hasScreenshot: r.hasScreenshot && seesProject(c, projectId) }));
  });

  route(app, { method: 'get', path: '/api/feedback/:ref', tag, summary: 'Eine Rückmeldung (FB-12) mit Kontext, Protokoll und Bewertung (eigene oder mit Recht „Rückmeldungen bearbeiten“)' },
    async ({ c, params, actor }) => present(c, await load(db, c, params.ref!, actor), actor));

  route(app, {
    method: 'get', path: '/api/feedback/:ref/screenshot', tag, summary: 'Bildschirmfoto einer Rückmeldung (Bild; mit base64=1 als JSON {contentType, data})',
    query: z.object({ base64: z.string().optional() }),
  }, async ({ c, params, query, actor }) => {
    const f = await load(db, c, params.ref!, actor);
    if (!f.hasScreenshot || (f.author !== actor && !seesProject(c, f.projectId))) throw notFound('Bildschirmfoto', params.ref);
    const [row] = await db<{ screenshot: Buffer }[]>`select screenshot from feedback where id = ${f.id}`;
    const screenshot = row!.screenshot;
    if (query.base64) return { contentType: f.screenshotType, data: screenshot.toString('base64') };
    return new Response(new Uint8Array(screenshot), { headers: { 'content-type': f.screenshotType ?? 'image/png', 'cache-control': 'private, max-age=3600' } });
  });

  route(app, {
    method: 'patch', path: '/api/feedback/:ref', tag,
    summary: 'Rückmeldung bewerten und bearbeiten (Recht „Rückmeldungen bearbeiten“): Status, Priorität, Labels, Bewertung (intern), Antwort (für den Meldenden), Duplikat von, behoben in',
    body: z.object({
      status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).nullable().optional(), labels: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
      assessment: z.string().max(50_000).nullable().optional(), response: z.string().max(20_000).nullable().optional(),
      duplicateOf: z.string().nullable().optional(), fixedIn: z.string().max(60).nullable().optional(),
    }),
  }, async ({ c, params, body, actor }) => {
    requirePermission(c, 'FEEDBACK_TRIAGE');
    const f = await load(db, c, params.ref!, actor);
    let duplicateId: string | null | undefined;
    if (body.duplicateOf !== undefined) {
      if (body.duplicateOf === null) duplicateId = null;
      else {
        const [d] = await db<{ id: string }[]>`select f.id from feedback f where ${refWhere(db, body.duplicateOf)}`;
        if (!d) throw notFound('Rückmeldung', body.duplicateOf);
        if (d.id === f.id) throw badRequest('Eine Rückmeldung kann kein Duplikat von sich selbst sein');
        duplicateId = d.id;
      }
    }
    const status = body.status ?? (duplicateId ? 'DUPLICATE' : undefined);
    const changes = Object.fromEntries(Object.entries({ ...body, status }).filter(([, v]) => v !== undefined));
    if (!Object.keys(changes).length) return present(c, f, actor);
    await inTx(db, async (tx) => {
      await tx`update feedback set
        status = ${status ?? f.status}, priority = ${body.priority === undefined ? f.priority : body.priority},
        labels = ${body.labels ? [...new Set(body.labels)] : f.labels}, assessment = ${body.assessment === undefined ? f.assessment : body.assessment},
        response = ${body.response === undefined ? f.response : body.response}, fixed_in = ${body.fixedIn === undefined ? f.fixedIn : body.fixedIn},
        duplicate_of = ${duplicateId === undefined ? db`duplicate_of` : duplicateId}, handled_by = ${actor}, updated_at = now()
        where id = ${f.id}`;
      await recordEvent(tx, { type: EventTypes.FeedbackUpdated, aggregateType: 'Feedback', aggregateId: f.id, actor,
        payload: { key: `FB-${f.number}`, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)} …` : v])) } });
    });
    return present(c, await load(db, c, params.ref!, actor), actor);
  });

  route(app, {
    method: 'delete', path: '/api/feedback/:ref', tag, status: 204,
    summary: 'Rückmeldung löschen (eigene, solange sie neu ist; mit Recht „Rückmeldungen bearbeiten“ alle)',
  }, async ({ c, params, actor }) => {
    const f = await load(db, c, params.ref!, actor);
    if (!isTriage(c) && f.status !== 'NEW') throw new HttpError(409, 'Die Rückmeldung wird bereits bearbeitet und lässt sich nicht mehr zurückziehen.');
    await db`delete from feedback where id = ${f.id}`;
  });
}
