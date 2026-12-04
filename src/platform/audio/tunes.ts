// The tunes (music/tunes/README.md; rules/tunes.ts how a file is read): every part file in a tune's folder in music/tunes/,
// bundled by Vite (a file copied in is picked up by the dev server), fetched and read once a page.
import { readSmf } from "../../rules/midiBlocks";
import { parseTuneFile, parseTuneFolder, toVariations, type Key, type PartVariations } from "../../rules/tunes";

const FOUND = import.meta.glob("../../../music/tunes/*/*.{mid,MID,midi,MIDI}", { query: "?url", import: "default", eager: true }) as Record<string, string>;

/** A part of a section: its name ("bass"), its patch as the file names it ("bass basic", "kitA"), its variations, its file. */
export interface TunePart { part: string; patch: string; file: string; play: PartVariations }
/** A tune: its folder, name and key, and its sections' parts (by section, in name order). */
export interface Tune { folder: string; name: string; key: Key; sections: Map<string, TunePart[]> }

export async function loadTunes(found = FOUND): Promise<{ tunes: Tune[]; problems: string[] }> {
  const tunes = new Map<string, Tune>(), problems: string[] = [];
  await Promise.all(Object.entries(found).map(async ([path, url]) => {
    const rel = path.replace(/^(\.\.\/)+/, ""), [, , folder, file] = rel.split("/");
    const t = parseTuneFolder(folder), f = parseTuneFile(file);
    if (!t) { problems.push(`${rel}: its folder's name should end in a key, like "house1 Ec"`); return; }
    if (!f) { problems.push(`${rel}: should be named section_part_length_patch.mid, like "a_bass_4_Acid bass.mid"`); return; }
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      const smf = readSmf(new Uint8Array(await r.arrayBuffer()));
      if ("error" in smf) { problems.push(`${rel}: ${smf.error}`); return; }
      const play = toVariations(smf, f.bars);
      for (const p of play.problems) problems.push(`${rel}: ${p}`);
      const tune = tunes.get(folder) ?? { folder, ...t, sections: new Map<string, TunePart[]>() };
      tunes.set(folder, tune);
      const parts = tune.sections.get(f.section) ?? [];
      if (parts.some(p => p.part === f.part)) { problems.push(`${rel}: section ${f.section} already has a ${f.part} part: left out`); return; }
      parts.push({ part: f.part, patch: f.patch, file, play }); tune.sections.set(f.section, parts);
    } catch (e) { problems.push(`${rel}: couldn't be fetched (${(e as Error).message || e})`); }
  }));
  const rank = (p: string) => { const i = ["drums", "perc", "bass"].indexOf(p.toLowerCase()); return i < 0 ? 9 : i; }; // (the mixer's order: drums, bass, then the rest)
  for (const t of tunes.values()) for (const parts of t.sections.values()) parts.sort((a, b) => rank(a.part) - rank(b.part) || a.part.localeCompare(b.part));
  for (const p of problems) console.warn(`tunes: ${p}`);
  return { tunes: [...tunes.values()].sort((a, b) => a.folder.localeCompare(b.folder)), problems };
}
