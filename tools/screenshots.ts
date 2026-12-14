/**
 * Captures phone-sized screenshots of every screen into docs/screenshots/ for review and the
 * Devpost gallery. Live-pour shots use the SYNTHETIC fake-microphone recording, so they are
 * labelled "synthetic" in their filenames. Replace them with real phone screenshots if you can.
 *
 * Usage: npm run build && npx vite preview --port 4173 (in another terminal), then
 *        npx tsx tools/screenshots.ts
 */
import { chromium, devices, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173/';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

async function preset(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((p) => {
    localStorage.setItem('say-bas-settings-v1', JSON.stringify({ onboarded: true, voice: false, ...p }));
  }, extra);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('wrote', name);
}

async function main() {
  const mic = resolve('tests/fixtures/generated/mic_pour.wav');
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}%noloop`, '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });

  // Static screens
  for (const [path, name] of [
    ['/', '01-home'],
    ['/how', '06-how-it-works'],
    ['/teach', '04-teach'],
    ['/settings', '08-settings'],
    ['/cups', '05-cups'],
    ['/demo', '07-demo-intro'],
  ] as const) {
    const page = await ctx.newPage();
    await preset(page);
    await page.goto(`${BASE}#${path}`);
    await page.waitForTimeout(500);
    await shot(page, name);
    await page.close();
  }

  // Onboarding
  {
    const page = await ctx.newPage();
    await page.goto(`${BASE}#/welcome`);
    await page.waitForTimeout(300);
    await shot(page, '00-welcome');
    await page.close();
  }

  // Live pour on the synthetic fake microphone: capture tracking, nearly there, STOP and result.
  {
    const page = await ctx.newPage();
    await preset(page, { testMode: true });
    await page.goto(`${BASE}#/`);
    await page.getByRole('link', { name: /^Start\./ }).click();
    const status = page.getByTestId('status');
    await status.getByText('Tracking the tone').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await shot(page, '02a-pouring-synthetic');
    await status.getByText('STOP', { exact: true }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(250);
    await shot(page, '02b-stop-synthetic');
    await page.getByRole('heading', { name: 'How did it go?' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Just right' }).click();
    await shot(page, '03-result-synthetic');
    await page.goto(`${BASE}#/lab`);
    await page.waitForTimeout(400);
    await shot(page, '09-test-lab-synthetic');
    await page.close();
  }

  // Demo playing
  {
    const page = await ctx.newPage();
    await preset(page);
    await page.goto(`${BASE}#/demo`);
    await page.getByRole('button', { name: 'Play the pour' }).click();
    await page.getByTestId('status').getByText('STOP', { exact: true }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(200);
    await shot(page, '07b-demo-stop');
    await page.getByTestId('demo-result').getByText('Say Bas said stop').waitFor({ timeout: 20000 });
    await shot(page, '07c-demo-result');
    await page.close();
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
