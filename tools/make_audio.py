#!/usr/bin/env python3
"""Synthesize every sound in the game (original audio, no samples or recordings).

  short effects (hits, bounces, net, steps, squeaks, UI)  -> assets/audio/<name>.wav   (exact timing, no codec delay)
  crowd one-shots, ambience loops, music                  -> assets/audio/<name>.m4a   (AAC via macOS afconvert)

Needs numpy (Blender's bundled Python has it) and, for the .m4a files, macOS `afconvert`:
  /Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13 tools/make_audio.py
Loop files start with sound at sample 0 and their exact loop length is written to src/audio_manifest.js, so the
game can find the loop points even when the AAC decoder keeps the encoder's priming silence.
"""
import os, sys, wave, json, subprocess, shutil
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'audio')
TMP = os.path.join(ROOT, 'tools', '.audio_tmp')
SR = 44100
rng = np.random.default_rng(2024)
LOOPS = {}


# ------------------------------------------------------------------ helpers
def t_(dur, sr=SR): return np.arange(int(dur * sr)) / sr
def noise(n): return rng.standard_normal(n)


def spectral(x, gain_fn, sr=SR):
    """Zero-phase filter: multiply the spectrum by gain_fn(freqs)."""
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / sr)
    return np.fft.irfft(X * gain_fn(f), len(x))


def bp(x, fc, q=1.0, sr=SR):
    return spectral(x, lambda f: 1 / (1 + (q * (f / fc - fc / np.maximum(f, 1))) ** 2), sr)


def lp(x, fc, order=2, sr=SR): return spectral(x, lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order)), sr)
def hp(x, fc, order=2, sr=SR): return spectral(x, lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order)), sr)


def mode(f, decay, dur, amp=1.0, sr=SR, phase=0.0):
    t = t_(dur, sr); return amp * np.sin(2 * np.pi * f * t + phase) * np.exp(-t / decay)


def burst(dur, decay, sr=SR):
    t = t_(dur, sr); return noise(len(t)) * np.exp(-t / decay)


def fit(*xs):
    n = max(len(x) for x in xs); out = np.zeros(n)
    for x in xs: out[:len(x)] += x
    return out


def fade(x, a=0.002, r=0.01, sr=SR):
    x = x.copy(); na, nr = int(a * sr), int(r * sr)
    if na: x[:na] *= np.linspace(0, 1, na)
    if nr: x[-nr:] *= np.linspace(1, 0, nr)
    return x


def norm(x, peak=0.9): m = np.max(np.abs(x)) or 1; return x / m * peak


def reverb(x, rt=0.8, mix=0.25, sr=SR, pre=0.012, bright=3000):
    n = int(rt * sr); ir = noise(n) * np.exp(-np.arange(n) / sr / (rt / 6.9)); ir = lp(ir, bright, 1, sr)
    ir = np.concatenate([np.zeros(int(pre * sr)), ir]); ir /= np.sqrt(np.sum(ir ** 2))
    L = len(x) + len(ir); N = 1 << (L - 1).bit_length()
    wet = np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:L]
    return np.concatenate([x, np.zeros(len(ir))]) * (1 - mix) + wet * mix


def write_wav(name, x, sr=SR):
    os.makedirs(OUT, exist_ok=True)
    x = np.atleast_2d(x) if x.ndim == 1 else x.T     # channels x samples
    data = (np.clip(x.T, -1, 1) * 32767).astype('<i2')
    path = os.path.join(OUT, name + '.wav')
    with wave.open(path, 'wb') as w:
        w.setnchannels(data.shape[1] if data.ndim > 1 else 1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(data.tobytes())
    return path


def write_aac(name, x, sr=SR, kbps=96, loop=None):
    """x: mono (n,) or stereo (n, 2)."""
    os.makedirs(TMP, exist_ok=True)
    src = os.path.join(TMP, name + '.wav')
    data = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(src, 'wb') as w:
        w.setnchannels(1 if x.ndim == 1 else 2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(data.tobytes())
    dst = os.path.join(OUT, name + '.m4a')
    while True:   # AAC caps the bit rate by sample rate and channel count: step down until the encoder accepts it
        r = subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(kbps * 1000), src, dst], capture_output=True)
        if r.returncode == 0: break
        if kbps <= 24: raise RuntimeError(r.stderr.decode())
        kbps -= 8
    if loop: LOOPS[name] = loop
    return dst


