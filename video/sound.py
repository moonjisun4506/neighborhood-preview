#!/usr/bin/env python3
"""
video/sound.py : 설명 영상에 잔잔한 배경 음악과 효과음을 입혀요.

  - 음악과 효과음은 이 파일이 숫자로 직접 만들어요.
    내려받은 음원이 하나도 없어서 저작권 걱정이 없어요.
  - record.js가 영상을 다 찍으면 자동으로 불러요. 따로 돌릴 때는 (저장소 맨 위 폴더에서)
        python3 video/sound.py video/out/miriboki-zip.mp4
    영상 옆의 -sound.json (언제 무슨 소리를 낼지 적힌 목록)을 읽어서 영상에 소리를 넣어요.
  - 음악이나 효과음만 바꾸고 싶으면 이 파일만 고치고 다시 돌리면 돼요. (영상을 다시 찍지 않아도 돼요)

소리 종류 (record.js가 적어 줘요)
  tap      버튼 누름: 짧고 부드러운 '톡'
  key      글자 입력: 작은 '틱'
  ring     강조 테두리: 아주 작은 '삑'
  ding     AI 답변이 도착했을 때: '띠링'
  success  저장·비교 완료: '띠리링'
  whoosh   장면 바뀜: '슉'
  pop      통통 튀는 '뽁' (지금은 쓰지 않아요)
  swish    카메라가 휙 움직일 때: 작은 '슉'
  chime    로고가 나올 때: 맑은 종소리

필요한 것: Python 3, numpy, ffmpeg
"""
import json
import os
import re
import subprocess
import sys
import tempfile

import numpy as np

SR = 48000                         # 1초에 48000번 (영상용 표준)
MUSIC_DB = -4.0                    # 배경 음악 크기 (dB). 0이 처음 크기, 낮출수록 작아져요. 효과음 크기는 그대로예요
rng = np.random.default_rng(7)     # 늘 같은 소리가 나게 고정


# ====================================================================
# 1. 도구
# ====================================================================
def midi(n):
    """피아노 건반 번호(69 = 라 440Hz)를 주파수로 바꿔요."""
    return 440.0 * 2 ** ((n - 69) / 12)


def tt(sec):
    """길이 sec초의 시간 배열."""
    return np.arange(int(sec * SR)) / SR


def ramp_in(t, sec):
    """처음 sec초 동안 부드럽게 커져요. (뚝 하는 잡음 방지)"""
    return np.clip(t / sec, 0, 1) if sec > 0 else np.ones_like(t)


def fft_filter(x, lo=None, hi=None, soft=1.0):
    """주파수 영역에서 걸러요. lo보다 낮은 소리, hi보다 높은 소리를 부드럽게 줄여요."""
    n = len(x)
    N = 1 << max(1, (n - 1).bit_length())
    X = np.fft.rfft(x, N)
    f = np.fft.rfftfreq(N, 1 / SR)
    g = np.ones_like(f)
    if hi:
        g *= 1 / np.sqrt(1 + (f / hi) ** (4 * soft))
    if lo:
        g *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** (4 * soft))
    return np.fft.irfft(X * g, N)[:n]


class Bus:
    """소리를 모으는 두 칸(왼쪽, 오른쪽) 통이에요."""

    def __init__(self, n):
        self.x = np.zeros((2, n))

    def add(self, at, sig, pan=0.0, gain=1.0):
        """at초에 sig를 얹어요. pan: -1 왼쪽, 0 가운데, 1 오른쪽"""
        if sig.ndim == 1:
            a = (pan + 1) * np.pi / 4
            sig = np.vstack([sig * np.cos(a), sig * np.sin(a)]) * np.sqrt(2)
        i = int(round(at * SR))
        if i < 0:
            sig = sig[:, -i:]
            i = 0
        n = min(sig.shape[1], self.x.shape[1] - i)
        if n > 0:
            self.x[:, i:i + n] += sig[:, :n] * gain


def make_ir(sec=2.6, rt=2.0):
    """잔향(울림) 모양을 만들어요. 넓은 방에서 소리가 퍼지는 느낌이에요."""
    t = tt(sec)
    irs = []
    for _ in range(2):
        w = rng.standard_normal(len(t))
        lowish = fft_filter(w, hi=4500)
        ir = lowish * 10 ** (-3 * t / rt) + (w - lowish) * 10 ** (-3 * t / (rt * 0.35))
        ir *= ramp_in(t, 0.01)
        ir = np.concatenate([np.zeros(int(0.018 * SR)), ir])     # 0.018초 늦게 울리기 시작
        irs.append(ir / np.sqrt(np.sum(ir ** 2)))
    return irs


