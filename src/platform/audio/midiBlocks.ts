// The MIDI blocks (docs/notes/drumkits.md, MIDI blocks; rules/midiBlocks.ts how a file is read): every MIDI file in music/midi/,
// bundled by Vite (a file copied in is picked up by the dev server; a build carries them all), fetched and read once a page.
import { readBlock, type MidiBlock } from "../../rules/midiBlocks";

const FOUND = import.meta.glob("../../../music/midi/*.{mid,MID,midi,MIDI}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

/** The folder's files (paths as "music/midi/Coven house 1.mid") and where to fetch them. */
export const midiBlockFiles: { path: string; url: string }[] = Object.entries(FOUND).map(([k, url]) => ({ path: k.replace(/^(\.\.\/)+/, ""), url }));

/** Every block, by its file's name without the folder or ".mid" ("Coven house 1"), once read; what couldn't be read, or is odd,
 *  in `problems` (each also on the console, starting "midi blocks:"). */
export async function loadMidiBlocks(files = midiBlockFiles): Promise<{ blocks: Map<string, MidiBlock>; problems: string[] }> {
  const blocks = new Map<string, MidiBlock>(), problems: string[] = [];
  await Promise.all(files.map(async f => {
    const name = f.path.slice(f.path.lastIndexOf("/") + 1).replace(/\.midi?$/i, "");
    try {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error(`${r.status}`);
      const b = readBlock(f.path, new Uint8Array(await r.arrayBuffer()));
      if ("error" in b) { problems.push(`${f.path}: ${b.error}`); return; }
      blocks.set(name, b);
      for (const p of b.problems) problems.push(`${f.path}: ${p}`);
    } catch (e) { problems.push(`${f.path}: couldn't be fetched (${(e as Error).message || e})`); }
  }));
  for (const p of problems) console.warn(`midi blocks: ${p}`);
  return { blocks, problems };
}
