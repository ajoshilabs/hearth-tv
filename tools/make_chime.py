#!/usr/bin/env python3
"""Generate the chime played before speech: two soft bell notes.

Standard library only (wave, math, struct). No randomness, so every run
writes byte-identical output.

Writes tv-home/android/app/src/main/assets/chime.wav
  44100 Hz, 16-bit, mono, 1.3 s.
"""
import math
import os
import struct
import wave

RATE = 44100
SECONDS = 1.3
PEAK = 0.70            # loudest sample as a fraction of full scale (headroom)
ATTACK = 0.008         # seconds, linear fast attack
HALF_LIFE = 0.25       # seconds, exponential decay
TAPER_START = 1.0      # seconds, cosine fade begins
SILENT_BY = 1.2        # seconds, both notes are silent from here
END_FADE = 0.005       # seconds, short fade so the file cannot click
NOTES = ((880.0, 0.0), (1320.0, 0.18))  # (frequency Hz, start seconds)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(
    HERE, "..", "tv-home", "android", "app", "src", "main", "assets", "chime.wav"))


def taper(t):
    """1 until TAPER_START, then a cosine ramp to 0 at SILENT_BY, then 0."""
    if t <= TAPER_START:
        return 1.0
    if t >= SILENT_BY:
        return 0.0
    x = (t - TAPER_START) / (SILENT_BY - TAPER_START)
    return 0.5 + 0.5 * math.cos(math.pi * x)


def note_value(freq, start, t):
    tn = t - start
    if tn < 0.0:
        return 0.0
    attack = min(1.0, tn / ATTACK)
    decay = 0.5 ** (tn / HALF_LIFE)
    return attack * decay * math.sin(2.0 * math.pi * freq * tn) * taper(t)


def build():
    n = int(round(SECONDS * RATE))
    mix = []
    for i in range(n):
        t = i / RATE
        mix.append(sum(note_value(f, s, t) for f, s in NOTES))

    fade_n = int(round(END_FADE * RATE))
    for k in range(fade_n):
        i = n - fade_n + k
        mix[i] *= (fade_n - k) / fade_n  # ramps to 0 at the last sample

    peak = max(abs(v) for v in mix)
    scale = PEAK * 32767.0 / peak
    return [int(round(v * scale)) for v in mix]


def main():
    samples = build()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    data = struct.pack("<%dh" % len(samples), *samples)
    with wave.open(OUT, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(data)
    print("wrote %s (%d bytes, %.3f s, peak %d)" % (
        OUT, os.path.getsize(OUT), len(samples) / RATE, max(abs(s) for s in samples)))


if __name__ == "__main__":
    main()
