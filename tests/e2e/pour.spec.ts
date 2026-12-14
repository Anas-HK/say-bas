import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { announcements, collectErrors, fakeMic, presetSettings, recordAnnouncements } from './helpers';

async function axe(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

// The microphone is replaced by a SYNTHETIC pour recording (tools/synth.ts).
test.use({ launchOptions: { args: fakeMic('mic_pour.wav') } });

test('a full pour through the microphone path: ready, tracking, STOP, rating, logged', async ({ page }) => {
  const errors = collectErrors(page);
  await presetSettings(page, { testMode: true });
  await recordAnnouncements(page);
  await page.goto('./#/');
  await page.getByRole('link', { name: /^Start\./ }).click();
  const status = page.getByTestId('status');
  await expect(status).toContainText('Pour now', { timeout: 15_000 });
  await expect(status).toContainText('Tracking the tone', { timeout: 15_000 });
  expect(await axe(page)).toEqual([]);
  await expect(status).toContainText('STOP', { timeout: 15_000 });
  expect(await axe(page)).toEqual([]);
  await expect(page.getByRole('heading', { name: 'How did it go?' })).toBeVisible({ timeout: 15_000 });
  expect(await axe(page)).toEqual([]);
  // While the microphone listened, the screen reader was only given the short "Pour now" prompt
  // (voice prompts are off in this test): its voice would otherwise be heard as pouring.
  const said = await announcements(page);
  expect(said.filter((a) => a.listening).map((a) => a.text)).toEqual(['Pour now']);
  await expect(page.getByText(/I said stop .* seconds into the pour/)).toBeVisible();

  await page.getByRole('button', { name: 'Just right' }).click();
  await expect(page.getByText('Saved. Great.')).toBeVisible();
  await page.getByLabel('Who poured').selectOption('me-blindfold');
  await page.getByLabel(/Gap from liquid to rim/).fill('1.4');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Details saved to the pour log.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Download this recording/ })).toBeVisible();

  await page.goto('./#/lab');
  await expect(page.getByText('1 of 1 (100%)')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Me, blindfolded' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1.4 cm' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export log (CSV)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^saybas_pour_log_.*\.csv$/);
  expect(errors).toEqual([]);
});