IR = make_ir()


def convolve(x, ir):
    n = len(x) + len(ir) - 1
    N = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:len(x)]


def with_reverb(sig, wet):
    """짧은 소리에 울림을 더해서 두 칸 소리로 돌려줘요."""
    pad = np.concatenate([sig, np.zeros(len(IR[0]))])
    return np.vstack([pad + wet * convolve(pad, IR[0]), pad + wet * convolve(pad, IR[1])])


# ====================================================================
# 2. 악기 (배경 음악)
# ====================================================================
def e_piano(f, dur, vel):
    """부드러운 전자 피아노: 처음엔 살짝 맑고, 금방 둥글게 바뀌어요."""
    t = tt(dur + 2.4)
    idx = vel * (1.4 * np.exp(-t / 0.18) + 0.22)
    ph = 2 * np.pi * f * t
    y = np.sin(ph + idx * np.sin(ph))
    if f * 7 < 6500:
        y += 0.05 * vel * np.sin(7 * ph) * np.exp(-t / 0.035)
    env = np.exp(-t / (1.7 * (220 / f) ** 0.3)) * ramp_in(t, 0.005)
    off = t > dur
    env[off] *= np.exp(-(t[off] - dur) / 0.3)
    return y * env * vel


def pad(freqs, dur, att=1.3, rel=1.8):
    """뒤에 깔리는 따뜻한 화음. 왼쪽과 오른쪽 음을 아주 조금 다르게 해서 넓게 들려요."""
    t = tt(dur + rel * 2)
    L = np.zeros(len(t))
    R = np.zeros(len(t))
    for f in freqs:
        for k, a in ((1, 1.0), (2, 0.32), (3, 0.12), (4, 0.05)):
            if f * k > 4500:
                continue
            L += a * np.sin(2 * np.pi * f * k * 0.9972 * t + rng.uniform(0, 6.28))
            R += a * np.sin(2 * np.pi * f * k * 1.0028 * t + rng.uniform(0, 6.28))
    env = 0.5 - 0.5 * np.cos(np.pi * np.clip(t / att, 0, 1))
    off = t > dur
    env[off] *= np.exp(-(t[off] - dur) / (rel / 2.5))
    env *= 1 + 0.06 * np.sin(2 * np.pi * 0.18 * t)
    return np.vstack([L * env, R * env])


def bass(f, dur):
    """낮고 둥근 베이스."""
    t = tt(dur + 0.4)
    y = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    env = ramp_in(t, 0.01) * np.exp(-t / 1.3)
    off = t > dur
    env[off] *= np.exp(-(t[off] - dur) / 0.07)
    return y * env


def bell(f, vel, length=1.8):
    """작은 종소리(오르골 느낌). 배경 음악의 반짝이는 음이에요."""
    t = tt(length)
    y = (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.6)
         + 0.25 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.22)
         + 0.06 * np.sin(2 * np.pi * 3.01 * f * t) * np.exp(-t / 0.1))
    return y * ramp_in(t, 0.003) * vel


def kick():
    """아주 부드러운 북."""
    t = tt(0.4)
    f = 46 + 64 * np.exp(-t / 0.03)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.17) * ramp_in(t, 0.002)
    return fft_filter(y, hi=900)


def shaker(vel):
    """사각사각 셰이커."""
    t = tt(0.1)
    w = fft_filter(rng.standard_normal(len(t)), lo=5000, hi=11000)
    env = (1 - np.exp(-t / 0.006)) * np.exp(-t / 0.028)
    return w * env * vel


# ----- 곡 -----
# 바장조, 4마디 반복: Fmaj9, Dm7, Bbmaj7, C6 (편안하고 밝은 흐름)
CHORDS = [
    # (전자 피아노 화음, 깔리는 화음, 베이스, 반짝이는 음 후보)
    ([57, 60, 64, 67], [53, 60, 69], 41, [72, 76, 77, 79, 81, 84]),
    ([57, 60, 62, 65], [50, 57, 65], 38, [69, 72, 74, 77, 79, 81]),
    ([58, 62, 65, 69], [46, 53, 62], 34, [70, 72, 74, 77, 79, 81]),
    ([55, 60, 64, 69], [48, 55, 64], 36, [67, 72, 74, 76, 79, 81]),
]
# 한 마디(8칸, 8분음표)에 반짝이는 음을 넣는 모양. 숫자는 위 후보 중 몇 번째인지, None은 쉼
PATTERNS = [
    [2, None, 4, None, 5, None, 3, None],
    [None, 1, None, 3, 4, None, 2, None],
    [4, None, 3, None, 1, 2, None, None],
    [0, 2, 4, None, 5, None, None, 3],
]


