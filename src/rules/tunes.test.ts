// Tunes (rules/tunes.ts; music/tunes/README.md): names, variations cut from files made here, and the folder's own files.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readSmf, type Smf } from "./midiBlocks";
import { keyName, parseTuneFile, parseTuneFolder, toVariations } from "./tunes";

const PPQ = 480, BAR = PPQ * 4;
const note = (tick: number, n: number, len = 120) => ({ note: n, velocity: 100, channel: 0, tick, end: tick + len });
const smf = (notes: ReturnType<typeof note>[], firstTick: number, endTick: number): Smf => ({ ppq: PPQ, notes, signatures: [{ tick: firstTick, num: 4, den: 4 }], firstTick, endTick });

describe("tune names", () => {
  it("reads a folder's name and key", () => {
    expect(parseTuneFolder("house1 Ec")).toEqual({ name: "house1", key: { root: 4, mode: "chromatic" } });
    expect(parseTuneFolder("dirge F#m")?.key).toEqual({ root: 6, mode: "minor" });
    expect(parseTuneFolder("march Bb")?.key).toEqual({ root: 10, mode: "major" });
    expect(parseTuneFolder("big tune Cc")?.name).toBe("big tune");
    expect(parseTuneFolder("house1")).toBeNull();
    expect(keyName({ root: 6, mode: "minor" })).toBe("F#m");
  });
  it("reads a part file's part, variation length, patch and section (the section last, and optional)", () => {
    expect(parseTuneFile("music/tunes/house1 Ec/bass_4_bass basic_a.mid")).toEqual({ part: "bass", bars: 4, patch: "bass basic", section: "a" });
    expect(parseTuneFile("drums_4_kitA.mid")).toEqual({ part: "drums", bars: 4, patch: "kitA", section: null });
    expect(parseTuneFile("pad_8_my_pad_b.mid")).toBeNull(); // (a patch's name can't hold an underscore)
    expect(parseTuneFile("bass_x_thing.mid")).toBeNull();
    expect(parseTuneFile("a_bass_4_bass basic.mid")).toBeNull(); // (the old order, section first)
    expect(parseTuneFile("groove.mid")).toBeNull();
  });
});

describe("variations", () => {
  it("counts them from the region (bar 437 to 453: four of 4 bars), wherever it sat in the project", () => {
    const at = 436 * BAR, v = toVariations(smf([note(at, 40), note(at + 4 * BAR + PPQ, 41), note(at + 15 * BAR, 42)], at, at + 16 * BAR + 8), 4);
    expect(v.fromBar).toBe(437);
    expect(v.variations.length).toBe(4);
    expect(v.variations.map(x => x.notes.map(n => [n.note, n.beat]))).toEqual([[[40, 0]], [[41, 1]], [], [[42, 12]]]);
    expect(v.problems).toEqual([]);
  });
  it("lets a variation open with rests (the region's start is where Logic put its name)", () => {
    const at = 464 * BAR, v = toVariations(smf([note(at + 380, 70)], at, at + 4 * BAR), 4);
    expect(v.fromBar).toBe(465);
    expect(v.variations[0].notes[0].beat).toBeCloseTo(380 / PPQ);
  });
  it("keeps a silent last variation the region reaches", () => {
    expect(toVariations(smf([note(0, 40)], 0, 8 * BAR), 4).variations.length).toBe(2);
  });
  it("counts by the last note when there's no region end, rounding up and saying so", () => {
    const v = toVariations(smf([note(0, 40), note(9 * BAR, 41)], 0, 0), 4);
    expect(v.variations.length).toBe(3);
    expect(v.problems[0]).toMatch(/10 bars, not a whole number of 4-bar variations/);
  });
  it("puts a note played a hair early into the next variation, and cuts a held note off at its variation's end", () => {
    const v = toVariations(smf([note(4 * BAR - 20, 36), note(3 * BAR, 50, 2 * BAR)], 0, 8 * BAR), 4);
    expect(v.variations[1].notes[0].beat).toBeCloseTo(-20 / PPQ);
    expect(v.variations[0].notes[0].length).toBe(4);
  });
});

describe("the tunes in music/tunes", () => {
  const root = join(__dirname, "../../music/tunes");
  const folders = readdirSync(root).filter(f => statSync(join(root, f)).isDirectory());
  it.each(folders)("%s is named with a key, and every part reads", folder => {
    expect(parseTuneFolder(folder), `the folder "${folder}" should end in a key, like "house1 Ec"`).not.toBeNull();
    for (const f of readdirSync(join(root, folder)).filter(f => /\.midi?$/i.test(f))) {
      const name = parseTuneFile(f);
      expect(name, `${f} should be named part_length_patch[_section].mid`).not.toBeNull();
      const s = readSmf(new Uint8Array(readFileSync(join(root, folder, f))));
      if ("error" in s) throw new Error(`${f}: ${s.error}`);
      const v = toVariations(s, name!.bars);
      expect(v.problems, f).toEqual([]);
    }
  });
});
