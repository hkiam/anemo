# Änderungen

## 0.9.5 – 11.12.2026
Rückmeldungen aus der Oberfläche und deren erste Umsetzung. Migrationen 041 (Rückmeldungen), 042 (Vorgangstyp an
Verweisen) und 043 (Projektregel Vier-Augen-Prinzip).

**Neu**
- Rückmeldungen aus der Oberfläche: Knopf **Rückmeldung senden** in der Kopfzeile für Fehler, Funktionswünsche und
  Fragen – mit Kontext der Ansicht, automatischem Bildschirmfoto der Ansicht (alternativ Fensteraufnahme oder eigenes
  Bild) und Protokoll der letzten Fehler. Eigene Rückmeldungen mit Status und Antwort.
- Bearbeitung unter *Administration → Rückmeldungen* (neues Recht *Rückmeldungen bearbeiten*): Status, Priorität,
  Labels, interne Bewertung, Antwort, Duplikat, „behoben in“.
- **KI-Agent verbinden (MCP)** im Kontomenü (auch aus *API-Tokens*): fertige Konfiguration je Client (Claude Code,
  Claude Desktop, Codex, Gemini CLI, OpenCode, Cursor, VS Code, pi) mit Adresse der Instanz und frisch erzeugtem Token
  bzw. Umgebungsvariable, zum Kopieren; Verbindungstest mit dem Token.
- MCP: `list_feedback`, `get_feedback` (mit Bildschirmfoto als Bild) und `update_feedback` – Agenten können
  Rückmeldungen bewerten und abarbeiten.
- Testfallliste: Sortieren per Klick auf die Spaltenköpfe (Schlüssel, Titel, Status, Priorität, Geändert, Ausgeführt),
  neue Spalten *Geändert* und *Ausgeführt*, Schnellfilter **Zeitraum** (erstellt/geändert/ausgeführt in den letzten
  7 bzw. 30 Tagen, dieses Jahr, frei wählbar; lange bzw. nie ausgeführt) und **Meine** (verantwortlich, von mir
  geändert). **Als Abfrage öffnen** übersetzt die Filter in die Abfragesprache; Excel/CSV-Export übernimmt sie (FB-5).
- Projektregel **Vier-Augen-Prinzip** bei der Testfall-Freigabe (Standard an), für Einzelbetrieb abschaltbar durch
  Projekt- bzw. Systemadministration. Selbstfreigaben werden gekennzeichnet („ohne zweite Person“), im
  Ereignisprotokoll vermerkt und im Release-Cockpit als Kennzahl und Restrisiko ausgewiesen (FB-3).
- Verweise führen den **Vorgangstyp** des Tickets (Jira: Bug, Story …; OpenProject: Typ des Arbeitspakets) aus dem
  Abgleich; Abfragesprache `tickettyp = Bug` bzw. `verweis.typ`, im Release-Cockpit Tabelle **Nach Tickettyp** (FB-4).
- MCP: Lange Antworten werden an einer Datensatzgrenze gekürzt und bleiben gültiges JSON (`total`, `truncated`,
  `nextOffset`); Blättern mit `offset` für `list_test_cases`, `list_cycles`, `get_cycle_results`, `list_feedback` und
  `test_health` (je Liste über `category`) (FB-2).

**Korrekturen**
- Archivierte Testfälle zählen nicht mehr zur Testbasis: Release-Cockpit, Abschluss- und Statusbericht, Burn-down sowie
  der Fortschritt von Plänen und Zyklen lassen sie aus. In Zyklen bleiben ihre Ausführungen sichtbar und sind als
  *archiviert* gekennzeichnet; das Cockpit nennt die Zahl der ausgeblendeten. Daran verknüpfte Fehler bleiben offene
  Fehler. Auch Startseite und Ergebnisse je Konfigurationsmerkmal zählen sie nicht mehr (FB-1).
- Planübersicht: archivierte Zyklen zählen wie im Cockpit nicht mehr in Fortschritt und Zyklenzahl des Plans.
- Projektpaket (Export/Import) überträgt Vorgangstyp der Verweise und die Projektregel Vier-Augen-Prinzip.

