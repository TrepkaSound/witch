// The sequencer (docs/notes/sequencer.md; the composer, 2026-12-03: "a dashboard for the sequencer - very simple to start with,
// but enough to test playing midi blocks for drums, bass, melodies etc alongside each other, and a basic mixer for these
// channels"): channels (platform/audio/sequencerChannel.ts) each looping a MIDI block from beat 0 (rules/sequencer.ts), mixed to
// a master fader; drum channels straight there, the others through the sidechain bus, and every channel's send to the hall reverb
// (platform/audio/sequencerBuses.ts). Notes are scheduled a little ahead on the audio clock (a timer every 25 ms schedules the next 120 ms), so the
// timing holds whatever the page's main thread is doing; a tempo change takes effect from the end of what's already scheduled.
import type { MidiBlock } from "../../rules/midiBlocks";
import { audible } from "../../rules/mixer";
import { beatsToSeconds, loopEvents } from "../../rules/sequencer";
import { TunePlan, type PlayPart } from "../../rules/tunePlayer";
import type { DrumKitSamples } from "./drumKits";
import { Channel, dbGain, type ChannelSettings } from "./sequencerChannel";
import { measurePanner, SPACE_DEFAULTS, SpaceStage, type SpaceSettings } from "./sequencerSpace";
import { DamageBus, REVERB_DEFAULTS, ReverbBus, SIDECHAIN_DEFAULTS, SidechainBus, type ReverbSettings, type SidechainSettings } from "./sequencerBuses";
import type { CrusherSettings } from "../../rules/crusher";

/** How far ahead notes are scheduled (seconds), and how often (ms). */
const AHEAD = 0.12, EVERY = 25;

export class Sequencer {
  readonly channels: Channel[] = [];
  readonly master: GainNode;
  readonly masterMeter: AnalyserNode;
  readonly sidechain: SidechainBus;
  readonly reverb: ReverbBus;
  sidechainSettings: SidechainSettings = { ...SIDECHAIN_DEFAULTS };
  reverbSettings: ReverbSettings = { ...REVERB_DEFAULTS };
  /** damage: the bitcrusher, after the master fader */
  readonly damage: DamageBus;
  /** where the music is heard from: distance and binaural direction, after the damage */
  readonly space: SpaceStage;
  spaceSettings: SpaceSettings = { ...SPACE_DEFAULTS };
  /** beats a minute */
  tempo = 124;
  /** a tune's section playing (its channels' `part`s index its parts), made afresh at each play; null: channels loop blocks */
  plan: TunePlan | null = null;
  private tune: { parts: PlayPart[]; barBeats: number } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** the clock's time and the song's beat at one moment, the tempo running on from there; and the beat scheduled up to */
  private anchorTime = 0; private anchorBeat = 0; private scheduledTo = 0;

  constructor(readonly ctx: BaseAudioContext, private kits: DrumKitSamples, public blocks: Map<string, MidiBlock>, destination: AudioNode = ctx.destination) {
    this.master = ctx.createGain(); this.masterMeter = ctx.createAnalyser(); this.masterMeter.fftSize = 1024;
    this.space = new SpaceStage(ctx);
    this.damage = new DamageBus(ctx, this.space.input);
    this.master.connect(this.damage.input); this.space.output.connect(this.masterMeter); this.masterMeter.connect(destination);
    this.sidechain = new SidechainBus(ctx, this.master);
    this.reverb = new ReverbBus(ctx, this.sidechain.input);
  }

  /** The buses made ready (the compressor's code loaded) and set. */
  async start(): Promise<void> {
    const [, panner] = await Promise.all([this.sidechain.start(), measurePanner(this.ctx.sampleRate), this.damage.start()]);
    this.space.calibrate(panner);
    this.setSidechain(this.sidechainSettings); this.setReverb(this.reverbSettings);
  }

  setDamage(s: CrusherSettings): void { this.damage.set(s); }

  setSpace(s: SpaceSettings): void { this.spaceSettings = s; this.space.set(s); }

  setSidechain(s: SidechainSettings): void { this.sidechainSettings = s; this.sidechain.set(s); }

  setReverb(s: ReverbSettings): void {
    if (s.pump !== this.reverbSettings.pump) this.reverb.route(s.pump ? this.sidechain.input : this.master);
    this.reverbSettings = s;
    this.levels();
  }

  /** A channel's strip to the master if it's drums, else through the sidechain bus. */
  private route(ch: Channel): void { ch.route(ch.settings.source.kind === "drums" ? this.master : this.sidechain.input); }

  get playing(): boolean { return this.timer !== null; }

  /** The song's beat at the clock's time `t` (now if not given); before the start, negative. */
  beatAt(t = this.ctx.currentTime): number { return this.anchorBeat + ((t - this.anchorTime) * this.tempo) / 60; }
  private timeOf(beat: number): number { return this.anchorTime + beatsToSeconds(beat - this.anchorBeat, this.tempo); }

  async addChannel(settings: ChannelSettings): Promise<Channel> {
    const ch = new Channel(this.ctx, this.kits, this.master, this.sidechain.key, this.reverb.input, settings);
    await ch.makeSource();
    this.route(ch);
    this.channels.push(ch);
    this.update(ch);
    return ch;
  }

  removeChannel(ch: Channel): void {
    const i = this.channels.indexOf(ch);
    if (i >= 0) this.channels.splice(i, 1);
    ch.dispose();
    this.levels();
  }

