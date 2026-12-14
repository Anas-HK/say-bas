import { expect, test } from '@playwright/test';
import { presetSettings } from './helpers';

// No fake-UI flag: the permission is explicitly denied.
test.use({ permissions: [], launchOptions: { args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--deny-permission-prompts'] } });

test('a blocked microphone gives a clear error, announced to the screen reader, instead of failing silently', async ({ page }) => {
  await presetSettings(page);
  await page.goto('./#/');
  await page.getByRole('link', { name: /^Start\./ }).click();
  await expect(page.getByRole('heading', { name: 'Cannot listen' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toContainText(/microphone/i);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});
