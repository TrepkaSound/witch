// Playing a tune (rules/tunes.ts; docs/notes/sequencer.md): which section, which variation each part plays, and when, and in what key.
// Plain rules: no Web Audio here (platform/audio/sequencer.ts schedules what this gives).
//
// The composer, 2026-12-04:
// - "we want the game to drive the 'intensity' with some randomness": at each of its own variation boundaries, a part picks a
//   variation near the intensity (0 its first, calmest; 1 its last, busiest), at random, nearer ones likelier.
// - "the instruments move quite independently but perhaps they have a collective intensity 'score'": the parts' average is pulled
//   back towards the intensity (a part picks a little lighter when the others are heavy, and heavier when they're light).
// - "The same variation can play twice in a row for any specific instrument but probably every time we come around 8 bars at
//   least one thing must change": at each 8-bar line, if nothing has changed since the last one, a part choosing there changes.
// - The composer, 2026-12-05: "Let's change the sequence less frequently under normal game conditions - every 8 bars instead of
//   every 4": a part chooses every 8 bars (or at each of its variations, if they're longer). "Instruments should also drop out,
//   it should be normal that they don't all play at the same time a lot of the time - we can even drop down to one instrument
//   sometimes as a matter of course": at each choice, how many parts play is drawn by the intensity (always at least one), the
//   parts playing likelier to stay on than the resting ones to come in.
// - Transposing (the composer, 2026-12-05: "a simple transposition control in semitones +/-"): the pitched parts move by the
//   semitones asked for. Drums never move.
// - A mode (the same day: "filter the midi notes (other than the drum parts) into a specified musical mode"; rules/modes.ts): the
//   pitched parts' notes moved into it, on the tune's root, before transposing.
// - Sections, and the key, while it plays (the composer, 2026-12-05: "I'd like to be able to select a new section and a new key
//   while the song is playing and we will move to that when the next 4-bar repeat comes around"): a section, a transposition or
//   a mode asked for comes in at the next 4-bar line. A new section starts every part afresh there: each plays the section's own
//   file, or its file for every section, or rests.
import type { BlockNote, MidiBlock } from "./midiBlocks";
import { intoMode, type Mode } from "./modes";
import type { SeqEvent } from "./sequencer";

/** A part's file: its variations, each `barsPer` bars. */
export interface PartFile { barsPer: number; variations: MidiBlock[] }
/** A part (a channel): its file for every section (null: none), its sections' own (each winning in its section), and whether it
 *  moves with the key (not drums). */
export interface PlayPart { pitched: boolean; everywhere: PartFile | null; sections: Record<string, PartFile> }

/** The spread of the random pick (in intensity: about 2/3 of picks within this of the target), how hard the parts' average is
 *  pulled back, the lines where something must have changed, the lines where a section or key asked for comes in, and how often
 *  a part chooses (bars, at the least). Who plays: each part past the first is on with a chance of `onCalm` at intensity 0
 *  rising to `onBusy` at 1 (with five parts at 0.5, all five about one time in eleven, one alone about one in twenty-five; at 0,
 *  one alone two times in five), plus `extra` (Nick, 2026-12-06: "on average one more layer playing at any given time"); a
 *  part playing counts `stay` more in the draw of which. Drums (parts not `pitched`) rest in at most one of any `drumsWindow`
 *  choices in a row (Nick, 2026-12-06: "they should be playing no less than 2/3 of the time"). */
export const TUNE = { spread: 0.2, pull: 0.5, changeEvery: 8, switchEvery: 4, chooseEvery: 8, onCalm: 0.2, onBusy: 0.9, stay: 0.5, extra: 1, drumsWindow: 3 } as const;

/** How often a file chooses (bars): every 8, or each of its variations if they're longer (a whole number of them). */
export const chooseEvery = (f: PartFile) => Math.ceil(TUNE.chooseEvery / f.barsPer) * f.barsPer;

/** A variation's place from calm (0) to busy (1); a part with one variation sits in the middle and doesn't count. */
export const levelOf = (i: number, count: number) => (count <= 1 ? 0.5 : i / (count - 1));

/** What a part plays in a bar: the file, the variation (-1: resting) and the bar it was chosen at. */
interface BarPick { file: PartFile | null; v: number; start: number }
const REST = (bar: number): BarPick => ({ file: null, v: -1, start: bar });

