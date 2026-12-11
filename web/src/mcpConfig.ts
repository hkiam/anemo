/**
 * Fertige MCP-Konfigurationen je Client – mit Adresse dieser Instanz und (wahlweise) eingesetztem Token bzw. Verweis
 * auf die Umgebungsvariable ANEMO_TOKEN. Gleiche Inhalte wie docs/mcp.md (dort getestet).
 */

export type McpClient = 'claude-code' | 'claude-desktop' | 'codex' | 'gemini' | 'opencode' | 'cursor' | 'vscode' | 'pi' | 'other';
export interface Snippet { title: string; where?: string; code: string; lang: 'bash' | 'json' | 'toml' | 'text' }
export interface McpSetup { label: string; intro?: string; snippets: Snippet[]; check?: string; envOnly?: boolean; noToken?: boolean }

export const MCP_CLIENTS: { id: McpClient; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' }, { id: 'claude-desktop', label: 'Claude Desktop' }, { id: 'codex', label: 'Codex' },
  { id: 'gemini', label: 'Gemini CLI' }, { id: 'opencode', label: 'OpenCode' }, { id: 'cursor', label: 'Cursor' },
  { id: 'vscode', label: 'VS Code' }, { id: 'pi', label: 'pi' }, { id: 'other', label: 'Andere' },
];

const TOKEN_PLACEHOLDER = '<Token>';
const json = (v: unknown) => JSON.stringify(v, null, 2);

/** Adresse des Endpunkts; ohne TLS außerhalb von localhost braucht die Brücke mcp-remote --allow-http */
export function mcpUrl(origin: string): { url: string; insecure: boolean } {
  const u = new URL('/api/mcp', origin);
  return { url: u.toString(), insecure: u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) };
}

/** Zeile zum Setzen der Umgebungsvariable (macOS/Linux und Windows) */
export function envSnippet(token: string | null): Snippet {
  const t = token ?? TOKEN_PLACEHOLDER;
  return { title: 'Token als Umgebungsvariable', where: 'macOS/Linux: in ~/.zshrc bzw. ~/.bashrc; Windows: einmal in der Eingabeaufforderung (danach Terminal neu öffnen)', lang: 'bash',
    code: `export ANEMO_TOKEN=${t}\n\n# Windows:\nsetx ANEMO_TOKEN "${t}"` };
}