def section_times(marks):
    """장면 표시(각 장면이 끝난 시각)로 음악이 바뀌는 시각을 정해요."""
    ends = {m['name']: float(m['sec']) for m in marks}
    names = [m['name'] for m in marks]
    start = {}
    prev = 0.0
    for m in marks:
        start[m['name']] = prev
        prev = float(m['sec'])
    bass_from = start.get('address', 5.0)                  # 주소를 검색할 때부터 베이스
    groove_from = start.get('life', 16.0)                  # 지도 기능 소개부터 리듬
    calm_from = min([start[n] for n in ('login', 'main') if n in start] or [1e9])   # 로그인부터 잔잔하게
    outro_at = start.get('outro')
    return bass_from, groove_from, calm_from, outro_at, names


def music(n_samples, marks):
    total = n_samples / SR
    bass_from, groove_from, calm_from, outro_at, _ = section_times(marks)

    # 마지막 장면(로고)이 시작할 때 딱 으뜸화음(F)이 오도록 빠르기를 맞춰요 (분당 76~86박)
    target = outro_at if outro_at else total - 3
    bars = max(4, int(round(target / 2.95 / 4)) * 4)
    bar = target / bars
    beat = bar / 4
    print('  음악: 한 마디 %.2f초 (분당 %.1f박), %d마디' % (bar, 240 / bar, bars))

    bus = Bus(n_samples)
    for b in range(bars):
        t0 = b * bar
        ep_notes, pad_notes, root, tones = CHORDS[b % 4]
        groove = groove_from - 0.5 <= t0 < calm_from - 0.5
        soft = t0 < bass_from - 0.5                      # 시작 부분은 더 조용하게

        # 깔리는 화음
        bus.add(t0, pad([midi(n) for n in pad_notes], bar), gain=0.026)

        # 전자 피아노: 첫 박에 화음, 셋째 박 뒤에 위의 두 음을 살짝 한 번 더
        vel = 0.42 if soft else 0.5
        for i, n in enumerate(ep_notes):
            bus.add(t0 + i * 0.014 + rng.uniform(-0.004, 0.004), e_piano(midi(n), bar * 0.9, vel * rng.uniform(0.9, 1.05)),
                    pan=-0.25 + 0.17 * i, gain=0.16)
        for i, n in enumerate(ep_notes[2:]):
            bus.add(t0 + beat * 2.5 + i * 0.012, e_piano(midi(n), beat * 1.2, vel * 0.55), pan=0.1 + 0.15 * i, gain=0.16)

        # 베이스
        if t0 >= bass_from - 0.5:
            bus.add(t0, bass(midi(root), beat * 2.6), gain=0.085)
            bus.add(t0 + beat * 3, bass(midi(root + 7 if root < 40 else root), beat * 0.9), gain=0.05)

        # 반짝이는 음 (사람이 치는 것처럼 뒤쪽 8분음표를 살짝 늦게)
        if t0 >= groove_from - 0.5 and b < bars:
            pat = PATTERNS[(b // 2) % 4] if b % 8 < 6 else PATTERNS[(b + 1) % 4][:4] + [None] * 4
            for k, ix in enumerate(pat):
                if ix is None:
                    continue
                at = t0 + k * beat / 2 + (0.06 * beat if k % 2 else 0) + rng.uniform(-0.006, 0.006)
                bus.add(at, bell(midi(tones[ix]), rng.uniform(0.75, 1.0)), pan=0.45 if k % 2 else -0.35,
                        gain=0.085 if groove else 0.07)

        # 가벼운 박자 (사용 화면이 나오는 동안만)
        if groove:
            for k in range(4):
                if k in (0, 2):
                    bus.add(t0 + k * beat, kick(), gain=0.07 if k == 0 else 0.045)
            for k in range(8):
                at = t0 + k * beat / 2 + (0.06 * beat if k % 2 else 0)
                bus.add(at, shaker(0.6 if k % 2 else 0.35), pan=0.3, gain=0.05)

    # 마지막 장면: 으뜸화음을 길게 울리고 끝내요
    if outro_at:
        t0 = bars * bar
        for i, n in enumerate([53, 57, 60, 64, 67]):
            bus.add(t0 + i * 0.03, e_piano(midi(n), 4.5, 0.5), pan=-0.3 + 0.15 * i, gain=0.15)
        bus.add(t0, bass(midi(41), 4.0), gain=0.085)
        bus.add(t0, pad([midi(n) for n in (53, 60, 69)], max(1.0, total - t0 - 1.5), att=0.4, rel=2.0), gain=0.028)
        for i, n in enumerate([84, 88, 91, 96]):
            bus.add(t0 + 0.35 + i * 0.16, bell(midi(n), 0.7, 2.5), pan=-0.3 + 0.2 * i, gain=0.08)

    # 둥글게 다듬고(높은 소리 살짝 줄이기) 울림을 넣어요: 한 번의 계산으로 함께 해요
    out = np.zeros_like(bus.x)
    for c in range(2):
        x = bus.x[c]
        N = 1 << (len(x) + len(IR[c]) - 1 - 1).bit_length()
        X = np.fft.rfft(x, N)
        f = np.fft.rfftfreq(N, 1 / SR)
        lp = 1 / np.sqrt(1 + (f / 7000) ** 4)
        hp = 1 / np.sqrt(1 + (50 / np.maximum(f, 1e-3)) ** 4)
        K = 1 + 0.32 * np.fft.rfft(IR[c], N)
        out[c] = np.fft.irfft(X * K * lp * hp, N)[:len(x)]
    return out


# ====================================================================
# 3. 효과음
# ====================================================================
def sfx_tap():
    t = tt(0.09)
    y = (np.sin(2 * np.pi * 1650 * t) * np.exp(-t / 0.006)
         + 0.6 * np.sin(2 * np.pi * 720 * t) * np.exp(-t / 0.014)
         + 0.25 * fft_filter(rng.standard_normal(len(t)), lo=2500, hi=8000) * np.exp(-t / 0.0025))
    return y * ramp_in(t, 0.0008)


def sfx_tick(f=2300):
    t = tt(0.06)
    y = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.004) + 0.5 * np.sin(2 * np.pi * 950 * t) * np.exp(-t / 0.009)
    return y * ramp_in(t, 0.0006)


def sfx_ring():
    t = tt(0.16)
    f = 1150 + 300 * np.clip(t / 0.05, 0, 1)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.05)
    return with_reverb(y * ramp_in(t, 0.003), 0.25)


