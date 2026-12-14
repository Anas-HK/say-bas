import { h } from './dom';

// Illustration of the recorded pour, never a volume measurement.
// Coordinates use a fixed design grid so the artwork can resize without changing layout.
export class Glass {
  readonly el = h('canvas', { width: 1040, height: 740, class: 'glass', 'aria-hidden': 'true' });
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly c = this.el.getContext('2d')!;

  paint(progress = 0.56, time = 0, flowing = false, stop = false, showTarget = true): void {
    const c = this.c;
    const motion = flowing && !this.reduced.matches;
    const y = 290 - 178 * Math.max(0, Math.min(1, progress));
    const tint = stop ? '#ff7663' : '#ffbf56';
    const ellipse = (x: number, y: number, rx: number, ry: number, stroke: string, width = 1, fill?: string | CanvasGradient) => {
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      if (fill) { c.fillStyle = fill; c.fill(); }
      c.lineWidth = width;
      c.strokeStyle = stroke;
      c.stroke();
    };
    const linear = (x1: number, y1: number, x2: number, y2: number, colors: string[]) => {
      const g = c.createLinearGradient(x1, y1, x2, y2);
      colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
      return g;
    };
    const line = (d: string, color: string | CanvasGradient, width = 1) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke(new Path2D(d));
    };
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 520, 370);
    const glow = c.createRadialGradient(260, 195, 5, 260, 195, 205);
    glow.addColorStop(0, '#42e6d044');
    glow.addColorStop(1, '#42e6d000');
    c.fillStyle = glow;
    c.fillRect(0, 0, 520, 370);
    for (let i = 0; i < 5; i++) {
      ellipse(260, 313, 112 + 31 * i, 22 + 6 * i, 'rgba(109,230,217,' + (.27 - i * .045) + ')');
    }
    ellipse(260, 313, 100, 20, '#61ffe455', 2, '#04181c');
    // The sound waves contract as pitch rises.
    for (const side of [-1, 1]) {
      c.save();
      c.translate(260, 178); c.scale(side, 1);
      for (let i = 0; i < 35; i++) {
        const phase = i * (.27 + progress * .3) - (motion ? time * 5 : 0);
        const amp = (3 + Math.sin(i * .52) ** 2 * 26 + 17 * Math.cos(phase)) * Math.sin((i + 1) / 36 * Math.PI);
        const x = 119 + i * 4;
        line('M' + x + ' ' + (1 - amp) + 'v' + (amp * 2), 'rgba(97,234,215,' + (.68 - i * .016) + ')', 2);
      }
      c.restore();
    }
    const cup = new Path2D('M153 65 C153 37 367 37 367 65 L349 304 C348 334 172 334 171 304 Z');
    c.fillStyle = linear(153, 0, 367, 0, ['#91e9ff55','#bcfcff12','#0b19272a','#c3ebff16','#9ddff640']);
    c.fill(cup);
    c.save(); c.clip(cup);
    if (showTarget) {
      c.setLineDash([5, 5]);
      line('M155 112H365', tint, 1.8);
      c.setLineDash([]);
    }
    if (flowing) {
      const wobble = motion ? Math.sin(time * 13) * 3 : 0;
      line('M259 38Q261 80 ' + (260 + wobble) + ' ' + y, '#aefff7aa', 7);
      line('M257 38V' + y, '#ffffffbb', 1.2);
    }
    const r = 107 - (y - 65) * .075;
    const liquid = linear(0, y, 0, 327, ['#52e9d8','#169fa5','#075569','#073445']);
    c.fillStyle = liquid;
    c.fillRect(151, y, 218, 340 - y);
    ellipse(260, y, r, 15, '#c7fff8', 1.4, linear(0, y - 15, 0, y + 15, ['#13868f','#48e8d4','#99ffee']));
    for (let i = 0; i < 3; i++) {
      const scale = (i + (motion ? (time * 2) % 1 : .5)) / 3;
      ellipse(260, y, 83 * scale, 12 * scale, '#e1ffffaa', 1.2);
    }
    for (let i = 0; i < 38; i++) {
      const depth = ((i * .618 + (motion ? time * .28 : 0)) % 1);
      const x = 260 + 78 * Math.sin(i * 61);
      ellipse(x, 304 - depth * (290 - y), .7 + i % 3, .7 + i % 3, '#cefff966', .7, '#b9fff522');
    }
    ellipse(260, 300, 89, 15, '#91ffed69', 2);
    line('M163 65L181 310 M354 65L337 310', '#ffffff40', 9);
    line('M181 73L195 294 M350 80L342 180', '#e9ffff9c', 2);
    line('M189 86L193 151', '#fff9', 4);
    for (let i = 0; i <= 16; i++) {
      const x = 331 - i;
      line('M' + x + ' ' + (96 + 12 * i) + 'h-' + (i % 4 ? 7 : 15), '#e8ffffb0', 1.4);
    }
    c.restore();
    c.strokeStyle = '#c5f7fbb8'; c.lineWidth = 2; c.stroke(cup);
    ellipse(260, 65, 107, 21, '#d9ffff', 2.4, '#d5ffff0d');
    ellipse(260, 66, 103, 18, '#d6ffff70');
    if (!showTarget) return;
    line('M364 112H422', tint, 1.5);
    ellipse(364, 112, 4, 4, tint, 1, tint);
    c.font = 'bold 15px system-ui';
    c.fillStyle = tint;
    c.fillText('TARGET', 430, 117);
  }
}
