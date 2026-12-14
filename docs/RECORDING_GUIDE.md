# Recording real pours for the dataset

These recordings turn the synthetic numbers into real ones. Each takes about a minute. Aim for **10 recordings first** (enough to check the idea works on your phone), then about **40 in total**.

## What you need

- Your Android phone with Say Bas open in Chrome (the deployed HTTPS link; the microphone does not work on plain `http://`).
- 4 or 5 cups: ceramic mug, glass, steel glass, paper cup, chai cup.
- A jug or bottle of water, a kettle for hot water, a ruler, a towel.

## Setup, every time

1. Put the phone flat on the counter, about a hand's width (8 to 10 cm) from the cup, with its **bottom edge (the microphone) pointing at the cup**.
2. Same position every time. Take one photo of the setup (no faces) for the Devpost gallery.
3. Turn off fans and TV for the "quiet" recordings. For "noisy" ones, leave a kitchen fan or tap running.

## Recording one pour

1. Open **Test Lab > Sound recorder**.
2. Choose the cup, cold or hot, quiet or noisy, and the take number. The file name is built from these.
3. Press **Start recording**. Stay quiet until you hear the beep (about 2 seconds).
4. Pour a steady stream **with your eyes open**, and stop about 1 to 2 cm below the rim.
5. Press **Stop and save WAV**. The phone downloads a file such as `20261214_ceramic-mug_cold_quiet_01.wav`.
6. Measure the gap from the water surface to the rim with the ruler, in cm, and write it down at once.
7. Empty the cup and repeat.

Watch the green line on the sound picture. If it rises steadily while you pour, the cup is being heard. If there is no green line, move the phone closer.

## Which recordings to make

| Cup | Cold, quiet | Hot, quiet | Cold, noisy | Of these, role "teach" |
|---|---|---|---|---|
| Ceramic mug | 4 | 2 | 2 | 1 |
| Glass | 4 | 2 | 2 | 1 |
| Steel glass | 4 | 2 | 2 | 1 |
| Paper cup | 3 | 1 | 1 | 1 |
| Chai cup | 4 | 2 | 1 | 1 |

For each cup, one cold, quiet recording poured to your **preferred** level is the "teach" recording. All the others are "test" recordings.

Hot water: let it cool off the boil, pour slowly, keep hands clear and the cup on a towel.

## Getting the files onto the computer

1. Copy the WAV files from the phone's Downloads folder to `data/pours/` in the project (USB cable, Google Drive, or email to yourself).
2. Add one line per file to `data/pours/ground-truth.csv`:

```
file,cup,cup_diameter_cm,cup_height_cm,temp,room,role,final_gap_cm,tester,notes
20261214_ceramic-mug_cold_quiet_01.wav,blue-mug,8.0,9.5,cold,quiet,teach,1.6,me-open,
20261214_ceramic-mug_cold_quiet_02.wav,blue-mug,8.0,9.5,cold,quiet,test,1.2,me-open,
```

- `cup` is your own short id, the same for every recording of the same cup.
- `cup_diameter_cm` is the inside width at the rim.

3. Run `npm run eval -- --plot`. The tables in `docs/EVALUATION.md` update, and `eval/report.html` shows a plot of every recording.

## Replacing the judge demo with your own pour

Pick your clearest cold, quiet test recording (steady green line, ending near the rim), then:

```bash
# Mono 16-bit at the phone's own rate. The demo runs at the file's rate, so it hears exactly what the phone heard.
ffmpeg -i data/pours/YOUR_FILE.wav -ac 1 -ar 48000 -c:a pcm_s16le public/demo/pour.wav
```

Then edit `public/demo/demo.json`:

```json
{
  "file": "pour.wav",
  "label": "Real recording: cold water into a ceramic mug, recorded on [TO FILL: phone model]",
  "synthetic": false,
  "targetHz": 1850,
  "reactionSec": 0.6,
  "reachedTargetSec": null,
  "reachedTargetSource": "estimated afterwards from the whole recording",
  "description": "[TO FILL: one sentence about the cup and the room]"
}
```

For `reachedTargetSec`, run `npm run eval -- --plot`, open `eval/report.html`, and read the "crossing" time for that file at the default target. Or leave it `null` and the demo simply reports when Say Bas said stop. Use a `targetHz` that the recording actually passes; 1850 suits a pour that ends within about 2 cm of the rim of a typical mug.

Commit and push. `npm run synth` will not overwrite a demo marked `"synthetic": false`.
