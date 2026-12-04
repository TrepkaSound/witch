// The sequencer's timing (rules/sequencer.ts): blocks looped, lined up on beat 0, and windows of beats.
import { describe, expect, it } from "vitest";
import type { MidiBlock } from "./midiBlocks";
import { barAndBeat, beatsToSeconds, blockBeats, loopEvents } from "./sequencer";

const block = (bars: number, notes: [number, number][]): MidiBlock => ({
  bars, barBeats: 4, timeSignature: [4, 4], fromBar: 1, problems: [],
  notes: notes.map(([beat, note]) => ({ beat, note, velocity: 100, channel: 9, length: 0.25 })),
});

describe("the sequencer's timing", () => {
  it("loops a block from beat 0, a window at a time, with nothing lost or doubled at the edges", () => {
    const b = block(1, [[0, 36], [1, 38], [2.5, 42]]);
    expect(blockBeats(b)).toBe(4);
    const all = loopEvents(b, 0, 12).map(e => e.beat);
    expect(all).toEqual([0, 1, 2.5, 4, 5, 6.5, 8, 9, 10.5]);
    const pieces = [0, 0.7, 1.9, 4, 4.01, 8.3, 12].flatMap((f, i, a) => i ? loopEvents(b, a[i - 1], f).map(e => e.beat) : []);
    expect(pieces).toEqual(all);
  });

  it("lines blocks of different lengths up on bar lines", () => {
    const drums = block(1, [[0, 36]]), bass = block(4, [[0, 40], [12, 43]]);
    expect(loopEvents(drums, 0, 32).map(e => e.beat)).toEqual([0, 4, 8, 12, 16, 20, 24, 28]);
    expect(loopEvents(bass, 0, 32).map(e => [e.beat, e.note])).toEqual([[0, 40], [12, 43], [16, 40], [28, 43]]);
  });

  it("plays a note played early just before each loop, and on beat 0 at the very start", () => {
    const b = block(1, [[-0.05, 36], [2, 38]]);
    expect(loopEvents(b, 0, 9).map(e => e.beat)).toEqual([0, 2, 3.95, 6, 7.95]);
  });

  it("gives bars and beats from 1, and seconds from beats", () => {
    expect([barAndBeat(0), barAndBeat(5.5), barAndBeat(7.99)]).toEqual([{ bar: 1, beat: 1 }, { bar: 2, beat: 2 }, { bar: 2, beat: 4 }]);
    expect(beatsToSeconds(4, 120)).toBe(2);
  });
});