/** A variation's notes by the bar they start in (a note a 32nd early belongs to the next bar). */
// module-state: a cache keyed by the variation itself, the same notes every time
const byBar = new WeakMap<MidiBlock, BlockNote[][]>();
function notesByBar(b: MidiBlock): BlockNote[][] {
  let out = byBar.get(b);
  if (!out) {
    out = Array.from({ length: Math.max(1, b.bars) }, () => []);
    for (const n of b.notes) out[Math.min(out.length - 1, Math.max(0, Math.floor((n.beat + 1 / 8) / b.barBeats)))].push(n);
    byBar.set(b, out);
  }
  return out;
}

export class TunePlan {
  /** the game's intensity (0-1), read whenever a choice is made */
  intensity = 0.5;
  /** the section, shift (semitones) and mode (null: as written; on `root`) wanted: each comes in at the next 4-bar line */
  wantSection = "";
  wantShift = 0;
  wantMode: Mode | null = null;
  /** the tune's root as written (0 C to 11 B) */
  root = 0;
  private bars: BarPick[][];
  private current: number[];
  private counts: number[];
  /** each part's last choices (true: it rested), for the drums' rule */
  private rests: boolean[][];
  private shifts: number[] = []; private modes: (Mode | null)[] = []; private sectionsAt: string[] = [];
  private shift = 0; private mode: Mode | null = null; private section = ""; private sectionStart = 0;
  private decided = 0;
  private lastChange = 0;

  constructor(readonly parts: PlayPart[], readonly barBeats: number, private rand: () => number) {
    this.bars = parts.map(() => []);
    this.current = parts.map(() => -1);
    this.counts = parts.map(() => 0);
    this.rests = parts.map(() => []);
  }

  /** The variation part `p` plays in the bar `bar` (from 0); -1 while it rests. */
  variationAt(p: number, bar: number): number { return this.at(p, bar).v; }
  /** How many variations part `p`'s file has in the bar `bar` (0: none in this section). */
  countAt(p: number, bar: number): number { return this.at(p, bar).file?.variations.length ?? 0; }
  /** The key shift, mode and section in the bar `bar`. */
  shiftAt(bar: number): number { this.decideTo(Math.max(0, bar)); return this.shifts[Math.max(0, bar)] ?? 0; }
  modeAt(bar: number): Mode | null { this.decideTo(Math.max(0, bar)); return this.modes[Math.max(0, bar)] ?? null; }
  sectionAt(bar: number): string { this.decideTo(Math.max(0, bar)); return this.sectionsAt[Math.max(0, bar)] ?? this.wantSection; }

  /** Part `p`'s notes starting in [from, to) (beats from the start), moved into the mode and shifted if it's pitched. */
  events(p: number, from: number, to: number): SeqEvent[] {
    const part = this.parts[p], bb = this.barBeats, out: SeqEvent[] = [];
    if (to <= from) return out;
    // (a note up to a 32nd early belongs to the next bar; a bar is decided only once its notes could be due, so a section or key
    // asked for just before a 4-bar line still makes it)
    for (let b = Math.max(0, Math.floor(from / bb)); b * bb - 1 / 8 < to; b++) {
      const pick = this.at(p, b);
      if (pick.v < 0 || !pick.file) continue;
      const varBar = (b - pick.start) % pick.file.barsPer, block = pick.file.variations[pick.v];
      const mode = part.pitched ? this.modeAt(b) : null, shift = part.pitched ? this.shiftAt(b) : 0;
      for (const n of notesByBar(block)[varBar] ?? []) {
        const beat = Math.max(0, b * bb + n.beat - varBar * bb);
        if (beat < from || beat >= to) continue;
        out.push({ beat, note: (mode ? intoMode(n.note, this.root, mode) : n.note) + shift, velocity: n.velocity, length: n.length });
      }
    }
    return out.sort((a, b) => a.beat - b.beat || a.note - b.note);
  }

  private at(p: number, bar: number): BarPick { const b = Math.max(0, bar); this.decideTo(b); return this.bars[p][b]; }

  /** Every bar up to `bar` decided, in order. */
  private decideTo(bar: number): void { while (this.decided <= bar) this.decide(this.decided++); }

  private fileOf(i: number): PartFile | null { const p = this.parts[i]; return p.sections[this.section] ?? p.everywhere; }

