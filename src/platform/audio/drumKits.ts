// The drum kits' samples (docs/notes/drumkits.md; rules/drumKits.ts the names): every audio file in music/drumkits/, bundled by Vite
// (a file copied in is picked up by the dev server; a build carries them all), fetched and decoded on first use, once a page.
import { kitSample, readKits, type DrumKits } from "../../rules/drumKits";

const FOUND = import.meta.glob("../../../music/drumkits/*.{wav,WAV,aif,AIF,aiff,AIFF,flac,FLAC,ogg,OGG,mp3,MP3,m4a,M4A}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

export interface KitFile { path: string; url: string }

/** The folder's files as kits (paths as "music/drumkits/AA kick.wav"), and what's wrong with their names. */
export const drumKitFiles: DrumKits<KitFile> = readKits(Object.entries(FOUND).map(([k, url]) => ({ path: k.replace(/^(\.\.\/)+/, ""), url })), f => f.path);

/** The kits' samples decoded: `sample(kit, slot)` the buffer to play (kit A's where the kit has none), once `ready` resolves. */
export class DrumKitSamples {
  private buffers = new Map<string, AudioBuffer>();
  /** What couldn't be used: names that don't fit, and files that wouldn't decode (each also on the console). */
  readonly problems: string[] = [...drumKitFiles.problems];
  readonly ready: Promise<void>;

  constructor(ctx: BaseAudioContext, private kits: DrumKits<KitFile> = drumKitFiles) {
    this.ready = Promise.all(kits.files.flat().filter((f): f is KitFile => !!f).map(async f => {
      try {
        const r = await fetch(f.url);
        if (!r.ok) throw new Error(`${r.status}`);
        this.buffers.set(f.path, await ctx.decodeAudioData(await r.arrayBuffer()));
      } catch (e) { this.problems.push(`${f.path}: couldn't be decoded (${(e as Error).message || e})`); }
    })).then(() => { for (const p of this.problems) console.warn(`drum kits: ${p}`); });
  }

  /** The decoded sample for kit `kit`'s slot `slot` (0-15 each: A is 0), kit A's in its place, or null (none, or not loaded yet). */
  sample(kit: number, slot: number): AudioBuffer | null {
    const f = kitSample(this.kits, kit, slot);
    return (f && this.buffers.get(f.path)) ?? null;
  }
}