def loopable(x, xf, sr=SR):
    """Render length L + xf, then crossfade the tail into the head: the result loops seamlessly at length L."""
    n = int(xf * sr); body, tail = x[:-n].copy(), x[-n:]
    k = np.linspace(0, 1, n)
    if body.ndim == 2: k = k[:, None]
    body[:n] = body[:n] * np.sqrt(k) + tail * np.sqrt(1 - k)
    return body


def pan(x, p):   # p -1 .. 1, equal power
    a = (p + 1) * np.pi / 4; return np.stack([x * np.cos(a), x * np.sin(a)], 1)


# ------------------------------------------------------------------ paddle hits
def paddle_hit(kind, jitter):
    j = 1 + jitter
    if kind == 'edge':
        body = fit(mode(520 * j, 0.03, 0.2, 0.9), mode(910 * j, 0.02, 0.2, 0.5), mode(180, 0.025, 0.2, 0.8))
        rattle = bp(burst(0.06, 0.018), 900, 1.2) * 0.5
        return norm(fade(fit(body, rattle, hp(burst(0.004, 0.0012), 2500) * 0.4)), 0.75)
    # v2.0: a 'thock'. One rounded, hollow 'tock' - the ball's cavity ringing against a composite face - at
    # ~520-575 Hz, its pitch dropping ~18% in the first 6 ms, with woodblock-like overtones (x2.42, x3.9) that die
    # fast, a short low thump underneath (~180 Hz) and a soft, low-passed attack instead of a click. No crack, no
    # saturation buzz; ~110 ms. Harder hits: a touch higher, brighter attack and a stronger thump.
    noise(264); noise(882)                 # same draws from the shared RNG as before, so no other sound changes
    hr = np.random.default_rng({'soft': 21, 'med': 22, 'hard': 23}[kind] * 1000 + int(abs(jitter) * 1e5))
    f0, bright, thump = {'soft': (520, 0.7, 0.8), 'med': (545, 1.0, 1.0), 'hard': (575, 1.35, 1.25)}[kind]
    t = t_(0.2)
    def tock(ratio, decay, amp, drop=0.18):   # a mode whose pitch drops at contact (the ball flattening, then recovering)
        f = f0 * j * ratio * (1 + drop * np.exp(-t / 0.006))
        return amp * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay)
    hollow = tock(1.0, 0.026, 1.0) + tock(2.42, 0.009, 0.34 * bright, 0.12) + tock(3.9, 0.005, 0.16 * bright, 0.08)
    low = tock(180 / 545, 0.02, 0.55 * thump, 0.3)
    ta = t_(0.008); attack = lp(hr.standard_normal(len(ta)) * np.exp(-ta / (0.0011 + 0.0005 * (1.35 - bright))), 2600 + 1400 * bright, 2) * 0.6
    x = lp(fit(hollow, low, attack), 3800 + 900 * bright, 2)
    x = hp(x, 90, 2)
    return norm(fade(x, 0.0003, 0.04), {'soft': 0.62, 'med': 0.86, 'hard': 0.97}[kind])


# ------------------------------------------------------------------ ball bounces, net
def bounce(kind, jitter):
    j = 1 + jitter
    if kind == 'court':
        x = fit(mode(820 * j, 0.02, 0.18, 1.0), mode(1460 * j, 0.012, 0.18, 0.45), mode(175, 0.03, 0.18, 0.7), hp(burst(0.004, 0.001), 1800) * 0.35)
        return norm(fade(x, 0.0005, 0.03), 0.7)
    if kind == 'wood':
        x = fit(mode(700 * j, 0.025, 0.4, 0.9), mode(1300 * j, 0.014, 0.4, 0.35), mode(138, 0.09, 0.4, 0.9), hp(burst(0.004, 0.001), 1800) * 0.3)
        return norm(fade(reverb(x, 0.9, 0.22, pre=0.02, bright=2500), 0.0005, 0.08), 0.7)
    # soft (sand, grass): a dull thud
    x = fit(lp(burst(0.09, 0.022), 420) * 1.0, mode(115 * j, 0.03, 0.12, 0.6))
    return norm(fade(x, 0.001, 0.03), 0.45)


