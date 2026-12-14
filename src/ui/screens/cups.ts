import { loadSettings, updateSettings } from '../../app/settings';
import { DEFAULT_CUP_ID, deleteCup, listCups, saveCup, type Cup } from '../../store/cups';
import { announce, button, h, screenHeader } from '../dom';

export async function cupsScreen(root: HTMLElement): Promise<void> {
  const section = h('section', { class: 'cups' });
  root.append(section);

  const render = async () => {
    const s = loadSettings();
    const cups = await listCups();
    const list = h('ul', { class: 'cup-list' });
    for (const cup of cups) list.append(cupItem(cup, s.cupId, s.levelId));
    section.replaceChildren(
      screenHeader('Choose a cup'),
      h('p', { class: 'muted' }, 'Pick the cup and level for your next pour. Taught cups stop more exactly than "Any cup".'),
      list,
      h('div', { class: 'actions' }, h('a', { href: '#/', class: 'btn btn-primary btn-big' }, 'Done'), h('a', { href: '#/teach', class: 'btn btn-secondary' }, 'Teach a new cup')),
    );
  };

  const cupItem = (cup: Cup, selCup: string, selLevel: string): HTMLElement => {
    const group = h('fieldset', { class: 'cup-card' }, h('legend', {}, cup.name));
    for (const level of cup.levels) {
      const id = `lvl-${cup.id}-${level.id}`;
      const input = h('input', {
        type: 'radio',
        name: 'cup-level',
        id,
        checked: cup.id === selCup && level.id === selLevel,
        on: {
          change: () => {
            updateSettings({ cupId: cup.id, levelId: level.id });
            announce(`${cup.name}, ${level.name} selected`);
          },
        },
      }) as HTMLInputElement;
      group.append(h('div', { class: 'radio-row' }, input, h('label', { for: id }, level.name, h('span', { class: 'hz' }, ` ${Math.round(level.targetHz)} Hz`))));
    }
    if (cup.levels.length === 0) group.append(h('p', { class: 'muted' }, 'No levels yet.'));
    if (cup.id !== DEFAULT_CUP_ID) {
      const actions = h('div', { class: 'card-actions' });
      actions.append(
        h('a', { href: `#/teach?cup=${encodeURIComponent(cup.id)}`, class: 'btn btn-small' }, 'Add level'),
        button('Rename', async () => {
          const name = window.prompt('New name for this cup', cup.name)?.trim();
          if (!name) return;
          await saveCup({ ...cup, name });
          announce(`Renamed to ${name}`);
          await render();
          // The list was rebuilt: put focus somewhere a screen reader can continue from.
          section.querySelector<HTMLElement>('h1')?.focus();
        }, { class: 'btn btn-small', aria: `Rename ${cup.name}` }),
        button('Delete', async () => {
          if (!window.confirm(`Delete ${cup.name} and its levels?`)) return;
          await deleteCup(cup.id);
          if (loadSettings().cupId === cup.id) updateSettings({ cupId: DEFAULT_CUP_ID, levelId: 'default' });
          announce(`${cup.name} deleted`);
          await render();
          // The list was rebuilt: put focus somewhere a screen reader can continue from.
          section.querySelector<HTMLElement>('h1')?.focus();
        }, { class: 'btn btn-small btn-danger', aria: `Delete ${cup.name}` }),
      );
      if (cup.levels.length > 1) {
        for (const level of cup.levels) {
          actions.append(
            button(`Remove "${level.name}"`, async () => {
              await saveCup({ ...cup, levels: cup.levels.filter((l) => l.id !== level.id) });
              announce(`${level.name} removed`);
              await render();
              section.querySelector<HTMLElement>('h1')?.focus();
          // The list was rebuilt: put focus somewhere a screen reader can continue from.
          section.querySelector<HTMLElement>('h1')?.focus();
            }, { class: 'btn btn-small btn-ghost' }),
          );
        }
      }
      group.append(actions);
    }
    return h('li', {}, group);
  };

  await render();
}
