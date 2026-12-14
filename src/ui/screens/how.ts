import { END_CORRECTION_FACTOR, resonanceHz } from '../../engine/physics';
import { h, screenHeader } from '../dom';

const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Interactive plot of the cup tone against the air gap, for a chosen cup width. */
function physicsPlot(): HTMLElement {
  const W = 340;
  const H = 220;
  const pad = { l: 46, r: 12, t: 12, b: 36 };
  const maxGap = 10; // cm
  const maxHz = 4000;
  const x = (cm: number) => pad.l + (cm / maxGap) * (W - pad.l - pad.r);
  const y = (hz: number) => H - pad.b - (hz / maxHz) * (H - pad.t - pad.b);

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plot', role: 'img' }) as SVGSVGElement;
  for (const hz of [1000, 2000, 3000, 4000]) {
    svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(hz), y2: y(hz), class: 'grid' }));
    const t = svgEl('text', { x: pad.l - 6, y: y(hz) + 4, 'text-anchor': 'end', class: 'axis' });
    t.textContent = `${hz / 1000}k`;
    svg.append(t);
  }
  for (const cm of [0, 2, 4, 6, 8, 10]) {
    const t = svgEl('text', { x: x(cm), y: H - pad.b + 16, 'text-anchor': 'middle', class: 'axis' });
    t.textContent = String(cm);
    svg.append(t);
  }
  const xl = svgEl('text', { x: (pad.l + W - pad.r) / 2, y: H - 4, 'text-anchor': 'middle', class: 'axis' });
  xl.textContent = 'air gap to the rim (cm)';
  const yl = svgEl('text', { x: 12, y: H / 2, 'text-anchor': 'middle', class: 'axis', transform: `rotate(-90 12 ${H / 2})` });
  yl.textContent = 'cup tone (Hz)';
  svg.append(xl, yl);
  const curve = svgEl('path', { class: 'curve' });
  const dot = svgEl('circle', { r: 6, class: 'dot' });
  svg.append(curve, dot);

  const gap = h('input', { type: 'range', id: 'gap', min: '0.5', max: '10', step: '0.1', value: '2.5' }) as HTMLInputElement;
  const width = h('input', { type: 'range', id: 'width', min: '5', max: '11', step: '0.5', value: '8' }) as HTMLInputElement;
  const out = h('p', { class: 'plot-out', 'aria-live': 'polite' });

  const update = () => {
    const r = parseFloat(width.value) / 200; // diameter cm -> radius m
    const g = parseFloat(gap.value);
    let d = '';
    for (let cm = 0.3; cm <= maxGap; cm += 0.1) {
      const hz = Math.min(maxHz, resonanceHz(cm / 100, r));
      d += `${d ? 'L' : 'M'}${x(cm).toFixed(1)},${y(hz).toFixed(1)}`;
    }
    curve.setAttribute('d', d);
    const hz = resonanceHz(g / 100, r);
    dot.setAttribute('cx', String(x(g)));
    dot.setAttribute('cy', String(y(Math.min(maxHz, hz))));
    const text = `A ${width.value} cm wide cup with ${g.toFixed(1)} cm of air left rings at about ${Math.round(hz).toLocaleString('en')} Hz.`;
    out.textContent = text;
    svg.setAttribute('aria-label', `Graph of cup tone against air gap. ${text} The tone rises faster as the gap shrinks.`);
  };
  gap.addEventListener('input', update);
  width.addEventListener('input', update);
  update();

  return h(
    'figure',
    { class: 'physics' },
    svg,
    h('div', { class: 'field' }, h('label', { for: 'gap' }, 'Air left above the water'), gap),
    h('div', { class: 'field' }, h('label', { for: 'width' }, 'Cup width (diameter)'), width),
    out,
  );
}