def net_hit():
    x = fit(mode(105, 0.06, 0.5, 0.9), bp(burst(0.35, 0.09), 420, 0.7) * 0.8)
    for k in range(6):   # the mesh rattling against itself
        d = int((0.02 + k * 0.035 + rng.uniform(0, 0.01)) * SR); c = hp(burst(0.01, 0.002), 1500) * 0.25 * (1 - k / 7)
        x[d:d + len(c)] += c
    return norm(fade(x, 0.001, 0.08), 0.75)


def net_tape():
    t = t_(0.45)
    wob = np.sin(2 * np.pi * 88 * t) * np.exp(-t / 0.12) * (1 + 0.5 * np.sin(2 * np.pi * 9 * t)) * 0.5
    x = fit(mode(1900, 0.012, 0.3, 0.8), mode(2700, 0.008, 0.3, 0.4), wob, hp(burst(0.004, 0.001), 2500) * 0.4)
    return norm(fade(x, 0.0005, 0.06), 0.65)


# ------------------------------------------------------------------ footsteps, sneaker squeaks
def step(jitter):
    x = fit(lp(burst(0.06, 0.012), 650) * 0.9, mode(95 * (1 + jitter), 0.018, 0.08, 0.6), hp(burst(0.012, 0.003), 3000) * 0.08)
    return norm(fade(x, 0.001, 0.02), 0.35)


def squeak(f0, dur, glide):
    t = t_(dur); f = f0 * (1 + glide * t / dur) * (1 + 0.012 * np.sin(2 * np.pi * 37 * t))
    ph = 2 * np.pi * np.cumsum(f) / SR
    stick = 0.6 + 0.4 * (np.sin(2 * np.pi * 310 * t) > 0)       # stick-slip roughness
    x = (np.sin(ph) + 0.45 * np.sin(2 * ph) + 0.2 * np.sin(3 * ph)) * stick
    env = np.minimum(1, t / 0.015) * np.exp(-np.maximum(0, t - dur * 0.55) / 0.03)
    return norm(fade(hp(x * env, 900), 0.002, 0.02), 0.42)


# ------------------------------------------------------------------ crowds
FORMANTS = {'a': (720, 1240, 2550), 'e': (480, 1900, 2600), 'o': (480, 860, 2450), 'u': (360, 820, 2400)}


def voice(dur, f0, vowel, glide=0.0, sr=22050):
    t = t_(dur, sr); f = f0 * (1 + glide * t / dur) * (1 + 0.02 * np.sin(2 * np.pi * rng.uniform(4, 7) * t))
    ph = 2 * np.pi * np.cumsum(f) / sr
    src = sum(np.sin(k * ph) / k for k in range(1, 18)) + noise(len(t)) * 0.25
    F = FORMANTS[vowel]
    return sum(bp(src, fr * rng.uniform(0.92, 1.08), 3.5, sr) * g for fr, g in zip(F, (1.0, 0.55, 0.25)))


def crowd(kind, dur, n=70, sr=22050):
    out = np.zeros(int(dur * sr))
    for i in range(n):
        if kind == 'cheer': vl, f0, gl, st, ln = rng.choice(['a', 'e', 'o']), rng.uniform(140, 340), rng.uniform(-0.05, 0.25), rng.uniform(0, 0.25), rng.uniform(0.8, 2.2)
        else: vl, f0, gl, st, ln = rng.choice(['o', 'u']), rng.uniform(120, 260), rng.uniform(-0.45, -0.2), rng.uniform(0, 0.15), rng.uniform(0.7, 1.4)
        v = voice(ln, f0, vl, gl, sr); tt = t_(ln, sr)
        env = np.minimum(1, tt / 0.12) * np.exp(-np.maximum(0, tt - ln * 0.5) / (ln * 0.35))
        s = int(st * sr); seg = (v * env)[:len(out) - s]; out[s:s + len(seg)] += seg * rng.uniform(0.4, 1.0)
    bed = lp(noise(len(out)), 1800, 1, sr) * 0.25
    tt = t_(dur, sr); out = out + bed * np.minimum(1, tt / 0.2) * np.exp(-np.maximum(0, tt - dur * 0.45) / (dur * 0.3))
    if kind == 'cheer': out = out + applause(dur, 1.0, sr)
    return out


