// The tunes (music/tunes/README.md; rules/tunes.ts how a file is read): every part file in a tune's folder in music/tunes/,
// bundled by Vite (a file copied in is picked up by the dev server), fetched and read once a page.
import { readSmf } from "../../rules/midiBlocks";
import { parseTuneFile, parseTuneFolder, toVariations, type Key, type PartVariations } from "../../rules/tunes";

const FOUND = import.meta.glob("../../../music/tunes/*/*.{mid,MID,midi,MIDI}", { query: "?url", import: "default", eager: true }) as Record<string, string>;

/** A part's file: its name ("bass"), its section (null: every section), its patch as the file names it ("bass basic", "kitA"),
 *  its variations, its file. */
export interface TunePart { part: string; section: string | null; patch: string; file: string; play: PartVariations }
/** A tune: its folder, name and key, its sections' own parts (by section), and the parts that play in every section. */
export interface Tune { folder: string; name: string; key: Key; sections: Map<string, TunePart[]>; everywhere: TunePart[] }

/** A tune's sections, in name order ("" alone if none is named: its parts all play everywhere). */
export const sectionNames = (t: Tune) => (t.sections.size ? [...t.sections.keys()].sort() : [""]);

/** A tune's parts, a channel each, in the mixer's order: by name, each with its file for every section (if any) and its
 *  sections' own (each winning in its section). The sound is the first file's patch: the one for every section, else the first
 *  section's. */
export interface TuneChannel { part: string; everywhere: TunePart | null; sections: Record<string, TunePart>; sound: TunePart }
export function tuneChannels(t: Tune): TuneChannel[] {
  const names = new Set([...t.everywhere.map(p => p.part), ...[...t.sections.values()].flat().map(p => p.part)]);
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map(part => {
    const everywhere = t.everywhere.find(p => p.part === part) ?? null, sections: Record<string, TunePart> = {};
    for (const k of [...t.sections.keys()].sort()) { const f = t.sections.get(k)!.find(p => p.part === part); if (f) sections[k] = f; }
    return { part, everywhere, sections, sound: everywhere ?? Object.values(sections)[0] };
  });
}

const rank = (p: string) => { const i = ["drums", "perc", "bass"].indexOf(p.toLowerCase()); return i < 0 ? 9 : i; }; // (the mixer's order: drums, bass, then the rest)

export async function loadTunes(found = FOUND): Promise<{ tunes: Tune[]; problems: string[] }> {
  const tunes = new Map<string, Tune>(), problems: string[] = [];
  await Promise.all(Object.entries(found).map(async ([path, url]) => {
    const rel = path.replace(/^(\.\.\/)+/, ""), [, , folder, file] = rel.split("/");
    const t = parseTuneFolder(folder), f = parseTuneFile(file);
    if (!t) { problems.push(`${rel}: its folder's name should end in a key, like "house1 Ec"`); return; }
    if (!f) { problems.push(`${rel}: should be named part_length_patch.mid or part_length_patch_section.mid, like "drums_4_kitA.mid" or "bass_4_Acid bass_a.mid"`); return; }
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      const smf = readSmf(new Uint8Array(await r.arrayBuffer()));
      if ("error" in smf) { problems.push(`${rel}: ${smf.error}`); return; }
      const play = toVariations(smf, f.bars);
      for (const p of play.problems) problems.push(`${rel}: ${p}`);
      const tune = tunes.get(folder) ?? { folder, ...t, sections: new Map<string, TunePart[]>(), everywhere: [] };
      tunes.set(folder, tune);
      const parts = f.section === null ? tune.everywhere : tune.sections.get(f.section) ?? [];
      if (parts.some(p => p.part === f.part)) { problems.push(`${rel}: ${f.section === null ? "the tune already has a" : `section ${f.section} already has a`} ${f.part} part${f.section === null ? " for every section" : ""}: left out`); return; }
      parts.push({ part: f.part, section: f.section, patch: f.patch, file, play });
      if (f.section !== null) tune.sections.set(f.section, parts);
    } catch (e) { problems.push(`${rel}: couldn't be fetched (${(e as Error).message || e})`); }
  }));
  for (const p of problems) console.warn(`tunes: ${p}`);
  return { tunes: [...tunes.values()].sort((a, b) => a.folder.localeCompare(b.folder)), problems };
}
