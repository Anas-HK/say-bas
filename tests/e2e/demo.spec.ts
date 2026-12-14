import { expect, test } from '@playwright/test';
import { collectErrors, presetSettings } from './helpers';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test('judge demo triggers during playback and discloses whether the level was measured', async ({ page }) => {
  const errors = collectErrors(page);
  await presetSettings(page);
  await page.goto('./#/demo');
  await expect(page.getByTestId('demo-label')).toContainText(/Synthetic|Real/);
  const meta = await page.evaluate(async () => (await fetch('demo/demo.json')).json() as Promise<{ reachedTargetSec: number | null }>);
  await page.getByRole('button', { name: 'Play the pour' }).click();
  await expect(page.getByTestId('status')).toContainText('STOP', { timeout: 20_000 });
  const result = page.getByTestId('demo-result');
  await expect(result).toContainText('Say Bas said stop at', { timeout: 20_000 });
  const text = (await result.textContent()) ?? '';
  const said = parseFloat(/stop at ([\d.]+) s/.exec(text)![1]);
  if (meta.reachedTargetSec !== null) {
    // A demo with a known fill level (synthetic): the warning should be close to the planned 0.6 s.
    const reached = parseFloat(/stop level at ([\d.]+) s/.exec(text)![1]);
    const warning = reached - said;
    expect(warning).toBeGreaterThan(0.4);
    expect(warning).toBeLessThan(0.85);
  } else {
    // A real recording of someone else's glass: no fill level to compare with. The alert must come
    // while the water is still pouring (here 2 to 8.5 s into the recording), and say so honestly.
    expect(said).toBeGreaterThan(2);
    expect(said).toBeLessThan(8.5);
    await expect(result).toContainText('not how close to the level it was');
  }
  expect(errors).toEqual([]);
});

test('demo can be stopped and replayed offline with a new reaction time, without mic access', async ({ page, context }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./#/demo');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Play the pour' }).click();
  await page.getByRole('button', { name: 'Stop demo' }).click();
  await expect(page.getByTestId('status')).toHaveText('Stopped');
  await page.getByRole('slider').fill('1.0');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByTestId('demo-result')).toContainText('Waiting for the pitch threshold', { timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('earlier');
  await expect(page.getByRole('slider')).toBeEnabled();
  expect(errors).toEqual([]);
});