export function howScreen(root: HTMLElement): void {
  root.append(
    h(
      'section',
      { class: 'how prose' },
      screenHeader('How it works'),
      h('h2', {}, 'The sound of a filling cup'),
      h('p', {}, 'Pour water into a mug and listen: the sound climbs in pitch as the mug fills. People who are blind often listen for this, but it is hard to judge the last centimetre, and with hot tea the usual backup, a finger in the cup, is not an option.'),
      h('p', {}, 'The air above the water acts like a small organ pipe, closed at the water and open at the rim. Its note is a quarter of a wavelength long:'),
      h('p', { class: 'formula' }, 'tone ≈ speed of sound ÷ (4 × (air gap + 0.6 × cup radius))'),
      h('p', {}, `As the gap shrinks the tone rises, and it rises fastest near the rim, right where you need precision. (${END_CORRECTION_FACTOR} × radius is the "end correction" for the open top.)`),
      physicsPlot(),
      h('h2', {}, 'What Say Bas does with it'),
      h(
        'ol',
        {},
        h('li', {}, 'Listens to the room for a moment to learn how loud "quiet" is.'),
        h('li', {}, 'Notices when pouring starts, then finds the cup\'s tone: a peak in the sound that keeps rising, unlike splashes or a fridge hum.'),
        h('li', {}, 'Converts the tone into the length of the air column. For a steady pour that length shrinks in a straight line, so Say Bas can predict when it will reach your stop level.'),
        h('li', {}, 'Says stop one reaction time early, so the cup ends at your level when you actually stop. It measures how long you take after each pour and adjusts.'),
      ),
      h('h2', {}, 'Choices we made'),
      h(
        'ul',
        {},
        h('li', {}, h('strong', {}, 'Physics, not AI. '), 'A short, explainable calculation runs on the phone for each slice of sound (well under a millisecond per slice on a laptop). No model to download, no internet, no account, nothing to break.'),
        h('li', {}, h('strong', {}, 'Voice processing off. '), 'Phones normally clean up the microphone for calls, which would erase the very tone we need. Say Bas asks the browser to switch that off and shows what was actually applied in the Test Lab recorder.'),
        h('li', {}, h('strong', {}, 'It does not listen to itself. '), 'With echo cancellation off, the phone hears its own speaker. Progress beeps are pitched at 250 Hz, under the 300 to 4000 Hz band where cups ring, and the tracker ignores their harmonics. The voice prompts, the spoken "Bas!" (or "Stop!") alert and the vibration are masked. While it listens, Say Bas keeps the screen reader quiet, because the microphone would hear it too.'),
        h('li', {}, h('strong', {}, 'Teach with cold water. '), 'Teaching a cup takes one pour of cold water, where checking with a finger is safe. After that, hot drinks can be poured without touching the cup.'),
      ),
      h('h2', {}, 'Limits'),
      h(
        'ul',
        {},
        h('li', {}, 'It needs a fairly quiet kitchen and the phone close to the cup.'),
        h('li', {}, 'Cups that are very wide, very short, or full of foam or ice ring weakly.'),
        h('li', {}, 'Hot drinks warm the air in the cup, which raises the tone a little. That makes Say Bas stop slightly early, the safe direction.'),
        h('li', {}, 'iPhones do not allow vibration from the web, so only sound is used there.'),
      ),
      h('h2', {}, 'Privacy'),
      h('p', {}, 'Sound is analysed on the phone as it arrives and then discarded. Cups, settings and the pour log are stored only on the phone. A recording is kept only if you choose to save one in the Test Lab (Test Lab mode or the Sound recorder).'),
      h('h2', {}, 'Credits'),
      h(
        'p',
        {},
        'The idea that the pitch of pouring encodes the air column length is well described in "The Sound of Water: Inferring Physical Properties from Pouring Liquids" by Bagad, Tapaswi, Snoek and Zisserman (ICASSP 2025). Say Bas uses none of its code or models. ',
        h('a', { href: 'https://github.com/bpiyush/SoundOfWater', rel: 'noopener', target: '_blank' }, 'The Sound of Water project'),
        '.',
      ),
    ),
  );
}
