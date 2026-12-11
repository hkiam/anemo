import { expect, test } from '@playwright/test';

test('Rückmeldung: mit Foto der Ansicht, Kontext und Protokoll senden, bearbeiten und Antwort sehen', async ({ page }) => {
  await page.goto('/#/p/DEMO/repo');
  await page.getByRole('heading', { name: 'Ordner' }).waitFor();
  // fehlgeschlagene Anfrage landet im Protokoll
  await page.evaluate(() => fetch('/api/test-cases/GIBTS-NICHT-T999').then(() => undefined));
  await page.evaluate(() => console.error('Testfehler für das Protokoll'));

  await page.getByRole('button', { name: 'Rückmeldung senden' }).click();
  const panel = page.getByRole('complementary', { name: 'Rückmeldung senden' });
  await expect(panel).toBeVisible();
  // Foto der Ansicht entsteht ohne Rückfrage (Chromium)
  await expect(panel.getByRole('img', { name: 'Bildschirmfoto der Ansicht' })).toBeVisible();
  const shot = await panel.getByRole('img', { name: 'Bildschirmfoto der Ansicht' }).evaluate((i: HTMLImageElement) => ({ w: i.naturalWidth, src: i.src.slice(0, 23) }));
  expect(shot.src).toBe('data:image/jpeg;base64,');
  expect(shot.w).toBeGreaterThan(500);
  await expect(panel.getByText(/Projekt DEMO, Seite „Testfälle · DEMO“/)).toBeVisible();
  await expect(panel.getByLabel(/Protokoll \(1 Eintrag/)).toBeChecked();

  await panel.getByRole('radio', { name: 'Funktion' }).click();
  await panel.getByLabel(/Titel/).fill('Spaltenbreite merken');
  await panel.getByLabel('Beschreibung').fill('Nach dem Neuladen ist die Breite wieder Standard.');
  await panel.getByRole('button', { name: 'Senden' }).click();
  await expect(page.getByText(/Ihre Rückmeldung FB-\d+ ist angekommen/)).toBeVisible();
  await expect(panel).toHaveCount(0);

  // Bearbeitung (Systemadministration: Administration → Rückmeldungen)
  await page.goto('/#/rueckmeldungen');
  const row = page.locator('tr', { hasText: 'Spaltenbreite merken' });
  await expect(row).toContainText('Funktion');
  await expect(row).toContainText('Bild, Protokoll');
  await row.getByRole('link', { name: 'Spaltenbreite merken' }).click();
  const dlg = page.getByRole('dialog', { name: /Spaltenbreite merken/ });
  await expect(dlg.getByRole('img', { name: /Bildschirmfoto zu FB-/ })).toBeVisible();
  await dlg.getByText(/Protokoll \(\d\)/).click();
  await expect(dlg.getByText(/Testfehler für das Protokoll/)).toBeVisible();
  await dlg.getByLabel('Status').selectOption('PLANNED');
  await dlg.getByLabel(/^Bewertung/).fill('Sinnvoll, Breiten je Benutzer speichern.');
  await dlg.getByLabel(/^Antwort an/).fill('Ist für die nächste Version eingeplant.');
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/FB-\d+ gespeichert/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Schließen', exact: true }).last().click();
  await expect(row).toContainText('geplant');

  // Meldende Person sieht Status und Antwort
  await page.getByRole('button', { name: 'Rückmeldung senden' }).click();
  await panel.getByText('Meine bisherigen Rückmeldungen').click();
  const mine = panel.locator('li', { hasText: 'Spaltenbreite merken' });
  await expect(mine).toContainText('geplant');
  await expect(mine).toContainText('Ist für die nächste Version eingeplant.');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});
