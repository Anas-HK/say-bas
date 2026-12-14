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

test('teach shows Android site and app permission help when a request is denied', async ({ page }) => {
  await page.goto('./#/teach');
  await page.getByRole('button', { name: 'Enable microphone' }).click();
  await expect(page.locator('.mic-check')).toContainText('Microphone access is blocked. In Brave or Chrome');
  await expect(page.locator('.mic-check')).toContainText('Android Settings');
  await expect(page.getByRole('button', { name: 'Retry microphone' })).toBeEnabled();
});

test('an unanswered prompt recovers and releases late access', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.setTimeout(() => {
        const stream = new MediaStream();
        const track = document.createElement('canvas').captureStream().getTracks()[0];
        stream.addTrack(track);
        Object.assign(window, { lateTrack: track });
        resolve(stream);
      }, 35000);
    });
  });
  await page.goto('./#/teach');
  await page.getByRole('button', { name: 'Enable microphone' }).click();
  await expect(page.getByRole('button', { name: 'Start teaching' })).toBeDisabled();
  await page.clock.fastForward(31000);
  await expect(page.locator('.mic-check')).toContainText('No response');
  await expect(page.getByRole('button', { name: 'Start teaching' })).toBeEnabled();
  await page.clock.fastForward(5000);
  expect(await page.evaluate(() => (window as unknown as { lateTrack: MediaStreamTrack }).lateTrack.readyState)).toBe('ended');
});
