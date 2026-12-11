import { useEffect, useState } from 'react';
import { api, fmtDate, useApi } from '../api.ts';
import { ErrorNote, Modal } from '../components/common.tsx';
import { FEEDBACK_STATUS, type FeedbackKind, KIND_LABEL } from '../components/Feedback.tsx';
import { href, navigate, type Route } from '../router.ts';
import { askConfirm, toast } from '../ux.tsx';

interface Item {
  key: string; number: number; kind: FeedbackKind; title: string; descriptionExcerpt: string; author: string; projectKey: string | null;
  hasScreenshot: boolean; hasLog: boolean; status: string; priority: string | null; labels: string[]; assessed: boolean; duplicateOf: number | null;
  fixedIn: string | null; handledBy: string | null; createdAt: string; updatedAt: string;
}
interface Detail extends Omit<Item, 'descriptionExcerpt' | 'hasLog' | 'assessed'> {
  description: string; context: Record<string, unknown> | null; log: { t: string; level: string; message: string }[] | null;
  assessment: string | null; response: string | null; withheld?: string;
}
const PRIORITY: Record<string, string> = { LOW: 'niedrig', MEDIUM: 'mittel', HIGH: 'hoch', CRITICAL: 'kritisch' };
const FILTERS: [string, string][] = [['open', 'Offen'], ['NEW', 'Neu'], ['IN_PROGRESS', 'In Arbeit'], ['DONE', 'Erledigt'], ['', 'Alle']];

