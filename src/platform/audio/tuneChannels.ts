// A tune into a sequencer's channels (docs/notes/sequencer.md, Tunes): a channel a part, its sound the file's patch ("kitA" a drum
// kit; else a synth patch by name, the synth lab's saved ones on this browser, then the presets) unless the mix kept for it
// changed or edited it, and the tune's plan. Shared by the sequencer page and the game (platform/audio/gameTunes.ts).
import { INIT_PATCH, type SynthPatch } from "./monosynth";
import type { Sequencer } from "./sequencer";
import { FADER_MIN, type ChannelSettings, type Source } from "./sequencerChannel";
import type { Tune, TuneChannel, TunePart } from "./tunes";
import { localStore } from "../storageScope";
import { PRESETS } from "../../synthLab/presets";

/** A strip at rest: 0 dB, centre, no send. */
export const STRIP_OFF = { volume: 0, pan: 0, mute: false, solo: false, send: FADER_MIN };

/** The synth lab's saved patches (synth-lab.html keeps them on this browser). */
export const LAB = "witch.synthLab";
export function labPatches(): SynthPatch[] {
  try { return (JSON.parse(localStore()?.getItem(LAB) ?? "null") as { mine?: SynthPatch[] } | null)?.mine ?? []; } catch { return []; }
}

/** The same sound (a patch saved before a knob was added gets that knob's default). */
export const samePatch = (a: SynthPatch, b: SynthPatch) => JSON.stringify({ ...INIT_PATCH, ...a }) === JSON.stringify({ ...INIT_PATCH, ...b });
const sameSource = (a: Source, b: Source) => a.kind === b.kind && (a.kind === "drums" ? a.kit === (b as typeof a).kit : samePatch(a.patch, (b as typeof a).patch));

/** The sound a part's file names: "kitA" a drum kit; else a synth patch by name (capitals don't matter); missing, the init patch
 *  under that name. */
export function partSource(patch: string): { source: Source; missing: boolean } {
  const kit = /^kit\s*([a-p])$/i.exec(patch);
  if (kit) return { source: { kind: "drums", kit: kit[1].toUpperCase().charCodeAt(0) - 65 }, missing: false };
  const find = (list: SynthPatch[]) => list.find(p => p.name.toLowerCase() === patch.toLowerCase());
  const found = find(labPatches()) ?? find(PRESETS);
  return { source: { kind: "synth", patch: { ...(found ?? INIT_PATCH), name: found?.name ?? patch } }, missing: !found };
}

/** A part's channel: its mix as kept, its sound the file's patch unless the kept mix changed or edited it. */
export function partSettings(p: TunePart, kept: ChannelSettings | undefined): { settings: ChannelSettings; missing: boolean } {
  const { source, missing } = partSource(p.patch);
  const stand = { kind: "synth" as const, patch: { ...INIT_PATCH, name: p.patch } }; // (what a missing patch plays)
  const own = kept && !sameSource(kept.source, source) && !sameSource(kept.source, stand); // (changed or edited: kept)
  const settings = { ...STRIP_OFF, ...kept, name: kept?.name ?? p.part, block: null, source: own ? kept.source : source };
  return { settings, missing: missing && !own };
}

/** The tune's channels added to `s` (it should have none), each part's mix from `kept`, and its plan made (on the tune's root).
 *  Returns the problems (patches not found). */
export async function addTune(s: Sequencer, tune: Tune, parts: TuneChannel[], kept: (part: string) => ChannelSettings | undefined): Promise<string[]> {
  const missing: string[] = [];
  for (const [i, p] of parts.entries()) {
    const made = partSettings(p.sound, kept(p.part));
    if (made.missing) missing.push(`Tunes: ${p.sound.file}: no synth patch called "${p.sound.patch}" in the synth lab or the presets: playing the Init patch. Save one with that name in the synth lab, then reload.`);
    const ch = await s.addChannel(made.settings); ch.part = i;
  }
  const file = (f: TunePart) => ({ barsPer: f.play.barsPer, variations: f.play.variations });
  s.setTune(parts.map((p, i) => ({ pitched: s.channels[i].settings.source.kind === "synth", everywhere: p.everywhere && file(p.everywhere),
    sections: Object.fromEntries(Object.entries(p.sections).map(([k, f]) => [k, file(f)])) })), parts[0]?.sound.play.barBeats ?? 4);
  s.plan!.root = tune.key.root;
  return missing;
}
