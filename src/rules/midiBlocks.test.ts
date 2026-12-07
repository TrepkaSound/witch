// MIDI blocks (rules/midiBlocks.ts; docs/notes/drumkits.md): files made here byte by byte, and the folder's own files.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readBlock, statedBars } from "./midiBlocks";

const PPQ = 480, BAR = PPQ * 4;
const vlq = (n: number) => { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; };
/** A one-track file: events as [tick, ...bytes], in order; a 4/4 signature at `sigAt` unless null. */
function smf(events: [number, ...number[]][], sigAt: number | null = 0): Uint8Array {
  const all: [number, ...number[]][] = sigAt === null ? events : [[sigAt, 0xff, 0x58, 4, 4, 2, 24, 8], ...events];
  all.sort((a, b) => a[0] - b[0]);
  const track: number[] = [];
  let last = 0;
  for (const [t, ...bytes] of all) { track.push(...vlq(t - last), ...bytes); last = t; }
  track.push(0, 0xff, 0x2f, 0);
  const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 255, 0x4d, 0x54, 0x72, 0x6b, ...u32(track.length), ...track]);
}
const hit = (t: number, note: number, len = 60, vel = 100): [number, ...number[]][] => [[t, 0x99, note, vel], [t + len, 0x89, note, 64]];
const ok = (name: string, bytes: Uint8Array) => { const b = readBlock(name, bytes); if ("error" in b) throw new Error(b.error); return b; };

describe("MIDI blocks", () => {
  it("starts a block at its first note's bar, wherever it was exported from", () => {
    const at = 445 * BAR; // (bar 446)
    const b = ok("groove.mid", smf([...hit(at, 36), ...hit(at + PPQ, 38), ...hit(at + 3.5 * PPQ, 42)], at));
    expect(b.fromBar).toBe(446);
    expect(b.bars).toBe(1);
    expect(b.notes.map(n => [n.note, n.beat])).toEqual([[36, 0], [38, 1], [42, 3.5]]);
    expect(b.notes[0]).toMatchObject({ velocity: 100, channel: 9, length: 60 / PPQ });
  });

  it("rounds up to whole bars, with no bar added by a note ringing a hair past the line", () => {
    expect(ok("a.mid", smf([...hit(0, 36), ...hit(BAR + 10, 36)])).bars).toBe(2);
    expect(ok("a.mid", smf([...hit(0, 36), ...hit(3.75 * PPQ, 42, PPQ / 4 + 20)])).bars).toBe(1); // (ends 20 ticks into bar 2)
    expect(ok("a.mid", smf([...hit(0, 36), ...hit(3.75 * PPQ, 42, PPQ)])).bars).toBe(2); // (rings well into bar 2)
  });

  it("keeps a note played a hair early on bar 1 (just before the block's start)", () => {
    const b = ok("a.mid", smf([...hit(4 * BAR - 12, 36), ...hit(4 * BAR + PPQ, 38)]));
    expect(b.fromBar).toBe(5);
    expect(b.notes[0].beat).toBeCloseTo(-12 / PPQ, 9);
  });

  it("takes a length stated in the name, keeping empty opening bars", () => {
    expect([statedBars("perc 4 bars.mid"), statedBars("fill 1bar.mid"), statedBars("x/Coven house 1.mid"), statedBars("8 barsy.mid")]).toEqual([4, 1, null, null]);
    const b = ok("perc 4 bars.mid", smf([...hit(10 * BAR, 37), ...hit(12 * BAR + PPQ, 37)])); // (notes in bars 11 and 13 of the export)
    expect(b.bars).toBe(4);
    expect(b.fromBar).toBe(10); // (bars 10 to 13: one empty bar first)
    expect(b.notes.map(n => n.beat)).toEqual([4, 13]);
  });

  it("names a stated length too short for its notes, reading the notes' span", () => {
    const b = ok("perc 1 bar.mid", smf([...hit(0, 36), ...hit(BAR + PPQ, 36)]));
    expect(b.bars).toBe(2);
    expect(b.problems.join()).toMatch(/says 1 bar, but its notes span 2/);
  });

  it("reads running status, note-ons of velocity 0 as offs, and 4/4 when there's no signature", () => {
    const b = ok("a.mid", smf([[0, 0x90, 36, 90], [100, 38, 80], [200, 36, 0], [300, 38, 0]], null));
    expect(b.timeSignature).toEqual([4, 4]);
    expect(b.notes.map(n => [n.note, n.velocity, n.beat * PPQ, n.length * PPQ])).toEqual([[36, 90, 0, 200], [38, 80, 100, 200]]);
  });

  it("reads bars in other time signatures (6/8: three quarter notes a bar)", () => {
    const b = ok("a.mid", smf([[0, 0xff, 0x58, 4, 6, 3, 24, 8], ...hit(0, 36), ...hit(4 * PPQ, 36)], null));
    expect([b.barBeats, b.bars, b.timeSignature]).toEqual([3, 2, [6, 8]]);
  });

  it("refuses what isn't a MIDI file, and SMPTE timing", () => {
    expect(readBlock("a.mid", new Uint8Array([1, 2, 3]))).toEqual({ error: "not a MIDI file" });
    const smpte = smf(hit(0, 36)); smpte[12] = 0xe7; smpte[13] = 40;
    expect("error" in readBlock("a.mid", smpte)).toBe(true);
  });

  it("reads every file in music/midi/ with nothing odd about it", () => {
    const dir = join(__dirname, "../../music/midi");
    for (const f of readdirSync(dir).filter(f => /\.midi?$/i.test(f))) {
      const b = readBlock(f, new Uint8Array(readFileSync(join(dir, f))));
      expect("error" in b ? b.error : b.problems, f).toEqual([]);
    }
  });
});
