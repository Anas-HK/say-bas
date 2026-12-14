# Say Bas

**Pour without looking. Your phone says stop before the cup is full.**

"Bas" is Urdu for "enough", what you say when someone is pouring your chai.

Say Bas is a free web app for Android phones. Put the phone next to a cup and pour. As the cup fills, the air above the liquid gets shorter and the pouring sound rises in pitch. Say Bas follows that pitch, beeps faster as the cup fills, and says "Bas!" ("enough"; or "Stop!", if you choose it in Settings) early enough for you to stop at your level. It works offline, needs no account, and no sound leaves the phone.

It is built for blind and low-vision people, for whom the usual way to judge a cup, a finger dipped over the rim, does not work with hot drinks.

- **Live app:** https://anas-hk.github.io/say-bas/
- **Judge demo, no phone or mug needed:** https://anas-hk.github.io/say-bas/#/demo
- **Code:** https://github.com/Anas-HK/say-bas
- **Demo video:** [TO FILL: YouTube link]

## Try it in 60 seconds

You need an Android phone with Chrome, a mug, and a bottle of water.

1. Open the live app in Chrome and allow the microphone. Turn the media volume up: the stop alert plays at media volume.
2. Put the phone flat on the table about a hand's width from the mug, with the **bottom edge (microphone) pointing at the mug**.
3. Press **Start**. Stay quiet for about two seconds, until the beep and "Pour now".
4. Pour a steady stream. Close your eyes if you like. A short pause is fine.
5. Stop when Say Bas says **"Bas!"** (or **"Stop!"**, if chosen in Settings) and rate the pour.

For a more exact stop, use **Teach a cup** once with cold water. Pour to your preferred level, checking with a finger or a helper, and stop. Say Bas remembers the sound of that level.

No phone? Open **Hear a demo** on a laptop. It plays a real recording of water poured into a glass (public domain, from Freesound, not recorded with Say Bas) through your speakers and runs the same engine on it. Nobody measured that glass, so the demo shows when Say Bas speaks, not how accurate it is.

## How it works

The air gap above the liquid acts like an organ pipe closed at one end. Its tone is about `c / (4 × (gap + 0.6 × radius))`, so it rises as the gap shrinks, fastest near the rim.

1. **Listen to the room** for about 0.7 s to learn the noise floor (after a 1 s settle, so a screen reader reading the new screen is not mistaken for the room).
2. **Detect pouring** from the sound level in the 300 Hz to 6 kHz band.
3. **Track the cup's resonance**: a spectral peak that keeps rising. It is followed with a smoothed log-pitch filter, and room tones and the app's own beeps are ignored.
4. **Predict.** Each pitch becomes an air-column length, which shrinks in a straight line for a steady pour. A line fit over the last second predicts when it reaches the stop level. If the tone fades near the rim, the last firm line is carried forward for up to 1.5 s, so a stop is still said.
5. **Say stop one reaction time early.** After each pour, Say Bas measures how long you took to stop (alert to end of the pouring sound) and learns your timing.
6. **Pauses are not the end.** If the pouring sound stops before the alert, Say Bas waits 3 s for the pour to carry on before treating it as finished.

All of it is in `src/engine/`: pure TypeScript with no DOM access, so the same code runs on the phone and in Node for tests and evaluation.

Design choices worth knowing:

- **Physics, not AI.** No model, no network, nothing to break during judging. On a laptop in Node each slice of sound takes well under a millisecond; speed on phones has not been measured yet.
- **Voice processing off.** Phones clean up the microphone for calls, which would erase the cup's tone. Say Bas asks Chrome to turn that off and shows what was actually applied (Test Lab > Sound recorder).
- **The phone hears itself, so Say Bas masks its own sounds.** With echo cancellation off, the speaker leaks into the microphone. Progress beeps are pitched at 250 Hz, below the 300 to 4000 Hz band where cups ring, and the tracker ignores their harmonics while they play. The start cue, spoken prompts, the spoken stop clip and the stop vibration are masked: the detector ignores those moments.
- **The screen reader stays quiet while the microphone listens.** TalkBack speaks through the same speaker, and the microphone would take its voice for pouring. While listening, status changes are shown on screen and Say Bas speaks the few prompts that matter in its own masked voice. If voice prompts are off, only the short prompt goes to the screen reader, and the microphone ignores the time it takes to read it.

## Project layout

