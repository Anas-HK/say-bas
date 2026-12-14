# Does the alert move when the sample rate changes?

On [Freesound 168868](https://freesound.org/s/168868/), the same signal originally produced an alert at 0.44 s at 44.1 kHz and 5.54 s at 48 kHz. After standardizing analysis at 48 kHz and checking for a sustained rise, it triggered at 5.43 s at all three rates.

**There are still failures.** The revised engine never triggered on 414077, 539949 or 411438. Clip 461210 still shifted by more than seven seconds, and 441420 only triggered at 32 kHz. Repeating a decision is different from making a correct one. These clips have no measured water heights, and a missing alert may also mean the tone never crossed the chosen target.

## Method

This is a development check on a hand-selected subset of 15 Freesound previews. The first twelve showed rising bands in a spectrogram, with targets chosen visually. The last three were additional checks at the default target. These are the same clips used during tuning, so they cannot establish general accuracy.

FFmpeg decoded each preview to mono 16-bit PCM at each rate. We prepended one second of digital silence for calibration, ran the engine at normal sensitivity and 0.6 s reaction time, then subtracted the added second. These conditions differ from a live room and from the in-app demo, which starts with the recording’s own background noise. All times refer to the first alert in the original preview, rounded to hundredths of a second.

Each cell lists **48 / 44.1 / 32 kHz**, in that order. A dash means no alert.

| Freesound ID | Target (Hz) | Before, seconds (1cd354c) | Revised, seconds |
|---|---:|---|---|
| [168868](https://freesound.org/people/DSPena/sounds/168868/) | 1100 | 5.54 / 0.44 / 1.66 | 5.43 / 5.43 / 5.43 |
| [266321](https://freesound.org/people/PhilllChabbb/sounds/266321/) | 1400 | 8.81 / 8.76 / - | 8.32 / 8.32 / 8.32 |
| [344595](https://freesound.org/people/kmyers1316/sounds/344595/) | 1200 | 2.35 / 0.42 / 0.42 | 2.82 / 2.82 / 2.82 |
| [365526](https://freesound.org/people/Caitlin_100/sounds/365526/) | 1400 | 3.48 / 2.53 / 2.54 | 6.40 / 6.42 / 6.57 |
| [406068](https://freesound.org/people/Anthousai/sounds/406068/) | 1000 | 0.47 / 0.42 / 0.42 | 4.01 / 4.01 / 4.01 |
| [414077](https://freesound.org/people/Black_River_Phonogram/sounds/414077/) | 1550 | 6.11 / 8.60 / 6.15 | - / - / - |
| [423493](https://freesound.org/people/swordofkings128/sounds/423493/) | 1050 | 2.91 / 2.94 / 0.54 | 2.86 / 2.86 / 2.86 |
| [426633](https://freesound.org/people/mrh4hn/sounds/426633/) | 950 | 0.41 / 0.42 / 0.42 | 4.14 / 4.14 / 4.14 |
| [535960](https://freesound.org/people/pbimal/sounds/535960/) | 1450 | 0.41 / 0.42 / 3.91 | 3.43 / 3.43 / 3.43 |
| [539949](https://freesound.org/people/AdrianoAnjos/sounds/539949/) | 1600 | 3.31 / 3.49 / 2.82 | - / - / - |
| [817350](https://freesound.org/people/Frontmusic/sounds/817350/) | 1400 | 3.60 / 6.41 / 0.46 | 5.34 / 5.34 / 5.34 |
| [835826](https://freesound.org/people/BogumilaMerc/sounds/835826/) | 1500 | 3.29 / 3.41 / - | 2.54 / 2.54 / 2.54 |
| [411438](https://freesound.org/people/edschaefer/sounds/411438/) | 1850 | 0.75 / 5.61 / 0.70 | - / - / - |
| [461210](https://freesound.org/people/15GPanskaSupsakPatrik/sounds/461210/) | 1850 | 2.21 / 5.66 / 0.46 | 15.93 / 15.93 / 8.51 |
| [441420](https://freesound.org/people/karinalarasart/sounds/441420/) | 1850 | 3.79 / 3.79 / 3.83 | - / - / 4.67 |

## Reproduce the revised column

Install FFmpeg and the project dependencies, then run `npx tsx tools/recording-check.ts`. This optional command fetches the linked previews from the Freesound CDN. It stores no audio and sends no microphone data. The app and automated tests never download this set. Third-party availability and preview encodings can change.
