import type { PlayedNote } from './museScore';
import { pianoRoot, velocityGain, type PianoBank } from './pianoSamples';
import { envelopeOf, sustainGain, swellGain } from './swells';

/**
 * Plays an arrangement directly from its notes on the audio hardware's clock.
 *
 * Every note, loop turn, count-in and metronome click is placed on one timeline
 * and handed to Web Audio well before it sounds. A slow render, a page turn or
 * a throttled tab can delay the drawing but not the music. Speed, loops and
 * voice levels change the plan in place, so nothing is rendered or rebuffered.
 *
 * The class mirrors the parts of HTMLMediaElement that the player uses, which
 * lets recordings and the piano share the same controls.
 */
export type Beat = { time: number; accent: boolean };
export type PianoLoop = { a: number; b: number };
export type LoopTurn = { stop?: boolean; rate?: number; levels?: Record<string, number> };
export type PianoEvent = { type: 'count' | 'play' | 'pause' | 'timeupdate' | 'wrap' | 'ended'; value?: number };
export type CountIn = { beats: number; interval: number };

type Note = PlayedNote & { part: string };
type Segment = { at: number; from: number; rate: number };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; start: number; end: number; scoreEnd: number; level: number; note?: Note; envelope?: Float32Array };
type Mark = { at: number; type: 'count' | 'play' | 'wrap' | 'complete' | 'ended'; value?: number };

const lookahead = 1.5;
const lead = 0.05;
// The sound font lets a released key fall 20 dB in 0.2 seconds.
const release = 0.087;
// A full chord at ff has to fit under the limiter. When mf already reached it,
// the limiter evened out every dynamic above it.
const headroom = 0.45;
const swellStep = 0.05;
const envelopes = new WeakMap<AudioBuffer, Float32Array>();

function clickBuffer(context: BaseAudioContext, frequency: number, level: number) {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * 0.05), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / context.sampleRate;
    data[i] = level * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t * 90) * Math.min(1, t * 2000);
  }
  return buffer;
}

const clicks = new WeakMap<BaseAudioContext, [AudioBuffer, AudioBuffer]>();
export function playClick(context: BaseAudioContext, output: AudioNode, at: number, accent: boolean) {
  let pair = clicks.get(context);
  if (!pair) clicks.set(context, pair = [clickBuffer(context, 1600, 0.5), clickBuffer(context, 1050, 0.34)]);
  const source = context.createBufferSource();
  source.buffer = pair[accent ? 0 : 1];
  source.connect(output);
  source.start(at);
  return source;
}

function firstAtOrAfter(items: { start?: number; time?: number }[], value: number) {
  let left = 0;
  let right = items.length;
  while (left < right) {
    const middle = (left + right) >> 1;
    if ((items[middle].start ?? items[middle].time)! < value - 1e-6) left = middle + 1;
    else right = middle;
  }
  return left;
}

export class PianoEngine extends EventTarget {
  readonly parts: string[];
  readonly duration: number;
  readonly readyState = 4;
  readonly seeking = false;
  ended = false;
  /** Called while a loop turn is being scheduled, `ahead` turns early. */
  planTurn?: (ahead: number) => LoopTurn;

  private notes: Note[];
  private readonly longest: number;
  private context?: BaseAudioContext;
  private output!: GainNode;
  private music!: GainNode;
  private metronome!: GainNode;
  private counter!: GainNode;
  private readonly buses = new Map<string, GainNode>();
  private levels: Record<string, number> = {};
  private volume = 1;
  private muted = false;
  private clicking = false;
  private beats: Beat[] = [];
  private boundaries: { time: number }[] = [];

  private state: 'paused' | 'starting' | 'playing' = 'paused';
  private position = 0;
  private rate = 1;
  private loop?: PianoLoop;
  private segments: Segment[] = [];
  private marks: Mark[] = [];
  private voices = new Set<Voice>();
  private clickNodes = new Map<AudioBufferSourceNode, number>();
  private cursor = 0;
  private finished = false;
  private timer = 0;
  private frame = 0;
  private lastUpdate = 0;
  private lastBoundary = -1;

