import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, fmtDate, useApi } from '../api.ts';
import { captureScreen, describeContext, imageFromFile, logEntries, snapshotView, viewContext, type ViewContext } from '../feedback/capture.ts';
import { useRoute } from '../router.ts';
import { toast } from '../ux.tsx';
import { ErrorNote } from './common.tsx';

export type FeedbackKind = 'BUG' | 'FEATURE' | 'QUESTION';
export const KIND_LABEL: Record<FeedbackKind, string> = { BUG: 'Fehler', FEATURE: 'Funktion', QUESTION: 'Frage' };
export const FEEDBACK_STATUS: Record<string, { label: string; tone: string }> = {
  NEW: { label: 'neu', tone: 'neutral' }, ACCEPTED: { label: 'angenommen', tone: 'accent' }, PLANNED: { label: 'geplant', tone: 'accent' },
  IN_PROGRESS: { label: 'in Arbeit', tone: 'warn' }, DONE: { label: 'erledigt', tone: 'ok' }, REJECTED: { label: 'abgelehnt', tone: 'neutral' },
  DUPLICATE: { label: 'Duplikat', tone: 'neutral' },
};
const PLACEHOLDER: Record<FeedbackKind, [string, string]> = {
  BUG: ['Ein kurzer Titel für das Problem', 'Was haben Sie gemacht, was ist passiert, was hätten Sie erwartet?'],
  FEATURE: ['Was soll Anemo können?', 'Wofür brauchen Sie es, wie arbeiten Sie heute, wie sähe es ideal aus?'],
  QUESTION: ['Ihre Frage in einem Satz', 'Worum geht es genau, was haben Sie schon versucht?'],
};

// ---------------------------------------------------------------------------------------------
// Zustand: offen/zu, Bildschirmfoto und Kontext vom Moment des Öffnens; Entwurf bleibt bis zum Senden erhalten
// ---------------------------------------------------------------------------------------------

interface State { open: boolean; busy: boolean; shot: string | null; context: ViewContext | null; kind: FeedbackKind; title: string; description: string }
let state: State = { open: false, busy: false, shot: null, context: null, kind: 'BUG', title: '', description: '' };
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
let version: string | null = null;

/** Rückmeldung öffnen: vorher die Ansicht fotografieren (das Fenster selbst ist dann noch nicht zu sehen). */
export async function openFeedback(o: { kind?: FeedbackKind; title?: string; description?: string } = {}): Promise<void> {
  if (state.open || state.busy) { set({ open: true, ...o }); return; }
  set({ busy: true });
  const project = /^#\/p\/([^/?]+)/.exec(location.hash)?.[1] ?? null;
  const shot = await snapshotView();
  if (!version) version = await api<{ version: string }>('GET', '/api/version').then((v) => v.version, () => null);
  set({ open: true, busy: false, shot, context: viewContext(project ? decodeURIComponent(project) : null, version), ...o });
}
export const closeFeedback = () => set({ open: false });

/** Knopf in der Kopfzeile */
export function FeedbackToggle() {
  const s = useSyncExternalStore(subscribe, () => state);
  return (
    <button type="button" className={`help-toggle feedback-toggle ${s.open ? 'on' : ''}`} onClick={() => (s.open ? closeFeedback() : void openFeedback())}
      aria-pressed={s.open} disabled={s.busy} aria-label="Rückmeldung senden" title="Rückmeldung senden: Fehler, Wunsch oder Frage">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M12 7v4" /><path d="M12 14h.01" />
      </svg>
    </button>
  );
}

interface Mine { number: number; key: string; kind: FeedbackKind; title: string; status: string; response: string | null; fixedIn: string | null; createdAt: string }

