// The sequencer's mixer rules (docs/notes/sequencer.md): the sidechain compressor's curve, the hall reverb's range, and who is
// heard when something is muted or soloed. Plain rules: no Web Audio here (platform/audio/sequencerBuses.ts plays them).
//
// The composer, 2026-12-04: "route all non-drum buses through a 'sidechain' bus and add a sidechain compressor to that bus which
// responds to the kick drum in the drum bus. Include a control for the amount of sidechain pumping." A real compressor, keyed by
// "either slot A or B as I've made space for two alternative kick drum sounds".

/** The drum slots that key the sidechain: A and B, the two kicks. */
export const KICK_SLOTS: readonly number[] = [0, 1];

/** The sidechain: a ducker keyed by the kicks. When the kicks' peak goes over the threshold (dBFS), the music is turned down by
 *  the amount's depth (amount 1: `depth` dB) within the attack, held there while the kick stays over, then let back up over the
 *  release. The composer, 2026-12-05: "The sidechain threshold can come up a bit so it is only triggered by the transient of the
 *  kick": kit A's kicks peak at -13.7 and -10.1 dBFS at velocity 100 and stay over -16 dBFS for about 40 and 60 ms (over -20,
 *  the old default's, 180 and 110 ms), so the default threshold is -16 and the depth no longer depends on how loud the kick is.
 *  The kick is heard before its channel's fader, so muting the drums still pumps. */
export const SIDECHAIN = {
  depth: 24, threshold: -16, thresholdMin: -40, thresholdMax: 0, attack: 0.001, peakRelease: 0.02,
  releaseMin: 0.02, releaseMax: 1, release: 0.18, amount: 0.4,
} as const;

/** The reduction (dB, 0 or more) while a kick at `keyDb` (dBFS peak) is heard, at an amount (0-1) and threshold (dBFS). */
export function sidechainReduction(keyDb: number, amount: number, threshold: number = SIDECHAIN.threshold): number {
  return keyDb > threshold ? Math.min(1, Math.max(0, amount)) * SIDECHAIN.depth : 0;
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
