"""Makes the stop-word clips public/sounds/bas.wav and public/sounds/stop.wav.

They were generated offline on 15 Dec 2026 with the open Kokoro-82M voice model (Apache-2.0,
https://huggingface.co/hexgrad/Kokoro-82M) through kokoro-onnx (MIT). Nothing here runs in the app.

    pip install kokoro-onnx soundfile scipy
    # model files from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
    python tools/make_voices.py kokoro-v1.0.onnx voices-v1.0.bin

Each clip is cut to about 0.3 s: the app ignores the microphone while it speaks, so a longer clip
would hide more of the person's reaction (see src/audio/feedback.ts).
"""
import sys
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt
from kokoro_onnx import Kokoro

CLIPS = [  # file, text, voice, language, speed, word
    ('public/sounds/bas.wav', 'बस!', 'hm_psi', 'hi', 1.35, 'bas'),  # "bas" is the same word in Hindi and Urdu
    ('public/sounds/stop.wav', 'Stop!', 'af_bella', 'en-us', 1.35, 'stop'),
]


def env_db(x, sr):
    w = int(0.005 * sr)
    e = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same'))
    return 20 * np.log10(e / (e.max() + 1e-12) + 1e-9)


def tidy(x, sr, word):
    x = x.astype(np.float64)
    low = sosfiltfilt(butter(4, 900, 'low', fs=sr, output='sos'), x)
    on = env_db(low, sr) > -14  # the vowel: strong low-frequency energy
    v0 = int(np.argmax(on))
    v1, gap = v0, 0
    for i in range(v0, len(on)):  # first unbroken stretch (gaps under 15 ms allowed)
        if on[i]:
            v1, gap = i, 0
        else:
            gap += 1
            if gap > 0.015 * sr:
                break
    if word == 'bas':
        a, b = v0 - int(0.035 * sr), v1 + int(0.075 * sr)  # a little voiced "b", a short "s"
    else:
        a, b = v0 - int(0.085 * sr), v1 + int(0.085 * sr)  # the end of the "s", the closure and "p"
    y = x[max(0, a):min(len(x), b)].copy()
    fi, fo = int(0.004 * sr), int((0.035 if word == 'bas' else 0.012) * sr)
    y[:fi] *= np.linspace(0, 1, fi)
    y[-fo:] *= np.linspace(1, 0, fo)
    return y * (0.89 / np.abs(y).max())


def main(model, voices):
    k = Kokoro(model, voices)
    for path, text, voice, lang, speed, word in CLIPS:
        x, sr = k.create(text, voice=voice, speed=speed, lang=lang)
        y = tidy(x, sr, word)
        sf.write(path, y, sr, subtype='PCM_16')
        print(f'{path}: {len(y) / sr:.3f} s')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
