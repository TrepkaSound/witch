// The drum kits (docs/notes/drumkits.md; the composer, 2026-12-03): sample files in music/drumkits/, each named by two hexadecimal
// characters, the kit (0-F) then its slot (0-F), anything after them ignored ("00 kick.wav" kit 0's kick, "26 closed hat.wav"
// kit 2's closed hi-hat). Slot n is General MIDI drum note 36 + n (C1 the kick, F#1 the closed hi-hat). A kit missing a slot
// plays kit 0's (the full base kit: other kits need only the sounds that differ). Plain rules: no Web Audio here.

/** Slots a kit has, and kits there can be. */
export const SLOTS = 16;
export const KITS = 16;
/** The General MIDI note of slot 0 (C1). */
export const FIRST_NOTE = 36;

/** Each slot's General MIDI drum sound. */
export const SLOT_NAMES = [
  "kick", "side stick", "snare", "clap", "electric snare", "low floor tom", "closed hi-hat", "high floor tom",
  "pedal hi-hat", "low tom", "open hi-hat", "low-mid tom", "hi-mid tom", "crash", "high tom", "ride",
] as const;

/** The audio files the folder takes (by extension, any case). */
export const AUDIO_EXTENSIONS = ["wav", "aif", "aiff", "flac", "ogg", "mp3", "m4a"] as const;

/** A file's kit and slot from its name (a path's last part), or null if it doesn't start with two hexadecimal characters. */
export function parseKitFile(path: string): { kit: number; slot: number } | null {
  const name = path.slice(path.lastIndexOf("/") + 1), m = /^([0-9a-f])([0-9a-f])(?![0-9a-z])/i.exec(name);
  return m ? { kit: parseInt(m[1], 16), slot: parseInt(m[2], 16) } : null;
}

/** A slot's MIDI note, and the slot a MIDI note plays (null outside the 16). */
export const slotNote = (slot: number) => FIRST_NOTE + slot;
export const noteSlot = (note: number): number | null => { const s = Math.round(note) - FIRST_NOTE; return s >= 0 && s < SLOTS ? s : null; };

/** The kits found: `files[kit][slot]` the file for it (absent: none), and what's wrong with the folder, in plain words. */
export interface DrumKits<F = string> { files: (F | undefined)[][]; problems: string[] }

/** The kits from the folder's files (each a path, or anything with one: `pathOf`). A file whose name doesn't start with a
 *  kit and slot is left out and named in `problems`, and so is a second file for one slot (the first by name is kept). */
export function readKits<F>(list: F[], pathOf: (f: F) => string): DrumKits<F> {
  const files: (F | undefined)[][] = Array.from({ length: KITS }, () => []), problems: string[] = [];
  const sorted = [...list].sort((a, b) => pathOf(a).localeCompare(pathOf(b)));
  for (const f of sorted) {
    const p = pathOf(f), name = p.slice(p.lastIndexOf("/") + 1), at = parseKitFile(p);
    if (!at) { problems.push(`${name}: its name must start with the kit and slot, two characters 0-9 or A-F (e.g. "00 kick.wav")`); continue; }
    const had = files[at.kit][at.slot];
    if (had !== undefined) { const h = pathOf(had); problems.push(`${name}: kit ${hex(at.kit)} slot ${hex(at.slot)} already has ${h.slice(h.lastIndexOf("/") + 1)}`); continue; }
    files[at.kit][at.slot] = f;
  }
  return { files, problems };
}

const hex = (n: number) => n.toString(16).toUpperCase();

/** The file to play for kit `kit`'s slot `slot`: its own, else kit 0's, else undefined. */
export function kitSample<F>(kits: DrumKits<F>, kit: number, slot: number): F | undefined {
  return kits.files[kit]?.[slot] ?? kits.files[0]?.[slot];
}

/** The kits that have at least one file of their own, in order. */
export const kitsFound = <F>(kits: DrumKits<F>): number[] => kits.files.flatMap((k, i) => k.some(f => f !== undefined) ? [i] : []);
