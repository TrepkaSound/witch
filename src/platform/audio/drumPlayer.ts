// The drum player (docs/notes/sequencer.md; the composer, 2026-12-03: "We'd better make a drum player then!"): plays a kit's
// samples (platform/audio/drumKits.ts) at times on the audio clock, by General MIDI drum note (36 the kick: rules/drumKits.ts),
// louder with velocity, the hi-hats cutting each other off (CHOKES). Each hit is a one-shot: a note's length doesn't matter. The
// kicks (slots A and B, rules/mixer.ts KICK_SLOTS) go to the sidechain's key as well, if there is one.
import { CHOKES, noteSlot, velocityGain } from "../../rules/drumKits";
import { KICK_SLOTS } from "../../rules/mixer";
import type { DrumKitSamples } from "./drumKits";

interface Hit { src: AudioBufferSourceNode; gain: GainNode }

export class DrumPlayer {
  /** the kit played (0 is kit A) */
  kit = 0;
  private sounding = new Map<number, Set<Hit>>();

  constructor(private ctx: BaseAudioContext, private samples: DrumKitSamples, private out: AudioNode, private key: AudioNode | null = null) {}

  /** A hit of MIDI note `note` (36-51), velocity 1-127, at `time` (the audio clock's seconds). Notes outside the kit are ignored. */
  play(note: number, velocity: number, time: number): void {
    const slot = noteSlot(note);
    if (slot === null) return;
    for (const victim of CHOKES[slot] ?? []) this.cut(victim, time);
    const buffer = this.samples.sample(this.kit, slot);
    if (!buffer) return;
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = buffer; gain.gain.value = velocityGain(velocity);
    src.connect(gain); gain.connect(this.out);
    if (this.key && KICK_SLOTS.includes(slot)) gain.connect(this.key);
    const hit = { src, gain }, set = this.sounding.get(slot) ?? new Set<Hit>();
    set.add(hit); this.sounding.set(slot, set);
    src.onended = () => { set.delete(hit); gain.disconnect(); };
    src.start(time);
  }

  /** A slot's hits stopped at `time`: a 5 ms fade, so it doesn't click. */
  private cut(slot: number, time: number): void {
    for (const h of this.sounding.get(slot) ?? []) {
      h.gain.gain.setTargetAtTime(0, time, 0.005 / 3);
      try { h.src.stop(time + 0.02); } catch { /* already stopped */ }
    }
    this.sounding.get(slot)?.clear();
  }

  /** Everything stopped now (a fade). */
  stopAll(): void { for (const slot of this.sounding.keys()) this.cut(slot, this.ctx.currentTime); }
}
