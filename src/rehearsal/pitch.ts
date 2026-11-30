import type { ScoreNote } from './chart';

export const pitchNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export function midiToFrequency(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function midiLabel(midi: number) {
  return pitchNames[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function startSustainedPitch(midi: number, context: AudioContext) {
  const now = context.currentTime;
  const frequency = midiToFrequency(midi);
  const master = context.createGain();
  const fundamental = context.createOscillator();
  const harmonic = context.createOscillator();
  const harmonicGain = context.createGain();

  fundamental.type = 'sine';
  fundamental.frequency.setValueAtTime(frequency, now);
  harmonic.type = 'triangle';
  harmonic.frequency.setValueAtTime(frequency * 2, now);
  harmonicGain.gain.setValueAtTime(0.18, now);

  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(0.16, now + 0.035);

  fundamental.connect(master);
  harmonic.connect(harmonicGain).connect(master);
  master.connect(context.destination);

  fundamental.start(now);
  harmonic.start(now);

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const end = context.currentTime;
    try {
      master.gain.cancelScheduledValues(end);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), end);
      master.gain.exponentialRampToValueAtTime(0.0001, end + 0.07);
      fundamental.stop(end + 0.08);
      harmonic.stop(end + 0.08);
    } catch { /* Oscillator already stopped. */ }
  };
}

export function playPitch(midi: number, context: AudioContext, duration = 0.95) {
  const now = context.currentTime;
  const frequency = midiToFrequency(midi);
  const master = context.createGain();
  const fundamental = context.createOscillator();
  const harmonic = context.createOscillator();
  const harmonicGain = context.createGain();

  fundamental.type = 'sine';
  fundamental.frequency.setValueAtTime(frequency, now);
  harmonic.type = 'triangle';
  harmonic.frequency.setValueAtTime(frequency * 2, now);
  harmonicGain.gain.setValueAtTime(0.18, now);

  const holdUntil = Math.max(now + 0.1, now + duration - 0.25);
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(0.16, now + 0.03);
  master.gain.setValueAtTime(0.16, holdUntil);
  master.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  fundamental.connect(master);
  harmonic.connect(harmonicGain).connect(master);
  master.connect(context.destination);

  fundamental.start(now);
  harmonic.start(now);
  fundamental.stop(now + duration + 0.02);
  harmonic.stop(now + duration + 0.02);
}

export function playMetronomeClick(context: AudioContext, accent: boolean) {
  const now = context.currentTime;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 1080 : 760, now);
  gain.gain.setValueAtTime(accent ? 0.14 : 0.085, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
  osc.connect(gain).connect(context.destination);
  osc.start(now);
  osc.stop(now + 0.05);
}

export function playMeasureNotes(notes: ScoreNote[], bpm: number, context: AudioContext) {
  if (!notes.length) return () => {};
  const secPerBeat = 60 / Math.max(30, bpm || 120);
  const start = context.currentTime + 0.03;
  const sorted = [...notes].sort((a, b) => a[1] - b[1] || a[3] - b[3]);
  const stops: (() => void)[] = [];

  for (const [, beat, length, pitch] of sorted) {
    const noteStart = start + beat * secPerBeat;
    const noteDur = Math.max(0.12, Math.min(2.4, length * secPerBeat * 0.92));
    const freq = midiToFrequency(pitch);
    const osc = context.createOscillator();
    const harm = context.createOscillator();
    const harmGain = context.createGain();
    const gain = context.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, noteStart);
    harm.type = 'triangle';
    harm.frequency.setValueAtTime(freq * 2, noteStart);
    harmGain.gain.setValueAtTime(0.16, noteStart);

    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.linearRampToValueAtTime(0.14, noteStart + 0.02);
    gain.gain.setValueAtTime(0.14, Math.max(noteStart + 0.03, noteStart + noteDur - 0.05));
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + noteDur);

    osc.connect(gain);
    harm.connect(harmGain).connect(gain);
    gain.connect(context.destination);

    osc.start(noteStart);
    harm.start(noteStart);
    osc.stop(noteStart + noteDur + 0.02);
    harm.stop(noteStart + noteDur + 0.02);

    stops.push(() => {
      try { osc.stop(); } catch { /* Already stopped. */ }
      try { harm.stop(); } catch { /* Already stopped. */ }
    });
  }

  return () => {
    for (const stop of stops) stop();
  };
}
