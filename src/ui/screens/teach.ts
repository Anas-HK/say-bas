import { checkMicrophone } from '../../audio/capture';
import { PourSession, type SessionOutcome } from '../../app/session';
import { loadSettings, updateSettings } from '../../app/settings';
import { gapFromHz } from '../../engine/physics';
import { getCup, listCups, makeCup, saveCup, withLevel, type Cup } from '../../store/cups';
import { newId } from '../../store/db';
import { savePour } from '../../store/pours';
import { announce, button, h, screenHeader } from '../dom';
import { LiveView } from '../liveview';
import type { Cleanup } from '../router';

const CUP_SUGGESTIONS = ['Chai cup', 'Mug', 'Steel glass', 'Glass', 'Paper cup'];
const LEVEL_SUGGESTIONS = ['Full', 'Room for milk', 'Half'];

export async function teachScreen(root: HTMLElement, params: URLSearchParams): Promise<Cleanup> {
  const settings = loadSettings();
  const existingId = params.get('cup');
  let cup: Cup | null = existingId ? await getCup(existingId) : null;
  if (cup?.id === 'default') cup = null;
  const count = (await listCups()).length;

  const section = h('section', { class: 'teach' });
  root.append(section);
  let session: PourSession | null = null;
  let live: LiveView | null = null;
  let left = false;

  const nameInput = h('input', { id: 'cup-name', type: 'text', maxlength: '40', autocomplete: 'off', value: cup?.name ?? `My cup ${count}` }) as HTMLInputElement;
  const levelInput = h('input', { id: 'level-name', type: 'text', maxlength: '40', autocomplete: 'off', value: cup ? 'Room for milk' : 'Full' }) as HTMLInputElement;
  if (cup && !cup.levels.some((l) => l.name === 'Full')) levelInput.value = 'Full';

  const chips = (input: HTMLInputElement, list: string[], label: string) =>
    h(
      'div',
      { class: 'chips', role: 'group', 'aria-label': label },
      ...list.map((t) =>
        button(t, () => {
          input.value = t;
          announce(`${t} chosen`);
        }, { class: 'chip' }),
      ),
    );

  const intro = () => {
    const start = button('Start teaching', listen, { class: 'btn btn-primary btn-big' });
    const info = h('p', { role: 'status', class: 'muted' }, 'Check access before pouring. This briefly opens the microphone and releases it.');
    const enable = button('Enable microphone', async () => {
      enable.disabled = start.disabled = true;
      info.textContent = 'Tap Allow if asked. If access is already allowed, no prompt is needed.';
      try {
        await checkMicrophone();
        info.textContent = 'Microphone access confirmed. Choose your glass, then tap Start teaching.';
        enable.textContent = 'Check microphone again';
      } catch (err) {
        info.textContent = (err as Error).message;
        enable.textContent = 'Retry microphone';
      } finally {
        enable.disabled = start.disabled = false;
      }
    }, { class: 'btn btn-secondary' });
    section.replaceChildren(
      ...([
      screenHeader(cup ? `Add a level to ${cup.name}` : 'Teach a cup', cup ? '#/cups' : '#/'),
      h('div', { class: 'mic-check' }, enable, info),
      h(
        'ol',
        { class: 'steps' },
        h('li', {}, 'Use cold water for teaching.'),
        h('li', {}, 'Pour slowly up to the level you like. Use a finger on the rim, or ask someone to watch. Cold water makes this safe.'),
        h('li', {}, 'Stop pouring at your level. A short pause is fine: wait 3 seconds and Say Bas saves the sound it heard just before you stopped.'),
        h('li', {}, 'Use cold water only. Check the level independently on every pour.'),
      ),
      cup
        ? null
        : h('div', { class: 'field' }, h('label', { for: 'cup-name' }, 'Cup name'), nameInput, chips(nameInput, CUP_SUGGESTIONS, 'Cup name suggestions')),
      h('div', { class: 'field' }, h('label', { for: 'level-name' }, 'Level name'), levelInput, chips(levelInput, LEVEL_SUGGESTIONS, 'Level name suggestions')),
      start,
    ].filter((x): x is HTMLElement => x !== null)),
    );
  };

  function listen(): void {
    live?.destroy();
    live = new LiveView({ showPicture: settings.showSoundPicture, showGauge: false, targetHz: null });
    section.replaceChildren(
      h('h1', { class: 'sr-only', tabindex: '-1' }, 'Teaching'),
      h('p', { class: 'pour-cup' }, `Teaching ${cup?.name ?? nameInput.value} · ${levelInput.value}`),
      live.el,
      button('Cancel', () => {
        left = true;
        void session?.finish();
        session = null;
        live?.destroy();
        live = null;
        intro();
        section.querySelector<HTMLElement>('h1')?.focus();
      }, { class: 'btn btn-finish' }),
    );
    left = false;
    section.querySelector<HTMLElement>('h1')?.focus();
    const current: PourSession = new PourSession(
      { mode: 'teach', settings, targetHz: null, emptyHz: null, reactionSec: 0, keepAudio: false },
      { onStatus: (s) => live?.setStatus(s), onFrame: (f) => live?.frame(f), onDone: (o) => !left && session === current && void result(o) },
    );
    session = current;
    void session.start();
  }

  const result = async (o: SessionOutcome) => {
    live?.destroy();
    live = null;
    const r = o.result;
    if (o.error || !r || r.finalHz === null || r.startHz === null ||
        r.finalHz < r.startHz * 1.1 || r.trackCoverage < 0.45 || r.pourEndT - r.pourStartT < 1) {
      if (o.error) {
        section.replaceChildren(
          screenHeader('Cannot listen', '#/teach'),
          h('p', { class: 'lead', role: 'alert' }, o.error),
          h('div', { class: 'actions' }, button('Try again', listen, { class: 'btn btn-primary btn-big' }), h('a', { href: '#/', class: 'btn btn-secondary' }, 'Home')),
        );
        section.querySelector('h1')?.focus();
        return;
      }
      const why = !r ? 'I did not hear a pour.' : 'I could not hear the cup clearly enough.';
      section.replaceChildren(
        screenHeader('Let\'s try again', '#/teach'),
        h('p', { class: 'lead', role: 'alert' }, `${why} Move the phone a little closer, with its bottom edge pointing at the cup, and pour a steady stream.`),
        h('div', { class: 'actions' }, button('Try again', listen, { class: 'btn btn-primary btn-big' }), h('a', { href: '#/', class: 'btn btn-secondary' }, 'Home')),
      );
      section.querySelector('h1')?.focus();
      return;
    }
    const target = r.finalHz;
    const base = cup ?? makeCup(nameInput.value);
    const saved = withLevel(base, levelInput.value, target, r.startHz);
    try {
      await saveCup(saved);
    } catch {
      section.replaceChildren(screenHeader('Cup not saved', '#/'), h('p', { role: 'alert' },
        'Device storage is unavailable. Free some space or allow site data and try again.'),
        button('Try saving again', () => void result(o), { class: 'btn btn-primary' }));
      section.querySelector('h1')?.focus();
      return;
    }
    if (left) return;
    const level = saved.levels[saved.levels.length - 1];
    updateSettings({ cupId: saved.id, levelId: level.id });
    await savePour({
      id: newId('pour'),
      at: new Date().toISOString(),
      mode: 'teach',
      cupId: saved.id,
      cupName: saved.name,
      levelName: level.name,
      targetHz: target,
      reactionUsedSec: 0,
      stopT: null,
      stopBy: null,
      pourDurationSec: r.pourEndT - r.pourStartT,
      observedReactionSec: null,
      finalHz: target,
      trackCoverage: r.trackCoverage,
      rating: null,
      tester: 'unspecified',
      measuredGapCm: null,
      notes: `taught; empty-cup tone ${r.startHz ? Math.round(r.startHz) : '?'} Hz`,
      micSettings: o.appliedSettings,
    }).catch(() => undefined);
    // A rough, labelled estimate for a typical 8 cm wide cup; the stored target is the pitch itself.
    const approxCm = gapFromHz(target, 0.04) * 100;
    section.replaceChildren(
      screenHeader('Cup saved', '#/'),
      h('p', { class: 'lead', role: 'status' }, `Saved "${level.name}" for ${saved.name}. This pitch is now your target. Test it with cold water.`),
      h('p', { class: 'muted' }, `Level tone ${Math.round(target).toLocaleString('en')} Hz${approxCm > 0 && approxCm < 8 ? ` (roughly ${approxCm.toFixed(1)} cm below the rim for an 8 cm wide cup)` : ''}. Heard the cup for ${Math.round(r.trackCoverage * 100)}% of the pour.`),
      h(
        'div',
        { class: 'actions' },
        h('a', { href: '#/pour', class: 'btn btn-primary btn-big' }, 'Pour with this cup'),
        h('a', { href: `#/teach?cup=${encodeURIComponent(saved.id)}`, class: 'btn btn-secondary' }, 'Teach another level'),
        h('a', { href: '#/', class: 'btn btn-ghost' }, 'Home'),
      ),
    );
    section.querySelector('h1')?.focus();
  };

  intro();
  return () => {
    left = true;
    void session?.finish();
    live?.destroy();
  };
}
