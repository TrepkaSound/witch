// Playing a tune's section (rules/tunes.ts; docs/notes/sequencer.md): which variation each part plays, and when, and in what key.
// Plain rules: no Web Audio here (platform/audio/sequencer.ts schedules what this gives).
//
// The composer, 2026-12-04:
// - "we want the game to drive the 'intensity' with some randomness": at each of its own variation boundaries, a part picks a
//   variation near the intensity (0 its first, calmest; 1 its last, busiest), at random, nearer ones likelier.
// - "the instruments move quite independently but perhaps they have a collective intensity 'score'": the parts' average is pulled
//   back towards the intensity (a part picks a little lighter when the others are heavy, and heavier when they're light).
// - "The same variation can play twice in a row for any specific instrument but probably every time we come around 8 bars at
//   least one thing must change": at each 8-bar line, if nothing has changed since the last one, a part choosing there changes.
// - Key changes (the composer's idea, 2026-12-04): the pitched parts move to a new root at the next 8-bar line, by the shorter
//   way round (at most 6 semitones), so a bass stays a bass. Drums never move.
import type { MidiBlock } from "./midiBlocks";
import type { SeqEvent } from "./sequencer";

/** How a part plays: its variations (each `barsPer` bars) and whether it moves with the key (not drums). */
export interface PlayPart { barsPer: number; variations: MidiBlock[]; pitched: boolean }

/** The spread of the random pick (in intensity: about 2/3 of picks within this of the target), how hard the parts' average is
 *  pulled back, and the lines where something must have changed. */
export const TUNE = { spread: 0.2, pull: 0.5, changeEvery: 8, keyEvery: 8 } as const;

/** A variation's place from calm (0) to busy (1); a part with one variation sits in the middle and doesn't count. */
export const levelOf = (i: number, count: number) => (count <= 1 ? 0.5 : i / (count - 1));

/** The semitones from one root to another, the shorter way round (-5 to +6). */
export function keyShift(from: number, to: number): number { const d = (((to - from) % 12) + 12) % 12; return d > 6 ? d - 12 : d; }

export class TunePlan {
  /** the game's intensity (0-1), read whenever a choice is made */
  intensity = 0.5;
  /** the shift (semitones) wanted: it takes effect at the next 8-bar line */
  wantShift = 0;
  /** per part: the variation chosen at each of its boundaries (by bar) */
  private picks: Map<number, number>[];
  private current: number[];
  private shifts: number[] = [];
  private shift = 0;
  private decided = 0;
  private lastChange = 0;

  constructor(readonly parts: PlayPart[], readonly barBeats: number, private rand: () => number = Math.random) {
    this.picks = parts.map(() => new Map());
    this.current = parts.map(() => -1);
  }

  /** The variation part `p` plays in the bar `bar` (from 0). */
  variationAt(p: number, bar: number): number {
    const at = Math.floor(Math.max(0, bar) / this.parts[p].barsPer) * this.parts[p].barsPer;
    this.decideTo(at);
    return this.picks[p].get(at) ?? 0;
  }

  /** The key shift in the bar `bar`. */
  shiftAt(bar: number): number { this.decideTo(Math.max(0, bar)); return this.shifts[Math.max(0, bar)] ?? 0; }

  /** Part `p`'s notes starting in [from, to) (beats from the section's start), shifted into the key if it's pitched. */
  events(p: number, from: number, to: number): SeqEvent[] {
    const part = this.parts[p], slot = part.barsPer * this.barBeats, out: SeqEvent[] = [];
    if (to <= from) return out;
    for (let k = Math.max(0, Math.floor(from / slot)); k * slot - 0.5 < to; k++) { // (a note a hair early belongs to the next slot)
      const v = part.variations[this.variationAt(p, k * part.barsPer)];
      for (const n of v?.notes ?? []) {
        const beat = Math.max(0, k * slot + n.beat);
        if (beat < from || beat >= to) continue;
        const shift = part.pitched ? this.shiftAt(Math.floor(beat / this.barBeats + 1e-9)) : 0;
        out.push({ beat, note: n.note + shift, velocity: n.velocity, length: n.length });
      }
    }
    return out.sort((a, b) => a.beat - b.beat || a.note - b.note);
  }

  /** Every bar up to `bar` decided, in order. */
  private decideTo(bar: number): void { while (this.decided <= bar) this.decide(this.decided++); }

  private decide(bar: number): void {
    if (bar % TUNE.keyEvery === 0) this.shift = this.wantShift;
    this.shifts[bar] = this.shift;
    const choosing = this.parts.flatMap((p, i) => (bar % p.barsPer === 0 ? [i] : []));
    let changed = bar === 0;
    for (const i of choosing) {
      const v = this.pick(i);
      if (v !== this.current[i]) changed = true;
      this.current[i] = v; this.picks[i].set(bar, v);
    }
    if (changed) this.lastChange = bar;
    // the 8-bar rule: nothing changed since the last line? one of the parts choosing here changes
    if (bar > 0 && bar % TUNE.changeEvery === 0 && this.lastChange < bar - TUNE.changeEvery + 1) {
      const can = choosing.filter(i => this.parts[i].variations.length > 1);
      if (can.length) {
        const i = can[Math.floor(this.rand() * can.length)], v = this.pick(i, this.current[i]);
        this.current[i] = v; this.picks[i].set(bar, v); this.lastChange = bar;
      }
    }
  }

  /** A variation for part `i`, near the intensity (nudged against the others' average), at random; never `not`. */
  private pick(i: number, not = -1): number {
    const n = this.parts[i].variations.length;
    if (n <= 1) return 0;
    const others = this.parts.flatMap((p, j) => (j !== i && p.variations.length > 1 && this.current[j] >= 0 ? [levelOf(this.current[j], p.variations.length)] : []));
    const avg = others.length ? others.reduce((a, b) => a + b, 0) / others.length : this.intensity;
    const target = Math.min(1, Math.max(0, this.intensity - TUNE.pull * (avg - this.intensity)));
    const weights = Array.from({ length: n }, (_, v) => (v === not ? 0 : Math.exp(-((levelOf(v, n) - target) ** 2) / (2 * TUNE.spread ** 2))));
    let r = this.rand() * weights.reduce((a, b) => a + b, 0);
    for (let v = 0; v < n; v++) { r -= weights[v]; if (r < 0 && weights[v] > 0) return v; }
    for (let v = n - 1; v >= 0; v--) if (weights[v] > 0) return v; // (rounding: the last that could be picked)
    return 0;
  }
}
