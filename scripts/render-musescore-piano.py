#!/usr/bin/env python3
"""Render the practice piano from MuseScore's own sound font.

Usage: render-musescore-piano.py "MS Basic.sf3" public/practice/piano-ms1
Needs fluidsynth (the synthesizer MuseScore uses) and ffmpeg with libmp3lame.
Every third key from A0 to C8 is recorded at mezzo-forte. The browser shifts a
key by at most 1.5 semitones and applies MuseScore's velocity curve itself.
Give the folder a new name if the recordings change: they are cached for a year.
"""
import array, struct, subprocess, sys, tempfile, wave
from pathlib import Path

font, target = sys.argv[1], Path(sys.argv[2])
RATE, VELOCITY, SLOT = 44100, 80, 14
KEYS = list(range(21, 109, 3))
hold = lambda key: 10 if key < 48 else 9 if key < 66 else 7 if key < 84 else 4

def var(n):
    out = [n & 127]
    while n := n >> 7: out.insert(0, n & 127 | 128)
    return bytes(out)

def midi(notes):
    # 1000 ticks a second.
    body = b'\0\xff\x51\x03' + (1_000_000).to_bytes(3, 'big') + b'\0\xc0\0'
    at = 0
    for tick, data in sorted(notes):
        body += var(tick - at) + data
        at = tick
    body += b'\x83\x60\xff\x2f\0'
    return b'MThd' + struct.pack('>IHHH', 6, 0, 1, 1000) + b'MTrk' + struct.pack('>I', len(body)) + body

with tempfile.TemporaryDirectory() as tmp:
    events = []
    for i, key in enumerate(KEYS):
        events += [(i * SLOT * 1000 + 100, bytes([0x90, key, VELOCITY])),
                   (i * SLOT * 1000 + 100 + hold(key) * 1000, bytes([0x80, key, 0]))]
    Path(tmp, 'keys.mid').write_bytes(midi(events))
    subprocess.run(['fluidsynth', '-ni', '-q', '-R', '0', '-C', '0', '-g', '0.8', '-r', str(RATE), '-O', 's16',
                    '-F', tmp + '/keys.wav', font, tmp + '/keys.mid'], check=True)
    with wave.open(tmp + '/keys.wav') as src:
        frames = array.array('h', src.readframes(src.getnframes()))
    peak = max(map(abs, frames))
    target.mkdir(parents=True, exist_ok=True)
    for i, key in enumerate(KEYS):
        start = int((i * SLOT + .1) * RATE)
        clip = frames[2 * start:2 * (start + hold(key) * RATE)]
        with wave.open(tmp + '/key.wav', 'wb') as out:
            out.setnchannels(2); out.setsampwidth(2); out.setframerate(RATE)
            out.writeframes(clip.tobytes())
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp + '/key.wav', '-af',
                        f'volume={.89 * 32767 / peak:.4f},afade=t=out:st={hold(key) - 0.5}:d=0.5',
                        '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '96k', str(target / f'{key}.mp3')], check=True)
print(len(KEYS), 'keys,', sum(f.stat().st_size for f in target.glob('*.mp3')), 'bytes')
