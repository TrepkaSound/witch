// The sequencer's mixer rules (docs/notes/sequencer.md): the sidechain compressor's curve, the hall reverb's range, and who is
// heard when something is muted or soloed. Plain rules: no Web Audio here (platform/audio/sequencerBuses.ts plays them).
//
// The composer, 2026-12-04: "route all non-drum buses through a 'sidechain' bus and add a sidechain compressor to that bus which
// responds to the kick drum in the drum bus. Include a control for the amount of sidechain pumping." A real compressor, keyed by
// "either slot A or B as I've made space for two alternative kick drum sounds".

/** The drum slots that key the sidechain: A and B, the two kicks. */
export const KICK_SLOTS: readonly number[] = [0, 1];

/** The sidechain compressor: a hard knee at RATIO:1; the amount (0-1) lowers the threshold from 0 dBFS down by thresholdRange dB
 *  (kit A's kicks peak around -14 and -10 dBFS at velocity 100: about 6 and 9 dB of pumping at the default).
 *  Attack fixed fast; release the composer's (seconds). The kick is heard before its channel's fader, so muting the drums still pumps. */
export const SIDECHAIN = {
  ratio: 10, thresholdRange: 50, attack: 0.001, peakRelease: 0.02,
  releaseMin: 0.02, releaseMax: 1, release: 0.18, amount: 0.4,
} as const;

/** The threshold (dBFS) for an amount (0-1). */
export const sidechainThreshold = (amount: number) => -Math.min(1, Math.max(0, amount)) * SIDECHAIN.thresholdRange;

/** The gain reduction (dB, 0 or more) for a kick at `keyDb` (dBFS peak) at an amount (0-1); none at amount 0. */
export function sidechainReduction(keyDb: number, amount: number): number {
  const over = keyDb - sidechainThreshold(amount);
  return amount <= 0 || over <= 0 ? 0 : over * (1 - 1 / SIDECHAIN.ratio);
}

/** The hall reverb's decay (seconds to fall 60 dB; the composer, 2026-12-04: "a decay time control ranging from 0.25s to 10s but we
 *  can default at 5s"), the low cut on what goes in ("frequencies below 200Hz filtered off"), and the pre-delay. */
export const REVERB = { decayMin: 0.25, decayMax: 10, decay: 5, lowCut: 200, preDelay: 0.02 } as const;

export interface Audible { dry: boolean; send: boolean }

/** Who is heard. A muted channel is silent, its reverb send too (the send is after the fader and the mute, as in Logic). While
 *  anything is soloed, only soloed channels are heard; soloing the reverb plays just the reverb, of every channel sending to it.
 *  The reverb's return is solo-safe: heard (unless muted) when channels are soloed, with only their sends in it. */
export function audible(ch: { mute: boolean; solo: boolean }, anyChannelSolo: boolean, reverbSolo: boolean): Audible {
  const soloing = anyChannelSolo || reverbSolo;
  return { dry: !ch.mute && (!soloing || ch.solo), send: !ch.mute && (!soloing || ch.solo || reverbSolo) };
}
