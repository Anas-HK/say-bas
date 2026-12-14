import { loadSettings, reactionFor } from '../../app/settings';
import { clearPours, listPours, poursToCsv, summarise, TESTER_LABEL, type PourLog } from '../../store/pours';
import { announce, button, downloadBlob, fmt, h, screenHeader } from '../dom';

const RATING_LABEL: Record<string, string> = { short: 'Short', right: 'Just right', over: 'Overflowed' };

export async function labScreen(root: HTMLElement): Promise<void> {
  const section = h('section', { class: 'lab' });
  root.append(section);

  const render = async () => {
    const pours = await listPours();
    const s = summarise(pours);
    const settings = loadSettings();
    const pct = (n: number) => (s.rated ? `${Math.round((n / s.rated) * 100)}%` : '–');

    const stats = h(
      'dl',
      { class: 'stats' },
      h('div', {}, h('dt', {}, 'Pours logged'), h('dd', {}, String(s.total))),
      h('div', {}, h('dt', {}, 'Rated just right'), h('dd', {}, `${s.right} of ${s.rated} (${pct(s.right)})`)),
      h('div', {}, h('dt', {}, 'Overflowed'), h('dd', {}, `${s.over} (${pct(s.over)})`)),
      h('div', {}, h('dt', {}, 'Stopped short'), h('dd', {}, `${s.short} (${pct(s.short)})`)),
      h('div', {}, h('dt', {}, 'Mean measured reaction'), h('dd', {}, fmt(s.meanObservedReaction, 2, ' s'))),
      h('div', {}, h('dt', {}, 'Reaction time in use'), h('dd', {}, `${reactionFor(settings).toFixed(2)} s`)),
      h('div', {}, h('dt', {}, 'Ruler measurements'), h('dd', {}, s.measured ? `${s.measured}, mean gap ${fmt(s.meanMeasuredGapCm, 1, ' cm')}` : 'none yet')),
      h(
        'div',
        {},
        h('dt', {}, 'Who poured'),
        h(
          'dd',
          {},
          Object.entries(s.byTester)
            .map(([k, n]) => `${TESTER_LABEL[k as keyof typeof TESTER_LABEL]}: ${n}`)
            .join(', ') || '–',
        ),
      ),
    );

    const table = h('table', { class: 'log' });
    table.append(
      h('caption', { class: 'sr-only' }, 'Pour log, newest first'),
      h(
        'thead',
        {},
        h('tr', {}, ...['When', 'Cup', 'Kind', 'Reaction', 'Rating', 'Gap', 'Who'].map((c) => h('th', { scope: 'col' }, c))),
      ),
    );
    const body = h('tbody');
    for (const p of pours.slice(0, 200)) body.append(row(p));
    table.append(body);

    section.replaceChildren(
      screenHeader('Test Lab'),
      h('p', { class: 'muted' }, 'Every pour is logged on this phone. Rate pours and, in Test Lab mode, add who poured and a ruler measurement. Export the log to back up your results.'),
      settings.testMode
        ? h('p', { class: 'badge ok' }, 'Test Lab mode is on.')
        : h('p', { class: 'badge' }, 'Test Lab mode is off. ', h('a', { href: '#/settings' }, 'Turn it on in Settings'), ' to add ruler measurements and save recordings.'),
      stats,
      h(
        'div',
        { class: 'actions' },
        button('Export log (CSV)', () => {
          const day = new Date().toISOString().slice(0, 10);
          downloadBlob(new Blob([poursToCsv(pours)], { type: 'text/csv' }), `saybas_pour_log_${day}.csv`);
          announce('Log exported');
        }, { class: 'btn btn-primary', id: 'export-csv' }),
        h('a', { href: '#/recorder', class: 'btn btn-secondary' }, 'Sound recorder'),
        button('Clear log', async () => {
          if (!window.confirm('Delete every entry in the pour log?')) return;
          await clearPours();
          announce('Log cleared');
          await render();
        }, { class: 'btn btn-danger' }),
      ),
      pours.length ? h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Pour log' }, table) : h('p', { class: 'muted' }, 'No pours yet.'),
    );
  };

  const row = (p: PourLog) => {
    const when = new Date(p.at);
    return h(
      'tr',
      {},
      h('td', {}, `${when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`),
      h('td', {}, `${p.cupName} · ${p.levelName}`),
      h('td', {}, p.mode),
      h('td', {}, fmt(p.observedReactionSec, 2, ' s')),
      h('td', {}, p.rating ? RATING_LABEL[p.rating] : '–'),
      h('td', {}, fmt(p.measuredGapCm, 1, ' cm')),
      h('td', {}, TESTER_LABEL[p.tester]),
    );
  };

  await render();
}
