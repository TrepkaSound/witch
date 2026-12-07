// Distance, as heard in real life (docs/notes/sequencer.md, Space; the composer, 2026-12-05: "a realistic sense of the volume
// dropping by the inverse square law, and to remove the limitation that the music must not drop below a certain level. If we
// keep moving away, it keeps getting quieter. I'd like filtering effects mimicking distance too."). Plain rules: no Web Audio here
// (platform/audio/sequencerSpace.ts plays them).
//
// - The level: from the reference distance (where the mix is heard as mixed), with no floor. Real life's inverse square law is
//   6 dB down each time the distance doubles; played gentler, 4 (2026-12-05, SPACE.dbPerDoubling).
// - The filtering: air absorption (ISO 9613-1), which takes the highs first and more the further you go; at 20 °C and 50%
//   humidity about 0.5 dB at 1 kHz, 3 dB at 4 kHz and 10 dB at 8 kHz every 100 m; played three times over (2026-12-05,
//   SPACE.airScale: the stage asks for the shelves of three times the distance). Played as a stack of gentle treble shelves an
//   octave apart, their gains fitted to the loss (rules/biquadFit.ts), so it moves smoothly as the distance does.
// - The reverb (the composer, 2026-12-05: "a simple reverb effect that is applied when the distance is turned up"): what comes
//   back from the land round about falls more slowly than the sound coming straight (about 3 dB a doubling against 6), so the
//   further away, the more of the music is reverb. None at the reference distance, faded in over the next doubling; 18 dB under
//   the direct sound at 20 m, level with it at about 1.3 km, a little over it at 3 km.
import { fitGains, type EqBand } from "./biquadFit";

/** The distance (m) the mix is heard as mixed: nearer isn't offered (it would only get louder). */
/** The level's fall each time the distance doubles (dB; real life's 6), and how many times real air's loss of the highs is
 *  played (the composer, 2026-12-05: "can we exaggerate the filtering effect of distance but make the slope of the volume
 *  drop-off a bit gentler"). */
export const SPACE = { refDistance: 10, minDistance: 10, maxDistance: 3000, tempC: 20, humidity: 50, deepest: 60, dbPerDoubling: 4, airScale: 3 } as const;

/** The distance reverb: its level against the direct sound at 20 m (dB), its rise each doubling (dB), its decay (s). */
export const DISTANCE_REVERB = { at20: -18, perDoubling: 3, decay: 2.5 } as const;

/** The distance reverb's gain against the direct sound at `distance` metres (0 at the reference distance and nearer). */
export function reverbGain(distance: number): number {
  const ref = SPACE.refDistance;
  if (distance <= ref) return 0;
  const db = DISTANCE_REVERB.at20 + DISTANCE_REVERB.perDoubling * Math.log2(Math.max(distance, 2 * ref) / (2 * ref));
  return Math.pow(10, db / 20) * Math.min(1, Math.log2(distance / ref)); // (faded in over the first doubling)
}

/** The level (dB) at `distance` metres: SPACE.dbPerDoubling down each doubling from the reference distance (gentler than the
 *  inverse square law's 6), no floor. */
export const distanceDb = (distance: number) => -SPACE.dbPerDoubling * Math.log2(Math.max(SPACE.refDistance, distance) / SPACE.refDistance);

/** Air's absorption of a frequency (dB a metre), by ISO 9613-1: oxygen's and nitrogen's relaxation and the classical loss, at a
 *  temperature (°C), relative humidity (%) and sea-level pressure. */
export function airAbsorption(f: number, tempC: number = SPACE.tempC, humidity: number = SPACE.humidity): number {
  const T = tempC + 273.15, T0 = 293.15, T01 = 273.16, pr = 1; // (pressure as a share of the reference: sea level)
  const psat = Math.pow(10, -6.8346 * Math.pow(T01 / T, 1.261) + 4.6151);
  const h = (humidity * psat) / pr; // (water vapour's molar concentration, %)
  const frO = pr * (24 + (4.04e4 * h * (0.02 + h)) / (0.391 + h));
  const frN = pr * Math.pow(T / T0, -0.5) * (9 + 280 * h * Math.exp(-4.17 * (Math.pow(T / T0, -1 / 3) - 1)));
  const f2 = f * f;
  return 8.686 * f2 * (1.84e-11 / pr * Math.sqrt(T / T0)
    + Math.pow(T / T0, -2.5) * ((0.01275 * Math.exp(-2239.1 / T)) / (frO + f2 / frO) + (0.1068 * Math.exp(-3352 / T)) / (frN + f2 / frN)));
}

/** The bands the filtering is set by (Hz): an octave apart. */
export const AIR_BANDS = [250, 500, 1000, 2000, 4000, 8000, 16000] as const;

/** The loss (dB, 0 or more, no more than SPACE.deepest: beyond it, gone) at each band, `distance` metres away. */
export const airLoss = (distance: number) => AIR_BANDS.map(f => Math.min(SPACE.deepest, airAbsorption(f) * Math.max(0, distance)));

/** Third-octaves from 200 Hz to 16 kHz: where the shelves are fitted to the loss. */
export const FIT_AT = Array.from({ length: 20 }, (_, i) => 200 * Math.pow(2, i / 3));

/** The treble shelves that play the loss, one an octave below each band (at the octave's midpoint), their gains fitted to air's
 *  loss at every third-octave (rules/biquadFit.ts), so the shelves' overlaps are allowed for. */
export function airShelves(distance: number, sampleRate = 48000): EqBand[] {
  const bank = AIR_BANDS.map(f => ({ kind: "highshelf" as const, frequency: f / Math.SQRT2, gain: 0, Q: 1 }));
  if (distance <= 0) return bank;
  const loss = FIT_AT.map(f => airAbsorption(f) * distance), gone = 40; // (40 dB down and more is heard only as gone)
  // (a small loss is heard as a change of tone, so the small ones are weighted to come out nearest)
  return fitGains(bank, FIT_AT, loss.map(l => -Math.min(gone, l)), sampleRate, SPACE.deepest, loss.map(l => 1 / (1 + (Math.min(gone, l) / 12) ** 2)), loss.map(l => l >= gone));
}

/** Where a direction (degrees: 0 ahead, 90 right, ±180 behind, -90 left) puts a source one metre off, for a panner whose
 *  listener faces -z with +x to the right. */
export const directionXZ = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180), z: -Math.cos((deg * Math.PI) / 180) });