/** Seitenleiste „Rückmeldung senden“ (nicht modal – die Ansicht bleibt bedienbar) */
export function FeedbackPanel() {
  const s = useSyncExternalStore(subscribe, () => state);
  const route = useRoute();
  const ref = useRef<HTMLElement>(null);
  const [withContext, setWithContext] = useState(true);
  const [withShot, setWithShot] = useState(true);
  const [withLog, setWithLog] = useState(true);
  const [showContext, setShowContext] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [bigShot, setBigShot] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mineOpen, setMineOpen] = useState(false);
  const mine = useApi<Mine[]>(s.open && mineOpen ? '/api/feedback/mine' : null);
  const log = s.open ? logEntries() : [];

  useEffect(() => {
    if (!s.open) return;
    setError(null); setWithShot(!!state.shot); setWithLog(logEntries().length > 0);
    ref.current?.querySelector<HTMLElement>('input[name="fb-title"]')?.focus();
  }, [s.open]);
  useEffect(() => { document.body.classList.toggle('feedback-open', s.open); }, [s.open]);
  // Kontext folgt der Ansicht, solange das Fenster offen ist (z. B. nach einem Seitenwechsel)
  useEffect(() => {
    if (!s.open || !state.context) return;
    const project = route.path[0] === 'p' ? route.path[1] ?? null : null;
    set({ context: viewContext(project, version) });
  }, [route.path.join('/'), s.open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s.open) return null;
  const [titlePh, descPh] = PLACEHOLDER[s.kind];

  const retake = async (how: 'view' | 'screen') => {
    setError(null);
    try {
      const shot = how === 'view' ? await snapshotView() : await captureScreen();
      if (!shot) { setError(new Error('Die Ansicht ließ sich in diesem Browser nicht fotografieren – bitte „Fenster aufnehmen …“ verwenden oder ein Bild einfügen.')); return; }
      set({ shot }); setWithShot(true);
    } catch (e) {
      if ((e as DOMException).name !== 'NotAllowedError') setError(e);
    }
  };
  const takeImage = async (file: Blob | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    try { set({ shot: await imageFromFile(file) }); setWithShot(true); } catch (e) { setError(e); }
  };
  const send = async () => {
    setSending(true); setError(null);
    try {
      const r = await api<{ key: string }>('POST', '/api/feedback', {
        kind: s.kind, title: s.title.trim(), description: s.description,
        projectKey: s.context?.project ?? null, context: withContext ? s.context : null,
        log: withLog && log.length ? log : null, screenshot: withShot ? s.shot : null,
      });
      toast(`Danke! Ihre Rückmeldung ${r.key} ist angekommen.`);
      set({ open: false, title: '', description: '', shot: null, kind: 'BUG' });
    } catch (e) { setError(e); } finally { setSending(false); }
  };

  return (
    <aside ref={ref} className="help-panel feedback-panel" aria-labelledby="fb-title" data-feedback-exclude
      onPaste={(e) => { const f = Array.from(e.clipboardData.files).find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void takeImage(f); } }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeFeedback(); } }}>
      <div className="help-head">
        <h2 id="fb-title" className="feedback-title">Rückmeldung senden</h2>
        <span className="spacer" />
        <button className="ghost small" onClick={closeFeedback} aria-label="Schließen" title="Schließen (Esc) – der Entwurf bleibt erhalten">✕</button>
      </div>
      <form className="help-body stack feedback-form" onSubmit={(e) => { e.preventDefault(); if (s.title.trim()) void send(); }}>
        <div role="radiogroup" aria-label="Art" className="feedback-kinds">
          {(Object.keys(KIND_LABEL) as FeedbackKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={s.kind === k} className={s.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        <label><span>Titel <span className="req" aria-hidden="true">*</span></span>
          <input name="fb-title" value={s.title} onChange={(e) => set({ title: e.target.value })} placeholder={titlePh} maxLength={200} required />
        </label>
        <label>Beschreibung
          <textarea rows={6} value={s.description} onChange={(e) => set({ description: e.target.value })} placeholder={descPh} />
        </label>

        <fieldset className="feedback-attach">
          <legend>Anhängen</legend>
          <label className="row"><input type="checkbox" checked={withContext} onChange={(e) => setWithContext(e.target.checked)} />Kontext der Ansicht</label>
          {s.context && <div className="small muted feedback-indent">
            {describeContext(s.context)}{' '}
            <button type="button" className="link small" onClick={() => setShowContext(!showContext)} aria-expanded={showContext}>{showContext ? 'Ausblenden' : 'Anzeigen'}</button>
            {showContext && <pre className="code small feedback-pre">{JSON.stringify(s.context, null, 2)}</pre>}
          </div>}

          <label className="row"><input type="checkbox" checked={withShot && !!s.shot} disabled={!s.shot} onChange={(e) => setWithShot(e.target.checked)} />Bildschirmfoto der Ansicht</label>
          <div className="feedback-indent stack" style={{ gap: 6 }}>
            {s.shot
              ? <button type="button" className={`feedback-shot ${bigShot ? 'big' : ''}`} onClick={() => setBigShot(!bigShot)} aria-expanded={bigShot}
                  title={bigShot ? 'Verkleinern' : 'Vergrößern'}><img src={s.shot} alt="Bildschirmfoto der Ansicht" /></button>
              : <div className="small muted">Kein Bild – nehmen Sie das Fenster auf oder fügen Sie ein Bild ein (Strg/⌘+V).</div>}
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="small" onClick={() => void retake('screen')} title="Über die Bildschirmfreigabe des Browsers – zeigt genau, was zu sehen ist">Fenster aufnehmen …</button>
              <button type="button" className="small" onClick={() => void retake('view')} title="Ansicht erneut fotografieren">Neu fotografieren</button>
              <label className="btn small">Bild wählen …<input type="file" accept="image/*" hidden onChange={(e) => void takeImage(e.target.files?.[0])} /></label>
            </div>
          </div>

          <label className="row"><input type="checkbox" checked={withLog && log.length > 0} disabled={!log.length} onChange={(e) => setWithLog(e.target.checked)} />
            {log.length ? `Protokoll (${log.length} ${log.length === 1 ? 'Eintrag' : 'Einträge'}: Fehler und fehlgeschlagene Anfragen)` : 'Protokoll (keine Fehler aufgezeichnet)'}</label>
          {log.length > 0 && <div className="feedback-indent">
            <button type="button" className="link small" onClick={() => setShowLog(!showLog)} aria-expanded={showLog}>{showLog ? 'Ausblenden' : 'Anzeigen'}</button>
            {showLog && <pre className="code small feedback-pre">{log.map((l) => `${l.t.slice(11, 19)} ${l.level.toUpperCase()} ${l.message}`).join('\n')}</pre>}
          </div>}
        </fieldset>

        <details className="feedback-mine" open={mineOpen} onToggle={(e) => setMineOpen((e.target as HTMLDetailsElement).open)}>
          <summary>Meine bisherigen Rückmeldungen</summary>
          <ErrorNote error={mine.error} />
          {mine.data?.length === 0 && <div className="small muted">Noch keine.</div>}
          <ul className="feedback-list">
            {mine.data?.map((f) => (
              <li key={f.key}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="small muted">{f.key}</span>
                  <span className="small">{KIND_LABEL[f.kind]}</span>
                  <span className={`badge ${FEEDBACK_STATUS[f.status]?.tone ?? 'neutral'}`}>{FEEDBACK_STATUS[f.status]?.label ?? f.status}{f.fixedIn ? ` · ${f.fixedIn}` : ''}</span>
                  <span className="spacer" /><span className="small muted">{fmtDate(f.createdAt)}</span>
                </div>
                <div>{f.title}</div>
                {f.response && <div className="small feedback-response">{f.response}</div>}
              </li>
            ))}
          </ul>
        </details>
        <ErrorNote error={error} />
        <div className="row feedback-actions">
          <span className="small muted">Sichtbar für das Team, das Rückmeldungen bearbeitet.</span>
          <span className="spacer" />
          <button type="button" onClick={closeFeedback}>Schließen</button>
          <button type="submit" className="primary" disabled={!s.title.trim() || sending}>{sending ? 'Sendet …' : 'Senden'}</button>
        </div>
      </form>
    </aside>
  );
}
