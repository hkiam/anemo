import { expect, test } from '@playwright/test';

test('KI-Agent verbinden: Token erzeugen, fertige Konfiguration je Client, Verbindung prüfen', async ({ page, baseURL }) => {
  await page.goto('/#/p/DEMO/start');
  await page.locator('.account-btn').click();
  await page.getByRole('button', { name: 'KI-Agent verbinden (MCP)…' }).click();
  const dlg = page.getByRole('dialog', { name: 'KI-Agent verbinden (MCP)' });
  await dlg.getByRole('tab', { name: 'Claude Code' }).click();
  await expect(dlg.locator('pre').first()).toContainText(`claude mcp add --transport http --scope user anemo ${new URL('/api/mcp', baseURL).toString()}`);
  await expect(dlg.locator('pre').first()).toContainText('Bearer <Token>');

  await dlg.getByRole('button', { name: 'Token für Claude Code erzeugen' }).click();
  await expect(dlg.getByText(/Token „MCP – Claude Code“ erzeugt/)).toBeVisible();
  await expect(dlg.locator('pre').first()).toContainText(/Authorization: Bearer anemo_\S+"/);
  await dlg.getByRole('button', { name: 'Token hier testen' }).click();
  await expect(dlg.getByRole('status')).toContainText(/Verbunden mit Anemo .* Werkzeuge verfügbar/);

  // anderer Client: Token bleibt, Konfiguration passt sich an
  await dlg.getByRole('tab', { name: 'Claude Desktop' }).click();
  await expect(dlg.locator('pre').first()).toContainText('"mcp-remote"');
  await expect(dlg.locator('pre').first()).toContainText(/"AUTH_HEADER": "Bearer anemo_/);
  await dlg.getByRole('tab', { name: 'Codex' }).click();
  await expect(dlg.locator('pre').first()).toContainText(/export ANEMO_TOKEN=anemo_/);
  await dlg.getByRole('tab', { name: 'Cursor' }).click();
  await dlg.getByLabel(/Umgebungsvariable/).check();
  await expect(dlg.locator('pre').last()).toContainText('Bearer ${env:ANEMO_TOKEN}');

  // falsches Token wird erkannt
  await page.keyboard.press('Escape');
  await page.locator('.account-btn').click();
  await page.getByRole('button', { name: 'KI-Agent verbinden (MCP)…' }).click();
  await dlg.getByLabel('Vorhandenes Token').fill('anemo_falsch');
  await dlg.getByRole('button', { name: 'Token hier testen' }).click();
  await expect(dlg.getByRole('status')).toContainText('Token ungültig');
});
