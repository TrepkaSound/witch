// The sequencer's timing (docs/notes/sequencer.md; the composer, 2026-12-03: "a dashboard for the sequencer - very simple to
// start with, but enough to test playing midi blocks for drums, bass, melodies etc alongside each other"): a MIDI block
// (rules/midiBlocks.ts) looped from the song's start, each channel's on its own length, all lined up on beat 0; and which notes
// fall in a stretch of beats, for a scheduler that looks a little ahead. Beats are quarter notes. Plain rules: no Web Audio here.
import type { MidiBlock } from "./midiBlocks";

/** A note to play: when (beats from the song's start), which, how hard (1-127) and how long (beats). */
export interface SeqEvent { beat: number; note: number; velocity: number; length: number }

/** A block's length in beats. */
export const blockBeats = (b: MidiBlock) => b.bars * b.barBeats;

/** The notes of `block`, looped from beat 0, that start in [from, to). A note played a hair early on the block's bar 1 sounds
 *  that hair before each loop's start (at the song's very start, on beat 0). */
export function loopEvents(block: MidiBlock, from: number, to: number): SeqEvent[] {
  const len = blockBeats(block), out: SeqEvent[] = [];
  if (len <= 0 || to <= from || !block.notes.length) return out;
  for (let k = Math.max(0, Math.floor(from / len)); k * len - 1 < to; k++) {
    for (const n of block.notes) {
      let beat = k * len + n.beat;
      if (beat < 0) beat = 0;
      if (beat >= from && beat < to) out.push({ beat, note: n.note, velocity: n.velocity, length: n.length });
    }
  }
  return out.sort((a, b) => a.beat - b.beat || a.note - b.note);
}

/** A position as bar and beat, both from 1 ("3.2": bar 3, beat 2), in a bar of `barBeats` quarter notes. */
export function barAndBeat(beat: number, barBeats = 4): { bar: number; beat: number } {
  const b = Math.max(0, beat);
  return { bar: Math.floor(b / barBeats) + 1, beat: Math.floor(b % barBeats) + 1 };
}

/** Seconds a stretch of beats lasts at a tempo (BPM). */
export const beatsToSeconds = (beats: number, bpm: number) => (beats * 60) / bpm;
