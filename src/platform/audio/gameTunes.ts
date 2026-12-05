// The composer's tunes playing in the game in place of its own music (docs/notes/sequencer.md, In the game; the link switch
// ?tune or ?tune=<name>: app/sound.ts): the sequencer (platform/audio/sequencer.ts) with a tune from music/tunes/ and its saved
// mix, kept on the game's beat, its intensity, section and space set each frame from the game (rules/gameTunes.ts).
import { songStart } from "../../rules/gameTunes";
import { DrumKitSamples } from "./drumKits";
import { Sequencer } from "./sequencer";
import { addTune } from "./tuneChannels";
import { readMix } from "./tuneMixes";
import { loadTunes, sectionNames, tuneChannels, type Tune } from "./tunes";

/** What the game asks of the music in a frame. */
export interface TuneFrame {
  /** the game's beat now, its tempo (as heard: slowed with the world), and whether the game is running */
  beat: number; bpm: number; running: boolean;
  intensity: number; section: string;
  /** where it's heard from; null: no soundsystem playing (faded out, kept in time) */
  space: { distance: number; direction: number; binaural: number } | null;
  /** the music's volume (the pause page's slider times the potions' gate) */
  volume: number;
  /** how early the notes are sent (s): the context's output latency, so they're heard on the beat shown */
  lead: number;
}

export class GameTunes {
  /** the volume, the fade when no soundsystem plays, into the game's output */
  readonly output: GainNode;
  seq: Sequencer | null = null;
  tune: Tune | null = null;
  sections: string[] = [];
  problems: string[] = [];
  /** the game's beat the song's bar 1 was put on */
  private start = 0;
  private heard = -1;
  private space: TuneFrame["space"] = null;

  constructor(private ctx: AudioContext, destination: AudioNode, private wanted: string) {
    this.output = new GainNode(ctx, { gain: 0 });
    this.output.connect(destination);
  }

  /** The drum kits, the tunes and the wanted one's mix loaded, its channels made. */
  async load(): Promise<void> {
    const kits = new DrumKitSamples(this.ctx), found = await loadTunes();
    await kits.ready;
    const w = this.wanted.toLowerCase(), tune = found.tunes.find(t => t.folder.toLowerCase() === w) ?? found.tunes.find(t => t.folder.toLowerCase().startsWith(w)) ?? found.tunes[0];
    this.problems = [...kits.problems, ...found.problems];
    if (!tune) { this.problems.push("no tunes in music/tunes/"); return; }
    const mix = await readMix(tune.folder), seq = new Sequencer(this.ctx, kits, new Map(), this.output);
    await seq.start();
    if (mix) { seq.setMaster(mix.master); seq.setSidechain({ ...seq.sidechainSettings, ...mix.sidechain }); seq.setReverb({ ...seq.reverbSettings, ...mix.reverb }); }
    this.problems.push(...await addTune(seq, tune, tuneChannels(tune), part => mix?.parts[part]));
    for (const p of this.problems) console.warn(`tunes: ${p}`);
    this.tune = tune; this.sections = sectionNames(tune); this.seq = seq;
  }

  update(f: TuneFrame): void {
    const s = this.seq, plan = s?.plan;
    if (!s || !plan || !this.tune) return;
    const t = this.ctx.currentTime, barBeats = plan.barBeats;
    plan.intensity = f.intensity; plan.wantSection = f.section;
    const ahead = f.beat + (f.lead * f.bpm) / 60; // (the beat to be heard now is sent this much early)
    if (f.running && !s.playing) { this.start = songStart(f.beat, barBeats); s.playFrom(Math.max(0, ahead - this.start)); }
    else if (!f.running && s.playing) s.stop();
    else if (s.playing) s.follow(ahead - this.start, f.bpm);
    const heard = f.space ? f.volume : 0;
    if (heard !== this.heard) { this.output.gain.setTargetAtTime(heard, t, f.space ? 0.05 : 0.5); this.heard = heard; }
    // (the space re-set only when it has moved enough to hear: fitting the air's shelves is a little work)
    const sp = f.space, was = this.space;
    if (sp && (!was || Math.abs(Math.log(sp.distance / Math.max(1, was.distance))) > 0.01 || Math.abs(sp.direction - was.direction) > 1 || Math.abs(sp.binaural - was.binaural) > 0.01)) { s.setSpace(sp); this.space = sp; }
  }

  /** The song's bar now (from 1), the section playing, and each part's variation (-1 resting). */
  now(): { bar: number; section: string; parts: { part: string; v: number; of: number }[] } | null {
    const s = this.seq, plan = s?.plan;
    if (!s || !plan || !this.tune || !s.playing) return null;
    const bar = Math.max(0, Math.floor(s.beatAt() / plan.barBeats));
    return { bar: bar + 1, section: plan.sectionAt(bar), parts: tuneChannels(this.tune).map((p, i) => ({ part: p.part, v: plan.variationAt(i, bar), of: plan.countAt(i, bar) })) };
  }

  dispose(): void { this.seq?.stop(); this.output.disconnect(); }
}