## 0.9.4 – 19.11.2026
KI-Anbindung robuster, keine Migration.

**Neu**
- KI: Zeitgrenze je Anfrage einstellbar (Administration → KI → „Zeitgrenze je Anfrage“, `AI_TIMEOUT_SECONDS`,
  Standard 120 s, 10–900 s). Sie gilt für die ganze Antwort einschließlich Denkphase; ein Proxy davor braucht eine
  größere Zeitgrenze (nginx `proxy_read_timeout`, Standard 60 s).

**Korrekturen**
- KI: JSON-Antworten mit geraden Anführungszeichen in Texten (`"Das Feld "Name" fehlt"`), Zeilenumbrüchen in Texten
  oder überzähligen Kommas werden repariert statt mit „kein gültiges JSON“ abgelehnt. Die JSON-Prompts bitten zusätzlich
  darum, in Texten „…“ zu verwenden.

## 0.9.3 – 19.11.2026
Verbesserungen aus dem Testbetrieb, keine Migration.

**Neu**
- Testfälle: Der Ordnerbaum ist auf- und zuklappbar (anfangs zugeklappt, „Alle auf/zu“, Tastatur wie im WAI-ARIA-Baum,
  Filter bei vielen Ordnern, Testfallzahl einschließlich Unterordnern). Die Breiten von Ordnerspalte, Testfallliste
  und Testfall lassen sich per Ziehgriff oder Tastatur einstellen und werden je Benutzer gespeichert; die Ordnerspalte
  lässt sich ausblenden. Auch die Navigation in Planung, Test-Health, Handbuch und die Ausführungsliste sind verstellbar.
- Zyklen per AQL oder Testset befüllen (`POST /api/cycles/:id/executions` mit `aql` bzw. `testSetId`, bis 5000
  Testfälle, Fehler statt stillem Abschneiden), auch über die MCP-Werkzeuge `create_cycle` und `add_tests_to_cycle`.
- Konten: SSO- bzw. LDAP-Konten lassen sich vorab anlegen (Rechte gelten ab der ersten Anmeldung) und vorhandene
  Konten zwischen lokaler Anmeldung und SSO/LDAP umstellen – Rechte, Gruppen, Historie und API-Tokens bleiben.
  Das eigene Konto und der letzte lokale Systemadministrator (Notzugang) sind ausgenommen.

**Korrekturen**
- Dynamische Testsets werten reine AQL, JSON-Objekte und die Kurzform `aql` aus und lehnen unauswertbare Filter ab,
  statt alle Testfälle zu liefern.
- MCP `api_call`: Bei DELETE wird der Body weitergereicht (Projekt löschen braucht `confirmKey`).
- Oberfläche nach einem Update: `index.html` wird nicht mehr zwischengespeichert (`Cache-Control: no-cache`), Bausteine
  unter `/assets/` gelten als unveränderlich, fehlende Bausteine liefern 404 statt der HTML-Seite – vorher konnte nach
  einem Update (z. B. beim Rücksprung von der SSO-Anmeldung) eine weiße Seite erscheinen.
- KI: Antworten, die an der Längengrenze abgeschnitten wurden (bei Reasoning-Modellen zählt die Denkphase mit), werden
  erkannt und einmal mit mehr Spielraum wiederholt. Kaputte oder leere Antworten, Zeitüberschreitung und Modellfehler
  ergeben eine verständliche Meldung (502) statt „Interner Fehler“.
- Mit Kennwort melden sich nur noch lokale Konten an.

## 0.9.2 – 10.11.2026
Korrekturen aus dem Testbetrieb, keine Migration.

**Korrekturen**
- Test-Health: Beim Wechsel zwischen den Analysen („Ähnliche Testfälle“, „Fehlerursachen“, „Anforderungsabdeckung“)
  stürzte die Ansicht sporadisch mit „Cannot read properties of undefined (reading 'length')“ ab – die neue Analyse
  zeichnete bis zur Antwort des Servers kurz die Daten der vorigen.
