import { expect, test } from '@playwright/test';
import { announcements, collectErrors, fakeMic, presetSettings, recordAnnouncements } from './helpers';

// The microphone is replaced by a SYNTHETIC pour recording (tools/synth.ts).
test.use({ launchOptions: { args: fakeMic('mic_pour.wav') } });

test('default settings (voice prompts on): the pour still reaches STOP, and the screen reader stays quiet while listening', async ({ page }) => {
  const errors = collectErrors(page);
  await presetSettings(page, { voice: true });
  await recordAnnouncements(page);
  await page.goto('./#/');
  await page.getByRole('link', { name: /^Start\./ }).click();
  const status = page.getByTestId('status');
  await expect(status).toContainText('Tracking the tone', { timeout: 15_000 });
  await expect(status).toContainText('STOP', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'How did it go?' })).toBeVisible({ timeout: 15_000 });
  // The app spoke "Pour now" itself; nothing went to the screen reader while the microphone was on.
  expect((await announcements(page)).filter((a) => a.listening)).toEqual([]);
  expect(errors).toEqual([]);
});
