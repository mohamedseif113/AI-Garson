let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === "closed") {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export async function unlockSound(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") await ctx.resume();
    return ctx.state === "running";
  } catch {
    return false;
  }
}

/**
 * Plays a short (<1.2s) synthesized cash-register "ka-ching" chime using Web Audio API.
 */
export async function playKaChing(volume = 0.35): Promise<void> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => undefined);
    }
    if (ctx.state !== "running") return;

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(Math.max(0.05, Math.min(0.6, volume)), now);
    master.connect(ctx.destination);

    // 1. Short metallic drawer latch click ("ka-")
    const noiseLen = Math.floor(ctx.sampleRate * 0.045);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (noiseLen * 0.28));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2600, now);
    filter.Q.setValueAtTime(3.2, now);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.45, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    noise.connect(filter);
    filter.connect(clickGain);
    clickGain.connect(master);
    noise.start(now);

    // 2. Double metallic bell ring ("-ching")
    const ring = (freq: number, startOffset: number, duration: number, amp: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(amp, now + startOffset + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // First bell strike
    ring(1567.98, 0.04, 0.45, 0.35);
    ring(3135.96, 0.04, 0.35, 0.16);

    // Second brighter bell strike
    ring(2093.0, 0.13, 0.95, 0.48);
    ring(2637.02, 0.13, 0.85, 0.28);
    ring(4186.01, 0.13, 0.65, 0.14);
  } catch {
    /* ignore audio errors */
  }
}