/** Rückmeldungen sichten, bewerten und beantworten (Recht „Rückmeldungen bearbeiten“). */
export function FeedbackTriage({ route }: { route: Route }) {
  const status = route.query.get('status') ?? 'open';
  const kind = route.query.get('kind') ?? '';
  const [q, setQ] = useState(route.query.get('q') ?? '');
  const params = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(route.query.get('q') ? { q: route.query.get('q')! } : {}), limit: '300' });
  const list = useApi<Item[]>(`/api/feedback?${params}`);
  const selected = route.path[1] ?? null;
  const go = (o: { status?: string; kind?: string; q?: string; key?: string | null }) => navigate(['rueckmeldungen', ...((o.key === undefined ? selected : o.key) ? [(o.key === undefined ? selected : o.key)!] : [])],
    { status: o.status ?? status, kind: o.kind ?? (kind || null), q: o.q ?? (route.query.get('q') || null) });

  return (
    <div className="stack">
      <div className="row"><h2 style={{ flex: 1, margin: 0 }}>Rückmeldungen</h2></div>
      <p className="small muted" style={{ margin: 0 }}>
        Fehler, Wünsche und Fragen aus der Oberfläche (Knopf in der Kopfzeile). Agenten bearbeiten sie über MCP mit
        <code> list_feedback</code>, <code>get_feedback</code> (mit Bildschirmfoto) und <code>update_feedback</code>; das Konto braucht das Recht „Rückmeldungen bearbeiten“.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="seg-tabs" role="group" aria-label="Status" style={{ margin: 0 }}>
          {FILTERS.map(([v, l]) => <button key={l} className={status === v ? 'on' : ''} aria-pressed={status === v} onClick={() => go({ status: v })}>{l}</button>)}
        </div>
        <select aria-label="Art" value={kind} onChange={(e) => go({ kind: e.target.value })} style={{ width: 'auto' }}>
          <option value="">Alle Arten</option>
          {(Object.keys(KIND_LABEL) as FeedbackKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <form onSubmit={(e) => { e.preventDefault(); go({ q }); }} className="row" style={{ gap: 6 }}>
          <input type="search" aria-label="Text suchen" placeholder="Text suchen …" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        </form>
        <span className="spacer" />
        <span className="small muted">{list.data ? `${list.data.length} Rückmeldungen` : ''}</span>
      </div>
      <ErrorNote error={list.error} />
      {list.data?.length === 0 && <div className="empty">Keine Rückmeldungen.</div>}
      {!!list.data?.length && <div className="table-wrap"><table className="feedback-table">
        <thead><tr><th>Nr.</th><th>Art</th><th>Titel</th><th>Von</th><th>Projekt</th><th>Status</th><th>Priorität</th><th>Gemeldet</th></tr></thead>
        <tbody>
          {list.data.map((f) => (
            <tr key={f.key} className={selected === f.key ? 'selected' : ''}>
              <td><a href={href(['rueckmeldungen', f.key], { status, kind: kind || null })}>{f.key}</a></td>
              <td>{KIND_LABEL[f.kind]}</td>
              <td><a href={href(['rueckmeldungen', f.key], { status, kind: kind || null })}>{f.title}</a>
                <div className="small muted">{f.descriptionExcerpt}</div>
                {f.labels.length > 0 && <div className="row" style={{ gap: 4 }}>{f.labels.map((l) => <span key={l} className="chip">{l}</span>)}</div>}
              </td>
              <td>{f.author}</td>
              <td>{f.projectKey ?? '–'}</td>
              <td><span className={`badge ${FEEDBACK_STATUS[f.status]?.tone ?? 'neutral'}`}>{FEEDBACK_STATUS[f.status]?.label ?? f.status}</span>
                {f.duplicateOf && <div className="small muted">von FB-{f.duplicateOf}</div>}{f.fixedIn && <div className="small muted">in {f.fixedIn}</div>}</td>
              <td>{f.priority ? PRIORITY[f.priority] : '–'}{f.assessed && <div className="small muted">bewertet</div>}</td>
              <td className="small">{fmtDate(f.createdAt)}{(f.hasScreenshot || f.hasLog) && <div className="muted">{[f.hasScreenshot && 'Bild', f.hasLog && 'Protokoll'].filter(Boolean).join(', ')}</div>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>}
      {selected && <FeedbackDetail feedbackKey={selected} onClose={() => go({ key: null })} onChanged={list.reload} />}
    </div>
  );
}

function FeedbackDetail({ feedbackKey, onClose, onChanged }: { feedbackKey: string; onClose: () => void; onChanged: () => void }) {
  const d = useApi<Detail>(`/api/feedback/${encodeURIComponent(feedbackKey)}`);
  const [form, setForm] = useState<{ status: string; priority: string; labels: string; assessment: string; response: string; fixedIn: string; duplicateOf: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!d.data) return;
    const f = d.data;
    setForm({ status: f.status, priority: f.priority ?? '', labels: f.labels.join(', '), assessment: f.assessment ?? '', response: f.response ?? '',
      fixedIn: f.fixedIn ?? '', duplicateOf: f.duplicateOf ? `FB-${f.duplicateOf}` : '' });
  }, [d.data]);
  const f = d.data;
  const save = async () => {
    if (!form) return;
    setBusy(true); setError(null);
    try {
      await api('PATCH', `/api/feedback/${encodeURIComponent(feedbackKey)}`, {
        status: form.duplicateOf.trim() && !f?.duplicateOf ? 'DUPLICATE' : form.status,
        priority: form.priority || null, labels: form.labels.split(',').map((l) => l.trim()).filter(Boolean),
        assessment: form.assessment.trim() || null, response: form.response.trim() || null, fixedIn: form.fixedIn.trim() || null,
        duplicateOf: form.duplicateOf.trim() || null,
      });
      toast(`${feedbackKey} gespeichert`);
      onChanged(); d.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await askConfirm({ title: `${feedbackKey} löschen?`, message: 'Die Rückmeldung wird mit Bildschirmfoto und Protokoll endgültig gelöscht.', confirmLabel: 'Löschen', danger: true }))) return;
    try { await api('DELETE', `/api/feedback/${encodeURIComponent(feedbackKey)}`); onChanged(); onClose(); } catch (e) { setError(e); }
  };
  const field = (k: keyof NonNullable<typeof form>) => ({ value: form?.[k] ?? '', onChange: (e: { target: { value: string } }) => setForm((x) => x && { ...x, [k]: e.target.value }) });

  return (
    <Modal size="large" title={f ? `${f.key} · ${KIND_LABEL[f.kind]} · ${f.title}` : feedbackKey} onClose={onClose}
      footer={<>
        <button className="danger" onClick={() => void remove()} disabled={!f}>Löschen</button>
        <span className="spacer" />
        <button onClick={onClose}>Schließen</button>
        <button className="primary" onClick={() => void save()} disabled={!form || busy}>Speichern</button>
      </>}>
      <ErrorNote error={d.error ?? error} />
      {f && form && <div className="stack">
        <div className="small muted">Von {f.author} am {fmtDate(f.createdAt)}{f.projectKey ? ` · Projekt ${f.projectKey}` : ''}{f.handledBy ? ` · zuletzt bearbeitet von ${f.handledBy} am ${fmtDate(f.updatedAt)}` : ''}</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{f.description || <span className="muted">Keine Beschreibung.</span>}</div>
        {f.withheld && <div className="notice warn">{f.withheld}</div>}
        {f.hasScreenshot && <a href={`/api/feedback/${encodeURIComponent(f.key)}/screenshot`} target="_blank" rel="noreferrer" title="In voller Größe öffnen">
          <img className="feedback-shot-full" src={`/api/feedback/${encodeURIComponent(f.key)}/screenshot`} alt={`Bildschirmfoto zu ${f.key}`} /></a>}
        {f.context && <details><summary>Kontext der Ansicht</summary>
          <table className="small"><tbody>{Object.entries(f.context).map(([k, v]) => <tr key={k}><th style={{ textAlign: 'left' }}>{k}</th><td>{k === 'address' && typeof v === 'string' ? <a href={v} target="_blank" rel="noreferrer">{v}</a> : String(v ?? '–')}</td></tr>)}</tbody></table>
        </details>}
        {f.log && <details><summary>Protokoll ({f.log.length})</summary>
          <pre className="code small feedback-pre">{f.log.map((l) => `${l.t} ${l.level.toUpperCase()} ${l.message}`).join('\n')}</pre>
        </details>}
        <hr />
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label className="feedback-field">Status<select {...field('status')}>{Object.entries(FEEDBACK_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          <label className="feedback-field">Priorität<select {...field('priority')}><option value="">–</option>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="feedback-field">Behoben in<input {...field('fixedIn')} placeholder="z. B. 0.9.5" style={{ width: 110 }} /></label>
          <label className="feedback-field">Duplikat von<input {...field('duplicateOf')} placeholder="FB-…" style={{ width: 90 }} /></label>
          <label className="feedback-field" style={{ flex: 1, minWidth: 200 }}>Labels<input {...field('labels')} placeholder="durch Komma getrennt" /></label>
        </div>
        <label className="feedback-field">Bewertung (intern: Einschätzung, Ursache, Lösungsvorschlag)<textarea rows={6} {...field('assessment')} /></label>
        <label className="feedback-field">Antwort an {f.author} (sieht die Person unter „Meine bisherigen Rückmeldungen“)<textarea rows={3} {...field('response')} /></label>
      </div>}
    </Modal>
  );
}
