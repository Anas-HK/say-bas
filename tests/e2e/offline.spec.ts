import { expect, test } from '@playwright/test';
import { presetSettings } from './helpers';

test('installs a service worker and works offline after the first visit', async ({ page, context }) => {
  await presetSettings(page);
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Reload once so the page is controlled by the service worker.
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Say Bas');
  await page.goto('./#/how');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How it works');
  // The demo recording is precached too.
  const ok = await page.evaluate(async () => (await fetch('demo/pour.wav')).ok);
  expect(ok).toBe(true);
  await context.setOffline(false);
});

test('manifest is valid for installation', async ({ request }) => {
  const res = await request.get('manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toBe('Say Bas');
  expect(m.icons.some((i: { sizes: string }) => i.sizes === '512x512')).toBe(true);
  expect((await request.get('icons/icon-192.png')).ok()).toBe(true);
});
