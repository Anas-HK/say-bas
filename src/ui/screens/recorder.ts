import { encodeWav } from '../../audio/wav';
import { PourSession } from '../../app/session';
import { loadSettings } from '../../app/settings';
import { button, downloadBlob, h, screenHeader } from '../dom';
import { LiveView } from '../liveview';
import type { Cleanup } from '../router';

/**
 * The feasibility probe and dataset recorder: live sound picture with the tracked cup tone, the
 * microphone settings the browser actually applied, and a WAV download named for the dataset.
 */
export function recorderScreen(root: HTMLElement): Cleanup {
  const section = h('section', { class: 'recorder' });
  root.append(section);
  let session: PourSession | null = null;
  let live: LiveView | null = null;
  let left = false;

  const field = (id: string, label: string, el: HTMLElement) => h('div', { class: 'field' }, h('label', { for: id }, label), el);
  const cupSel = h('select', { id: 'rec-cup' }, ...['ceramic-mug', 'glass', 'steel-glass', 'paper-cup', 'chai-cup', 'other'].map((v) => h('option', { value: v }, v))) as HTMLSelectElement;
  const tempSel = h('select', { id: 'rec-temp' }, h('option', { value: 'cold' }, 'cold'), h('option', { value: 'hot' }, 'hot')) as HTMLSelectElement;
  const roomSel = h('select', { id: 'rec-room' }, h('option', { value: 'quiet' }, 'quiet'), h('option', { value: 'noisy' }, 'noisy')) as HTMLSelectElement;
  const takeInput = h('input', { id: 'rec-take', type: 'number', min: '1', max: '99', value: '1', inputmode: 'numeric' }) as HTMLInputElement;
  const applied = h('p', { class: 'mono', 'data-testid': 'applied' }, '');
  const out = h('p', { class: 'saved', role: 'status' }, '');
  const startBtn = button('Start recording', () => void start(), { class: 'btn btn-primary btn-big', id: 'rec-start' });
  const stopBtn = button('Stop and save WAV', () => void session?.finish(), { class: 'btn btn-finish', id: 'rec-stop' });
  stopBtn.hidden = true;
  const liveSlot = h('div');

  const filename = () => {
    const take = String(Math.max(1, parseInt(takeInput.value, 10) || 1)).padStart(2, '0');
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `${day}_${cupSel.value}_${tempSel.value}_${roomSel.value}_${take}.wav`;
  };

  const start = async () => {
    out.textContent = '';
    live?.destroy();
    live = new LiveView({ showPicture: true, showGauge: false, targetHz: null });
    liveSlot.replaceChildren(live.el);
    startBtn.hidden = true;
    stopBtn.hidden = false;
    const name = filename();
    session = new PourSession(
      { mode: 'probe', settings: loadSettings(), targetHz: null, emptyHz: null, reactionSec: 0, keepAudio: true },
      {
        onStatus: (s) => live?.setStatus(s),
        onFrame: (f) => live?.frame(f),
        onDone: (o) => {
          if (left) return;
          startBtn.hidden = false;
          stopBtn.hidden = true;
          applied.textContent = o.appliedSettings ? `Microphone settings applied: ${o.appliedSettings}` : '';
          if (o.samples && o.sampleRate) {
            downloadBlob(new Blob([encodeWav(o.samples, o.sampleRate) as BlobPart], { type: 'audio/wav' }), name);
            out.textContent = `Saved ${name} (${(o.samples.length / o.sampleRate).toFixed(1)} s). Move it to data/pours/ and add a line to ground-truth.csv.`;
            takeInput.value = String((parseInt(takeInput.value, 10) || 1) + 1);
          }
        },
      },
    );
    await session.start();
  };

  section.append(
    screenHeader('Sound recorder', '#/lab'),
    h('p', { class: 'muted' }, 'Records the raw microphone (voice processing off) for the test dataset. Press Start, wait for the beep, pour, then press Stop. The cup tone shows as a green line.'),
    h('div', { class: 'grid2' }, field('rec-cup', 'Cup', cupSel), field('rec-temp', 'Water', tempSel), field('rec-room', 'Room', roomSel), field('rec-take', 'Take', takeInput)),
    startBtn,
    stopBtn,
    liveSlot,
    applied,
    out,
  );

  return () => {
    left = true;
    void session?.finish();
    live?.destroy();
  };
}
