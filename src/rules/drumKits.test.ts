// The drum kits' file names (rules/drumKits.ts; docs/notes/drumkits.md), and the folder's own files.
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { AUDIO_EXTENSIONS, kitSample, kitsFound, noteSlot, parseKitFile, readKits, SLOT_NAMES, slotNote } from "./drumKits";

describe("the drum kits", () => {
  it("reads the kit and the slot from a name's first two characters, in hexadecimal, either case", () => {
    expect(parseKitFile("music/drumkits/00 kick.wav")).toEqual({ kit: 0, slot: 0 });
    expect(parseKitFile("26_closed-hat.wav")).toEqual({ kit: 2, slot: 6 });
    expect(parseKitFile("fA.wav")).toEqual({ kit: 15, slot: 10 });
    expect(parseKitFile("B3-clap.aif")).toEqual({ kit: 11, slot: 3 });
    for (const bad of ["kick.wav", "0 kick.wav", "001 kick.wav", "00kick.wav", "G0.wav"]) expect(parseKitFile(bad), bad).toBeNull();
  });

  it("puts slot n on General MIDI's drum note 36 + n", () => {
    expect([slotNote(0), slotNote(6), slotNote(15)]).toEqual([36, 42, 51]);
    expect([noteSlot(36), noteSlot(42), noteSlot(35), noteSlot(52)]).toEqual([0, 6, null, null]);
    expect([SLOT_NAMES[0], SLOT_NAMES[6], SLOT_NAMES[10]]).toEqual(["kick", "closed hi-hat", "open hi-hat"]);
  });

  it("plays kit 0's sample where a kit has none, and names what doesn't fit", () => {
    const kits = readKits(["00 kick.wav", "02 snare.wav", "20 big kick.wav", "20 other kick.wav", "kick.wav"], f => f);
    expect(kitSample(kits, 2, 0)).toBe("20 big kick.wav");
    expect(kitSample(kits, 2, 2)).toBe("02 snare.wav");
    expect(kitSample(kits, 2, 6)).toBeUndefined();
    expect(kitsFound(kits)).toEqual([0, 2]);
    expect(kits.problems).toHaveLength(2);
    expect(kits.problems.join("\n")).toMatch(/20 other kick\.wav: kit 2 slot 0 already has 20 big kick\.wav/);
    expect(kits.problems.join("\n")).toMatch(/^kick\.wav: its name must start/m);
  });

  it("has only well-named audio files in music/drumkits/, one a slot (a misnamed file fails here)", () => {
    const ext = new RegExp(`\\.(${AUDIO_EXTENSIONS.join("|")})$`, "i");
    const files = readdirSync(join(__dirname, "../../music/drumkits")).filter(f => ext.test(f));
    expect(readKits(files, f => f).problems).toEqual([]);
  });
});
