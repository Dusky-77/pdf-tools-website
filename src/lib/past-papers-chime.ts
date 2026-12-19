/**
 * Web Audio "batch finished" alert for the past-paper fetcher.
 *
 * When the page is in the background and a batch finishes, the user gets three
 * chimes spaced five seconds apart (at 0 s, 5 s and 10 s — a 15-second alert
 * window). If they come back to the tab before it is over, the remaining
 * chimes are cancelled.
 *
 * Browsers block audio unless it was unlocked by a user gesture, so `arm()`
 * must run synchronously inside the click that starts a batch. The chimes are
 * scheduled on the audio clock instead of with timers, because background tabs
 * throttle timers but keep playing already-scheduled Web Audio.
 */

const REPEATS = 3;
const INTERVAL_SECONDS = 5;
const PEAK_GAIN = 0.16;

type Voice = { osc: OscillatorNode; gain: GainNode };

const NOTES: { freq: number; offset: number; length: number }[] = [
  { freq: 1046.5, offset: 0, length: 0.42 }, // C6
  { freq: 1318.51, offset: 0.11, length: 0.42 }, // E6
  { freq: 1567.98, offset: 0.22, length: 0.95 }, // G6
];

function scheduleChime(
  ctx: AudioContext,
  master: AudioNode,
  at: number,
  voices: Set<Voice>
): void {
  for (const note of NOTES) {
    // A sine fundamental plus a quiet octave harmonic gives a soft bell-like
    // tone without needing an audio asset.
    for (const [harmonic, gainScale] of [
      [1, 1],
      [2, 0.22],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = at + note.offset;
      const end = start + note.length;
      osc.type = "sine";
      osc.frequency.setValueAtTime(note.freq * harmonic, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(PEAK_GAIN * gainScale, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain).connect(master);
      const voice: Voice = { osc, gain };
      voices.add(voice);
      osc.onended = () => {
        voices.delete(voice);
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // already disconnected
        }
      };
      osc.start(start);
      osc.stop(end + 0.03);
    }
  }
}

export type DoneChime = {
  /** Unlock audio. Call synchronously inside the user gesture that starts a run. */
  arm: () => void;
  /** Schedule the three-chime alert (0 s, 5 s, 10 s). */
  start: () => void;
  /** Immediately silence anything sounding or scheduled. */
  stop: () => void;
  /** Stop and release the audio context (on unmount). */
  dispose: () => void;
};

export function createDoneChime(): DoneChime {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let voices = new Set<Voice>();
  let generation = 0;
  let running = false;

  const ensureContext = (): AudioContext | null => {
    if (typeof window === "undefined") return null;
    if (ctx && ctx.state !== "closed") return ctx;
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
      voices = new Set();
    } catch {
      ctx = null;
      master = null;
    }
    return ctx;
  };

  const stop = () => {
    running = false;
    generation += 1;
    if (ctx) {
      const now = ctx.currentTime;
      for (const voice of voices) {
        try {
          voice.gain.gain.cancelScheduledValues(0);
          voice.gain.gain.setValueAtTime(0.0001, now);
          voice.osc.stop(now);
        } catch {
          // node already finished
        }
        try {
          voice.osc.disconnect();
          voice.gain.disconnect();
        } catch {
          // already disconnected
        }
      }
    }
    voices.clear();
  };

  return {
    arm() {
      const context = ensureContext();
      if (context && context.state === "suspended") {
        void context.resume().catch(() => undefined);
      }
    },
    start() {
      if (running) return;
      const context = ensureContext();
      if (!context || !master) return;
      running = true;
      const myGeneration = ++generation;
      const begin = () => {
        if (!running || myGeneration !== generation || !ctx || !master) return;
        const t0 = ctx.currentTime + 0.06;
        for (let i = 0; i < REPEATS; i += 1) {
          scheduleChime(ctx, master, t0 + i * INTERVAL_SECONDS, voices);
        }
      };
      if (context.state === "running") {
        begin();
      } else {
        context.resume().then(begin).catch(() => {
          running = false;
        });
      }
    },
    stop,
    dispose() {
      stop();
      const context = ctx;
      ctx = null;
      master = null;
      if (context && context.state !== "closed") {
        void context.close().catch(() => undefined);
      }
    },
  };
}
