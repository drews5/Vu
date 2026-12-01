import type { ScoreNote } from './chart';

export const pitchNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export function midiToFrequency(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function midiLabel(midi: number) {
  return pitchNames[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

/**
 * Synthesizes an acoustic-piano-like voice using harmonic partials,
 * a warm low-pass hammer transient, and natural string decay.
 */
function triggerPianoVoice(
  midi: number,
  context: AudioContext,
  startTime: number,
  duration: number,
  peakGain = 0.22,
  sustained = false,
): () => void {
  const frequency = midiToFrequency(midi);
  const master = context.createGain();
  const filter = context.createBiquadFilter();

  filter.type = 'lowpass';
  filter.Q.setValueAtTime(0.8, startTime);
  const brightCutoff = Math.min(12000, Math.max(1400, frequency * 7));
  const warmCutoff = Math.min(4500, Math.max(550, frequency * 2.4));
  filter.frequency.setValueAtTime(brightCutoff, startTime);
  filter.frequency.exponentialRampToValueAtTime(warmCutoff, startTime + 0.16);

  const partials: [ratio: number, amp: number, type: OscillatorType][] = [
    [1, 1.0, 'triangle'],
    [2, 0.42, 'sine'],
    [3, 0.18, 'sine'],
    [4, 0.08, 'sine'],
  ];

  const oscs: OscillatorNode[] = [];
  for (const [ratio, amp, type] of partials) {
    const osc = context.createOscillator();
    const g = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency * ratio, startTime);
    g.gain.setValueAtTime(amp, startTime);
    osc.connect(g).connect(filter);
    osc.start(startTime);
    if (!sustained) osc.stop(startTime + duration + 0.05);
    oscs.push(osc);
  }

  master.gain.setValueAtTime(0.0001, startTime);
  master.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
  if (sustained) {
    master.gain.exponentialRampToValueAtTime(peakGain * 0.55, startTime + 0.45);
  } else {
    const decayEnd = Math.max(startTime + 0.08, startTime + duration);
    master.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain * 0.25), startTime + Math.min(0.35, duration * 0.55));
    master.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
  }

  filter.connect(master);
  master.connect(context.destination);

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const end = context.currentTime;
    try {
      master.gain.cancelScheduledValues(end);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), end);
      master.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);
      for (const osc of oscs) osc.stop(end + 0.14);
    } catch { /* Oscillator already stopped. */ }
  };
}

export function startSustainedPitch(midi: number, context: AudioContext) {
  return triggerPianoVoice(midi, context, context.currentTime, 6, 0.22, true);
}

export function playPitch(midi: number, context: AudioContext, duration = 1.1) {
  triggerPianoVoice(midi, context, context.currentTime, duration, 0.22, false);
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
    const noteDur = Math.max(0.16, Math.min(2.6, length * secPerBeat * 0.96));
    stops.push(triggerPianoVoice(pitch, context, noteStart, noteDur, 0.18, false));
  }

  return () => {
    for (const stop of stops) stop();
  };
}
