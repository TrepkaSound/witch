// Musical modes for a tune's pitched parts (rules/tunePlayer.ts; docs/notes/sequencer.md, Tunes). The composer, 2026-12-05: "another
// control that will filter the midi notes (other than the drum parts) into a specified musical mode - including diatonic and
// harmonic minor modes". A note outside the mode moves to the nearest note in it, a tie (a note a whole tone's middle) going
// down; notes in the mode stay. The mode sits on the tune's key's root (its folder's name). Plain rules.

export interface Mode { name: string; family: "Diatonic" | "Harmonic minor"; /** semitones above the root, 0 first */ steps: number[] }

/** A scale's rotations: the mode starting on each of its degrees. */
const rotations = (steps: number[]) => steps.map((_, i) => steps.map(s => (s - steps[i] + 12) % 12).sort((a, b) => a - b));
const DIATONIC = rotations([0, 2, 4, 5, 7, 9, 11]), HARMONIC = rotations([0, 2, 3, 5, 7, 8, 11]);

export const MODES: Mode[] = [
  ...["Ionian (major)", "Dorian", "Phrygian", "Lydian", "Mixolydian", "Aeolian (natural minor)", "Locrian"]
    .map((name, i) => ({ name, family: "Diatonic" as const, steps: DIATONIC[i] })),
  ...["Harmonic minor", "Locrian ♮6", "Ionian ♯5", "Dorian ♯4", "Phrygian dominant", "Lydian ♯2", "Super-Locrian 𝄫7"]
    .map((name, i) => ({ name, family: "Harmonic minor" as const, steps: HARMONIC[i] })),
];

export const modeNamed = (name: string | null) => MODES.find(m => m.name === name) ?? null;

/** `note` (MIDI) in the mode on `root` (0 C to 11 B): itself if it's in it, else the nearest note that is (a tie: the lower). */
export function intoMode(note: number, root: number, mode: Mode): number {
  const inIt = (n: number) => mode.steps.includes((((n - root) % 12) + 12) % 12);
  for (let d = 0; d <= 6; d++) { if (inIt(note - d)) return note - d; if (inIt(note + d)) return note + d; }
  return note;
}