def applause(dur, density=1.0, sr=22050):
    out = np.zeros(int(dur * sr)); n = int(dur * 260 * density)
    for _ in range(n):
        t0 = rng.uniform(0, dur) * rng.uniform(0.3, 1.0)                 # denser at the start
        c = bp(burst(0.012, 0.0025, sr), rng.uniform(900, 2600), 1.4, sr) * rng.uniform(0.2, 1.0)
        s = int(t0 * sr); seg = c[:len(out) - s]; out[s:s + len(seg)] += seg
    tt = t_(dur, sr)
    return out * np.minimum(1, tt / 0.15) * np.exp(-np.maximum(0, tt - dur * 0.35) / (dur * 0.3))


# ------------------------------------------------------------------ ambience loops (stereo, seamless)
def murmur(dur, sr=22050):
    out = np.zeros((int(dur * sr), 2))
    for _ in range(int(dur * 22)):        # short syllables of distant chatter
        ln = rng.uniform(0.12, 0.4); v = voice(ln, rng.uniform(110, 260), rng.choice(list(FORMANTS)), rng.uniform(-0.1, 0.1), sr)
        tt = t_(ln, sr); v *= np.sin(np.pi * tt / ln) ** 2 * rng.uniform(0.1, 0.35)
        s = int(rng.uniform(0, dur - ln) * sr); out[s:s + len(v)] += pan(v, rng.uniform(-0.9, 0.9))
    bed = lp(noise(len(out)), 220, 2, sr); bed2 = lp(noise(len(out)), 220, 2, sr)   # v1.5.5: was a 900 Hz hiss bed
    return out + np.stack([bed, bed2], 1) * 0.08


def birds(dur, sr=22050):
    out = np.zeros((int(dur * sr), 2))
    for _ in range(int(dur * 0.9)):
        t0 = rng.uniform(0, dur - 1.5); p = rng.uniform(-0.9, 0.9); f0 = rng.uniform(2600, 4600); nn = rng.integers(2, 7)
        for k in range(nn):
            ln = rng.uniform(0.04, 0.12); tt = t_(ln, sr)
            f = f0 * (1 + rng.uniform(-0.25, 0.25)) * (1 + rng.uniform(-0.3, 0.3) * tt / ln) * (1 + 0.04 * np.sin(2 * np.pi * 60 * tt))
            ch = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.sin(np.pi * tt / ln) ** 2 * rng.uniform(0.08, 0.2)
            s = int((t0 + k * rng.uniform(0.07, 0.16)) * sr); out[s:s + len(ch)] += pan(ch, p)
    return out


def wind(dur, fc=900, depth=0.6, sr=22050):
    n = int(dur * sr); tt = t_(dur, sr)
    swell = 1 - depth + depth * (0.5 + 0.5 * np.sin(2 * np.pi * tt / dur * 3 + 1) * np.sin(2 * np.pi * tt / dur * 2))
    return np.stack([lp(noise(n), fc, 1, sr), lp(noise(n), fc, 1, sr)], 1) * swell[:, None]


def waves(dur, sr=22050):
    n = int(dur * sr); tt = t_(dur, sr); out = np.zeros((n, 2))
    period = dur / 3                                                   # 3 waves per loop (loops seamlessly)
    for k in range(3):
        ph = ((tt - k * period) % dur) / period
        env = np.where(ph < 1, np.where(ph < 0.25, (ph / 0.25) ** 2, np.exp(-(ph - 0.25) * 3.2)), 0)
        rush = np.stack([lp(noise(n), 700, 1, sr), lp(noise(n), 700, 1, sr)], 1) * env[:, None] * 0.9
        foam = np.stack([bp(noise(n), 1400, 1.2, sr), bp(noise(n), 1400, 1.2, sr)], 1) * (env * (ph > 0.2))[:, None] * 0.05   # v1.5.5: was hissy
        out += rush + foam
    return out


def gulls(dur, sr=22050):
    out = np.zeros((int(dur * sr), 2))
    for _ in range(int(dur * 0.25)):
        t0 = rng.uniform(0, dur - 1); p = rng.uniform(-0.8, 0.8)
        for k in range(rng.integers(2, 4)):
            ln = rng.uniform(0.18, 0.32); tt = t_(ln, sr); f = 1150 * (1 - 0.35 * tt / ln) * rng.uniform(0.9, 1.1)
            ph = 2 * np.pi * np.cumsum(f) / sr
            c = (np.sin(ph) + 0.6 * np.sin(2 * ph) + 0.3 * np.sin(3 * ph)) * (0.7 + 0.3 * np.sign(np.sin(2 * np.pi * 70 * tt)))
            c = bp(c, 1800, 0.8, sr) * np.sin(np.pi * tt / ln) * 0.12
            s = int((t0 + k * (ln + 0.06)) * sr); out[s:s + len(c)] += pan(c, p)
    return out


