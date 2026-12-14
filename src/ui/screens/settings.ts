import { DEFAULT_REACTION, effectiveReaction } from '../../app/reaction';
import { DEFAULT_SETTINGS, loadSettings, reactionFor, updateSettings, type Settings } from '../../app/settings';
import { clear } from '../../store/db';
import { announce, button, h, screenHeader } from '../dom';

export function settingsScreen(root: HTMLElement): void {
  const section = h('section', { class: 'settings' });
  root.append(section);

  const toggle = (key: keyof Settings, label: string, hint: string) => {
    const id = `set-${key}`;
    const s = loadSettings();
    const input = h('input', {
      type: 'checkbox',
      id,
      role: 'switch',
      checked: Boolean(s[key]),
      on: {
        change: (e: Event) => {
          const on = (e.target as HTMLInputElement).checked;
          updateSettings({ [key]: on } as Partial<Settings>);
          announce(`${label} ${on ? 'on' : 'off'}`);
        },
      },
    });
    return h('div', { class: 'toggle' }, input, h('label', { for: id }, h('span', { class: 'toggle-label' }, label), h('span', { class: 'toggle-hint' }, hint)));
  };

  const radios = <K extends keyof Settings>(key: K, legend: string, options: [Settings[K], string][], after?: () => void) => {
    const s = loadSettings();
    const fs = h('fieldset', { class: 'radios' }, h('legend', {}, legend));
    for (const [value, label] of options) {
      const id = `set-${String(key)}-${String(value)}`;
      fs.append(
        h(
          'div',
          { class: 'radio-row' },
          h('input', {
            type: 'radio',
            name: String(key),
            id,
            checked: s[key] === value,
            on: {
              change: () => {
                updateSettings({ [key]: value } as Partial<Settings>);
                announce(`${legend}: ${label}`);
                after?.();
              },
            },
          }),
          h('label', { for: id }, label),
        ),
      );
    }
    return fs;
  };

  const render = () => {
    const activeId = document.activeElement?.id;
    const s = loadSettings();
    const learned = effectiveReaction(s.reaction);
    const slider = h('input', {
      type: 'range',
      id: 'reaction',
      min: '0.25',
      max: '1.6',
      step: '0.05',
      value: String(s.manualReactionSec),
      disabled: s.reactionMode !== 'manual',
      'aria-valuetext': `${s.manualReactionSec.toFixed(2)} seconds`,
      on: {
        input: (e: Event) => {
          const v = parseFloat((e.target as HTMLInputElement).value);
          updateSettings({ manualReactionSec: v });
          (e.target as HTMLInputElement).setAttribute('aria-valuetext', `${v.toFixed(2)} seconds`);
          out.textContent = `${v.toFixed(2)} s`;
        },
      },
    }) as HTMLInputElement;
    const out = h('output', { for: 'reaction' }, `${s.manualReactionSec.toFixed(2)} s`);

    section.replaceChildren(
      screenHeader('Settings'),
      h(
        'div',
        { class: 'group' },
        h('h2', {}, 'Sounds and vibration'),
        toggle('beeps', 'Beeps while filling', 'Low beeps that speed up as the cup fills.'),
        toggle('vibration', 'Vibrate at stop', 'Android only.'),
        toggle('voice', 'Voice prompts', 'Spoken guidance like "Pour now". Keep this on with TalkBack: while listening, Say Bas keeps TalkBack quiet (the microphone would hear it) and speaks for itself.'),
        radios('stopSound', 'Stop sound', [
          ['bas', 'Voice: "Bas!" (stop, enough)'],
          ['voice', 'Voice: "Stop!"'],
          ['chime', 'A bright chime'],
        ]),
      ),
      h(
        'div',
        { class: 'group' },
        h('h2', {}, 'When to say stop'),
        h('p', { class: 'muted' }, `Say Bas speaks early enough for you to stop. In automatic mode it measures how long you take after each pour. Learned so far: ${learned.toFixed(2)} s from ${s.reaction.samples} pours. Using ${reactionFor(s).toFixed(2)} s.`),
        radios('reactionMode', 'Reaction time', [
          ['auto', 'Learn from my pours'],
          ['manual', 'Set it myself'],
        ], render),
        h('div', { class: 'field' }, h('label', { for: 'reaction' }, 'My reaction time'), slider, out),
        button('Reset learned timing', () => {
          updateSettings({ reaction: DEFAULT_REACTION });
          announce('Learned timing reset');
          render();
        }, { class: 'btn btn-secondary', id: 'reset-timing' }),
      ),
      h(
        'div',
        { class: 'group' },
        h('h2', {}, 'Listening'),
        radios('sensitivity', 'Start-of-pour sensitivity', [
          ['low', 'Low (noisy kitchen)'],
          ['normal', 'Normal'],
          ['high', 'High (quiet room, gentle pour)'],
        ]),
        toggle('showSoundPicture', 'Show the sound picture', 'A live picture of the sound, for sighted helpers.'),
        toggle('testMode', 'Test Lab mode', 'After each pour: who poured, a ruler measurement, and an option to save the recording.'),
      ),
      h(
        'div',
        { class: 'group' },
        h('h2', {}, 'Your data'),
        h('p', { class: 'muted' }, 'Cups, settings and the pour log are stored only on this phone.'),
        button('Delete all cups, logs and settings', async () => {
          if (!window.confirm('Delete all cups, the pour log and settings?')) return;
          await clear('cups');
          await clear('pours');
          updateSettings({ ...DEFAULT_SETTINGS, onboarded: true });
          announce('Everything deleted');
          render();
        }, { class: 'btn btn-danger', id: 'delete-all' }),
      ),
    );
    if (activeId) document.getElementById(activeId)?.focus();
  };
  render();
}
