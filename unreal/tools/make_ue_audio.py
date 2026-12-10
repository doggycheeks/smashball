#!/usr/bin/env python3
"""Sounds made only for the Unreal port (pure Python, no numpy), written next to the exported ones in
unreal/assets/ue/audio. export_assets.py runs it; it can also be run on its own.

amb_crowd.wav  the stadium / Wimbledon crowd bed: a soft, warm hubbub (filtered noise with slow swells, stereo, 16 s,
               loops seamlessly). The browser's amb_stadium is made of synthetic voice syllables (make_audio.murmur),
               which in Unreal read as creepy "talking that isn't talking" (owner, Dec 2026), so the port uses this.
"""
import math
import os
import random
import struct
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'assets', 'ue', 'audio'))
SR = 22050


def lowpass(x, fc, passes=2):
    a = 1 - math.exp(-2 * math.pi * fc / SR)
    for _ in range(passes):
        y, v = [0.0] * len(x), 0.0
        for i, s in enumerate(x):
            v += a * (s - v); y[i] = v
        x = y
    return x


def highpass(x, fc):
    lo = lowpass(x, fc, 1)
    return [s - l for s, l in zip(x, lo)]


def crowd_bed(dur=16.0, seed=7):
    rng = random.Random(seed)
    n, fade = int(dur * SR), int(1.5 * SR)
    chans = []
    for ch in range(2):
        raw = [rng.uniform(-1, 1) for _ in range(n + fade)]
        body = highpass(lowpass(raw, 520), 70)          # warm rumble of a big room of people, no syllables
        air = lowpass(highpass(raw[::-1], 900), 2400, 1)   # a little brightness so it isn't just a hum
        sig = [b + a * 0.12 for b, a in zip(body, air)]
        # slow swells (periods that divide the loop length, so they repeat seamlessly)
        ph = [rng.uniform(0, 2 * math.pi) for _ in range(3)]
        out = []
        for i, s in enumerate(sig):
            t = i / SR
            env = 1 + 0.18 * math.sin(2 * math.pi * t / dur * 2 + ph[0]) + 0.1 * math.sin(2 * math.pi * t / dur * 5 + ph[1]) \
                + 0.06 * math.sin(2 * math.pi * t / dur * 11 + ph[2])
            out.append(s * env)
        # seamless loop: the extra tail is cross-faded over the head
        loop = out[:n]
        for i in range(fade):
            w = i / fade
            loop[i] = loop[i] * w + out[n + i] * (1 - w)
        chans.append(loop)
    peak = max(max(abs(v) for v in c) for c in chans)
    g = 0.5 / peak
    return [[v * g for v in c] for c in chans]


def write_wav(path, chans):
    with wave.open(path, 'wb') as w:
        w.setnchannels(len(chans)); w.setsampwidth(2); w.setframerate(SR)
        frames = bytearray()
        for i in range(len(chans[0])):
            for c in chans:
                frames += struct.pack('<h', int(max(-1, min(1, c[i])) * 32767))
        w.writeframes(bytes(frames))


def main():
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, 'amb_crowd.wav')
    write_wav(p, crowd_bed())
    print('audio  amb_crowd.wav (Unreal only: voice-free crowd bed)')


if __name__ == '__main__':
    main()
