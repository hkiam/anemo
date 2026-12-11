import { expect, test } from '@playwright/test';

test('Testfallliste: Spalten sortieren, Zeitraum und „Meine“, als Abfrage öffnen (FB-5)', async ({ page }) => {
  await page.goto('/#/p/DEMO/repo');
  await page.getByRole('heading', { name: 'Ordner' }).waitFor();
  const titleHead = page.getByRole('columnheader', { name: /Titel/ });
  await titleHead.getByRole('button').click();
  await expect(titleHead).toHaveAttribute('aria-sort', 'ascending');
  const titles = await page.locator('tbody tr td:nth-child(3)').allInnerTexts();
  expect(titles.map((t) => t.toLowerCase())).toEqual([...titles].map((t) => t.toLowerCase()).sort((a, b) => a.localeCompare(b, 'de')));
  await titleHead.getByRole('button').click();
  await expect(titleHead).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/sort=-title/);

  await page.getByLabel('Zeitraum').selectOption('stale:90');
  await expect(page.locator('.filter-chips')).toContainText('Seit über 90 Tagen nicht ausgeführt');
  await page.getByLabel('Meine').selectOption('changed');
  await expect(page.locator('.filter-chips')).toContainText('Von mir geändert');
  await page.getByRole('button', { name: 'Als Abfrage öffnen' }).click();
  await expect(page).toHaveURL(/aql=/);
  await expect(page.locator('.filter-chips')).toContainText('Abfrage');
  const aql = decodeURIComponent(new URL(page.url().replace('#', '')).searchParams.get('aql') ?? '');
  expect(aql).toBe('(ausgeführt IST LEER ODER ausgeführt < -90d) UND geändertvon = ich() SORTIERT NACH titel AB');
  await expect(page.getByLabel('Zeitraum')).toHaveValue('');

  // frei gewählter Zeitraum
  await page.getByRole('button', { name: 'Alle Filter zurücksetzen' }).click();
  await page.getByLabel('Zeitraum').selectOption('custom');
  await page.getByLabel('von').fill('2020-01-01');
  await expect(page.locator('.filter-chips')).toContainText('Geändert ab 01.01.2020');
});

test('Projektregel Vier-Augen-Prinzip: Ausschalten nur nach Rückfrage (FB-3)', async ({ page }) => {
  await page.goto('/#/admin/projects');
  const box = page.getByLabel('Vier-Augen-Prinzip DEMO');
  await expect(box).toBeChecked();
  await box.click();
  const dlg = page.getByRole('alertdialog', { name: 'Vier-Augen-Prinzip in DEMO ausschalten?' });
  await dlg.getByRole('button', { name: 'Ausschalten' }).click();
  await expect(page.getByText('DEMO: Vier-Augen-Prinzip bei der Freigabe aus')).toBeVisible();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(page.getByText('DEMO: Vier-Augen-Prinzip bei der Freigabe an')).toBeVisible();
  await expect(box).toBeChecked();
});
