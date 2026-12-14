import { encodeWav } from '../../audio/wav';
import type { Rating } from '../../app/reaction';
import { updateReaction } from '../../app/reaction';
import { PourSession, type SessionOutcome } from '../../app/session';
import { loadSettings, reactionFor, updateSettings } from '../../app/settings';
import type { PourResult } from '../../engine/engine';
import { getCup } from '../../store/cups';
import { newId } from '../../store/db';
import { savePour, TESTER_LABEL, type PourLog, type Tester } from '../../store/pours';
import { announce, button, downloadBlob, h, screenHeader } from '../dom';
import { LiveView } from '../liveview';
import type { Cleanup } from '../router';

export async function pourScreen(root: HTMLElement): Promise<Cleanup> {
  const settings = loadSettings();
  const cup = await getCup(settings.cupId);
  const level = cup.levels.find((l) => l.id === settings.levelId) ?? cup.levels[0];
  // Read again for every pour: "Pour again" must use what the last pour taught.
  let reactionSec = reactionFor(settings);

  const section = h('section', { class: 'pour' });
  root.append(section);
  let session: PourSession | null = null;
  let live: LiveView | null = null;
  let left = false;

  const begin = () => {
    reactionSec = reactionFor(loadSettings());
    section.replaceChildren();
    live?.destroy();
    live = new LiveView({ showPicture: settings.showSoundPicture, showGauge: true, targetHz: level.targetHz });
    const finishBtn = button('Finish', () => void session?.finish(), { class: 'btn btn-finish', aria: 'Finish. Stop listening.' });
    // A short heading: the screen reader reads it as listening starts, and the first moment of
    // listening is set aside for that.
    const heading = h('h1', { class: 'sr-only', tabindex: '-1' }, 'Pouring');
    section.append(heading, h('p', { class: 'pour-cup' }, `${cup.name} · ${level.name}`), live.el, finishBtn);
    heading.focus();
    session = new PourSession(
      { mode: 'pour', settings, targetHz: level.targetHz, emptyHz: cup.emptyHz, reactionSec, keepAudio: settings.testMode },
      {
        onStatus: (s) => live?.setStatus(s),
        onFrame: (f) => live?.frame(f),
        onDone: (o) => {
          if (!left) void showResult(o);
        },
      },
    );
    void session.start();
  };

  const showResult = async (o: SessionOutcome) => {
    if (o.error) {
      live?.destroy();
      live = null;
      section.replaceChildren(
        screenHeader('Cannot listen', '#/'),
        h('p', { class: 'lead', role: 'alert' }, o.error),
        h('div', { class: 'actions' }, button('Try again', begin, { class: 'btn btn-primary btn-big' }), h('a', { href: '#/', class: 'btn btn-secondary' }, 'Home')),
      );
      section.querySelector('h1')?.focus();
      return;
    }
    const r = o.result;
    const now = loadSettings();
    if (left) return;
    const log: PourLog = {
      id: newId('pour'),
      at: new Date().toISOString(),
      mode: 'pour',
      cupId: cup.id,
      cupName: cup.name,
      levelName: level.name,
      targetHz: level.targetHz,
      reactionUsedSec: reactionSec,
      stopT: r?.stopT ?? null,
      stopBy: r?.stopBy ?? null,
      pourDurationSec: r ? r.pourEndT - r.pourStartT : 0,
      observedReactionSec: r?.endMasked ? null : r?.observedReactionSec ?? null,
      finalHz: r?.finalHz ?? null,
      trackCoverage: r?.trackCoverage ?? 0,
      rating: null,
      tester: 'unspecified',
      measuredGapCm: null,
      notes: r?.endMasked ? 'pour end estimated (voice playing)' : '',
      micSettings: o.appliedSettings,
    };
    if (r) {
      try {
        await savePour(log);
      } catch {
        /* the log is a nice-to-have; never block the result */
      }
      if (now.reactionMode === 'auto' && r.stopT !== null && !r.endMasked) {
        updateSettings({ reaction: updateReaction(now.reaction, r.observedReactionSec, null) });
      }
    }
    if (!left) renderResult(r, log, o);
  };

  const renderResult = (r: PourResult | null, log: PourLog, o: SessionOutcome) => {
    const panel = h('div', { class: 'result', role: 'region', 'aria-label': 'Result' });
    const heading = h('h2', { tabindex: '-1' }, 'How did it go?');
    let summary: string;
    if (!r) summary = 'No pour was heard.';
    else if (r.stopT === null && (r.lockT === null || r.trackCoverage < 0.3))
      summary = 'I could not hear the cup clearly, so I could not say stop. Next time, put the phone closer, with its bottom edge pointing at the cup.';
    else if (r.stopT === null) summary = 'I did not detect the target pitch. Check the water level before trying again.';
    else {
      const react = r.observedReactionSec !== null && !r.endMasked ? ` You stopped ${r.observedReactionSec.toFixed(2)} seconds after I said stop.` : '';
      summary = `I said stop ${(r.stopT - r.pourStartT).toFixed(1)} seconds into the pour.${react}`;
    }
    const saved = h('p', { class: 'saved', role: 'status' }, '');

    // A rating replaces the previous one for this pour; tapping twice must not add up.
    const before = loadSettings().reaction;
    const rate = async (rating: Rating) => {
      log.rating = rating;
      if (r?.stopT != null && loadSettings().reactionMode === 'auto') updateSettings({ reaction: updateReaction(before, null, rating) });
      try {
        await savePour(log);
      } catch {
        saved.textContent = 'Could not save the rating to the log. Check device storage.';
        return;
      }
      const msg = r?.stopT == null ? 'Rating saved. No stop was detected.' : loadSettings().reactionMode !== 'auto' ? 'Rating saved. Manual timing is unchanged.' : rating === 'over' ? 'Saved. Next time I will warn a little earlier.' : rating === 'short' ? 'Saved. Next time I will wait a little longer.' : 'Saved. Great.';
      saved.textContent = msg;
      announce(msg);
    };

    panel.append(heading, h('p', { class: 'lead' }, summary));
    if (r) {
      panel.append(
        h(
          'div',
          { class: 'rating', role: 'group', 'aria-label': 'Rate the stop' },
          button('Stopped short', () => void rate('short'), { class: 'btn btn-rate' }),
          button('Just right', () => void rate('right'), { class: 'btn btn-rate btn-primary' }),
          button('Overflowed', () => void rate('over'), { class: 'btn btn-rate' }),
        ),
        saved,
      );
    }

    if (settings.testMode && r) panel.append(testFields(log, o));

    panel.append(
      h(
        'div',
        { class: 'actions' },
        button('Pour again', begin, { class: 'btn btn-primary btn-big' }),
        h('a', { href: '#/', class: 'btn btn-secondary' }, 'Home'),
      ),
    );
    section.replaceChildren(screenHeader('Pour finished', '#/'), panel);
    live?.destroy();
    live = null;
    heading.focus();
  };

  const testFields = (log: PourLog, o: SessionOutcome): HTMLElement => {
    const box = h('fieldset', { class: 'test-fields' }, h('legend', {}, 'Test Lab details'));
    const tester = h('select', { id: 'tester' }) as HTMLSelectElement;
    for (const [k, v] of Object.entries(TESTER_LABEL)) tester.append(h('option', { value: k }, v));
    tester.value = 'unspecified';
    const gap = h('input', { id: 'gap', type: 'number', inputmode: 'decimal', step: '0.1', min: '0', max: '15', placeholder: 'e.g. 1.5' }) as HTMLInputElement;
    const notes = h('input', { id: 'notes', type: 'text', placeholder: 'cup, hot or cold, room…', maxlength: '200' }) as HTMLInputElement;
    const status = h('p', { class: 'saved', role: 'status' }, '');
    const originalNotes = log.notes;
    const save = async () => {
      if (!gap.reportValidity()) return;
      log.tester = tester.value as Tester;
      const g = parseFloat(gap.value);
      log.measuredGapCm = Number.isFinite(g) ? g : null;
      log.notes = [originalNotes, notes.value.trim()].filter(Boolean).join('; ');
      try {
        await savePour(log);
        status.textContent = 'Details saved to the pour log.';
      } catch {
        status.textContent = 'Could not save the details. Check available device storage.';
      }
    };
    box.append(
      h('label', { for: 'tester' }, 'Who poured'),
      tester,
      h('label', { for: 'gap' }, 'Gap from liquid to rim, measured with a ruler (cm)'),
      gap,
      h('label', { for: 'notes' }, 'Notes'),
      notes,
      button('Save details', () => void save(), { class: 'btn btn-secondary' }),
      status,
    );
    if (o.samples && o.sampleRate) {
      box.append(
        button('Download this recording (WAV)', () => {
          const stamp = log.at.replace(/[:.]/g, '-');
          downloadBlob(new Blob([encodeWav(o.samples!, o.sampleRate) as BlobPart], { type: 'audio/wav' }), `saybas_${stamp}.wav`);
        }, { class: 'btn btn-secondary' }),
      );
    }
    return box;
  };

  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  if (ua && !ua.hasBeenActive) {
    // Browsers only allow sound after a tap on the page.
    section.append(
      screenHeader('Ready to pour', '#/'),
      h('p', { class: 'lead' }, `${cup.name} · ${level.name}`),
      h('p', { class: 'muted' }, 'Use cold water only and check the level. The alert can miss. Turn up the media volume.'),
      button('Start listening', begin, { class: 'btn btn-primary btn-big' }),
    );
  } else {
    begin();
  }

  return () => {
    left = true;
    void session?.finish();
    live?.destroy();
  };
}
