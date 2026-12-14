import { Glass } from '../glass';
import { openMic } from '../../audio/capture';
import { updateSettings } from '../../app/settings';
import { announce, button, h } from '../dom';

const STEPS = [
  {
    title: 'Say Bas listens to your cup',
    body: 'Hear when to stop pouring. Your phone listens for a rising pitch and says “Bas!” — Urdu for “enough”. Try the recording without a microphone.',
  },
  {
    title: 'Phone next to the cup',
    body: 'Use cold water and keep checking the level. The alert can come late or never sound. Put the phone flat on the counter, a hand\'s width from the cup, with its bottom edge (the microphone) pointing at the cup. Press Start, wait for the beep, then pour.',
  },
  {
    title: 'It needs the microphone',
    body: 'Sound is processed on this phone only. Nothing is recorded or sent anywhere unless you choose to save a recording in the Test Lab.',
  },
];

export function welcomeScreen(root: HTMLElement): void {
  let i = 0;
  const title = h('h1', { tabindex: '-1' }, '');
  const body = h('p', { class: 'lead' }, '');
  const count = h('p', { class: 'step-count' }, '');
  const error = h('p', { class: 'error', role: 'alert' }, '');
  const actions = h('div', { class: 'actions' });

  const finish = () => {
    updateSettings({ onboarded: true });
    location.hash = '#/';
  };

  const render = () => {
    const step = STEPS[i];
    title.textContent = step.title;
    body.textContent = step.body;
    count.textContent = `Step ${i + 1} of ${STEPS.length}`;
    actions.replaceChildren();
    if (i < STEPS.length - 1) {
      actions.append(
        button('Next', () => {
          i++;
          render();
          title.focus();
        }, { class: 'btn btn-primary btn-big' }),
        button('Try the demo first', () => {
          updateSettings({ onboarded: true });
          location.hash = '#/demo';
        }, { class: 'btn btn-secondary' }),
        button('Skip', finish, { class: 'btn btn-ghost' }),
      );
    } else {
      actions.append(
        button('Allow microphone', async () => {
          error.textContent = '';
          try {
            const mic = await openMic();
            await mic.stop();
            announce('Microphone allowed.');
            finish();
          } catch (e) {
            error.textContent = (e as Error).message;
          }
        }, { class: 'btn btn-primary btn-big' }),
        button('Try the demo first', () => {
          updateSettings({ onboarded: true });
          location.hash = '#/demo';
        }, { class: 'btn btn-secondary' }),
      );
    }
  };
  render();
  const glass = new Glass();
  glass.paint();
  root.append(h('section', { class: 'welcome' }, glass.el, count, title, body, error, actions));
}
