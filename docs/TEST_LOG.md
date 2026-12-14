# Test log

The evidence below comes from automated tests, synthetic audio and third-party recordings. **No blind or low-vision user has tested Say Bas yet.** Physical phone and participant results are pending.

## Part 1: Development on synthetic pours (before any real recording)

Each of these was found by a test or a review and changed the code. The numbers are from synthetic pours (`tools/synth.ts`) and say nothing about real cups. Numbers marked *reproducible* can be regenerated with `npm run eval` or `npm run stress`; the others were measured during development on code that was replaced before the first commit, so they cannot be regenerated from this repository.

### 1. The tracker chased noise

**What broke.** The first tracker took peaks from single 43 ms frames. In pouring noise, a single frame has random bumps as tall as the cup's resonance, so the tracker jumped between noise peaks, lost the cup for most of the pour and said stop seconds too early (measured during development, not reproducible).

**What changed.** The spectrum is now averaged over about 30 ms before peaks are picked. The tracker follows a smoothed log-pitch with its rising rate (an alpha-beta filter), with a narrow window around the predicted pitch. On the 8 synthetic evaluation pours it now follows the cup for a median 97% of the pour (*reproducible*, `npm run eval`).

### 2. v1 said stop at the right pitch, but too late for a person

**What broke.** v1 said stop the moment the pitch reached the stop pitch. A person then needs about half a second to stop pouring. On the 8 synthetic pours, v1 alerted a median of 631 ms late against the ideal moment, which leaves the cup about 8 mm fuller than intended (*reproducible*).

**What changed (v2).** Each pitch is converted to the length of the air column. For a straight-sided cup that length shrinks in a straight line, so a line fitted to the last second predicts when it reaches the stop level. Say Bas now speaks one reaction time early. On the same 8 pours: median 43 ms late (0.6 mm too full), median absolute error 45 ms, 7 of 8 within 150 ms, worst 2.0 mm from the level (*reproducible*). When the acoustic end is clear, the app can learn from the time between the alert and that end (Settings > When to say stop).

### 3. Hearing itself

**Design.** With echo cancellation off, the phone's microphone hears its own speaker. Progress beeps are pitched at 250 Hz, below the 300 to 4000 Hz band where cups ring. The tracker ignores 250 Hz harmonics while a beep may be audible. A synthetic pour with distorted beeps mixed in still stops within 3 mm.