  constructor(tracks: Record<string, PlayedNote[]>, length: number, private readonly bank: PianoBank) {
    super();
    this.parts = Object.keys(tracks);
    this.notes = Object.entries(tracks)
      .flatMap(([part, notes]) => notes.map(note => ({ ...note, part })))
      .sort((a, b) => a.start - b.start);
    this.longest = this.notes.reduce((most, note) => Math.max(most, note.end - note.start), 0);
    this.duration = this.notes.reduce((last, note) => Math.max(last, note.end), length) + 0.35;
  }

  /** Replace the notes' shaping once the hairpins are known. Times stay the same. */
  setNotes(tracks: Record<string, PlayedNote[]>) {
    this.notes = Object.entries(tracks).flatMap(([part, notes]) => notes.map(note => ({ ...note, part })))
      .sort((a, b) => a.start - b.start);
    if (this.state === 'playing') this.replan();
  }

  // Connecting is separate from creating: browsers only start audio on a tap.
  connect(context: BaseAudioContext) {
    if (this.context === context) return;
    this.disconnect();
    this.context = context;
    this.output = context.createGain();
    this.music = context.createGain();
    this.metronome = context.createGain();
    this.counter = context.createGain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    for (const bus of [this.music, this.metronome, this.counter]) bus.connect(this.output);
    this.output.connect(limiter).connect(context.destination);
    for (const part of this.parts) {
      const bus = context.createGain();
      bus.gain.value = this.levelOf(part);
      bus.connect(this.music);
      this.buses.set(part, bus);
    }
    this.output.gain.value = this.volume;
    this.music.gain.value = this.muted ? 0 : 1;
    this.metronome.gain.value = this.clicking ? 1 : 0;
    context.addEventListener('statechange', this.contextChanged);
  }

  private disconnect() {
    this.halt();
    if (!this.context) return;
    this.context.removeEventListener('statechange', this.contextChanged);
    this.output.disconnect();
    this.buses.clear();
    this.context = undefined;
  }

  dispose() {
    this.disconnect();
  }

  get paused() { return this.state === 'paused'; }
  get playbackRate() { return this.rate; }
  set playbackRate(value: number) {
    if (!(value > 0) || value === this.rate) return;
    this.rate = value;
    // A drill plans its next speed ahead of the turn. Leave that plan alone
    // when the interface catches up with what is already playing.
    if (this.state === 'playing' && this.segmentAt(this.heardAt())?.rate !== value) this.replan();
  }

  get currentTime() {
    if (this.state !== 'playing') return this.position;
    return Math.min(this.duration, this.timeAt(this.heardAt()));
  }
  set currentTime(value: number) {
    const target = Math.max(0, Math.min(this.duration, value));
    this.ended = false;
    this.lastBoundary = -1;
    if (this.state !== 'playing') {
      this.position = target;
      return;
    }
    const at = this.context!.currentTime + 0.02;
    this.silence(at);
    this.begin(at + 0.01, target);
    this.pump();
  }

  setLoop(loop?: PianoLoop) {
    if (loop?.a === this.loop?.a && loop?.b === this.loop?.b) return;
    this.loop = loop && loop.b - loop.a >= 0.05 ? loop : undefined;
    if (this.state === 'playing') this.replan();
  }

