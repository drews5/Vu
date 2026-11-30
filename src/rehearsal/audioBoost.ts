export type AudioBoostPipeline = {
  ensureAttached: (primary: HTMLAudioElement, mix: HTMLAudioElement | null, volumePercent: number, mixBlendLevel: number, isBlend: boolean) => boolean;
  updateLevels: (primary: HTMLAudioElement | null, mix: HTMLAudioElement | null, volumePercent: number, mixBlendLevel: number, isBlend: boolean) => void;
  resumeContext: () => void;
  dispose: () => void;
};

function makeSoftLimiterCurve(): Float32Array<ArrayBuffer> {
  const samples = 4096;
  const curve = new Float32Array(new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT));
  const kneeStart = 0.86;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const abs = Math.abs(x);
    if (abs <= kneeStart) {
      curve[i] = x;
    } else {
      const excess = abs - kneeStart;
      const maxExcess = 1 - kneeStart;
      const compressed = kneeStart + maxExcess * Math.tanh(excess / maxExcess);
      curve[i] = Math.sign(x) * Math.min(0.985, compressed);
    }
  }
  return curve;
}

export function createAudioBoostPipeline(): AudioBoostPipeline {
  let ctx: AudioContext | null = null;
  let primaryEl: HTMLAudioElement | null = null;
  let mixEl: HTMLAudioElement | null = null;
  let primarySrc: MediaElementAudioSourceNode | null = null;
  let mixSrc: MediaElementAudioSourceNode | null = null;
  let primaryGain: GainNode | null = null;
  let mixGain: GainNode | null = null;
  let boostGain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;
  let shaper: WaveShaperNode | null = null;
  let outputGain: GainNode | null = null;
  let failed = false;

  function ensureContext() {
    if (failed || !window.AudioContext) return null;
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioContext();
        boostGain = ctx.createGain();
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.14;

        shaper = ctx.createWaveShaper();
        shaper.curve = makeSoftLimiterCurve();
        shaper.oversample = '2x';

        outputGain = ctx.createGain();
        outputGain.gain.value = 0.96;

        boostGain.connect(limiter);
        limiter.connect(shaper);
        shaper.connect(outputGain);
        outputGain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      failed = true;
      return null;
    }
  }

  function ensureAttached(
    primary: HTMLAudioElement,
    mix: HTMLAudioElement | null,
    volumePercent: number,
    mixBlendLevel: number,
    isBlend: boolean,
  ): boolean {
    if (failed) return false;
    const context = ensureContext();
    if (!context || !boostGain) return false;

    try {
      if (primary !== primaryEl) {
        primarySrc?.disconnect();
        primaryGain?.disconnect();
        primarySrc = context.createMediaElementSource(primary);
        primaryGain = context.createGain();
        primaryGain.gain.value = 1;
        primarySrc.connect(primaryGain);
        primaryGain.connect(boostGain);
        primaryEl = primary;
        primary.volume = 1;
      }

      if (mix && mix !== mixEl) {
        mixSrc?.disconnect();
        mixGain?.disconnect();
        mixSrc = context.createMediaElementSource(mix);
        mixGain = context.createGain();
        mixSrc.connect(mixGain);
        mixGain.connect(boostGain);
        mixEl = mix;
        mix.volume = 1;
      }

      updateLevels(primary, mix, volumePercent, mixBlendLevel, isBlend);
      return true;
    } catch {
      failed = true;
      return false;
    }
  }

  function updateLevels(
    primary: HTMLAudioElement | null,
    mix: HTMLAudioElement | null,
    volumePercent: number,
    mixBlendLevel: number,
    isBlend: boolean,
  ) {
    const clampedPct = Math.min(500, Math.max(0, volumePercent));
    if (primarySrc && boostGain && ctx) {
      const now = ctx.currentTime;
      boostGain.gain.setTargetAtTime(clampedPct / 100, now, 0.015);
      if (mixGain) {
        mixGain.gain.setTargetAtTime(isBlend ? mixBlendLevel : 0, now, 0.015);
      }
      if (primary) primary.volume = 1;
      if (mix) mix.volume = 1;
    } else {
      const scalar = Math.min(1, clampedPct / 100);
      if (primary) primary.volume = scalar;
      if (mix) mix.volume = isBlend ? Math.min(1, scalar * mixBlendLevel) : 0;
    }
  }

  function resumeContext() {
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    try {
      primarySrc?.disconnect();
      mixSrc?.disconnect();
      primaryGain?.disconnect();
      mixGain?.disconnect();
      boostGain?.disconnect();
      limiter?.disconnect();
      shaper?.disconnect();
      outputGain?.disconnect();
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    } catch { /* Ignore audio teardown errors. */ }
    ctx = null;
    primaryEl = null;
    mixEl = null;
  }

  return { ensureAttached, updateLevels, resumeContext, dispose };
}