def chime_notes(notes, gap, last_long=False, bright=1.0):
    total = gap * len(notes) + 1.8
    y = np.zeros(int(total * SR))
    for i, n in enumerate(notes):
        f = midi(n)
        t = tt(1.6 if (last_long and i == len(notes) - 1) else 1.1)
        tau = 0.7 if (last_long and i == len(notes) - 1) else 0.42
        s = (np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
             + 0.35 * bright * np.sin(4 * np.pi * f * t) * np.exp(-t / (tau * 0.4))
             + 0.12 * bright * np.sin(6 * np.pi * f * t) * np.exp(-t / (tau * 0.2))
             + 0.05 * np.sin(2 * np.pi * 4.16 * f * t) * np.exp(-t / 0.06))
        s *= ramp_in(t, 0.002)
        i0 = int(i * gap * SR)
        y[i0:i0 + len(s)] += s
    return with_reverb(y, 0.3)


def sfx_whoosh(dur=0.75):
    t = tt(dur)
    k = t / dur
    w = rng.standard_normal(len(t))
    lo = fft_filter(w, lo=180, hi=900)
    hi = fft_filter(w, lo=900, hi=4200)
    env = np.where(k < 0.4, (k / 0.4) ** 2, ((1 - k) / 0.6) ** 1.6)
    y = (lo * (1 - k) + 0.7 * hi * k) * env
    y /= np.max(np.abs(y)) + 1e-9
    a = (np.clip(-0.5 + k, -0.5, 0.5) + 1) * np.pi / 4          # 왼쪽에서 오른쪽으로 지나가요
    return np.vstack([y * np.cos(a), y * np.sin(a)]) * np.sqrt(2)


def sfx_pop():
    t = tt(0.14)
    f = 520 + 640 * np.exp(-t / 0.018)                        # 높은 음에서 빠르게 내려와요
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.045)
    y += 0.3 * np.sin(2 * np.pi * 2 * np.cumsum(f) / SR) * np.exp(-t / 0.02)
    return with_reverb(y * ramp_in(t, 0.001), 0.18)


SFX = {
    'tap': (sfx_tap, 0.28),
    'pin': (lambda: sfx_tick(2500), 0.2),
    'key': (lambda: sfx_tick(2100), 0.18),
    'ring': (sfx_ring, 0.09),
    'ding': (lambda: chime_notes([83, 88], 0.09), 0.14),                      # 띠링
    'success': (lambda: chime_notes([84, 88, 91, 96], 0.075, True), 0.13),    # 띠리링
    'whoosh': (sfx_whoosh, 0.3),
    'swish': (lambda: sfx_whoosh(0.38), 0.11),                              # 카메라가 휙 움직일 때 작게
    'pop': (sfx_pop, 0.22),
    'chime': (lambda: chime_notes([89, 96], 0.0, True, 0.6), 0.1),
}


