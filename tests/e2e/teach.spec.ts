import { expect, test } from '@playwright/test';
import { collectErrors, fakeMic, presetSettings } from './helpers';

// The microphone is replaced by a SYNTHETIC pour that stops 2 cm below the rim.
test.use({ launchOptions: { args: fakeMic('mic_teach.wav') } });

test('teach a cup with one pour, then it becomes the selected cup', async ({ page }) => {
  const errors = collectErrors(page);
  await presetSettings(page);
  await page.goto('./#/teach');
  await page.getByRole('button', { name: 'Steel glass' }).click();
  await expect(page.getByRole('textbox', { name: 'Cup name' })).toHaveValue('Steel glass');
  await page.getByRole('button', { name: 'Start teaching' }).click();
  await expect(page.getByTestId('status')).toContainText('Tracking the tone', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Cup saved' })).toBeVisible({ timeout: 20_000 });
  const lvl = await page.getByText(/Level tone/).textContent();
  // The synthetic pour ends with a 2 cm gap in an 8 cm wide cup: about 1,950 Hz.
  const hz = parseFloat(/Level tone ([\d,]+) Hz/.exec(lvl ?? '')![1].replace(',', ''));
  expect(hz).toBeGreaterThan(1750);
  expect(hz).toBeLessThan(2150);

  await page.goto('./#/');
  await expect(page.getByRole('link', { name: /Cup: Steel glass, Full/ })).toBeVisible();
  await page.goto('./#/cups');
  await expect(page.getByRole('group', { name: 'Steel glass' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('an existing grant confirms microphone access without a new prompt', async ({ page }) => {
  await page.goto('./#/teach');
  await page.getByRole('button', { name: 'Enable microphone' }).click();
  await expect(page.locator('.mic-check')).toContainText('Microphone access confirmed');
  await expect(page.getByRole('button', { name: 'Start teaching' })).toBeEnabled();
});