- MCP: `/.well-known/*` antwortet mit 404 (JSON) statt mit der Weboberfläche. MCP-Clients mit OAuth-Erkennung wie
  `mcp-remote` (Claude Desktop) scheitern bei falschem oder abgelaufenem Token damit nachvollziehbar an der
  OAuth-Erkennung statt an „Unexpected token '<'“; die Fehlersuche in `docs/mcp.md` nennt die Meldungen.

**Dokumentation**
- MCP-Einrichtung für Claude Desktop mit `mcp-remote` 0.15.2 getestet; Hinweise zu `--allow-http` und zu den Logs.

## 0.9.1 – 30.10.2026
Behebt alle Befunde des Reviews vom 30.10.2026 (Sicherheit, Korrektheit, Fachlichkeit) sowie Darstellungsfehler mit
Realdaten. Migration 040, Paketformat der Projektübertragung 1.3.

**Sicherheit**
- Projektübertragung: Ein Import verändert und liest keine Testfälle anderer bzw. nicht lesbarer Projekte mehr.
  Anbindungen, Webhooks, Freigaben und Prüfvermerke aus Paketen übernimmt nur die Systemadministration.
  Webhook-Adressen werden nur als Host exportiert.
- MCP (`api_call`): keine API-Tokens und keine Kennwörter anderer Konten; Bestätigung für Administration, Einspielen,
  Mitglieder, Anbindungen und Freigabeentscheidung.
- Adressen fremder Anbieter an Verweisen werden geprüft (Domainliste); reservierte KI-Anfrageparameter gesperrt.
- zod 4.6.7 (GHSA-mrhx-c7xc-m3w5).

**Revisionssicherheit (ADR-0028)**
- Freigabestand: Zu jeder Freigabeentscheidung wird das Lieferpaket abgelegt (SHA-256 im Protokoll); Änderungen nach
  der Entscheidung zeigen Cockpit und Abschlussbericht.
- Protokoll je Projekt und Instanz mit Filtern, deutschen Bezeichnungen und CSV; alte und neue Werte bei Kriterien,
  Plänen, Zyklen, Zyklusstatus, Projektregeln, Statuskatalog und Fazit; Ereignisse unveränderlich.
- Fazit mit Verfasser, Zeitpunkt und KI-Vermerk.

**Fachlich**
- Nachtest nur in gleicher Konfiguration; sonst protokolliert und als „behoben, aber nicht nachgetestet“ ausgewiesen;
  Ergebnis des Nachtests als Kommentar am OpenProject-Ticket.
- Ungeprüfte Ergebnisse von KI-Agenten ersetzt nur die Testleitung.
- Neuer Ergebnisstatus „Nicht anwendbar“; Testart pflegbar; Testpläne archivierbar.
- PDF-Berichte getaggt (PDF/UA-orientiert), mit eingebetteter Schrift (DejaVu) und PDF/A-2b-Merkmalen.
- Einheitliche Begriffe und Rollen im Handbuch (Glossar).

**Korrektheit**
- Import in bestehende Projekte: „überspringen“ ohne neue Versionen, Wiederholungen getrennt, abgeschlossene Zyklen
  unberührt, Anhänge erst nach dem Commit, Probelauf ohne Sperre.
- Umstellen auf die aktuelle Testfallversion sperrt die Ausführung und öffnet betroffene Durchläufe.
- „Fehlgeschlagen (bekannt)“ zählt in Abdeckung und Risiko als nicht in Ordnung.
- Wiederholungsversuche im CI-Import nur bei kurz zurückliegendem Fehlschlag.

**Oberfläche**
- Listen und Tabellen nutzen breite Fenster; nichts wird mehr abgeschnitten (auch mit Realdaten); Layoutprüfung
  meldet seitlich scrollende Tabellen.
- KI on-prem: Denkphase von Reasoning-Modellen (Qwen3) wird entfernt, zusätzliche Anfrageparameter je Profil.

## 0.9.0 – 19.10.2026
Erste nummerierte Version (Stufen A–I, J).