  setLevels(levels: Record<string, number>, volume = 100) {
    this.levels = levels;
    this.volume = Math.max(0, volume) / 100;
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const [part, bus] of this.buses) bus.gain.setTargetAtTime(this.levelOf(part), now, 0.015);
    this.output.gain.setTargetAtTime(this.volume, now, 0.015);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.context) this.music.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.015);
  }

  setMetronome(on: boolean) {
    this.clicking = on;
    if (this.context) this.metronome.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, 0.005);
  }

  setBeats(beats: Beat[], measures: number[]) {
    this.beats = beats;
    this.boundaries = measures.map(time => ({ time }));
    if (this.state === 'playing') this.replan();
  }

  async play(options: { countIn?: CountIn } = {}) {
    if (this.state !== 'paused') return;
    const context = this.context;
    if (!context) throw new Error('Connect an audio context before playing.');
    if (this.position >= this.duration - 0.05) this.position = 0;
    this.ended = false;
    this.state = 'starting';
    if (context.state !== 'running' && context instanceof AudioContext) {
      const opened = await Promise.race([
        context.resume().then(() => true, () => false),
        new Promise<boolean>(resolve => window.setTimeout(resolve, 4000, false)),
      ]);
      // Pausing during a slow start wins over the request that began it.
      if ((this.state as string) !== 'starting') return;
      if (!opened) {
        this.state = 'paused';
        throw new Error('Audio did not start.');
      }
    }
    this.state = 'playing';
    let start = context.currentTime + lead;
    this.marks = [];
    const { beats = 0, interval = 0.5 } = options.countIn ?? {};
    for (let i = 0; i < beats; i++) {
      const at = start + i * interval;
      this.click(at, i === 0, this.counter);
      this.marks.push({ at, type: 'count', value: beats - i });
    }
    start += beats * interval;
    this.marks.push({ at: start, type: 'play' });
    this.begin(start, this.position);
    this.pump();
    this.timer = window.setInterval(() => { this.pump(); this.report(); }, 100);
    this.frame = requestAnimationFrame(this.draw);
  }

  pause() {
    if (this.state === 'paused') return;
    this.position = this.currentTime;
    this.halt();
    this.announce('pause');
  }

  /** Sound a pitch, or a chord from the bottom up, for finding an entrance. */
  sound(pitches: number[], seconds = 1.8) {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime + 0.02;
    pitches.forEach((pitch, i) => {
      const at = now + i * 0.22;
      this.voice(this.counter, pitch, 0.6, at, now + pitches.length * 0.22 + seconds, Infinity);
    });
  }

  /** The next notes of a part at or after a time, lowest first. */
  entrance(time: number, part?: string) {
    const parts = part ? [part] : this.parts;
    return parts.flatMap(label => {
      const own = this.notes.filter(note => note.part === label && !note.percussive && note.end > time + 0.08);
      const first = own[0];
      return first ? own.filter(note => Math.abs(note.start - first.start) < 0.02).map(({ pitch, start }) => ({ part: label, pitch, start })) : [];
    }).sort((a, b) => a.pitch - b.pitch);
  }

  // One event name for everything. React ranks updates by the name of the DOM
  // event they came from, so a real "pause" would overtake the "wrap" that
  // caused it and undo the state set with it.
  private announce(type: PianoEvent['type'], value?: number) {
    this.dispatchEvent(new CustomEvent<PianoEvent>('piano', { detail: { type, value } }));
  }

  private levelOf(part: string, levels = this.levels) {
    return (levels[part] ?? 56) / 100 * headroom;
  }

  // What the singer hears now left the clock a moment ago, up to 0.2 seconds
  // on wireless headphones. The score should follow the sound.
  private heardAt() {
    const context = this.context;
    if (!context) return 0;
    const { outputLatency = 0, baseLatency = 0 } = context as AudioContext;
    return context.currentTime - Math.min(0.5, outputLatency || baseLatency || 0);
  }

  private segmentAt(at: number) {
    return this.segments.findLast(segment => segment.at <= at) ?? this.segments[0];
  }

  private timeAt(at: number) {
    const segment = this.segmentAt(at);
    return segment ? segment.from + Math.max(0, at - segment.at) * segment.rate : this.position;
  }

  private begin(at: number, from: number) {
    this.segments = [{ at, from, rate: this.rate }];
    this.marks = this.marks.filter(mark => mark.type === 'count' || mark.type === 'play');
    this.cursor = from;
    this.finished = false;
    this.carry(at, from);
  }

  // Re-enter notes that began before this point so a singer dropped into the
  // middle of a held note still hears it.
  private carry(at: number, from: number) {
    const { rate } = this.segments.at(-1)!;
    const first = firstAtOrAfter(this.notes, from - this.longest);
    const last = firstAtOrAfter(this.notes, from);
    for (const note of this.notes.slice(first, last)) {
      if (note.percussive || note.end - from < 0.12 || note.start >= from - 1e-6) continue;
      this.schedule(note, at, at + (this.cut(note.end, from) - from) / rate, Math.min(1.2, (from - note.start) / rate), from);
    }
  }

  private cut(end: number, from: number) {
    return this.loop && from < this.loop.b ? Math.min(end, this.loop.b) : end;
  }

  private schedule(note: Note, at: number, end: number, elapsed = 0, from = note.start) {
    const bus = this.buses.get(note.part);
    if (!bus) return;
    const stop = note.percussive ? Math.min(end, at + 0.12) : end;
    this.voice(bus, note.pitch, velocityGain(note.velocity), at, stop, note.end, elapsed, note, from);
  }

  private voice(bus: AudioNode, pitch: number, level: number, at: number, end: number, scoreEnd: number, elapsed = 0, note?: Note, from = 0) {
    const context = this.context!;
    const root = pianoRoot(pitch);
    const buffer = this.bank.get(root) ?? [...this.bank].sort(([a], [b]) => Math.abs(a - pitch) - Math.abs(b - pitch))[0]?.[1];
    if (!buffer) return;
    const base = this.bank.has(root) ? root : [...this.bank.keys()].sort((a, b) => Math.abs(a - pitch) - Math.abs(b - pitch))[0];
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((pitch - base) / 12);
    source.connect(gain).connect(bus);
    source.start(at, elapsed * source.playbackRate.value);
    source.stop(end + release * 8);
    const voice: Voice = { source, gain, start: at, end, scoreEnd, level };
    if (note?.swell) {
      voice.note = note;
      voice.envelope = envelopes.get(buffer);
      if (!voice.envelope) envelopes.set(buffer, voice.envelope = envelopeOf(buffer.getChannelData(0), buffer.sampleRate));
    }
    this.shape(voice, at, from, elapsed > 0);
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      gain.disconnect();
    };
  }

  // Write a note's loudness from one moment to its release.
  private shape(voice: Voice, at: number, from: number, fadeIn = false) {
    const { gain: { gain }, note, envelope, level } = voice;
    const value = (time: number) => note && envelope ? level * swellGain(note, time) * sustainGain(note, envelope, time) : level;
    const end = Math.max(voice.end, at + 0.03);
    if (fadeIn) {
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(value(from), at + 0.015);
    } else gain.setValueAtTime(value(from), at);
    if (note?.swell) {
      const { rate } = this.segments.at(-1)!;
      const last = Math.min(note.swell[1][0], from + (end - at) * rate);
      const first = Math.max(from + 0.03, note.swell[0][0]);
      if (first < last) gain.linearRampToValueAtTime(value(first), at + (first - from) / rate);
      for (let time = first + swellStep; time < last; time += swellStep) gain.linearRampToValueAtTime(value(time), at + (time - from) / rate);
      if (first < last) gain.linearRampToValueAtTime(value(last), at + (last - from) / rate);
    }
    gain.setTargetAtTime(0, end, release);
  }

  private click(at: number, accent: boolean, bus: AudioNode) {
    const node = playClick(this.context!, bus, at, accent);
    this.clickNodes.set(node, at);
    node.onended = () => this.clickNodes.delete(node);
  }

  private pump() {
    const context = this.context;
    if (this.state !== 'playing' || !context) return;
    const horizon = context.currentTime + lookahead;
    // A very short loop can turn several times inside one lookahead.
    for (let guard = 0; guard < 64 && !this.finished; guard++) {
      const segment = this.segments.at(-1)!;
      const loop = this.loop && this.cursor < this.loop.b - 1e-6 ? this.loop : undefined;
      const boundary = loop ? loop.b : this.duration;
      const until = Math.min(boundary, segment.from + (horizon - segment.at) * segment.rate);
      if (until <= this.cursor) return;
      const place = (time: number) => segment.at + (time - segment.from) / segment.rate;
      for (let i = firstAtOrAfter(this.notes, this.cursor); i < this.notes.length && this.notes[i].start < until - 1e-6; i++) {
        const note = this.notes[i];
        this.schedule(note, place(note.start), place(Math.min(note.end, boundary)));
      }
      for (let i = firstAtOrAfter(this.beats, this.cursor); i < this.beats.length && this.beats[i].time < until - 1e-6; i++) {
        this.click(place(this.beats[i].time), this.beats[i].accent, this.metronome);
      }
      this.cursor = until;
      if (until < boundary) return;
      const at = place(boundary);
      if (!loop) {
        this.marks.push({ at, type: 'ended' });
        this.finished = true;
        return;
      }
      const turn = this.planTurn?.(this.marks.filter(mark => mark.type === 'wrap').length) ?? {};
      if (turn.stop) {
        this.marks.push({ at, type: 'complete' });
        this.finished = true;
        return;
      }
      this.segments.push({ at, from: loop.a, rate: turn.rate ?? this.rate });
      this.marks.push({ at, type: 'wrap' });
      if (turn.levels) {
        for (const [part, bus] of this.buses) bus.gain.setTargetAtTime(this.levelOf(part, turn.levels), at, 0.01);
      }
      this.cursor = loop.a;
      this.carry(at, loop.a);
    }
  }

  // Keep what is sounding, drop what is only planned, and plan again from the
  // current instant. Held notes are re-timed instead of being struck twice.
  private replan() {
    const context = this.context!;
    const at = context.currentTime + 0.01;
    if (at < this.segments[0].at) {
      // Still counting in. The clicks keep their place.
      this.silence(at, true);
      this.begin(this.segments[0].at, this.segments[0].from);
      this.pump();
      return;
    }
    const here = this.timeAt(at);
    const heard = this.segmentAt(this.heardAt());
    this.marks = this.marks.filter(mark => mark.at <= at);
    this.finished = false;
    const held: Voice[] = [];
    for (const voice of this.voices) {
      if (voice.scoreEnd === Infinity || voice.end <= at) continue;
      if (voice.start > at) {
        this.drop(voice);
        continue;
      }
      const remaining = this.cut(voice.scoreEnd, here) - here;
      if (remaining <= 0) continue;
      voice.end = at + remaining / this.rate;
      voice.gain.gain.cancelScheduledValues(at);
      held.push(voice);
      voice.source.stop(voice.end + release * 8);
    }
    this.dropClicks(at);
    for (const [part, bus] of this.buses) {
      bus.gain.cancelScheduledValues(at);
      bus.gain.setTargetAtTime(this.levelOf(part), at, 0.01);
    }
    this.segments = [...(heard && heard.at < at ? [heard] : []), { at, from: here, rate: this.rate }];
    for (const voice of held) this.shape(voice, at, here);
    this.cursor = here;
    this.pump();
  }

  private drop(voice: Voice) {
    voice.source.onended = null;
    try { voice.source.stop(); } catch { /* It has already finished. */ }
    voice.source.disconnect();
    voice.gain.disconnect();
    this.voices.delete(voice);
  }

  private dropClicks(after: number) {
    for (const [node, at] of this.clickNodes) {
      if (at <= after) continue;
      node.onended = null;
      try { node.stop(); } catch { /* It has already finished. */ }
      node.disconnect();
      this.clickNodes.delete(node);
    }
  }

  // Stop everything with a short fade, since cutting a waveform clicks.
  private silence(at: number, keepClicks = false) {
    for (const voice of this.voices) {
      if (voice.start > at) this.drop(voice);
      else {
        voice.gain.gain.cancelScheduledValues(at);
        voice.gain.gain.setTargetAtTime(0, at, 0.012);
        try { voice.source.stop(at + 0.09); } catch { /* It has already finished. */ }
        voice.end = at;
      }
    }
    if (!keepClicks) this.dropClicks(at);
  }

  private halt() {
    window.clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
    if (this.context && this.state === 'playing') {
      const now = this.context.currentTime;
      this.silence(now);
      for (const [part, bus] of this.buses) {
        bus.gain.cancelScheduledValues(now);
        bus.gain.setTargetAtTime(this.levelOf(part), now, 0.01);
      }
    }
    this.state = 'paused';
    this.segments = [];
    this.marks = [];
  }

  private readonly draw = () => {
    if (this.state !== 'playing') return;
    this.report();
    if (this.state === 'playing') this.frame = requestAnimationFrame(this.draw);
  };

  // Tell the interface about events when they are heard, not when planned.
  private report() {
    const heard = this.heardAt();
    while (this.state === 'playing' && this.marks.length && this.marks[0].at <= heard) {
      const mark = this.marks.shift()!;
      if (mark.type === 'count') this.announce('count', mark.value);
      else if (mark.type === 'play') this.announce('play');
      else if (mark.type === 'wrap') {
        this.lastBoundary = -1;
        this.announce('wrap');
      } else {
        const { type } = mark;
        const loop = this.loop;
        // Let the last chord ring instead of fading it with the transport.
        const ringing = [...this.voices];
        this.voices.clear();
        this.position = type === 'complete' && loop ? loop.a : this.duration;
        this.halt();
        for (const voice of ringing) this.voices.add(voice);
        this.ended = type === 'ended';
        this.announce(type === 'ended' ? 'ended' : 'wrap');
        this.announce('pause');
        return;
      }
    }
    if (this.state !== 'playing') return;
    const time = this.currentTime;
    const boundary = firstAtOrAfter(this.boundaries, time + 0.001);
    const now = performance.now();
    if (boundary !== this.lastBoundary || now - this.lastUpdate > 240) {
      this.lastBoundary = boundary;
      this.lastUpdate = now;
      // A turn leaves only the current segment and whatever is still planned.
      const current = this.segments.findLastIndex(segment => segment.at <= heard);
      if (current > 0) this.segments.splice(0, current);
      this.announce('timeupdate');
    }
  }

  // A phone call or an unplugged headset suspends the hardware clock.
  private readonly contextChanged = () => {
    if (this.state === 'playing' && this.context && this.context.state !== 'running') this.pause();
  };
}

/** Metronome for a recording or silent scroll, which keep their own clocks. */
export function followWithClicks(context: AudioContext, beats: Beat[], read: () => { time: number; rate: number; until?: number } | undefined) {
  const output = context.createGain();
  output.connect(context.destination);
  let next = -1;
  let expected = 0;
  let checked = context.currentTime;
  const step = () => {
    const state = read();
    const now = context.currentTime;
    if (!state || context.state !== 'running') { next = -1; return; }
    // Find the place again after a seek or a loop, not on ordinary jitter.
    if (next < 0 || Math.abs(state.time - (expected + (now - checked) * state.rate)) > 0.08) next = firstAtOrAfter(beats, state.time - 0.01);
    expected = state.time;
    checked = now;
    while (next < beats.length && beats[next].time < state.time + 0.18 * state.rate && beats[next].time < (state.until ?? Infinity) - 0.01) {
      playClick(context, output, now + Math.max(0, (beats[next].time - state.time) / state.rate), beats[next].accent);
      next++;
    }
  };
  step();
  const timer = window.setInterval(step, 40);
  return () => { window.clearInterval(timer); output.disconnect(); };
}
