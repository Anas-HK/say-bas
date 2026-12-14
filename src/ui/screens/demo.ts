import { decodeWav } from '../../audio/wav';
import { PourSession } from '../../app/session';
import { loadSettings } from '../../app/settings';
import type { EngineEvent } from '../../engine/engine';
import { button, h, screenHeader } from '../dom';
import { LiveView } from '../liveview';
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
  const section = h('section', { class: 'demo' });
  root.append(section);
  let session: PourSession | null = null;
  let live: LiveView | null = null;
  let left = false;

  const intro = async () => {
    let meta: DemoMeta;
    try {
      meta = (await (await fetch(new URL('demo/demo.json', document.baseURI).href)).json()) as DemoMeta;
    } catch {
      section.replaceChildren(screenHeader('Demo'), h('p', { class: 'error', role: 'alert' }, 'The demo recording could not be loaded.'));
      return;
    }
    section.replaceChildren(
      screenHeader(meta.synthetic ? 'Hear a simulated pour' : 'Hear a recorded pour'),
      h(
        'p',
        { class: 'lead' },
        `No mug or phone needed. This plays ${meta.synthetic ? 'a simulated pour' : 'a recorded pour'} through your speakers and runs the real Say Bas engine on it, exactly as it runs on the microphone.`,
      ),
      h('p', { class: meta.synthetic ? 'badge warn' : 'badge ok', 'data-testid': 'demo-label' }, meta.label),
      h('p', { class: 'muted' }, meta.description, ...(meta.source ? [' ', h('a', { href: meta.source, target: '_blank', rel: 'noopener' }, meta.sourceLabel ?? 'Source')] : [])),
      h('p', { class: 'muted' }, 'Watch the green line climb: that is the cup\'s tone rising as it fills. The amber line across it is the stop level.'),
      button('Play the pour', () => void play(meta), { class: 'btn btn-primary btn-big', id: 'demo-play' }),
      h('p', { class: 'muted' }, 'Have a mug and a bottle of water? ', h('a', { href: '#/pour' }, 'Try it live'), ' on an Android phone.'),
    );
    section.querySelector('h1')?.focus();
  };

  let playing = false;
  const play = async (meta: DemoMeta) => {
    // A double tap must not start two overlapping pours.
    if (playing) return;
    playing = true;
    let wav: ReturnType<typeof decodeWav>;
    try {
      wav = decodeWav(new Uint8Array(await (await fetch(new URL(`demo/${meta.file}`, document.baseURI).href)).arrayBuffer()));
    } catch {
      playing = false;
      section.append(h('p', { class: 'error', role: 'alert' }, 'The demo recording could not be loaded.'));
      return;
    }
    live?.destroy();
    live = new LiveView({ showPicture: true, showGauge: true, targetHz: meta.targetHz });
    const resultBox = h('div', { class: 'demo-result', role: 'status', 'data-testid': 'demo-result' });
    section.replaceChildren(
      h('h1', { class: 'sr-only', tabindex: '-1' }, 'Demo playing'),
      h('p', { class: meta.synthetic ? 'badge warn' : 'badge ok' }, meta.label),
      live.el,
      resultBox,
      button('Stop demo', () => void session?.finish(), { class: 'btn btn-finish' }),
    );
    section.querySelector<HTMLElement>('h1')?.focus();
    let stopEvent: Extract<EngineEvent, { type: 'stop' }> | null = null;
    let repeats = 0;
    session = new PourSession(
      {
        mode: 'demo',
        settings: { ...loadSettings(), beeps: true, voice: false, vibration: false },
        targetHz: meta.targetHz,
        emptyHz: null,
        reactionSec: meta.reactionSec,
        recording: { samples: wav.samples, sampleRate: wav.sampleRate },
        keepAudio: false,
      },
      {
        onStatus: (s) => live?.setStatus(s),
        onFrame: (f) => live?.frame(f),
        onEvent: (e) => {
          if (e.type === 'stop') stopEvent = e;
          if (e.type === 'stillPouring') repeats++;
        },
        onDone: () => {
          playing = false;
          if (left) return;
          const lines: HTMLElement[] = [];
          if (stopEvent) {
            lines.push(h('p', { class: 'lead' }, `Say Bas said stop at ${stopEvent.t.toFixed(2)} s into the recording.`));
            if (meta.reachedTargetSec !== null) {
              const lead = meta.reachedTargetSec - stopEvent.t;
              lines.push(
                h('p', {}, `The water reached the stop level at ${meta.reachedTargetSec.toFixed(2)} s (${meta.reachedTargetSource}). That is ${lead.toFixed(2)} s of warning, against a planned ${meta.reactionSec.toFixed(2)} s reaction time.`),
              );
            } else {
              const again = repeats > 0 ? ' The person in the recording could not hear Say Bas and kept pouring, so it said it again.' : '';
              lines.push(h('p', {}, `This glass was not measured, so the demo shows when Say Bas spoke, not how close to the level it was.${again}`));
            }
          } else {
            lines.push(h('p', { class: 'lead' }, 'The demo ended before a stop.'));
          }
          lines.push(h('div', { class: 'actions' }, button('Play again', () => void play(meta), { class: 'btn btn-primary' }), h('a', { href: '#/how', class: 'btn btn-secondary' }, 'How it works'), h('a', { href: '#/', class: 'btn btn-ghost' }, 'Home')));
          resultBox.replaceChildren(...lines);
          resultBox.querySelector<HTMLElement>('p')?.setAttribute('tabindex', '-1');
          resultBox.querySelector<HTMLElement>('p')?.focus();
        },
      },
    );
    await session.start();
  };

  void intro();
  return () => {
    left = true;
    void session?.finish();
    live?.destroy();
  };
}