def effects(n_samples, cues):
    bus = Bus(n_samples)
    made = {}
    count = {}
    for c in cues:
        kind = c['kind']
        if kind not in SFX:
            continue
        fn, gain = SFX[kind]
        if kind not in made or kind in ('whoosh', 'swish'):      # 슉 소리는 매번 조금씩 다르게
            made[kind] = fn()
        sig = made[kind]
        count[kind] = count.get(kind, 0) + 1
        g = gain * (rng.uniform(0.85, 1.0) if kind in ('tap', 'pin', 'key') else 1.0)
        bus.add(float(c['t']), sig, pan=float(c.get('pan', 0)), gain=g)
    print('  효과음: ' + ', '.join('%s %d' % kv for kv in sorted(count.items())))
    return bus.x


# ====================================================================
# 4. 합치고 영상에 넣기
# ====================================================================
def loudness(wav):
    """소리 크기(LUFS)를 재요. 유튜브 같은 곳의 기준이 -14~-16 정도예요."""
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', wav, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
                       capture_output=True, text=True)
    m = re.search(r'"input_i"\s*:\s*"(-?[\d.]+)"', r.stderr)
    return float(m.group(1)) if m else None


def limit(x, thr):
    """가장 큰 소리만 살짝 눌러서 thr를 넘지 않게 해요. (5ms씩 미리 보고, 0.08초 동안 천천히 풀어요)"""
    B = int(0.005 * SR)
    n = x.shape[1]
    nb = -(-n // B)
    a = np.pad(np.max(np.abs(x), axis=0), (0, nb * B - n))
    want = np.minimum(1, thr / np.maximum(a.reshape(nb, B).max(1), 1e-9))
    want = np.minimum(want, np.concatenate([want[1:], [1.0]]))      # 한 칸 미리 줄이기
    g = want.copy()
    rel = 1 - np.exp(-0.005 / 0.08)
    for i in range(1, nb):
        g[i] = min(want[i], g[i - 1] + (1 - g[i - 1]) * rel)
    gs = np.interp(np.arange(n), (np.arange(nb) + 0.5) * B, g)
    print('  튀는 소리 누름: 가장 많이 %.1f dB, 눌린 시간 %.1f%%' % (-20 * np.log10(g.min()), 100 * np.mean(g < 0.98)))
    return np.clip(x * gs, -thr, thr)


def write_wav(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').T.copy()
    import wave
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main(video):
    info = json.load(open(re.sub(r'\.mp4$', '-sound.json', video)))
    dur = float(info['duration'])
    n = int(dur * SR)
    print('소리 만드는 중: %s (%.1f초)' % (video, dur))

    m = music(n, info.get('marks', []))
    m *= 0.065 / (np.sqrt(np.mean(m ** 2)) + 1e-9)        # 배경 음악 기준 크기
    fx = effects(n, info.get('cues', []))

    # 처음과 끝은 부드럽게
    t = np.arange(n) / SR
    fade = np.clip(t / 0.3, 0, 1) * np.clip((dur - t) / 2.2, 0, 1)

    tmp = tempfile.mkdtemp()
    wav = os.path.join(tmp, 'mix.wav')
    # 기준: 음악을 기준 크기로 섞었을 때 전체가 영상 표준(-16 LUFS)이 되는 배율을 구해요
    ref = (m + fx) * fade
    k = 0.5 / np.max(np.abs(ref))
    write_wav(wav, ref * k)
    lufs = loudness(wav)
    gain = k * 10 ** ((-16 - lufs) / 20) if lufs is not None else k
    # 같은 배율로 섞되 음악만 MUSIC_DB 만큼 줄여요 (효과음 크기는 그대로), 튀는 곳만 살짝 눌러요 (가장 큰 곳 -1.5dB)
    mix = (m * 10 ** (MUSIC_DB / 20) + fx) * fade * gain
    mix = limit(mix, 10 ** (-1.5 / 20))
    write_wav(wav, mix)
    print('  소리 크기: %.1f LUFS, 가장 큰 곳 %.1f dB' % (loudness(wav), 20 * np.log10(np.max(np.abs(mix)))))

    out = video[:-4] + '.tmp.mp4'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', video, '-i', wav, '-map', '0:v:0', '-map', '1:a:0',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True)
    os.replace(out, video)
    os.remove(wav)
    os.rmdir(tmp)
    print('소리를 넣었어요: ' + video)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1])
