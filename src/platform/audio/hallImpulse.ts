// The hall reverb's impulse response (platform/audio/sequencerBuses.ts; docs/notes/sequencer.md): made, not recorded. The
// composer, 2026-12-04: "a 5s decay time, should be wide and smooth and diffused". So: dense noise from the first moment
// (diffused: no separate echoes), a different noise in each ear (wide: the two sides don't match), building up over the first
// few milliseconds and dying away evenly (smooth). Highs die sooner than the body, as in a real hall, so the tail darkens:
// below about 1 kHz it takes the whole decay to fall 60 dB, the mids 0.7 of it, above about 4 kHz 0.4 of it.
// Plain arithmetic (no Web Audio), so it can be tested.

/** Each band's share of the decay, lowest band first, and where the bands cross (Hz). */
export const HALL_BANDS = { crossovers: [1000, 4000], decays: [1, 0.7, 0.4] } as const;
/** How quickly the reverb builds up at the start (seconds), and the fade at the very end. */
const BUILD = 0.012, END_FADE = 0.05;

/** A small seeded random number generator (mulberry32), so a decay always makes the same hall. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The impulse for a decay (seconds to fall 60 dB), left and right, each scaled to an energy of 1 (so a steady sound sent at 0 dB
 *  comes back at about its own level, whatever the decay). It runs on until the lowest band is 70 dB down. */
export function hallImpulse(decay: number, sampleRate: number, seed = 1): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.ceil((decay * (70 / 60) + BUILD) * sampleRate), fadeFrom = length - Math.round(END_FADE * sampleRate);
  const coef = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
  const [c1, c2] = HALL_BANDS.crossovers.map(coef);
  // each sample, each band's level falls by this much: 60 dB over its decay
  const fall = HALL_BANDS.decays.map(d => Math.pow(10, -3 / (d * decay * sampleRate)));
  const ears: Float32Array<ArrayBuffer>[] = [];
  for (let ear = 0; ear < 2; ear++) {
    const rand = random(seed * 2 + ear * 7919 + 1), out = new Float32Array(length);
    let a1 = 0, b1 = 0, a2 = 0, b2 = 0, gLow = 1, gMid = 1, gHigh = 1, energy = 0;
    for (let i = 0; i < length; i++) {
      const n = rand() * 2 - 1;
      // the bands: two gentle low-passes in a row at each crossover; what's left over above (so the three add back to the noise)
      a1 += c1 * (n - a1); b1 += c1 * (a1 - b1);
      const low = b1, rest = n - low;
      a2 += c2 * (rest - a2); b2 += c2 * (a2 - b2);
      const mid = b2, high = rest - mid;
      let v = low * gLow + mid * gMid + high * gHigh;
      gLow *= fall[0]; gMid *= fall[1]; gHigh *= fall[2];
      v *= 1 - Math.exp(-i / (BUILD * sampleRate));
      if (i >= fadeFrom) v *= 0.5 + 0.5 * Math.cos((Math.PI * (i - fadeFrom)) / (length - fadeFrom));
      out[i] = v; energy += v * v;
    }
    const scale = 1 / Math.sqrt(energy || 1);
    for (let i = 0; i < length; i++) out[i] *= scale;
    ears.push(out);
  }
  return [ears[0], ears[1]];
}
