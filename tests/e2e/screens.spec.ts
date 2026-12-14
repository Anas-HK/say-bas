import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { collectErrors, presetSettings } from './helpers';

const SCREENS = ['/', '/welcome', '/pour', '/cups', '/teach', '/settings', '/lab', '/recorder', '/how', '/demo'];

test('first visit shows onboarding, which leads home', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Say Bas listens to your cup');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Allow microphone' })).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo first' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Hear a (simulated|recorded) pour/);
  await page.goto('./#/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Say Bas');
  expect(errors).toEqual([]);
});

for (const path of SCREENS) {
  test(`screen ${path} renders, passes axe, fits 360 px`, async ({ page }) => {
    const errors = collectErrors(page);
    await presetSettings(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`./#${path}`);
    await expect(page.locator('h1').first()).toBeAttached();
    await page.waitForTimeout(300);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('the home screen has one big Start target and a cup picker', async ({ page }) => {
  await presetSettings(page);
  await page.goto('./#/');
  const start = page.getByRole('link', { name: /^Start\./ });
  await expect(start).toBeVisible();
  const box = await start.boundingBox();
  expect(box!.width).toBeGreaterThan(200);
  await expect(page.getByRole('link', { name: /Cup: Any cup/ })).toBeVisible();
});

test('how-it-works plot responds to the sliders', async ({ page }) => {
  await presetSettings(page);
  await page.goto('./#/how');
  const out = page.locator('.plot-out');
  await expect(out).toContainText('2.5 cm of air');
  await page.getByLabel('Air left above the water').fill('1.5');
  await expect(out).toContainText('1.5 cm of air');
  await expect(out).toContainText('2,199 Hz');
});

test('settings persist', async ({ page }) => {
  await presetSettings(page);
  await page.goto('./#/settings');
  await page.getByLabel(/Test Lab mode/).check();
  await page.reload();
  await expect(page.getByLabel(/Test Lab mode/)).toBeChecked();
});

test('the skip link moves focus to the content without leaving the screen', async ({ page }) => {
  await presetSettings(page);
  await page.goto('./#/settings');
  await expect(page.locator('h1').first()).toBeAttached();
  await page.locator('#skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('h1').first()).toBeFocused();
});
