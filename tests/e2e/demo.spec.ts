import { expect, test } from '@playwright/test';
import { collectErrors, presetSettings } from './helpers';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test('judge demo plays a recording through the real engine and says stop before the level is reached', async ({ page }) => {
  const errors = collectErrors(page);
  await presetSettings(page);
  await page.goto('./#/demo');
  await expect(page.getByTestId('demo-label')).toContainText(/Synthetic|Real/);
  await page.getByRole('button', { name: 'Play the pour' }).click();
  await expect(page.getByTestId('status')).toContainText('STOP', { timeout: 20_000 });
  const result = page.getByTestId('demo-result');
  await expect(result).toContainText('Say Bas said stop at', { timeout: 20_000 });
  const text = (await result.textContent()) ?? '';
  const said = parseFloat(/stop at ([\d.]+) s/.exec(text)![1]);
  const reached = parseFloat(/stop level at ([\d.]+) s/.exec(text)![1]);
  const warning = reached - said;
  // Planned reaction time is 0.6 s; the warning should be close to it.
  expect(warning).toBeGreaterThan(0.4);
  expect(warning).toBeLessThan(0.85);
  expect(errors).toEqual([]);
});