def city(dur, sr=22050):
    n = int(dur * sr); tt = t_(dur, sr)
    rumble = np.stack([lp(noise(n), 180, 2, sr), lp(noise(n), 180, 2, sr)], 1) * 0.9
    hum = (np.sin(2 * np.pi * 60 * tt) * 0.06 + np.sin(2 * np.pi * 120 * tt) * 0.03)[:, None] * np.ones((1, 2))
    out = rumble + hum
    for _ in range(int(dur * 0.35)):     # distant cars passing
        ln = rng.uniform(3, 6); t0 = rng.uniform(0, dur - ln); m = t_(ln, sr); s = int(t0 * sr)
        car = bp(noise(len(m)), rng.uniform(250, 500), 0.6, sr) * np.sin(np.pi * m / ln) ** 2 * 0.35
        out[s:s + len(car)] += pan(car, rng.uniform(-1, 1))
    for _ in range(2):                   # a far-off horn
        t0 = rng.uniform(1, dur - 2); ln = rng.uniform(0.25, 0.5); m = t_(ln, sr); f = rng.choice([392, 440, 466])
        h = (np.sign(np.sin(2 * np.pi * f * m)) + np.sign(np.sin(2 * np.pi * f * 1.26 * m))) * np.minimum(1, m / 0.02) * np.minimum(1, (ln - m) / 0.04)
        h = lp(h, 1200, 2, sr) * 0.05; s = int(t0 * sr); out[s:s + len(h)] += pan(h, rng.uniform(-0.7, 0.7))
    return out


def gym_room(dur, sr=22050):
    n = int(dur * sr); tt = t_(dur, sr)
    tone = np.stack([lp(noise(n), 160, 2, sr), lp(noise(n), 160, 2, sr)], 1) * 0.2
    hvac = (np.sin(2 * np.pi * 120 * tt) * 0.03 + lp(noise(n), 2000, 1, sr) * 0.0)[:, None] * np.ones((1, 2))   # v1.5.5: no HVAC hiss
    out = tone + hvac
    for _ in range(int(dur * 0.4)):      # distant squeaks and bounces from other courts, with room echo
        t0 = rng.uniform(0, dur - 1.5); s = int(t0 * sr)
        e = squeak(rng.uniform(2400, 3400), 0.13, rng.uniform(-0.2, 0.3)) if rng.random() < 0.5 else bounce('wood', rng.uniform(-0.05, 0.05))
        e = reverb(e, 1.4, 0.6, pre=0.03, bright=2000)[::2] * 0.12          # 44.1k -> 22.05k
        out[s:s + len(e)] += pan(e[:n - s], rng.uniform(-0.8, 0.8))
    return out


def loop_amb(name, parts, dur=16.0, xf=2.0, sr=22050, gain=0.8, kbps=80):
    total = dur + xf
    x = sum(p(total) for p in parts)
    x = loopable(x, xf, sr); x = x / (np.max(np.abs(x)) or 1) * gain
    write_aac(name, x, sr, kbps, loop=dur)


