import { useState } from 'react';
import { api } from '../api.ts';
import { envSnippet, MCP_CLIENTS, type McpClient, mcpSetup, type Snippet } from '../mcpConfig.ts';
import { toast } from '../ux.tsx';
import { ErrorNote, Modal } from './common.tsx';

const STORE = 'anemo.mcpClient';

/**
 * „KI-Agent verbinden (MCP)“: Client wählen, Token erzeugen (oder vorhandenes einfügen), fertige Konfiguration
 * kopieren und die Verbindung prüfen.
 */
export function McpSetupDialog({ onClose, initialToken }: { onClose: () => void; initialToken?: string | null }) {
  const [client, setClient] = useState<McpClient>(() => { try { return (localStorage.getItem(STORE) as McpClient) || 'claude-code'; } catch { return 'claude-code'; } });
  const [token, setToken] = useState(initialToken ?? '');
  const [created, setCreated] = useState(!!initialToken);
  const [days, setDays] = useState('90');
  const [useEnv, setUseEnv] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const setup = mcpSetup(client, window.location.origin, token.trim() || null, useEnv);
  const envNeeded = setup.envOnly || (useEnv && !setup.noToken);
  const label = MCP_CLIENTS.find((c) => c.id === client)!.label;

  const pick = (c: McpClient) => { setClient(c); setCheck(null); try { localStorage.setItem(STORE, c); } catch { /* egal */ } };
  const create = async () => {
    setError(null);
    try {
      const r = await api<{ token: string }>('POST', '/api/auth/tokens', { name: `MCP – ${label}`, expiresDays: days ? Number(days) : null });
      setToken(r.token); setCreated(true); setCheck(null);
    } catch (e) { setError(e); }
  };
  const test = async () => {
    setCheck(null);
    const call = (method: string, id: number) => fetch('/api/mcp', {
      method: 'POST', credentials: 'omit', // nur das Token zählt, nicht die Sitzung im Browser
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token.trim()}` },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'anemo-setup', version: '1' } } : {} }),
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) as { result?: { serverInfo?: { version: string }; tools?: unknown[] }; detail?: string } | null }));
    try {
      const init = await call('initialize', 1);
      if (init.status !== 200) {
        setCheck({ ok: false, text: init.status === 401 ? 'Token ungültig oder abgelaufen.' : `${init.status}: ${init.body?.detail ?? 'Fehler'}` });
        return;
      }
      const tools = await call('tools/list', 2);
      setCheck({ ok: true, text: `Verbunden mit Anemo ${init.body?.result?.serverInfo?.version ?? ''} – ${tools.body?.result?.tools?.length ?? 0} Werkzeuge verfügbar.` });
    } catch (e) { setCheck({ ok: false, text: (e as Error).message }); }
  };

  return (
    <Modal title="KI-Agent verbinden (MCP)" size="large" help="mcp" onClose={onClose} footer={<button onClick={onClose}>Schließen</button>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          Fertige Konfiguration für Ihren KI-Client mit der Adresse dieser Instanz. Der Agent arbeitet mit <strong>Ihren</strong> Rechten –
          für eigenständige Agenten besser ein eigenes Konto mit „KI-Agent“ anlegen und sich damit hier anmelden.
        </p>
        <div className="seg-tabs mcp-clients" role="tablist" aria-label="KI-Client">
          {MCP_CLIENTS.map((c) => <button key={c.id} role="tab" aria-selected={client === c.id} className={client === c.id ? 'on' : ''} onClick={() => pick(c.id)}>{c.label}</button>)}
        </div>

        {!setup.noToken && <section className="stack" style={{ gap: 6 }} aria-label="Token">
          <strong>1. Token</strong>
          {created
            ? <div className="notice ok small">Token „MCP – {label}“ erzeugt. Es steht unten bereits in der Konfiguration und wird nicht wieder angezeigt – jetzt übernehmen.</div>
            : <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="primary" onClick={() => void create()}>Token für {label} erzeugen</button>
              <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Gültigkeit" style={{ width: 'auto' }}>
                <option value="30">30 Tage</option><option value="90">90 Tage</option><option value="365">1 Jahr</option><option value="">unbegrenzt</option>
              </select>
              <span className="small muted">oder vorhandenes einfügen:</span>
              <input aria-label="Vorhandenes Token" placeholder="anemo_…" value={token} onChange={(e) => { setToken(e.target.value); setCheck(null); }} style={{ flex: 1, minWidth: 180 }} className="mono" />
            </div>}
          <ErrorNote error={error} />
          {!setup.envOnly && <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={useEnv} onChange={(e) => setUseEnv(e.target.checked)} style={{ width: 'auto' }} />
            Token nicht in die Konfiguration schreiben, sondern als Umgebungsvariable <code>ANEMO_TOKEN</code> (empfohlen, wenn die Datei geteilt oder eingecheckt wird)
          </label>}
        </section>}

        <section className="stack" style={{ gap: 8 }} aria-label="Konfiguration">
          <strong>{setup.noToken ? '1.' : '2.'} Einrichten</strong>
          {setup.intro && <div className="small">{setup.intro}</div>}
          {envNeeded && <SnippetBox s={envSnippet(token.trim() || null)} />}
          {setup.snippets.map((s) => <SnippetBox key={s.title} s={s} />)}
          {!token.trim() && !setup.noToken && <div className="small muted">&lt;Token&gt; wird ersetzt, sobald ein Token erzeugt oder eingefügt ist.</div>}
        </section>

        <section className="stack" style={{ gap: 6 }} aria-label="Prüfen">
          <strong>{setup.noToken ? '2.' : '3.'} Prüfen</strong>
          {setup.check && <div className="small">Im Client: <code>{setup.check}</code></div>}
          {!setup.noToken && <div className="row" style={{ gap: 8 }}>
            <button onClick={() => void test()} disabled={!token.trim()}>Token hier testen</button>
            {check && <span role="status" className={`small ${check.ok ? 'ok-text' : 'bad-text'}`}>{check.ok ? '✓ ' : '✕ '}{check.text}</span>}
          </div>}
        </section>
      </div>
    </Modal>
  );
}

function SnippetBox({ s }: { s: Snippet }) {
  return (
    <div className="mcp-snippet">
      <div className="row" style={{ gap: 6 }}>
        <span className="small" style={{ fontWeight: 600 }}>{s.title}</span>
        <span className="spacer" />
        <button className="small" onClick={() => void navigator.clipboard.writeText(s.code).then(() => toast('Kopiert'))} aria-label={`${s.title} kopieren`}>Kopieren</button>
      </div>
      {s.where && <div className="small muted">{s.where}</div>}
      <pre className="code small">{s.code}</pre>
    </div>
  );
}