**What broke.** The spoken "Stop!" itself kept the microphone loud, so the end of the pour (and the person's reaction time) was measured late.

**What changed.** While Say Bas is speaking, the detector ignores those frames. If the pour ended under the voice, it records the middle of that span and marks the time as an estimate. The voice clip was trimmed to 0.29 s. On 15 December the robotic Windows voice was replaced with natural ones ("Bas!" 0.27 s, "Stop!" 0.32 s), kept just as short for the same reason.

### 4. Offline mode failed on the second visit

**What broke.** A browser test turned the network off and reloaded. The page shell loaded, but the script and styles did not. The cached copies carried a `Vary` header that did not match the browser's request.

**What changed.** The service worker now matches cached files with `ignoreVary`. The same test now passes, including the demo recording.

### 5. A small known delay

The 30 ms spectrum averaging means the engine hears the cup slightly late. The prediction adds 30 ms to the reaction time, which brought the median v2 error on synthetic pours closer to zero (measured during development, not reproducible).

### 6. The sound picture was hard to read

**What broke.** On a screenshot of a pour, the spectrogram was a wall of orange. Colour followed absolute loudness, which depends on mic gain. A line kept rising through silence after the pour ended, because the tracker coasted on its last rate.

**What changed.** Each column is now scaled to its own median level, so the cup tone stands out. The display hides the estimate when no peak has matched for 150 ms. The picture also scrolls at a fixed 80 pixels per second of sound, about 4 s on a phone screen.

### 7. An audit before the first phone test found three ways a real pour could go wrong

A full review of the code (with an AI assistant) on 15 December asked: what happens in a real kitchen that the 8 evaluation pours never do? New stress tests (`npm run stress`, synthetic) answered it, first on the old engine, then on the fixed one. All numbers *reproducible*: `npm run stress` for after, `npm run stress -- --before` for before (the old engine is kept in `tools/before-audit/`). See `docs/EVALUATION.md`.

| Situation | Before the audit | After |
|---|---|---|
| The person pauses mid-pour, then carries on | Stop missed in 24 of 24 pours: the first pause ended the session, so the rest of the pour was not watched | Stop said in 24 of 24, worst 0.8 mm too full |
| The cup tone fades shortly before the stop (a wide cup near the rim) | Stop missed in 1 of 48; 17 of 48 more than 4 mm too full (worst 14.3 mm) | Stop said in 48 of 48; 2 more than 4 mm too full (worst 5.1 mm) |
| The person stops 0.5 to 0.9 s after "Stop!" | "STOP POURING" wrongly repeated in 24 of 24, with a long vibration | Repeated in 0 of 24 |

**What changed.**

- A pause before the alert no longer ends the pour. Say Bas waits 3 s for the pour to carry on, and re-fits the fill line from scratch after it (the level did not move during the pause). Teaching uses the same rule, so a pause to check the level with a finger is fine.
- The fill line measured while the cup tone was firmly tracked is remembered. If the tone fades or the tracker drifts onto splash noise, that line is carried forward for up to 1.5 s, and the earlier of the two estimates wins: stopping a little short is safe, overflowing a hot drink is not.
- The engine suppresses new alerts during detected pauses, quiet frames and voice masks.
- "STOP POURING" is repeated only if the pouring sound has carried on, unbroken, for 0.6 s, at least 1.2 s after the alert. The old rule fired whenever the detector had not yet confirmed the end of the pour, which takes 0.5 s of quiet. The stop vibration is now one short pulse and is masked, so its rattle cannot look like pouring.

**Found by reading the code (not yet tried on a phone):**

- **TalkBack's voice reached the microphone.** Every status change ("Listening to the room", "Pour now", "Keep pouring", "STOP") went to the screen reader. TalkBack speaks through the same speaker, with echo cancellation off, so its voice could be taken for a pour (ending the session before any water was poured), and its "STOP" after the alert could stretch the measured reaction time and trigger repeat alarms. Now the screen reader stays quiet while the microphone listens; Say Bas speaks the few prompts that matter in its own masked voice. A browser test checks that nothing is sent to the screen reader while listening.
- **A lost speech-end event could leave the app deaf.** The "app is speaking" flag was cleared only by the speech end event, which some phones never fire. It now has a hard time limit.
- **Leaving the pour screen while the microphone was opening left it on.** The session now releases the microphone, audio and screen wake lock in that case.

The review also fixed smaller interface faults: the skip link opened Home (and ended a pour), "Pour again" ignored what the last pour taught, focus was lost after most buttons, ratings added up when tapped twice, the recorder's hidden buttons were visible, every focused control was drawn as an oval, and the demo could play twice at once.

---

## Part 2. Recorded sound and false alerts

### One recording, three sample rates

Changing the input rate moved some alerts by seconds. A single sharp peak could outweigh the broader resonance of the glass. Analysis now uses a 48 kHz clock, averages adjacent frequency bins, and considers peak strength as well as prominence. It discards old fit data when the tracker acquires a new tone. The [15-recording comparison](RECORDINGS.md) includes failures.

### What if there is no cup?

Five of eight seeded synthetic noise bursts triggered a stop during development. A sparse sequence of unrelated peaks could still look like a rise. The engine now requires a sustained rise and either enough coverage across the pour or a dense recent fit. All eight noise cases and two stationary tones passed in `tests/unit/robustness.test.ts`. This small suite cannot establish the false alarm rate in a kitchen.

### Demo comparison

Two engine instances analyse the same audio as it plays. Only the predictive one produces feedback. A captured Chromium run on the included real recording gave a 235 ms difference at 0.6 s and 491 ms at 1.0 s. These are software event times, with no correction for speaker latency. The glass was never measured.

## Part 3. Physical validation still needed

Use the [cold-water protocol](RECORDING_GUIDE.md) and [TalkBack checklist](TALKBACK_CHECKLIST.md). Record the phone model, actual microphone constraints, cup dimensions, independent ruler readings, missed alerts, false alerts and every overflow. Keep simulated audio separate. Obtain consent before documenting a participant’s experience. A sighted self-test cannot stand in for a study with blind users.