# ------------------------------------------------------------------ music: original upbeat loop (stereo)
def music(sr=SR):
    bpm = 112; beat = 60 / bpm; bars = 16; L = bars * 4 * beat
    n = int((L + 2.0) * sr); out = np.zeros((n, 2))
    def add(x, at, p=0.0, g=1.0):
        s = int(at * sr) % int(L * sr); x = pan(x, p) * g if x.ndim == 1 else x * g
        e = min(n, s + len(x)); out[s:e] += x[:e - s]
    # progression (C major): C  G  Am F | C  G  F  G   (two passes of 8 bars)
    prog = [(48, 'M'), (55, 'M'), (57, 'm'), (53, 'M'), (48, 'M'), (55, 'M'), (53, 'M'), (55, 'M')] * 2
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    for b, (root, q) in enumerate(prog):
        t0 = b * 4 * beat; third = 3 if q == 'm' else 4
        chord = [root + 12, root + 12 + third, root + 19, root + 24]
        # pad: detuned saws, low-passed, slow attack
        tt = t_(4 * beat + 0.6, sr); env = np.minimum(1, tt / 0.25) * np.minimum(1, (4 * beat + 0.6 - tt) / 0.5)
        pad = sum((2 * ((hz(m) * d * tt) % 1) - 1) for m in chord for d in (0.996, 1.004))
        add(lp(pad * env, 1600, 2, sr) * 0.05, t0, -0.3); add(lp(pad * env, 1600, 2, sr) * 0.05, t0 + 0.012, 0.3)
        # bass: root on 1, 2-and, 3, 4 (sine + soft saw)
        for k, off in enumerate((0, 1.5, 2, 3)):
            ln = beat * (1.4 if k == 0 else 0.9); tb = t_(ln, sr); f = hz(root - 12 + (7 if k == 3 and b % 2 else 0))
            bs = (np.sin(2 * np.pi * f * tb) + 0.3 * lp(2 * ((f * tb) % 1) - 1, 600, 2, sr)) * np.exp(-tb / 0.35) * np.minimum(1, tb / 0.005)
            add(bs * 0.28, t0 + off * beat)
        # plucky arpeggio in 8ths (second half of the loop adds it)
        if b >= 4:
            for k in range(8):
                m = chord[[0, 1, 2, 3, 2, 1, 2, 3][k]] + 12; tp = t_(0.35, sr)
                pl = (np.sin(2 * np.pi * hz(m) * tp) + 0.4 * np.sin(4 * np.pi * hz(m) * tp)) * np.exp(-tp / 0.09)
                add(pl * 0.07, t0 + k * beat / 2, 0.45 if k % 2 else -0.45)
    # drums
    for bt in range(bars * 4):
        at = bt * beat; tk = t_(0.35, sr)
        kick = np.sin(2 * np.pi * np.cumsum(50 + 90 * np.exp(-tk / 0.04)) / sr) * np.exp(-tk / 0.16)
        add(kick * 0.55, at)
        if bt % 4 in (1, 3):
            sn = hp(burst(0.25, 0.07), 1200) * 0.35 + mode(190, 0.05, 0.25, 0.3)
            add(sn * 0.45, at, 0.05)
        for h in (0, 0.5):
            hh = hp(burst(0.06, 0.012 if h == 0 else 0.02), 7000) * (0.13 if h else 0.09)
            add(hh, at + h * beat, 0.25)
        if bt % 16 == 15:                                   # little fill into the next phrase
            for f in (0.25, 0.5, 0.75): add(hp(burst(0.15, 0.04), 900) * 0.18, at + f * beat, -0.1)
    # wrap the tails that ran past the loop end into the start, then cut to exactly L
    Ln = int(L * sr); out[:n - Ln] += out[Ln:]; out = out[:Ln]
    out = out / np.max(np.abs(out)) * 0.85
    write_aac('music_main', out, sr, 128, loop=L)