  /** A channel's settings changed: its source, block and levels brought up to date. */
  async change(ch: Channel, next: ChannelSettings): Promise<void> {
    const kindChanged = next.source.kind !== ch.settings.source.kind, sourceChanged = JSON.stringify(next.source) !== JSON.stringify(ch.settings.source);
    if (kindChanged) ch.silence();
    ch.settings = next;
    if (sourceChanged) await ch.makeSource(); // (a fader moving leaves the source be)
    if (kindChanged) this.route(ch);
    this.update(ch);
  }

  private update(ch: Channel): void {
    const b = ch.settings.block;
    ch.block = b === null ? null : this.blocks.get(b) ?? null;
    this.levels();
  }

  /** Every strip's levels, the reverb's too (a solo changes the others: rules/mixer.ts `audible`). */
  levels(): void {
    const anySolo = this.channels.some(c => c.settings.solo), r = this.reverbSettings;
    for (const c of this.channels) c.setLevels(audible(c.settings, anySolo, r.solo));
    this.reverb.set(r, !r.mute);
  }

  setMaster(db: number): void { this.master.gain.setTargetAtTime(dbGain(db), this.ctx.currentTime, 0.01); }

  /** The tempo changed: from the end of what's scheduled, so nothing already placed moves. */
  setTempo(bpm: number): void {
    const b = Math.min(300, Math.max(1, bpm)); // (down to 1: the game's world slows to a tenth in a legend's clearing)
    if (this.playing) { this.anchorTime = this.timeOf(this.scheduledTo); this.anchorBeat = this.scheduledTo; }
    this.tempo = b;
  }

  /** A tune to play (or null: blocks again): its parts, in the order the channels' `part`s count. */
  setTune(parts: PlayPart[] | null, barBeats = 4): void {
    const keep = this.plan;
    this.tune = parts && { parts, barBeats };
    this.plan = parts && new TunePlan(parts, barBeats, Math.random);
    if (this.plan && keep) { this.plan.intensity = keep.intensity; this.plan.wantShift = keep.wantShift; this.plan.wantMode = keep.wantMode; this.plan.root = keep.root; this.plan.wantSection = keep.wantSection; }
  }

  /** Play from beat 0 (bar 1), a moment from now. */
  play(): void {
    this.stop();
    this.setTune(this.tune?.parts ?? null, this.tune?.barBeats); // (fresh choices from the start)
    this.anchorTime = this.ctx.currentTime + 0.05; this.anchorBeat = 0; this.scheduledTo = 0;
    this.timer = setInterval(() => this.schedule(), EVERY);
    this.schedule();
  }

  /** Play from the song's beat `beat` at the clock's time `at` (now, or a moment ahead: nothing sounds till then), on another
   *  clock's beat (`follow` keeps it there). */
  playFrom(beat: number, at = this.ctx.currentTime): void {
    this.stop();
    this.setTune(this.tune?.parts ?? null, this.tune?.barBeats);
    this.anchorTime = Math.max(this.ctx.currentTime, at); this.anchorBeat = beat; this.scheduledTo = beat;
    this.timer = setInterval(() => this.schedule(), EVERY);
    this.schedule();
  }

  /** Kept on another clock's beat (the game's: docs/notes/sequencer.md, In the game): the song should be at `beat` now, going at
   *  `bpm`. A small difference is taken up by playing up to 5% faster or slower; more than a beat is a jump (everything
   *  sounding let go, and on from there). */
  follow(beat: number, bpm: number): void {
    if (!this.playing) return;
    const off = beat - this.beatAt();
    if (Math.abs(off) > 1) {
      for (const c of this.channels) c.silence();
      this.anchorTime = this.ctx.currentTime; this.anchorBeat = beat; this.scheduledTo = beat; this.tempo = Math.max(1, bpm);
      return;
    }
    this.setTempo(bpm * (1 + Math.max(-0.05, Math.min(0.05, off * 0.5))));
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const c of this.channels) c.silence();
  }

  /** The notes from where scheduling got to up to AHEAD from now, in time order, each channel's offs among its ons. */
  schedule(until = this.beatAt(this.ctx.currentTime + AHEAD)): void {
    const from = this.scheduledTo;
    if (until <= from) return;
    for (const ch of this.channels) {
      const events: { beat: number; on: boolean; note: number; velocity: number; length: number }[] = [];
      const ons = ch.part !== null && this.plan ? this.plan.events(ch.part, from, until) : ch.block ? loopEvents(ch.block, from, until) : [];
      for (const e of ons) events.push({ ...e, on: true });
      const due = ch.pendingOffs.filter(o => o.beat < until);
      ch.pendingOffs = ch.pendingOffs.filter(o => o.beat >= until);
      for (const o of due) events.push({ beat: o.beat, on: false, note: o.note, velocity: 0, length: 0 });
      const order = (a: { beat: number; on: boolean }, b: { beat: number; on: boolean }) => a.beat - b.beat || Number(a.on) - Number(b.on); // (an off before an on at the same moment)
      events.sort(order);
      for (let i = 0; i < events.length; i++) {
        const e = events[i], t = this.timeOf(e.beat);
        if (ch.drums) { if (e.on) ch.drums.play(e.note, e.velocity, t); continue; }
        if (!ch.synth) continue;
        if (!e.on) { ch.synth.noteOff(e.note, t); continue; }
        ch.synth.noteOn(e.note, e.velocity / 127, t);
        const off = { beat: e.beat + Math.max(1 / 64, e.length), on: false, note: e.note, velocity: 0, length: 0 };
        if (off.beat >= until) { ch.pendingOffs.push(off); continue; }
        let j = i + 1; // (its off later in this stretch: in its place, after this note)
        while (j < events.length && order(events[j], off) <= 0) j++;
        events.splice(j, 0, off);
      }
    }
    this.scheduledTo = until;
  }
}
