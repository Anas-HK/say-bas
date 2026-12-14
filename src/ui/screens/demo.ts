import { decodeWav } from '../../audio/wav';
import { PourSession } from '../../app/session';
import { loadSettings } from '../../app/settings';
import type { EngineEvent } from '../../engine/engine';
import { button, h, screenHeader } from '../dom';
import { Glass } from '../glass';
import type { Cleanup } from '../router';

export interface DemoMeta {
  file: string;
  label: string;
  synthetic: boolean;
  targetHz: number;
  reactionSec: number;
  /** When the liquid actually reached the stop level, and how that was worked out. */
  reachedTargetSec: number | null;
  reachedTargetSource: string;
  description: string;
  /** Where a recording made by someone else came from, and the link text for it. */
  source?: string;
  sourceLabel?: string;
}

export function demoScreen(root: HTMLElement): Cleanup {
  const stage = h('section', { class: 'demo' });
  root.append(stage);
  let session: PourSession | null = null;
  let left = false;
  let animation = 0;
  const abort = new AbortController();
  const load = async (file: string) => {
    const res = await fetch(new URL('demo/' + file, document.baseURI), { signal: abort.signal });
    if (!res.ok) throw new Error('Recording unavailable');
    return res;
  };
  const open = async () => {
    stage.replaceChildren(h('p', { role: 'status' }, 'Loading the pour…'));
    try {
      const meta: DemoMeta = await (await load('demo.json')).json();
      const wav = decodeWav(new Uint8Array(await (await load(meta.file)).arrayBuffer()));
      if (!left) show(meta, wav);
    } catch {
      if (left) return;
      stage.replaceChildren(screenHeader('Demo'), h('p', { role: 'alert' }, 'The recording could not be loaded.'),
        button('Try again', () => void open(), { class: 'btn btn-primary' }));
    }
  };

  function show(meta: DemoMeta, wav: ReturnType<typeof decodeWav>) {
    const duration = wav.samples.length / wav.sampleRate;
    const title = meta.synthetic ? 'Hear a simulated pour' : 'Hear a recorded pour';
    const glass = new Glass();
    glass.paint(0);
    const chart = h('canvas', { width: 1000, height: 184, class: 'trace', 'aria-hidden': 'true' });
    const ctx = chart.getContext('2d')!;
    const tone = h('strong', {}, '— Hz');
    const clock = h('span', { class: 'clock' }, '0.0 / ' + duration.toFixed(1) + ' s');
    const status = h('strong', { 'data-testid': 'status', role: 'status' }, 'Ready to play');
    const result = h('div', { 'data-testid': 'demo-result', class: 'demo-result', role: 'region', 'aria-label': 'Demo result', tabindex: '-1' });
    const setting = h('input', { type: 'range', min: '0.3', max: '1.2', step: '0.1', id: 'lead', value: String(meta.reactionSec) });
    const seconds = h('output', { for: 'lead' });
    const update = () => {
      seconds.textContent = Number(setting.value).toFixed(1) + ' s';
      setting.setAttribute('aria-valuetext', Number(setting.value).toFixed(1) + ' seconds');
    };
    setting.oninput = update;
    update();
    const action = button('Play the pour', () => {
      if (session) {
        cancelled = true;
        void session.finish();
      } else play();
    }, { class: 'btn btn-primary btn-big', id: 'demo-play' });
    const target = meta.targetHz.toLocaleString('en') + ' Hz';
    const source = meta.source ? h('a', { href: meta.source, target: '_blank', rel: 'noopener' }, meta.sourceLabel ?? 'Recording source') : null;
    const caption = h('p', { class: 'demo-copy' }, '“Bas” means “enough” in Urdu. Listen for “Bas, stop” as the pitch rises. Does the alert beat the target tone?');
    const heading = h('h1', { tabindex: '-1' }, title);
    const lab = h('div', { class: 'instrument' },
      h('div', { class: 'between' }, status, clock),
      glass.el,
      h('div', { class: 'between legend' }, h('span', {}, 'Cup tone ', tone), h('span', {}, 'Target ', h('strong', {}, target))),
      chart,
      h('div', { class: 'caption' }, 'Glass shows peak progress. Line shows pitch.'),
    );
    stage.replaceChildren(
      h('header', { class: 'between mast' },
        h('a', { class: 'wordmark', href: '#/' }, h('span', { class: 'brand-mark' }), 'Say Bas'),
        h('a', { href: '#/how' }, 'How it works')),
      h('div', { class: 'showcase' },
        h('div', { class: 'story' },
          h('span', { class: 'eyebrow', 'data-testid': 'demo-label' }, (meta.synthetic ? 'Synthetic' : 'Real recording') + '  /  No mic needed'),
          heading, caption, result),
        lab,
        h('div', { class: 'controls' },
          h('label', { class: 'between', for: 'lead' }, 'Reaction time', seconds), setting,
          action, h('a', { href: '#/pour', class: 'try' }, 'Try with cold water →'))),
      h('details', {}, h('summary', {}, 'About this recording'), h('p', {}, meta.description, ' ', source)),
    );
    heading.focus({ preventScroll: true });

    const x = (t: number) => t * chart.width / duration;
    const y = (hz: number) => 170 - hz * 120 / meta.targetHz;
    function resetChart() {
      ctx.clearRect(0, 0, 1000, 184);
      ctx.fillStyle = '#b9edf51f';
      for (let t = 1; t < duration; t++) ctx.fillRect(x(t), 0, 2, 184);
      ctx.fillStyle = '#ffbe55';
      for (let k = 0; k < 1000; k += 22) ctx.fillRect(k, y(meta.targetHz), 12, 3);
      // A quiet preview of the actual recording waveform before playback.
      if (!session) {
        const stride = Math.floor(wav.samples.length / 160);
        for (let i = 0; i < 160; i++) {
          let peak = 0;
          for (let j = 0; j < stride; j += 4) peak = Math.max(peak, Math.abs(wav.samples[i * stride + j]));
          ctx.fillStyle = '#65ddcb99';
          const height = 2 + 55 * Math.sqrt(peak);
          ctx.fillRect(i * 6.25, 114 - height, 3, height * 2);
        }
      }
    }
    resetChart();
    let cancelled = false;
    function play() {
      cancelled = false;
      result.replaceChildren();
      result.setAttribute('aria-label', 'Demo result');
      caption.hidden = false;
      heading.textContent = title;
      setting.disabled = true;
      action.textContent = 'Stop demo';
      stage.dataset.phase = 'playing';
      let stop: Extract<EngineEvent, { type: 'stop' }> | null = null;
      let threshold: number | null = null;
      let last = 0;
      let progress = 0;
      let highWater = 0;
      let lastDraw = performance.now();
      let lastFlow = -Infinity;
      // A pitch dip does not drain the glass. Only the illustration is smoothed.
      // The engine, raw trace, alerts and comparison times use unmodified observations.
      const draw = (now: number) => {
        const dt = Math.max(0, Math.min(.05, (now - lastDraw) / 1000));
        lastDraw = now;
        const gap = highWater - progress;
        progress += Math.min(.48 * dt, gap * (1 - Math.exp(-dt / .14)));
        glass.paint(progress, now / 1000, now - lastFlow < 250, !!stop);
        animation = requestAnimationFrame(draw);
      };
      glass.paint(0);
      animation = requestAnimationFrame(draw);
      let prev: { x: number; y: number } | null = null;
      const mark = (t: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x(t), 0, 5, 184);
      };
      stage.scrollIntoView({ block: 'start' });
      session = new PourSession({
        mode: 'demo', settings: { ...loadSettings(), sensitivity: 'normal', beeps: true, voice: false, vibration: false, stopSound: 'bas' },
        targetHz: meta.targetHz, emptyHz: null, reactionSec: Number(setting.value), recording: wav, keepAudio: false,
      }, {
        onStatus: s => {
          if (s.key === 'done') return;
          status.textContent = s.key === 'tracking' ? 'Tracking pitch' : s.key === 'still' ? 'STOP' : s.title;
        },
        onEvent: e => {
          if (e.type !== 'stop') return;
          stop = e;
          stage.dataset.phase = 'alert';
          mark(e.t, '#ff7663');
        },
        onThreshold: t => { threshold = t; mark(t, '#ffbe55'); },
        onFrame: f => {
          if (f.trackHz === null) prev = null;
          else {
            const p = { x: x(f.t), y: y(f.trackHz) };
            ctx.beginPath();
            ctx.moveTo(prev?.x ?? p.x, prev?.y ?? p.y);
            ctx.lineTo(p.x, p.y); ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.strokeStyle = '#72f8dd'; ctx.stroke();
            prev = p;
          }
          if (f.trackHz !== null) {
            lastFlow = performance.now();
            if (f.progress !== null) highWater = Math.max(highWater, f.progress);
          }
          if (f.t - last < .05) return;
          last = f.t;
          tone.textContent = (f.trackHz ? Math.round(f.trackHz).toLocaleString('en') : '—') + ' Hz';
          clock.textContent = Math.min(duration, f.t).toFixed(1) + ' / ' + duration.toFixed(1) + ' s';
        },
        onDone: o => {
          cancelAnimationFrame(animation);
          session = null;
          if (left) return;
          glass.paint(progress, last, false, !!stop);
          setting.disabled = false;
          action.textContent = 'Play again';
          stage.dataset.phase = 'done';
          status.textContent = cancelled ? 'Stopped' : o.error ? 'Playback failed' : 'Playback complete';
          if (cancelled) {
            resetChart();
            glass.paint(0);
            clock.textContent = '0.0 / ' + duration.toFixed(1) + ' s';
            tone.textContent = '— Hz';
            return;
          }
          if (o.error || !stop) {
            result.append(h('p', { role: 'alert' }, o.error ?? 'The demo ended before a stop.'));
          } else {
            caption.hidden = true;
            const delta = threshold === null ? null : Math.round((threshold - stop.t) * 1000);
            heading.textContent = delta === null ? 'The stop signal' : delta === 0 ? 'Same alert time' : Math.abs(delta) + ' ms ' + (delta > 0 ? 'earlier' : 'later');
            result.append(h('p', {}, 'Say Bas said stop at ' + stop.t.toFixed(2) + ' s.' +
              (threshold !== null ? ' Waiting for the pitch threshold would trigger at ' + threshold.toFixed(2) + ' s.' : ' The threshold rule did not trigger.')));
            if (meta.reachedTargetSec !== null) {
              result.append(h('p', {}, 'The water reached the stop level at ' + meta.reachedTargetSec.toFixed(2) + ' s (' + meta.reachedTargetSource + ').'));
            } else {
              result.append(h('p', { class: 'muted' }, 'The glass was never measured. This compares alert timing only. Try another reaction time.'));
            }
          }
          result.setAttribute('aria-label', heading.textContent + '. ' + result.innerText);
          result.focus();
          stage.scrollIntoView({ block: 'start' });
        },
      });
      resetChart();
      void session.start();
    }
  }
  void open();
  return () => {
    left = true;
    cancelAnimationFrame(animation);
    abort.abort();
    void session?.finish();
  };
}
