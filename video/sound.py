#!/usr/bin/env python3
"""
video/sound.py : 설명 영상에 깔끔한 배경 음악과 효과음을 입혀요.

  - 음악과 효과음은 이 파일이 숫자로 직접 만들어요.
    내려받은 음원이 하나도 없어서 저작권 걱정이 없어요.
  - record.js가 영상을 다 찍으면 자동으로 불러요. 따로 돌릴 때는 (저장소 맨 위 폴더에서)
        python3 video/sound.py video/out/miriboki-zip.mp4
    영상 옆의 -sound.json (언제 무슨 소리를 낼지 적힌 목록)을 읽어서 영상에 소리를 넣어요.
  - 음악이나 효과음만 바꾸고 싶으면 이 파일만 고치고 다시 돌리면 돼요. (영상을 다시 찍지 않아도 돼요)

배경 음악: 라장조, 분당 100박쯤. 옅게 깔리는 화음 + 깔끔한 플럭(뜯는 소리)과 메아리.
  주소를 검색하면 베이스, 지도 기능부터 부드러운 북과 박수가 더해지고, 로그인부터 다시 가벼워져요.

소리 종류 (record.js가 적어 줘요)
  tap      마우스 클릭: '딸깍'
  key      키보드 타자: 작은 '톡'
  scroll   스크롤: 휠이 도는 '드르륵' (스크롤하는 시간만큼)
  swish    카메라가 휙 움직일 때: 아주 작은 바람 소리
  whoosh   장면이 넘어갈 때: '슉'
  ding     AI 답변 도착, 메모 저장: 맑은 알림음
  chime    로고가 나올 때: 맑은 세 음
  (ring 강조 표시는 소리를 넣지 않아요)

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
def pluck(f, vel, length=1.5, bright=1.0):
    """깔끔한 플럭(뜯는 소리): 처음엔 맑고, 높은 배음부터 빨리 사라져서 금방 둥글어져요."""
    t = tt(length)
    y = np.zeros(len(t))
    for k in range(1, 10):
        if f * k > 8000:
            break
        tau = 0.6 / (1 + 1.15 * (k - 1) / bright)
        y += (1.0 / k ** 1.3) * np.sin(2 * np.pi * f * k * t + 0.3 * k) * np.exp(-t / tau)
    return y * ramp_in(t, 0.003) * vel


def pad(freqs, dur, att=1.4, rel=1.8):
    """뒤에 아주 옅게 깔리는 화음. 왼쪽과 오른쪽 음을 조금 다르게 해서 넓게 들려요."""
    t = tt(dur + rel * 2)
    L = np.zeros(len(t))
    R = np.zeros(len(t))
    for f in freqs:
        for k, a in ((1, 1.0), (2, 0.18), (3, 0.05)):
            L += a * np.sin(2 * np.pi * f * k * 0.9975 * t + rng.uniform(0, 6.28))
            R += a * np.sin(2 * np.pi * f * k * 1.0025 * t + rng.uniform(0, 6.28))
    env = 0.5 - 0.5 * np.cos(np.pi * np.clip(t / att, 0, 1))
    off = t > dur
    env[off] *= np.exp(-(t[off] - dur) / (rel / 2.5))
    return np.vstack([L * env, R * env])


def sub(f, dur):
    """낮고 단단한 베이스 (작은 스피커에서도 들리게 배음을 조금 섞어요)."""
    t = tt(dur + 0.3)
    y = np.sin(2 * np.pi * f * t) + 0.32 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    env = ramp_in(t, 0.02) * (0.75 + 0.25 * np.exp(-t / 0.25))
    off = t > dur
    env[off] *= np.exp(-(t[off] - dur) / 0.06)
    return y * env


def kick():
    """부드럽고 짧은 북."""
    t = tt(0.32)
    f = 48 + 72 * np.exp(-t / 0.022)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.12) * ramp_in(t, 0.001)
    return fft_filter(y, hi=1000) + 0.08 * fft_filter(rng.standard_normal(len(t)), lo=1800, hi=5000) * np.exp(-t / 0.003)


def snap():
    """손가락 튕기듯 가벼운 박수 소리."""
    t = tt(0.22)
    w = fft_filter(rng.standard_normal(len(t)), lo=1400, hi=6500)
    env = np.zeros(len(t))
    for d, tau in ((0.0, 0.004), (0.008, 0.004), (0.016, 0.05)):
        env += (t >= d) * np.exp(-np.maximum(t - d, 0) / tau)
    return with_reverb(w * env * ramp_in(t, 0.0005), 0.22)


# ----- 곡 -----
# 라장조, 4마디 반복: Dmaj9, Bm9, Gmaj9, A(add9) (밝고 깔끔한 흐름)
CHORDS = [
    # (깔리는 화음, 베이스, 플럭 음 후보 낮은 것부터)
    ([50, 57, 61, 64, 66], 38, [62, 66, 69, 73, 74, 76]),
    ([47, 54, 57, 61, 62], 35, [59, 62, 66, 69, 71, 73]),
    ([43, 50, 54, 57, 59], 31, [62, 66, 67, 71, 74, 78]),
    ([45, 52, 57, 59, 61], 33, [61, 64, 66, 69, 71, 73]),
]
# 한 마디를 16칸(16분음표)으로 나눠서 플럭을 넣는 자리: {칸: 음 후보 번호}
PATTERN_FULL = [
    {0: 0, 3: 2, 6: 4, 8: 1, 10: 3, 13: 5},
    {0: 1, 3: 3, 6: 5, 8: 2, 11: 4, 14: 3},
]
PATTERN_THIN = [{0: 0, 6: 4, 10: 3}, {0: 1, 6: 5, 11: 4}]


def section_times(marks):
    """장면 표시(각 장면이 끝난 시각)로 음악이 바뀌는 시각을 정해요."""
    names = [m['name'] for m in marks]
    start = {}
    prev = 0.0
    for m in marks:
        start[m['name']] = prev
        prev = float(m['sec'])
    bass_from = start.get('address', 5.0)                  # 주소를 검색할 때부터 베이스
    groove_from = start.get('life', 16.0)                  # 지도 기능 소개부터 가벼운 박자
    calm_from = min([start[n] for n in ('login', 'main') if n in start] or [1e9])   # 로그인부터 다시 가볍게
    outro_at = start.get('outro')
    return bass_from, groove_from, calm_from, outro_at, names


def ping_pong(x, delay, fb=0.33, taps=4):
    """메아리를 왼쪽, 오른쪽 번갈아 넣어요. 소리가 넓고 깔끔하게 퍼져요."""
    out = x.copy()
    d = int(delay * SR)
    for i in range(1, taps + 1):
        g = fb ** i
        src = fft_filter(x.mean(axis=0), hi=5000 / i)       # 메아리는 갈수록 둥글게
        ch = i % 2                                          # 0 왼쪽, 1 오른쪽
        out[ch, d * i:] += g * src[:x.shape[1] - d * i]
    return out


def music(n_samples, marks):
    total = n_samples / SR
    bass_from, groove_from, calm_from, outro_at, _ = section_times(marks)

    # 마지막 장면(로고)이 시작할 때 딱 첫 화음이 오도록 빠르기를 맞춰요 (분당 95~105박쯤)
    target = outro_at if outro_at else total - 3
    bars = max(4, int(round(target / 2.4 / 4)) * 4)
    bar = target / bars
    beat = bar / 4
    step = bar / 16
    print('  음악: 한 마디 %.2f초 (분당 %.1f박), %d마디' % (bar, 240 / bar, bars))

    pads = Bus(n_samples)       # 깔리는 화음 (박자에 맞춰 살짝 숨 쉬게 해요)
    plk = Bus(n_samples)        # 플럭 (메아리를 따로 넣어요)
    rest = Bus(n_samples)       # 베이스, 북
    pump = np.ones(n_samples)
    for b in range(bars):
        t0 = b * bar
        pad_notes, root, tones = CHORDS[b % 4]
        intro = t0 < bass_from - 0.5
        groove = groove_from - 0.5 <= t0 < calm_from - 0.5

        pads.add(t0, pad([midi(n) for n in pad_notes], bar), gain=0.022)

        pat = (PATTERN_THIN if intro or not groove else PATTERN_FULL)[b % 2]
        for k, ix in pat.items():
            at = t0 + k * step + rng.uniform(-0.004, 0.004)
            accent = 1.0 if k in (0, 8) else 0.78
            plk.add(at, pluck(midi(tones[ix]), accent * rng.uniform(0.9, 1.0), bright=1.2 if groove else 0.9),
                    pan=-0.3 if k % 2 == 0 else 0.3, gain=0.1)

        if not intro:
            rest.add(t0, sub(midi(root), beat * 2.7), gain=0.1)
            rest.add(t0 + beat * 3.5, sub(midi(root), beat * 0.4), gain=0.06)

        if groove:
            for k in range(4):
                if k in (0, 2):
                    rest.add(t0 + k * beat, kick(), gain=0.11)
                else:
                    rest.add(t0 + k * beat, snap(), gain=0.028)
                i0 = int((t0 + k * beat) * SR)
                tb = np.arange(int(beat * SR)) / SR
                seg = 1 - 0.3 * np.clip(1 - tb / 0.26, 0, 1) ** 2
                pump[i0:i0 + len(seg)] = seg[:max(0, n_samples - i0)]

    # 마지막 장면: 첫 화음을 길게 울리고, 플럭이 위로 한 번 올라가며 끝내요
    if outro_at:
        t0 = bars * bar
        pads.add(t0, pad([midi(n) for n in (50, 57, 61, 64, 66)], max(1.0, total - t0 - 1.5), att=0.3, rel=2.0), gain=0.026)
        rest.add(t0, sub(midi(38), 3.0), gain=0.1)
        for i, n in enumerate([62, 66, 69, 73, 76, 78]):
            plk.add(t0 + i * step, pluck(midi(n), 0.9 - 0.06 * i, length=2.2), pan=-0.35 + 0.14 * i, gain=0.1)

    out = pads.x * pump + ping_pong(plk.x, step * 3) + rest.x
    # 울림을 넣고 아주 높은 소리, 아주 낮은 소리를 다듬어요: 한 번의 계산으로 함께 해요
    for c in range(2):
        x = out[c]
        N = 1 << (len(x) + len(IR[c]) - 1 - 1).bit_length()
        X = np.fft.rfft(x, N)
        f = np.fft.rfftfreq(N, 1 / SR)
        lp = 1 / np.sqrt(1 + (f / 9000) ** 4)
        hp = 1 / np.sqrt(1 + (35 / np.maximum(f, 1e-3)) ** 4)
        K = 1 + 0.22 * np.fft.rfft(IR[c], N)
        out[c] = np.fft.irfft(X * K * lp * hp, N)[:len(x)]
    return out


# ====================================================================
# 3. 효과음
# ====================================================================
def sfx_click(c=None):
    """마우스 클릭: 누를 때 '딸', 뗄 때 더 작은 '깍'."""
    def one(f, level):
        t = tt(0.03)
        n = fft_filter(rng.standard_normal(len(t)), lo=2200, hi=9000) * np.exp(-t / 0.0018)
        body = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.004)
        return (0.8 * n + 0.5 * body) * ramp_in(t, 0.0003) * level
    y = np.zeros(int(0.12 * SR))
    a = one(1900, 1.0)
    b = one(2400, 0.45)
    y[:len(a)] += a
    i = int(0.075 * SR)
    y[i:i + len(b)] += b
    return y


def sfx_key(c=None):
    """키보드 타자: 짧은 '톡'에 낮은 울림을 조금. 칠 때마다 조금씩 달라요."""
    t = tt(0.05)
    n = fft_filter(rng.standard_normal(len(t)), lo=900, hi=5500) * np.exp(-t / rng.uniform(0.0025, 0.004))
    thock = np.sin(2 * np.pi * rng.uniform(180, 240) * t) * np.exp(-t / 0.012)
    return (n + 0.35 * thock) * ramp_in(t, 0.0003)


def sfx_scroll(c=None):
    """스크롤: 휠이 '드르륵' 돌아가는 작은 딸깍 소리들. 화면이 빨리 움직일 때 더 촘촘해요."""
    dur = float((c or {}).get('dur', 0.8))
    n = int((dur + 0.1) * SR)
    y = np.zeros(n)
    tick_t = tt(0.012)
    pos, at = 0.0, 0.0
    while at < dur:
        k = at / dur
        speed = np.sin(np.pi * k) ** 0.8                     # 천천히 시작해서 빨라졌다가 천천히 멈춰요
        gap = 0.028 + 0.06 * (1 - speed)
        tk = fft_filter(rng.standard_normal(len(tick_t)), lo=2500, hi=7000) * np.exp(-tick_t / 0.0015)
        tk += 0.4 * np.sin(2 * np.pi * 1400 * tick_t) * np.exp(-tick_t / 0.003)
        i = int(at * SR)
        y[i:i + len(tk)] += tk[:max(0, n - i)] * (0.45 + 0.55 * speed)
        at += gap * rng.uniform(0.85, 1.15)
    return y


def sfx_air(dur, lo=250, hi=3000, peak=0.45):
    """바람 '슉': 걸러진 잡음이 커졌다 작아지며 왼쪽에서 오른쪽으로 지나가요."""
    t = tt(dur)
    k = t / dur
    w = rng.standard_normal(len(t))
    a_lo = fft_filter(w, lo=lo, hi=hi * 0.4)
    a_hi = fft_filter(w, lo=hi * 0.4, hi=hi)
    env = np.where(k < peak, (k / peak) ** 2, ((1 - k) / (1 - peak)) ** 1.8)
    y = (a_lo * (1 - k) + 0.8 * a_hi * k) * env
    y /= np.max(np.abs(y)) + 1e-9
    a = (np.clip(-0.5 + k, -0.5, 0.5) * 0.7 + 1) * np.pi / 4
    return np.vstack([y * np.cos(a), y * np.sin(a)]) * np.sqrt(2)


def notify(notes, gap=0.09, tail=1.4):
    """깔끔한 알림음: 맑은 두 음 + 살짝 울림."""
    y = np.zeros(int((gap * len(notes) + tail) * SR))
    for i, n in enumerate(notes):
        s = pluck(midi(n), 1.0, length=tail, bright=0.8)
        i0 = int(i * gap * SR)
        y[i0:i0 + len(s)] += s
    return with_reverb(y, 0.35)


SFX = {
    # 소리 종류: (만드는 함수, 크기, 매번 새로 만들지)
    'tap': (sfx_click, 0.26, True),
    'key': (sfx_key, 0.08, True),
    'scroll': (sfx_scroll, 0.075, True),
    'swish': (lambda c: sfx_air(0.36, lo=300, hi=2600), 0.07, True),
    'whoosh': (lambda c: sfx_air(0.62, lo=200, hi=3600, peak=0.5), 0.2, True),
    'ding': (lambda c: notify([81, 86]), 0.12, False),
    'chime': (lambda c: notify([74, 81, 86], gap=0.12, tail=2.2), 0.11, False),
    # 'ring'(강조), 'pin', 'success', 'pop' 표시는 소리 없이 넘어가요
}


def effects(n_samples, cues):
    bus = Bus(n_samples)
    made = {}
    count = {}
    for c in cues:
        kind = c['kind']
        if kind not in SFX:
            continue
        fn, gain, vary = SFX[kind]
        if vary or kind not in made:
            made[kind] = fn(c)
        sig = made[kind]
        count[kind] = count.get(kind, 0) + 1
        g = gain * (rng.uniform(0.85, 1.0) if kind in ('tap', 'key') else 1.0)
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
    # 음악을 줄인 만큼 전체가 작아졌으니, 다 섞은 소리를 다시 재서 -17 LUFS에 맞춰요
    write_wav(wav, np.clip(mix, -1, 1) * 0.5)
    now = loudness(wav)
    if now is not None:
        mix *= 0.5 * 10 ** ((-17 - now) / 20)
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
