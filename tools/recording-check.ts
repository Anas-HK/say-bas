/** Optional development check. See docs/RECORDINGS.md for methodology and sources. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineOptions, runEngine } from './run-engine';

const clips: [string, number][] = [
  ['https://cdn.freesound.org/previews/168/168868_2931583-hq.mp3', 1100],
  ['https://cdn.freesound.org/previews/266/266321_4205952-hq.mp3', 1400],
  ['https://cdn.freesound.org/previews/344/344595_6125852-hq.mp3', 1200],
  ['https://cdn.freesound.org/previews/365/365526_5407590-hq.mp3', 1400],
  ['https://cdn.freesound.org/previews/406/406068_5923045-hq.mp3', 1000],
  ['https://cdn.freesound.org/previews/414/414077_5548565-hq.mp3', 1550],
  ['https://cdn.freesound.org/previews/423/423493_7586736-hq.mp3', 1050],
  ['https://cdn.freesound.org/previews/426/426633_8238671-hq.mp3', 950],
  ['https://cdn.freesound.org/previews/535/535960_11830391-hq.mp3', 1450],
  ['https://cdn.freesound.org/previews/539/539949_6801313-hq.mp3', 1600],
  ['https://cdn.freesound.org/previews/817/817350_17674061-hq.mp3', 1400],
  ['https://cdn.freesound.org/previews/835/835826_18186550-hq.mp3', 1500],
  ['https://cdn.freesound.org/previews/411/411438_6114721-hq.mp3', 1850],
  ['https://cdn.freesound.org/previews/461/461210_9672278-hq.mp3', 1850],
  ['https://cdn.freesound.org/previews/441/441420_6383813-hq.mp3', 1850],
];

const dir = mkdtempSync(join(tmpdir(), 'say-bas-'));
try {
  console.log('Freesound ID | target Hz | first alert in seconds at 48 / 44.1 / 32 kHz');
  for (const [url, targetHz] of clips) {
    const id = url.split('/').pop()!.split('_')[0];
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const source = join(dir, 'preview.mp3');
      writeFileSync(source, new Uint8Array(await response.arrayBuffer()));
      const times = [48000, 44100, 32000].map(rate => {
        const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', source, '-ar', String(rate), '-ac', '1', '-f', 's16le', '-'],
          { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
        const samples = new Float32Array(rate + pcm.length / 2);
        for (let i = 0; i < pcm.length; i += 2) samples[rate + i / 2] = pcm.readInt16LE(i) / 32768;
        const engine = runEngine(samples, engineOptions(rate, { targetHz }));
        const stop = engine.events.find(e => e.type === 'stop');
        return stop ? (stop.t - 1).toFixed(2) : '-';
      });
      console.log(id, '|', targetHz, '|', times.join(' / '));
    } catch (error) {
      console.error(id, error);
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