export function mcpSetup(client: McpClient, origin: string, token: string | null, useEnv: boolean): McpSetup {
  const { url, insecure } = mcpUrl(origin);
  const t = token ?? TOKEN_PLACEHOLDER;
  switch (client) {
    case 'claude-code': return {
      label: 'Claude Code', check: 'claude mcp list   → „anemo … ✓ Connected“',
      snippets: [
        { title: 'Im Terminal ausführen (gilt für alle Projekte)', lang: 'bash',
          code: `claude mcp add --transport http --scope user anemo ${url} \\\n  --header ${useEnv ? "'Authorization: Bearer ${ANEMO_TOKEN}'" : `"Authorization: Bearer ${t}"`}` },
        { title: 'Alternativ für ein Team-Repository: .mcp.json (Token bleibt in der Umgebungsvariable)', where: '.mcp.json im Projektverzeichnis', lang: 'json',
          code: json({ mcpServers: { anemo: { type: 'http', url, headers: { Authorization: 'Bearer ${ANEMO_TOKEN}' } } } }) },
      ],
    };
    case 'claude-desktop': return {
      label: 'Claude Desktop', check: 'Claude Desktop neu starten; unter „Suchen und Werkzeuge“ erscheint „anemo“',
      intro: 'Claude Desktop bindet den Server über die Brücke mcp-remote ein (braucht Node.js ≥ 18). Einstellungen → Entwickler → Konfiguration bearbeiten.',
      snippets: [{ title: 'In claude_desktop_config.json einfügen (bestehende Einträge unter „mcpServers“ behalten)',
        where: 'macOS: ~/Library/Application Support/Claude/claude_desktop_config.json · Windows: %APPDATA%\\Claude\\claude_desktop_config.json', lang: 'json',
        code: json({ mcpServers: { anemo: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${AUTH_HEADER}', ...(insecure ? ['--allow-http'] : [])],
          env: { AUTH_HEADER: `Bearer ${t}` } } } }) }],
    };
    case 'codex': return {
      label: 'Codex', envOnly: true, check: 'codex mcp list',
      snippets: [
        { title: 'Im Terminal ausführen', lang: 'bash', code: `codex mcp add anemo --url ${url} --bearer-token-env-var ANEMO_TOKEN` },
        { title: 'oder direkt in die Konfiguration', where: '~/.codex/config.toml', lang: 'toml', code: `[mcp_servers.anemo]\nurl = "${url}"\nbearer_token_env_var = "ANEMO_TOKEN"` },
      ],
    };
    case 'gemini': return {
      label: 'Gemini CLI', check: 'gemini mcp list   (bei „Disabled“ den Ordner beim Start von gemini als vertrauenswürdig bestätigen)',
      snippets: [{ title: 'Im Terminal ausführen', lang: 'bash',
        code: `gemini mcp add --scope user --transport http anemo ${url} \\\n  --header ${useEnv ? "'Authorization: Bearer $ANEMO_TOKEN'" : `"Authorization: Bearer ${t}"`}` }],
    };
    case 'opencode': return {
      label: 'OpenCode', check: 'opencode mcp list   → „✓ anemo connected“',
      snippets: [{ title: 'In die Konfiguration einfügen (Abschnitt „mcp“ ergänzen)', where: '~/.config/opencode/opencode.json (global) bzw. opencode.json im Projekt', lang: 'json',
        code: json({ $schema: 'https://opencode.ai/config.json', mcp: { anemo: { type: 'remote', url, headers: { Authorization: `Bearer ${useEnv ? '{env:ANEMO_TOKEN}' : t}` } } } }) }],
    };
    case 'cursor': return {
      label: 'Cursor', check: 'Cursor-Einstellungen → MCP: „anemo“ ist grün',
      snippets: [{ title: 'In die Konfiguration einfügen', where: '~/.cursor/mcp.json (global) bzw. .cursor/mcp.json im Projekt', lang: 'json',
        code: json({ mcpServers: { anemo: { url, headers: { Authorization: `Bearer ${useEnv ? '${env:ANEMO_TOKEN}' : t}` } } } }) }],
    };
    case 'vscode': return {
      label: 'VS Code', noToken: true, intro: 'VS Code fragt das Token beim ersten Start einmal ab und speichert es verschlüsselt – es steht nicht in der Datei.',
      check: 'Befehl „MCP: List Servers“ → anemo starten',
      snippets: [{ title: 'Datei anlegen', where: '.vscode/mcp.json im Projekt (oder „MCP: Open User Configuration“)', lang: 'json',
        code: json({ inputs: [{ type: 'promptString', id: 'anemo-token', description: 'Anemo API-Token', password: true }],
          servers: { anemo: { type: 'http', url, headers: { Authorization: 'Bearer ${input:anemo-token}' } } } }) }],
    };
    case 'pi': return {
      label: 'pi', envOnly: true, check: 'pi mcp list',
      snippets: [{ title: 'Im Terminal ausführen', lang: 'bash', code: `pi mcp add anemo --url ${url} --bearer-token-env-var ANEMO_TOKEN` }],
    };
    default: return {
      label: 'Andere Clients', intro: 'Streamable HTTP (kein SSE) mit festem Header, kein OAuth. Kann ein Client nur lokale Server starten, hilft die Brücke mcp-remote wie bei Claude Desktop.',
      snippets: [
        { title: 'Adresse', lang: 'text', code: url },
        { title: 'Header', lang: 'text', code: `Authorization: Bearer ${useEnv ? '${ANEMO_TOKEN}' : t}` },
      ],
    };
  }
}
