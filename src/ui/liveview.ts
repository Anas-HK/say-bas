import type { Status } from '../app/session';
import type { EngineFrame } from '../engine/engine';
import { announce, h } from './dom';
import { CupGauge } from './gauge';
import { Spectrogram } from './spectrogram';

/** Status, cup gauge and sound picture shared by the pour, teach, demo and recorder screens. */
export class LiveView {
  readonly el: HTMLElement;
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly gauge = new CupGauge();
  private spectro: Spectrogram | null = null;
  private lastReadout = 0;
  private stopped = false;
  private lastKey = '';

  constructor(opts: { showPicture: boolean; showGauge: boolean; targetHz: number | null }) {
    this.title = h('p', { class: 'status-title' }, 'Starting');
    this.detail = h('p', { class: 'status-detail' }, '');
    this.readout = h('p', { class: 'readout', 'aria-hidden': 'true' }, '');
    const pic = h('div', { class: 'picture' });
    this.el = h(
      'div',
      { class: 'live' },
      h('div', { class: 'status', 'data-testid': 'status' }, this.title, this.detail),
      h('div', { class: 'live-visuals' }, opts.showGauge ? this.gauge.el : null, opts.showPicture ? pic : null),
      this.readout,
    );
    if (opts.showPicture) {
      // Defer until attached so the canvas can measure itself.
      queueMicrotask(() => {
        this.spectro = new Spectrogram(pic);
        this.spectro.setTarget(opts.targetHz);
      });
    }
  }

  setStatus(s: Status): void {
    this.title.textContent = s.title;
    this.detail.textContent = s.detail;
    this.el.dataset.state = s.key;
    document.body.dataset.state = s.key;
    if (s.key === 'stop' || s.key === 'still') {
      this.stopped = true;
      this.spectro?.markStop();
      this.gauge.set(null, true);
    }
    if (s.key !== this.lastKey && s.announce) announce(s.announceText ?? `${s.title}. ${s.detail}`, s.assertive);
    this.lastKey = s.key;
  }

  frame(f: EngineFrame): void {
    this.spectro?.push(f);
    if (!this.stopped) this.gauge.set(f.trackHz !== null ? f.progress : null);
    const now = performance.now();
    if (now - this.lastReadout > 200) {
      this.lastReadout = now;
      const parts: string[] = [];
      if (f.trackHz !== null) parts.push(`Cup tone ${Math.round(f.trackHz).toLocaleString('en')} Hz`);
      if (f.timeToTarget !== null && f.timeToTarget > 0 && f.timeToTarget < 30 && !this.stopped) parts.push(`stop in ${f.timeToTarget.toFixed(1)} s`);
      this.readout.textContent = parts.join(' · ');
    }
  }

  destroy(): void {
    this.spectro?.destroy();
    delete document.body.dataset.state;
  }
}
