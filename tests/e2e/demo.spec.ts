import { expect, test } from '@playwright/test';
import { collectErrors, presetSettings } from './helpers';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test('judge demo triggers during playback and discloses whether the level was measured', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    // Inspect the painted liquid top and actual short audio buffers, including any repeat.
    const recording = { beeps: 0, tops: [] as number[], cues: [] as number[] };
    Object.assign(window, { recording });
    const oscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      recording.beeps++;
      return oscillator.call(this);
    };
    const fill = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      if (this.canvas.classList.contains('glass') && this.fillStyle instanceof CanvasGradient && x === 151) {
        recording.tops.push(y);
      }
      fill.call(this, x, y, w, h);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && this.buffer.duration < 3) recording.cues.push(this.buffer.duration);
      start.apply(this, args);
    };
  });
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
    await expect(result).toContainText('The glass was never measured.');
    const recording = await page.evaluate(() =>
      (window as unknown as { recording: { beeps: number; tops: number[]; cues: number[] } }).recording);
    expect(recording.beeps).toBe(0);
    expect(recording.cues).toHaveLength(1);
    expect(recording.cues[0]).toBeCloseTo(1.23, 2);
    const tops = recording.tops;
    expect(tops[0]).toBeCloseTo(290);
    expect(tops.at(-1)).toBeCloseTo(112, 0);
    // Canvas y decreases as the water rises. No draining or jumping between frames.
    const steps = tops.slice(1).map((y, i) => tops[i] - y);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThan(8);
    // No stalled waterline in the interior of the pour.
    const interior = tops.filter(y => y < 289 && y > 113);
    expect(interior.length).toBeGreaterThan(30);
    expect(interior.every((y, i) => i < 5 || y < interior[i - 5])).toBe(true);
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

test('a first-time visitor can leave the demo to test a glass', async ({ page }) => {
  await page.goto('./#/demo');
  const nav = page.getByRole('navigation', { name: 'Demo navigation' });
  const link = nav.getByRole('link', { name: 'Test my glass' });
  await expect(page.getByRole('button', { name: 'Play the pour' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Frontmusic');
  for (const width of [1280, 360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(nav.getByRole('link', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await link.click();
  await expect(page.getByRole('button', { name: 'Start teaching' })).toBeVisible();
});