# ------------------------------------------------------------------ music 2: "Rally Drive" (v1.4, in-match track)
def music_drive(sr=SR):
    """Original 124 BPM A-minor dance/synthwave loop: four-on-the-floor kick, claps, off-beat open hats, a
    pumping octave bass, a sidechained supersaw pad and a hooky square lead in the second half. Own RNG, so
    adding it never changes the other generated sounds."""
    r2 = np.random.default_rng(777)
    nz = lambda k: r2.standard_normal(k)
    bpm = 124; beat = 60 / bpm; bars = 16; L = bars * 4 * beat
    n = int((L + 2.0) * sr); out = np.zeros((n, 2))
    def add(x, at, p=0.0, g=1.0):
        s = int(at * sr) % int(L * sr); x = pan(x, p) * g if x.ndim == 1 else x * g
        e = min(n, s + len(x)); out[s:e] += x[:e - s]
        if s + len(x) > n: pass
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    saw = lambda f, tt: 2 * ((f * tt) % 1) - 1
    sq = lambda f, tt: np.sign(np.sin(2 * np.pi * f * tt))
    # Am F C G | Am F C E  (twice): the E major turnaround lifts back into the top
    prog = [(57, 'm'), (53, 'M'), (48, 'M'), (55, 'M'), (57, 'm'), (53, 'M'), (48, 'M'), (52, 'M')] * 2
    duck = lambda tt: 0.35 + 0.65 * np.minimum(1, ((tt % beat) / (beat * 0.55))) ** 1.5   # sidechain pump on every kick
    for b, (root, q) in enumerate(prog):
        t0 = b * 4 * beat; third = 3 if q == 'm' else 4
        chord = [root + 12, root + 12 + third, root + 19, root + 24]
        # supersaw pad (7 detuned voices), low-passed, pumping against the kick
        tt = t_(4 * beat + 0.4, sr); env = np.minimum(1, tt / 0.05) * np.minimum(1, (4 * beat + 0.4 - tt) / 0.35)
        pad = sum(saw(hz(m) * (1 + dt), tt) for m in chord for dt in (-0.012, -0.007, -0.003, 0, 0.003, 0.007, 0.012))
        pad = lp(pad, 2200 if b % 8 >= 4 else 1500, 2, sr) * env * duck(tt)
        add(pad * 0.018, t0, -0.35); add(pad * 0.018, t0 + 0.009, 0.35)
        # bass: 8th-note octave pump (root, root+12), plucky
        for k in range(8):
            tb = t_(beat * 0.48, sr); f = hz(root - 12 + (12 if k % 2 else 0))
            bs = (0.7 * np.sin(2 * np.pi * f * tb) + 0.5 * lp(saw(f, tb), 900, 2, sr)) * np.exp(-tb / 0.16) * np.minimum(1, tb / 0.004)
            add(bs * 0.19, t0 + k * beat / 2)
        # lead hook (bars 9-16): a 2-bar call-and-answer motif over the chord tones
        if b >= 8:
            motif = [(0, 0, 0.5), (0.5, 2, 0.5), (1, 3, 0.75), (2, 2, 0.5), (2.5, 1, 0.5), (3, 0, 1.0)] if b % 2 == 0 else \
                    [(0, 3, 0.5), (0.5, 2, 0.25), (0.75, 3, 0.75), (1.5, 2, 0.5), (2, 1, 1.0), (3.25, 2, 0.75)]
            for at, idx, ln in motif:
                m = chord[idx] + 12; tl = t_(ln * beat + 0.15, sr)
                vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * tl) * np.minimum(1, tl / 0.2)
                ld = lp(0.6 * sq(hz(m) * vib, tl) + 0.4 * saw(hz(m) * 1.003 * vib, tl), 3200, 2, sr)
                ld *= np.minimum(1, tl / 0.01) * np.minimum(1, np.maximum(0, (ln * beat + 0.15 - tl)) / 0.12)
                add(reverb(ld, 0.9, 0.25) * 0.06, t0 + at * beat, 0.15)
        # sparkle arpeggio in 16ths on bars 5-8 and 13-16
        if b % 8 >= 4:
            for k in range(16):
                m = chord[[0, 2, 1, 3][k % 4]] + 24; tp = t_(0.18, sr)
                pl = np.sin(2 * np.pi * hz(m) * tp) * np.exp(-tp / 0.05)
                add(pl * 0.035, t0 + k * beat / 4, 0.6 if k % 2 else -0.6)
    # drums
    for bt in range(bars * 4):
        at = bt * beat; tk = t_(0.4, sr)
        kick = np.sin(2 * np.pi * np.cumsum(45 + 110 * np.exp(-tk / 0.03)) / sr) * np.exp(-tk / 0.2)
        add(np.tanh(kick * 1.4) * 0.36, at)
        if bt % 4 in (1, 3):   # clap: three quick noise bursts + a short tail
            cl = np.zeros(int(0.3 * sr))
            for j, dt in enumerate((0, 0.011, 0.022)):
                s0 = int(dt * sr); tc = t_(0.3 - dt, sr); cl[s0:s0 + len(tc)] += nz(len(tc)) * np.exp(-tc / (0.008 if j < 2 else 0.06))
            add(bp(cl, 1400, 1.2) * 0.5, at, -0.05)
        th = t_(0.12, sr)
        add(hp(nz(len(th)) * np.exp(-th / 0.035), 6500) * 0.12, at + beat / 2, 0.3)          # open hat on the off-beat
        for q in (0.25, 0.75):
            tq = t_(0.04, sr); add(hp(nz(len(tq)) * np.exp(-tq / 0.008), 8000) * 0.06, at + q * beat, -0.3)
        if bt % 32 == 31:   # riser into the second half / the loop point
            tr = t_(beat, sr); add(hp(nz(len(tr)) * (tr / beat) ** 2, 2500) * 0.12, at)
    Ln = int(L * sr); out[:n - Ln] += out[Ln:]; out = out[:Ln]
    out = np.tanh(out / np.max(np.abs(out)) * 1.2) / np.tanh(1.2) * 0.85                    # gentle glue
    out *= 10 ** (-17.5 / 20) / np.sqrt((out ** 2).mean())                                   # same loudness as track 1
    write_aac('music_drive', out, sr, 128, loop=L)


