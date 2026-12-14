import { resolve } from 'node:path';
import type { Page } from '@playwright/test';

/** Chrome flags that replace the microphone with a WAV file (played once). */
export function fakeMic(file: string): string[] {
  const path = resolve('tests/fixtures/generated', file);
  return [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${path}%noloop`,
    '--autoplay-policy=no-user-gesture-required',
  ];
}

/** Skips onboarding and sets settings before the app loads. */
export async function presetSettings(page: Page, patch: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((p) => {
    if (!localStorage.getItem('say-bas-settings-v1')) {
      localStorage.setItem('say-bas-settings-v1', JSON.stringify({ onboarded: true, voice: false, ...p }));
    }
  }, patch);
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/**
 * Records everything sent to the screen reader's live regions, with whether the microphone was
 * listening at the time (the pour screen's Finish button is on screen only while it listens).
 */
export async function recordAnnouncements(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: { text: string; listening: boolean }[] = [];
    (window as unknown as { __announced: typeof log }).__announced = log;
    const watch = () => {
      for (const id of ['announcer', 'announcer-assertive']) {
        const el = document.getElementById(id);
        if (!el) continue;
        new MutationObserver(() => {
          const text = el.textContent ?? '';
          if (text) log.push({ text, listening: !!document.querySelector('.btn-finish') });
        }).observe(el, { childList: true, characterData: true, subtree: true });
      }
    };
    document.addEventListener('DOMContentLoaded', watch);
  });
}

export async function announcements(page: Page): Promise<{ text: string; listening: boolean }[]> {
  return page.evaluate(() => (window as unknown as { __announced: { text: string; listening: boolean }[] }).__announced);
}
