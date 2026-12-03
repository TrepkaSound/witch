// The drum kits' file names (rules/drumKits.ts; docs/notes/drumkits.md), and the folder's own files.
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { AUDIO_EXTENSIONS, kitSample, kitsFound, letter, noteSlot, parseKitFile, readKits, SLOT_NAMES, slotNote } from "./drumKits";

describe("the drum kits", () => {
  it("reads the kit and the slot from a name's first two letters, A to P, either case", () => {
    expect(parseKitFile("music/drumkits/AA kick.wav")).toEqual({ kit: 0, slot: 0 }); // (the composer's: the first kit's kick)
    expect(parseKitFile("CG_closed-hat.wav")).toEqual({ kit: 2, slot: 6 }); // (the third kit's closed hi-hat)
    expect(parseKitFile("pK.wav")).toEqual({ kit: 15, slot: 10 });
    expect(parseKitFile("LD-clap.aif")).toEqual({ kit: 11, slot: 3 });
    for (const bad of ["kick.wav", "A kick.wav", "AAA kick.wav", "AAkick.wav", "QA.wav", "AQ.wav", "00 kick.wav", "26.wav"]) expect(parseKitFile(bad), bad).toBeNull();
    expect([letter(0), letter(2), letter(15)]).toEqual(["A", "C", "P"]);
  });

  it("puts slot n on General MIDI's drum note 36 + n", () => {
    expect([slotNote(0), slotNote(6), slotNote(15)]).toEqual([36, 42, 51]);
    expect([noteSlot(36), noteSlot(42), noteSlot(35), noteSlot(52)]).toEqual([0, 6, null, null]);
    expect([SLOT_NAMES[0], SLOT_NAMES[6], SLOT_NAMES[10]]).toEqual(["kick", "closed hi-hat", "open hi-hat"]);
  });

  it("plays kit A's sample where a kit has none, and names what doesn't fit", () => {
    const kits = readKits(["AA kick.wav", "AC snare.wav", "CA big kick.wav", "CA other kick.wav", "kick.wav"], f => f);
    expect(kitSample(kits, 2, 0)).toBe("CA big kick.wav");
    expect(kitSample(kits, 2, 2)).toBe("AC snare.wav");
    expect(kitSample(kits, 2, 6)).toBeUndefined();
    expect(kitsFound(kits)).toEqual([0, 2]);
    expect(kits.problems).toHaveLength(2);
    expect(kits.problems.join("\n")).toMatch(/CA other kick\.wav: kit C slot A already has CA big kick\.wav/);
    expect(kits.problems.join("\n")).toMatch(/^kick\.wav: its name must start/m);
  });

  it("has only well-named audio files in music/drumkits/, one a slot (a misnamed file fails here)", () => {
    const ext = new RegExp(`\\.(${AUDIO_EXTENSIONS.join("|")})$`, "i");
    const files = readdirSync(join(__dirname, "../../music/drumkits")).filter(f => ext.test(f));
    expect(readKits(files, f => f).problems).toEqual([]);
  });
});