  private decide(bar: number): void {
    let changed = bar === 0;
    if (bar % TUNE.switchEvery === 0) {
      this.shift = this.wantShift; this.mode = this.wantMode;
      if (bar === 0 || this.wantSection !== this.section) { this.section = this.wantSection; this.sectionStart = bar; changed = true; }
    }
    this.shifts[bar] = this.shift; this.modes[bar] = this.mode; this.sectionsAt[bar] = this.section;
    const files = this.parts.map((_, i) => this.fileOf(i));
    const choosing = files.flatMap((f, i) => (f && (bar - this.sectionStart) % chooseEvery(f) === 0 ? [i] : []));
    const on = this.whoPlays(choosing, files);
    files.forEach((f, i) => {
      if (!f) { this.current[i] = -1; this.bars[i][bar] = REST(bar); return; }
      if (!choosing.includes(i)) { this.bars[i][bar] = this.bars[i][bar - 1] ?? REST(bar); return; }
      const v = on.has(i) ? this.pick(i, f) : -1;
      if (v !== this.current[i]) changed = true;
      this.current[i] = v; this.counts[i] = f.variations.length; this.bars[i][bar] = { file: f, v, start: bar };
      this.rests[i] = [...this.rests[i], v < 0].slice(-TUNE.drumsWindow);
    });
    if (changed) this.lastChange = bar;
    // the 8-bar rule: nothing changed since the last line? one of the parts choosing here changes
    if (bar > 0 && bar % TUNE.changeEvery === 0 && this.lastChange < bar - TUNE.changeEvery + 1) {
      const can = choosing.filter(i => this.current[i] >= 0 && files[i]!.variations.length > 1);
      if (can.length) {
        const i = can[Math.floor(this.rand() * can.length)], v = this.pick(i, files[i]!, this.current[i]);
        this.current[i] = v; this.bars[i][bar] = { file: files[i], v, start: bar }; this.lastChange = bar;
      }
    }
  }

  /** Which of the parts choosing now play: as many as the intensity draws (of those with a file here) and `extra` more, less
   *  those that aren't choosing and play on (at least one in all), the ones playing now likelier to stay. Drums that rested in
   *  one of their last `drumsWindow - 1` choices play, so they're on in at least 2 of any 3 choices in a row. */
  private whoPlays(choosing: number[], files: (PartFile | null)[]): Set<number> {
    if (!choosing.length) return new Set();
    const chance = TUNE.onCalm + (TUNE.onBusy - TUNE.onCalm) * Math.min(1, Math.max(0, this.intensity));
    const here = files.filter(f => f).length;
    let want = 1 + TUNE.extra; for (let k = 1; k < here; k++) if (this.rand() < chance) want++;
    const playingOn = files.filter((f, i) => f && !choosing.includes(i) && this.current[i] >= 0).length;
    const must = (i: number) => !this.parts[i].pitched && this.rests[i].slice(1 - TUNE.drumsWindow).some(r => r);
    const forced = choosing.filter(must).length;
    const count = Math.max(forced, Math.min(choosing.length, Math.max(playingOn ? 0 : 1, Math.min(here, want) - playingOn)));
    const order = choosing
      .map(i => ({ i, key: this.rand() + (this.current[i] >= 0 ? TUNE.stay : 0) + (must(i) ? 2 : 0) }))
      .sort((a, b) => b.key - a.key);
    return new Set(order.slice(0, count).map(o => o.i));
  }

  /** A variation of `f` for part `i`, near the intensity (nudged against the others' average), at random; never `not`. */
  private pick(i: number, f: PartFile, not = -1): number {
    const n = f.variations.length;
    if (n <= 1) return 0;
    const others = this.parts.flatMap((_, j) => (j !== i && this.counts[j] > 1 && this.current[j] >= 0 ? [levelOf(this.current[j], this.counts[j])] : []));
    const avg = others.length ? others.reduce((a, b) => a + b, 0) / others.length : this.intensity;
    const target = Math.min(1, Math.max(0, this.intensity - TUNE.pull * (avg - this.intensity)));
    const weights = Array.from({ length: n }, (_, v) => (v === not ? 0 : Math.exp(-((levelOf(v, n) - target) ** 2) / (2 * TUNE.spread ** 2))));
    let r = this.rand() * weights.reduce((a, b) => a + b, 0);
    for (let v = 0; v < n; v++) { r -= weights[v]; if (r < 0 && weights[v] > 0) return v; }
    for (let v = n - 1; v >= 0; v--) if (weights[v] > 0) return v; // (rounding: the last that could be picked)
    return 0;
  }
}
