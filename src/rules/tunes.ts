// Tunes (music/tunes/README.md; docs/notes/sequencer.md): a folder a tune, "house1 Ec" (its name and key), holding a MIDI file a
// part, "bass_4_bass basic_a.mid" (part, variation length in bars, patch, and its section if it keeps to one), each holding any number of
// variations of that length, calm to busy (the composer, 2026-12-04: "one midi file will be 20 bars long and include 5 4-bar
// variations ... can I leave it to the software to figure out how many just by looking?", "the later variations will be busier /
// heavier"). Plain rules: no Web Audio here.
//
// Where a file's variations start: its region's start, as Logic writes it (the region's name and time signature sit there, before
// any rests), rounded down to a bar; a file exported from bar 1 starts at bar 1. How many: the region's end (Logic ends the track
// there) or the last note's, whichever is later, rounded up to whole variations (a 32nd's slack both ways). So a variation may
// open with rests, and the last may be silent.
import type { BlockNote, MidiBlock, Smf } from "./midiBlocks";

/** A key: its root (0 C to 11 B) and mode ("c": chromatic, the composer's, 2026-12-04: "Cc (chromatic starting on C)"). */
export interface Key { root: number; mode: "major" | "minor" | "chromatic" }
const ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;

/** A tune folder's name and key ("house1 Ec", "dirge F#m", "march Bb"), or null if it doesn't end in a key. */
export function parseTuneFolder(folder: string): { name: string; key: Key } | null {
  const m = /^(.+?)\s+([A-G])(#|b)?(m|c)?$/.exec(folder.trim());
  if (!m) return null;
  const root = (ROOTS[m[2]] + (m[3] === "#" ? 1 : m[3] === "b" ? -1 : 0) + 12) % 12;
  return { name: m[1], key: { root, mode: m[4] === "m" ? "minor" : m[4] === "c" ? "chromatic" : "major" } };
}

export const keyName = (k: Key) => `${NOTE_NAMES[k.root]}${k.mode === "minor" ? "m" : k.mode === "chromatic" ? " chromatic" : ""}`;

/** A part file's name: part, variation length (bars), patch, then its section if it has one ("bass_4_bass basic_a.mid"; "drums_4_kitA.mid"
 *  plays in every section: the composer, 2026-12-05: "if no section is stated, then the part can play universally during that
 *  tune"). Null if it isn't one. The section is the fourth piece, so a patch's name can't hold an underscore. */
export function parseTuneFile(file: string): { section: string | null; part: string; bars: number; patch: string } | null {
  const base = file.slice(file.lastIndexOf("/") + 1).replace(/\.midi?$/i, ""), bits = base.split("_").map(b => b.trim());
  if (bits.length < 3 || bits.length > 4 || bits.some(b => !b)) return null;
  const bars = Number(bits[1]);
  if (!Number.isInteger(bars) || bars < 1) return null;
  return { part: bits[0], bars, patch: bits[2], section: bits[3] ?? null };
}

/** A part's variations: each a block of `barsPer` bars, calm (first) to busy (last). */
export interface PartVariations { barsPer: number; barBeats: number; timeSignature: [number, number]; variations: MidiBlock[]; fromBar: number; problems: string[] }

/** A read file cut into variations of `barsPer` bars. */
export function toVariations(smf: Smf, barsPer: number): PartVariations {
  const { ppq, notes } = smf, slack = ppq / 8, problems: string[] = [];
  const sig = [...smf.signatures].reverse().find(s => s.tick <= smf.firstTick + slack) ?? { tick: 0, num: 4, den: 4 };
  const barTicks = (ppq * 4 * sig.num) / sig.den, varTicks = barTicks * barsPer, barBeats = barTicks / ppq;
  const startBar = Math.floor((Math.min(smf.firstTick, notes[0]?.tick ?? Infinity) - sig.tick + slack) / barTicks);
  const start = sig.tick + startBar * barTicks;
  const lastEnd = Math.max(smf.endTick, ...notes.map(n => Math.max(n.end, n.tick + 1)));
  const bars = Math.max(1, Math.ceil((lastEnd - start - slack) / barTicks)), count = Math.max(1, Math.ceil(bars / barsPer));
  if (!notes.length) problems.push("it has no notes");
  if (bars % barsPer) problems.push(`it's ${bars} bars, not a whole number of ${barsPer}-bar variations: the last is ${bars % barsPer} bar${bars % barsPer === 1 ? "" : "s"} and rests to its end`);
  if (smf.signatures.some(s => s.tick > start + slack && s.tick < start + bars * barTicks - slack && (s.num !== sig.num || s.den !== sig.den)))
    problems.push(`its time signature changes inside it: read in ${sig.num}/${sig.den} throughout`);
  const each: BlockNote[][] = Array.from({ length: count }, () => []);
  for (const n of notes) {
    const i = Math.min(count - 1, Math.floor((n.tick - start + slack) / varTicks)), at = start + i * varTicks;
    const beat = (n.tick - at) / ppq, length = Math.min(n.end - n.tick, at + varTicks - n.tick) / ppq; // (cut off at its variation's end)
    each[i].push({ note: n.note, velocity: n.velocity, channel: n.channel, beat, length: Math.max(1 / 64, length) });
  }
  const variations = each.map(ns => ({ bars: barsPer, barBeats, timeSignature: [sig.num, sig.den] as [number, number], notes: ns, fromBar: 1, problems: [] }));
  return { barsPer, barBeats, timeSignature: [sig.num, sig.den], variations, fromBar: Math.round(start / barTicks) + 1, problems };
}
