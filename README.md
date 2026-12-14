# Say Bas

**Can a phone hear when to stop pouring?**

[Play the recorded demo](https://anas-hk.github.io/say-bas/#/demo) · [Open the app](https://anas-hk.github.io/say-bas/) · [Inspect the tests](docs/EVALUATION.md)

[![Say Bas demo with the glass, pitch trace and reaction time control](docs/screenshots/10-demo-desktop.png)](https://anas-hk.github.io/say-bas/#/demo)

“Bas” means “enough” in Urdu. Say Bas is an offline prototype for blind and low-vision people who want an audible cue while filling a cup. The phone listens for the rising pitch of pouring water, estimates when it will reach a chosen tone, and tries to give the person time to react. It can beep faster, say “Bas!” or “Stop!”, flash a red screen and vibrate on supported devices.

**Cold water only.** This prototype can miss a pour or alert too early or late. Check the level independently. No physical phone measurements or trials with blind or low-vision users have been documented.

## Try the experiment

1. Open the [demo](https://anas-hk.github.io/say-bas/#/demo) on a laptop or phone with sound on. No microphone permission is needed.
2. Play the pour. The mint line is the estimated pitch. The red marker shows the predictive alert. The gold marker shows when a second copy of the engine, listening to the same samples, would alert by waiting for the target.
3. Change reaction time from 0.6 to 1.0 seconds and play again. Listen for the earlier “Bas, stop” cue. The demo plays this phrase once per run. Live mode can repeat an alert if the person keeps pouring.

The demo uses Frontmusic’s real glass recording. The illustration assumes steady flow from 1.16 to 8.48 seconds. Only the audio drives the pitch plot and alerts. The 1,400 Hz target was chosen from the recording’s pitch range, without a measured water height. The comparison shows the difference between two software decisions. It cannot establish how full the glass was.

## What testing changed

| Test | Finding | Change |
|---|---|---|
| Eight synthetic pours with known pitch | Waiting for the target left a median signed timing error of +631 ms with a simulated 0.6 s reaction. | Predicting from the last second reduced it to +43 ms. [Results](docs/EVALUATION.md) |
| Fifteen public recordings at three sample rates | One recording triggered at 0.44 or 5.54 s depending on sample rate. | Standardizing analysis and rejecting weak matches made that case consistent at 5.43 s. [Full table, including failures](docs/RECORDINGS.md) |
| Pauses in synthetic pours | The original detector missed all 24 stops. | A three-second grace period and fresh prediction after resuming caught all 24. [Test history](docs/TEST_LOG.md) |

## Try a supervised cold-water pour

On Android Chrome, turn up media volume and place the phone flat, a hand’s width from the mug, microphone pointing toward it. Select **Teach a cup** and follow the prompts with cold water to save a target pitch. Empty the cup. Press **Start**, stay quiet until the cue, then pour slowly. Watch the level or have someone check it. Stop independently if needed.

## How it works

The air gap above the liquid acts like an organ pipe closed at one end. Its tone is about `c / (4 × (gap + 0.6 × radius))`, so it rises as the gap shrinks, fastest near the rim.

1. **Listen to the room** for about 0.7 s to learn the noise floor (after a 1 s settle, so a screen reader reading the new screen is not mistaken for the room).
2. **Detect pouring** from the sound level in the 300 Hz to 6 kHz band.
3. **Track the cup's resonance**: a spectral peak that keeps rising. It is followed with a smoothed log-pitch filter, and room tones and the app's own beeps are ignored.
4. **Predict.** Each pitch becomes an air-column length, which shrinks in a straight line for a steady pour. A line fit over the last second predicts when it reaches the stop level. If the tone fades near the rim, the last firm line is carried forward for up to 1.5 s, to give the engine another chance to alert.
5. **Say stop one reaction time early.** Automatic mode adapts to ratings and valid, unmasked observations of the time from alert to end of pouring sound.
6. **Pauses are not the end.** If the pouring sound stops before the alert, Say Bas waits 3 s for the pour to carry on before treating it as finished.

All of it is in `src/engine/`: pure TypeScript with no DOM access, so the same code runs on the phone and in Node for tests and evaluation.

Design choices worth knowing:

- **On-device physics.** Audio analysis needs no network or model download. On a laptop in Node each slice of sound takes well under a millisecond; speed on phones has not been measured yet.
- **Voice processing off.** Phones clean up the microphone for calls, which would erase the cup's tone. Say Bas asks Chrome to turn that off and shows what was actually applied (Test Lab > Sound recorder).
- **The phone hears itself, so Say Bas masks its own sounds.** With echo cancellation off, the speaker leaks into the microphone. Optional progress beeps (off by default) are pitched at 250 Hz, below the 300 to 4000 Hz band where cups ring, and the tracker ignores their harmonics while they play. The start cue, spoken prompts, the spoken stop clip and the stop vibration are masked: the detector ignores those moments.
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
npm ci
npx playwright install chromium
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

## Credits

- Physics background: Bagad, Tapaswi, Snoek and Zisserman, *The Sound of Water: Inferring Physical Properties from Pouring Liquids*, ICASSP 2025 ([project](https://github.com/bpiyush/SoundOfWater)). The idea is credited; no code, data or models are used. That work infers properties after the fact with a trained model; Say Bas predicts the stop live, on the phone, with no model.
- The bilingual demo cue is a trimmed, level-adjusted recording supplied for this project.
- Live stop voice clips ("Bas!" and "Stop!"): generated offline with Kokoro-82M (Apache-2.0, https://huggingface.co/hexgrad/Kokoro-82M) through kokoro-onnx (MIT), voices hm_psi (Hindi; "bas" is the same word in Urdu) and af_bella, then trimmed to about 0.3 s.
- Judge demo voice ("Bas, stop"): recorded by Anas, the developer.
- Judge demo recording: "Pouring water into a glass" by Frontmusic, https://freesound.org/people/Frontmusic/sounds/817350/, CC0 1.0 (public domain). Converted to WAV with FFmpeg; one second of its own quiet ending is played before it.
- Open-source tools (development only; no third-party code ships in the app): Vite (MIT), TypeScript (Apache-2.0), Vitest (MIT), Playwright (Apache-2.0), axe-core and @axe-core/playwright (MPL-2.0), fake-indexeddb (Apache-2.0), ESLint and typescript-eslint (MIT), tsx (MIT), FFmpeg (LGPL/GPL, used offline to convert audio).
- AI assistance from Claude Code and Codex helped implement, test and document the prototype. Product choices included the English interface, the Urdu cue and voice selection, and using real audio for the demo.
- The [development recordings](docs/RECORDINGS.md) are credited individually. The app includes the glass recording, the bilingual demo cue and the generated live cues.

## Licence

MIT for the source code. See `LICENSE`.