```
src/engine/     FFT, spectrum, pour detector, resonance tracker, fill predictor, engine
src/audio/      microphone and recording capture (AudioWorklet), beeps/voice/vibration, WAV, wake lock
src/app/        pour session glue, settings, adaptive reaction time
src/store/      IndexedDB storage for cups and the pour log
src/ui/         screens, sound picture, cup gauge, router
public/         worklet, demo pour (real recording, public domain), stop voice clips, icons, manifest
tools/          synthetic pour generator, evaluation harness, stress tests, screenshots, icons
tools/before-audit/  the engine as it was before the 15 Dec audit (for npm run stress -- --before)
tests/unit/     engine, DSP, storage and logic tests (Vitest)
tests/e2e/      browser tests with a fake microphone (Playwright)
data/pours/     real recordings + ground-truth.csv (see docs/RECORDING_GUIDE.md)
data/synthetic/ synthetic pours with exact truth (labelled synthetic)
docs/           evaluation, test log, recording guide, TalkBack checklist
```

## Run it locally

```bash
npm install
npm run dev          # http://localhost:5173 (on a phone use the https deployment; the mic needs https)
npm test             # unit tests
npm run test:e2e     # browser tests, including full pours through a fake microphone
npm run eval         # evaluation tables in docs/EVALUATION.md (add -- --plot for eval/report.html)
npm run stress       # stress tests: fading tone, pauses, false repeat alarms
npm run stress -- --before   # the same tests on the engine before the 15 Dec audit
npm run check        # lint, types, unit, build, e2e
```

The workflow in `.github/workflows/ci.yml` runs every test on each push and deploys `dist/` to GitHub Pages. The app uses relative paths, so any repository name works.

## Testing and evidence

- `docs/EVALUATION.md`: reproducible results. Real recordings and synthetic pours are reported separately.
- `docs/TEST_LOG.md`: what was tested, by whom, what broke and what changed. This repository was published with a fresh history on 15 December 2026, so the development story is recorded there rather than in the commit log.
- The in-app **Test Lab** logs every pour on the phone (rating, measured reaction time, ruler gap, who poured) and exports CSV.
- Automated checks: unit tests on the engine, and browser tests with a fake microphone that run full pours, teach a cup, block the microphone, go offline, and run axe-core (WCAG 2.2 AA rules) on every screen, including the pour screen while listening, at STOP and on the result.

Honest status: [TO FILL after testing: what was tested on a real phone, by whom, e.g. "the developer (sighted) has tested Say Bas blindfolded on a real phone, and an older relative has tried it (no footage, for privacy)". Until then: "so far Say Bas has been tested on synthetic pours only, in Node and in a browser with a fake microphone."] **No blind or low-vision user has tested it yet.**

## Credits

- Physics background: Bagad, Tapaswi, Snoek and Zisserman, *The Sound of Water: Inferring Physical Properties from Pouring Liquids*, ICASSP 2025 ([project](https://github.com/bpiyush/SoundOfWater)). The idea is credited; no code, data or models are used. That work infers properties after the fact with a trained model; Say Bas predicts the stop live, on the phone, with no model.
- Stop voice clips ("Bas!" and "Stop!"): generated offline with Kokoro-82M (Apache-2.0, https://huggingface.co/hexgrad/Kokoro-82M) through kokoro-onnx (MIT), voices hm_psi (Hindi; "bas" is the same word in Urdu) and af_bella, then trimmed to about 0.3 s.
- Judge demo recording: "Pouring water into a glass" by Frontmusic, https://freesound.org/people/Frontmusic/sounds/817350/, CC0 1.0 (public domain). Converted to WAV with FFmpeg; one second of its own quiet ending is played before it.
- Open-source tools (development only; no third-party code ships in the app): Vite (MIT), TypeScript (Apache-2.0), Vitest (MIT), Playwright (Apache-2.0), axe-core and @axe-core/playwright (MPL-2.0), fake-indexeddb (Apache-2.0), ESLint and typescript-eslint (MIT), tsx (MIT), FFmpeg (LGPL/GPL, used offline to convert audio).
- Statistic: about 1.8 million people living with blindness in Pakistan, IAPB Vision Atlas figures quoted by Peek Vision (2020).
- AI assistance: code, tests and documentation were written with AI coding assistants [TO FILL: name every tool you used, e.g. Claude Code] from my brief and decisions. [TO FILL: what you decided and did yourself]
- The only third-party sound is the judge demo recording above (public domain). No third-party images or datasets are used. The icon is original.

## Licence

MIT. See `LICENSE`.
