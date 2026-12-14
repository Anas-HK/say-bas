import { loadSettings, reactionFor, updateSettings } from '../../app/settings';
import { getCup, listCups } from '../../store/cups';
import { h } from '../dom';

export async function homeScreen(root: HTMLElement): Promise<void> {
  const s = loadSettings();
  let cup = await getCup(s.cupId);
  let level = cup.levels.find((l) => l.id === s.levelId) ?? cup.levels[0];
  if (!level) {
    // A cup whose levels were removed: fall back to the default.
    cup = (await listCups())[0];
    level = cup.levels[0];
    updateSettings({ cupId: cup.id, levelId: level.id });
  }

  const cupLine = h(
    'a',
    { href: '#/cups', class: 'cup-pick', 'aria-label': `Cup: ${cup.name}, ${level.name}. Change cup.` },
    h('span', { class: 'cup-pick-label' }, 'Cup'),
    h('span', { class: 'cup-pick-name' }, cup.name),
    h('span', { class: 'cup-pick-level' }, level.name),
    h('span', { class: 'cup-pick-change', 'aria-hidden': 'true' }, 'Change'),
  );

  const start = h(
    'a',
    {
      href: '#/pour',
      class: 'start',
      'aria-label': `Start. Cold water only. Wait for the cue. Target ${level.name}.`,
    },
    h('span', { class: 'start-ring', 'aria-hidden': 'true' }),
    h('span', { class: 'start-text' }, 'Start'),
    h('span', { class: 'start-sub' }, 'wait for cue'),
  );

  const untaught = cup.id === 'default';

  root.append(
    h(
      'section',
      { class: 'home' },
      h('h1', { class: 'brand', tabindex: '-1' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), 'Say Bas'),
      h('p', { class: 'tagline' }, 'Cold water only. Wait for the cue, then pour slowly. The alert can miss. Keep checking the level.'),
      start,
      cupLine,
      untaught
        ? h('p', { class: 'hint' }, 'The default level is an estimate. ', h('a', { href: '#/teach' }, 'Teach a cup'))
        : null,
      h(
        'nav',
        { class: 'home-nav', 'aria-label': 'More' },
        h('a', { href: '#/teach', class: 'tile' }, h('span', { class: 'tile-title' }, 'Teach a cup'), h('span', { class: 'tile-sub' }, 'One practice pour')),
        h('a', { href: '#/demo', class: 'tile' }, h('span', { class: 'tile-title' }, 'Hear a demo'), h('span', { class: 'tile-sub' }, 'No mug needed')),
        h('a', { href: '#/how', class: 'tile' }, h('span', { class: 'tile-title' }, 'How it works'), h('span', { class: 'tile-sub' }, 'The physics')),
        h('a', { href: '#/lab', class: 'tile' }, h('span', { class: 'tile-title' }, 'Test Lab'), h('span', { class: 'tile-sub' }, 'Pour log and results')),
        h('a', { href: '#/settings', class: 'tile' }, h('span', { class: 'tile-title' }, 'Settings'), h('span', { class: 'tile-sub' }, `Reaction ${reactionFor(s).toFixed(2)} s`)),
      ),
      h('p', { class: 'privacy-note' }, 'Works offline. Sound never leaves your phone.'),
    ),
  );
}
