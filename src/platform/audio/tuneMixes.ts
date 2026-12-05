// A tune's saved mix (tools/tuneMix.ts; docs/notes/sequencer.md, Tunes; used by the sequencer page and the game): music/tunes/<tune>/mix.json, its parts' strips (by part
// name: the same in every section) and the buses. Read through the dev server while composing (so a mix just saved is what's
// read), and from the files bundled with a build.
import type { ReverbSettings, SidechainSettings } from "./sequencerBuses";
import type { ChannelSettings } from "./sequencerChannel";

export interface TuneMix { master: number; reverb: ReverbSettings; sidechain: SidechainSettings; parts: Record<string, ChannelSettings> }

const URL_ = "/__tune-mix"; // (tools/tuneMix.ts's TUNE_MIX_URL)

/** The tune's saved mix, or null if it has none. */
export async function readMix(folder: string): Promise<TuneMix | null> {
  try {
    if (import.meta.env.DEV) {
      const r = await fetch(`${URL_}?tune=${encodeURIComponent(folder)}`, { cache: "no-store" });
      return r.ok ? ((await r.json()) as TuneMix | null) : null;
    }
    // (a build: the files bundled; this module only loaded there, so the dev server doesn't watch them for the page)
    const { MIX_FILES } = await import("./tuneMixFiles");
    const url = MIX_FILES[folder];
    return url ? ((await (await fetch(url)).json()) as TuneMix) : null;
  } catch { return null; }
}

/** The mix written to the tune's folder: null if done, else why not. */
export async function writeMix(folder: string, mix: TuneMix): Promise<string | null> {
  if (!import.meta.env.DEV) return "Saving a mix works on the local copy only (npm run dev)";
  try {
    const r = await fetch(`${URL_}?tune=${encodeURIComponent(folder)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mix) });
    return r.ok ? null : `Couldn't save: ${((await r.json()) as { error?: string }).error ?? r.status}`;
  } catch (e) { return `Couldn't save: ${(e as Error).message}`; }
}