# ------------------------------------------------------------------ UI / point
def chime(notes, dur=0.9, bright=1.0):
    out = np.zeros(int((dur + 0.4) * SR))
    for i, m in enumerate(notes):
        f = 440 * 2 ** ((m - 69) / 12); tt = t_(dur, SR)
        fm = np.sin(2 * np.pi * f * tt + 1.8 * bright * np.exp(-tt / 0.15) * np.sin(2 * np.pi * f * 3.5 * tt)) * np.exp(-tt / 0.35)
        s = int(i * 0.09 * SR); out[s:s + len(fm)] += fm * 0.5
    return norm(fade(reverb(out, 0.7, 0.2), 0.001, 0.1), 0.5)


def write_hits():
    for k, kind in enumerate(('soft', 'med', 'hard')):
        for v in range(2): write_wav('hit_%s_%d' % (kind, v), paddle_hit(kind, rng.uniform(-0.04, 0.04)))
    write_wav('hit_edge', paddle_hit('edge', 0))


def main():
    if '--hits' in sys.argv:   # just the paddle hits (same random draws as a full run, so they match it exactly)
        write_hits(); print('wrote the hit sounds'); return
    if os.path.isdir(TMP): shutil.rmtree(TMP)
    write_hits()
    for kind in ('court', 'wood', 'soft'):
        for v in range(2): write_wav('bounce_%s_%d' % (kind, v), bounce(kind, rng.uniform(-0.05, 0.05)))
    write_wav('net', net_hit()); write_wav('net_tape', net_tape())
    for v in range(3): write_wav('step_%d' % v, step(rng.uniform(-0.15, 0.15)))
    for v, (f0, d, g) in enumerate(((2900, 0.16, 0.18), (3300, 0.12, -0.12), (2500, 0.2, 0.25))): write_wav('squeak_%d' % v, squeak(f0, d, g))
    write_wav('point_win', chime([72, 76, 79])); write_wav('point_lose', chime([67, 63], 0.8, 0.5)); write_wav('ui_click', norm(fade(fit(mode(2200, 0.008, 0.05), hp(burst(0.003, 0.001), 3000) * 0.3)), 0.35))
    write_aac('crowd_cheer', norm(crowd('cheer', 4.0, 80), 0.9), 22050, 80)
    write_aac('crowd_aww', norm(crowd('aww', 2.4, 50), 0.8), 22050, 64)
    write_aac('crowd_clap', norm(applause(3.0, 0.5), 0.8), 22050, 64)
    loop_amb('amb_stadium', [murmur])
    # v1.5.5: the wind layers read as static: muted (still generated, so the RNG sequence is unchanged)
    loop_amb('amb_park', [lambda d: wind(d, 900, 0.5) * 0.0, birds])
    loop_amb('amb_beach', [waves, lambda d: wind(d, 700, 0.6) * 0.0, gulls])
    loop_amb('amb_rooftop', [city, lambda d: wind(d, 1200, 0.4) * 0.0])
    loop_amb('amb_gym', [gym_room])
    music()
    music_drive()
    shutil.rmtree(TMP, ignore_errors=True)
    with open(os.path.join(ROOT, 'src', 'audio_manifest.js'), 'w') as f:
        f.write('// GENERATED by tools/make_audio.py: exact loop lengths (seconds) of the looping audio files.\n')
        f.write('const AUDIO_LOOPS = %s;\n' % json.dumps({k: round(v, 6) for k, v in LOOPS.items()}))
    tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if not f.startswith('.'))
    print('audio: %d files, %.0f KB' % (len([f for f in os.listdir(OUT) if not f.startswith('.')]), tot / 1024))


if __name__ == '__main__':
    main()
