import { h } from './dom';

/** A cup outline that fills towards a dashed stop line. Visual only; progress is also announced as text. */
export class CupGauge {
  readonly el: HTMLElement;
  private readonly fill: SVGRectElement;
  private readonly label: HTMLElement;

  constructor() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 120 140');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('gauge-svg');
    const clip = document.createElementNS(ns, 'clipPath');
    clip.id = 'cup-clip';
    const inner = document.createElementNS(ns, 'path');
    inner.setAttribute('d', 'M18 14 L102 14 L94 128 Q93 134 86 134 L34 134 Q27 134 26 128 Z');
    clip.append(inner);
    const defs = document.createElementNS(ns, 'defs');
    defs.append(clip);
    this.fill = document.createElementNS(ns, 'rect');
    this.fill.setAttribute('x', '0');
    this.fill.setAttribute('width', '120');
    this.fill.setAttribute('y', '134');
    this.fill.setAttribute('height', '0');
    this.fill.setAttribute('clip-path', 'url(#cup-clip)');
    this.fill.classList.add('gauge-fill');
    const outline = document.createElementNS(ns, 'path');
    outline.setAttribute('d', 'M18 14 L102 14 L94 128 Q93 134 86 134 L34 134 Q27 134 26 128 Z');
    outline.classList.add('gauge-outline');
    const stopLine = document.createElementNS(ns, 'line');
    stopLine.setAttribute('x1', '8');
    stopLine.setAttribute('x2', '112');
    stopLine.setAttribute('y1', '34');
    stopLine.setAttribute('y2', '34');
    stopLine.classList.add('gauge-stop');
    svg.append(defs, this.fill, outline, stopLine);
    this.label = h('div', { class: 'gauge-label', 'aria-hidden': 'true' }, '');
    this.el = h('div', { class: 'gauge' }, this.label);
    this.el.prepend(svg);
  }

  /** progress 0..1 to the stop line, or null when unknown. */
  set(progress: number | null, stopped = false): void {
    const top = 34;
    const bottom = 134;
    if (progress === null) {
      this.label.textContent = stopped ? 'Stop' : '';
      return;
    }
    const p = Math.max(0, Math.min(1.12, progress));
    const y = bottom - (bottom - top) * p;
    this.fill.setAttribute('y', String(y));
    this.fill.setAttribute('height', String(bottom - y));
    this.label.textContent = stopped ? 'Stop' : `${Math.round(Math.min(1, p) * 100)}%`;
  }
}
