// The composer's tunes playing in the game in place of its own music (docs/notes/sequencer.md, In the game; the link switch
// ?tune or ?tune=<name>: app/sound.ts): the sequencer (platform/audio/sequencer.ts) with a tune from music/tunes/ and its saved
// mix, kept on the game's beat, its intensity, section and space set each frame from the game (rules/gameTunes.ts).
import { songStart, TUNE_FUSE, TUNE_ROOMS } from "../../rules/gameTunes";
import { DrumKitSamples } from "./drumKits";
import { Sequencer } from "./sequencer";
import { addTune } from "./tuneChannels";
import { readMix } from "./tuneMixes";
import { loadTunes, sectionNames, tuneChannels, type Tune } from "./tunes";

/** What the game asks of the music in a frame. */
export interface TuneFrame {
  /** the game's beat now, its tempo (the world's full speed's), and whether the game is running */
  beat: number; bpm: number; running: boolean;
  /** the world slowed (the treehouse, an elder's circle): the song keeps its own time at `bpm`, not the game's beat, and joins it
   *  again, to the nearest beat, once the world's back to speed (the composer, 2026-12-06: "the tempo should not change") */
  free: boolean;
  /** where she hears it from inside (rules/gameTunes.ts tuneRoom), and how long the treehouse's wall takes to close or open (s:
   *  the camera's ease into the house) */
  room: "treehouse" | "elder" | null; wallSweep: number;
  intensity: number; section: string;
  /** where it's heard from; null: no soundsystem playing (faded out, kept in time) */
  space: { distance: number; direction: number; binaural: number } | null;
  /** the bitcrusher's bits on: the soundsystem's damage (rules/gameTunes.ts damageMask) */
  mask: number;
  /** heard from the fuse (rules/gameTunes.ts tuneFuse): from the decks to the first speaker, the music with its low end cut (the
   *  song restarted from bar 1 on the game's next bar line as it begins) */
  fuse: boolean;
  /** the music's volume (the pause page's slider times the potions' gate) */
  volume: number;
  /** how early the notes are sent (s): the context's output latency, so they're heard on the beat shown */
  lead: number;
}

/** The wall filter open: above hearing. */
const OPEN = 20000;

export class GameTunes {
  /** the volume, the fade when no soundsystem plays, into the game's output */
  readonly output: GainNode;
  /** the treehouse's wall: a low-pass on the whole mix, open (20 kHz) elsewhere */
  readonly wall: BiquadFilterNode;
  private room: TuneFrame["room"] = null;
  /** the fuse's high-pass (rules/gameTunes.ts TUNE_FUSE), always in the chain: open (below hearing) but for the fuse */
  private lowCut: BiquadFilterNode[] = [];
  private fuse = false;
  /** the fuse has begun (the song restarted for it) */
  private fuseBegun = false;
  /** the song left to keep its own time while the world was slowed */
  private drifted = false;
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
    this.wall = new BiquadFilterNode(ctx, { type: "lowpass", frequency: OPEN, Q: 0.7 });
    let last: AudioNode = this.wall;
    for (let i = 0; i < TUNE_FUSE.stages; i++) { const f = new BiquadFilterNode(ctx, { type: "highpass", frequency: TUNE_FUSE.open, Q: Math.SQRT1_2 }); last.connect(f); last = f; this.lowCut.push(f); }
    last.connect(this.output); this.output.connect(destination);
  }

  /** The drum kits, the tunes and the wanted one's mix loaded, its channels made. */
  async load(): Promise<void> {
    const kits = new DrumKitSamples(this.ctx), found = await loadTunes();
    await kits.ready;
    const w = this.wanted.toLowerCase(), tune = found.tunes.find(t => t.folder.toLowerCase() === w) ?? found.tunes.find(t => t.folder.toLowerCase().startsWith(w)) ?? found.tunes[0];
    this.problems = [...kits.problems, ...found.problems];
    if (!tune) { this.problems.push("no tunes in music/tunes/"); return; }
    const mix = await readMix(tune.folder), seq = new Sequencer(this.ctx, kits, new Map(), this.wall);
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
    if (f.running && !s.playing) { this.start = songStart(f.beat, barBeats); s.playFrom(Math.max(0, ahead - this.start)); this.drifted = false; }
    else if (!f.running && s.playing) s.stop();
    else if (s.playing && f.free) { if (Math.abs(s.tempo - f.bpm) > 0.01) s.setTempo(f.bpm); this.drifted = true; }
    else if (s.playing && ahead < this.start) { /* (waiting for the downbeat the fuse's song starts on) */ }
    else if (s.playing) {
      // (back from its own time: the song where it got to, the game's beat taken as it is, a whole number of beats moved)
      if (this.drifted) { this.start += Math.round(ahead - this.start - s.beatAt()); this.drifted = false; }
      s.follow(ahead - this.start, f.bpm);
    }
    if (f.fuse && !this.fuseBegun && f.running) {
      // (the song from bar 1 on the game's next bar line: nothing till then)
      this.fuseBegun = true;
      const next = Math.ceil(ahead / barBeats - 1e-6) * barBeats;
      this.start = next; s.playFrom(0, t + ((next - ahead) * 60) / Math.max(1, f.bpm)); this.drifted = false;
    }
    if (f.fuse !== this.fuse) {
      for (const lc of this.lowCut) {
        const fq = lc.frequency, from = Math.max(TUNE_FUSE.open, Math.min(TUNE_FUSE.cutoff, fq.value));
        fq.cancelScheduledValues(t); fq.setValueAtTime(from, t); fq.exponentialRampToValueAtTime(f.fuse ? TUNE_FUSE.cutoff : TUNE_FUSE.open, t + TUNE_FUSE.sweep);
      }
      this.fuse = f.fuse;
    }
    if (f.mask !== s.damage.settings.mask) s.setDamage({ mask: f.mask });
    if (f.room !== this.room) {
      // (an even sweep in pitch, from wherever it's got to, done in wallSweep)
      const fq = this.wall.frequency, from = Math.max(TUNE_ROOMS.wallCutoff, Math.min(OPEN, fq.value));
      fq.cancelScheduledValues(t); fq.setValueAtTime(from, t);
      fq.exponentialRampToValueAtTime(f.room === "treehouse" ? TUNE_ROOMS.wallCutoff : OPEN, t + Math.max(0.05, f.wallSweep));
      s.space.reverbOnly(f.room === "elder", TUNE_ROOMS.ease);
      this.room = f.room;
    }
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
