import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/** Makes sure the synthetic fake-microphone WAVs exist before the browser tests run. */
export default function globalSetup(): void {
  if (!existsSync('tests/fixtures/generated/mic_pour.wav') || !existsSync('tests/fixtures/generated/mic_teach.wav')) {
    execSync('npx tsx tools/make-synthetic.ts', { stdio: 'inherit' });
  }
}
