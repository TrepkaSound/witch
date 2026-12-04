// The sequencer (docs/notes/sequencer.md; the composer, 2026-12-03: "a dashboard for the sequencer - very simple to start with,
// but enough to test playing midi blocks for drums, bass, melodies etc alongside each other, and a basic mixer for these
// channels"): channels (platform/audio/sequencerChannel.ts) each looping a MIDI block from beat 0 (rules/sequencer.ts), mixed to
// a master fader. Notes are scheduled a little ahead on the audio clock (a timer every 25 ms schedules the next 120 ms), so the
// timing holds whatever the page's main thread is doing; a tempo change takes effect from the end of what's already scheduled.
import type { MidiBlock } from "../../rules/midiBlocks";
import { beatsToSeconds, loopEvents } from "../../rules/sequencer";
import type { DrumKitSamples } from "./drumKits";
import { Channel, dbGain, type ChannelSettings } from "./sequencerChannel";

/** How far ahead notes are scheduled (seconds), and how often (ms). */
const AHEAD = 0.12, EVERY = 25;

export class Sequencer {
  readonly channels: Channel[] = [];
  readonly master: GainNode;
  readonly masterMeter: AnalyserNode;
  /** beats a minute */
  tempo = 124;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** the clock's time and the song's beat at one moment, the tempo running on from there; and the beat scheduled up to */
  private anchorTime = 0; private anchorBeat = 0; private scheduledTo = 0;

  constructor(readonly ctx: BaseAudioContext, private kits: DrumKitSamples, public blocks: Map<string, MidiBlock>, destination: AudioNode = ctx.destination) {
    this.master = ctx.createGain(); this.masterMeter = ctx.createAnalyser(); this.masterMeter.fftSize = 1024;
    this.master.connect(this.masterMeter); this.masterMeter.connect(destination);
  }

  get playing(): boolean { return this.timer !== null; }

  /** The song's beat at the clock's time `t` (now if not given); before the start, negative. */
  beatAt(t = this.ctx.currentTime): number { return this.anchorBeat + ((t - this.anchorTime) * this.tempo) / 60; }
  private timeOf(beat: number): number { return this.anchorTime + beatsToSeconds(beat - this.anchorBeat, this.tempo); }

  async addChannel(settings: ChannelSettings): Promise<Channel> {
    const ch = new Channel(this.ctx, this.kits, this.master, settings);
    await ch.makeSource();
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
    this.update(ch);
  }

  private update(ch: Channel): void {
    const b = ch.settings.block;
    ch.block = b === null ? null : this.blocks.get(b) ?? null;
    this.levels();
  }

  /** Every strip's levels (a solo changes the others). */
  levels(): void { const soloed = this.channels.some(c => c.settings.solo); for (const c of this.channels) c.setLevels(soloed); }

  setMaster(db: number): void { this.master.gain.setTargetAtTime(dbGain(db), this.ctx.currentTime, 0.01); }

  /** The tempo changed: from the end of what's scheduled, so nothing already placed moves. */
  setTempo(bpm: number): void {
    const b = Math.min(300, Math.max(20, bpm));
    if (this.playing) { this.anchorTime = this.timeOf(this.scheduledTo); this.anchorBeat = this.scheduledTo; }
    this.tempo = b;
  }

  /** Play from beat 0 (bar 1), a moment from now. */
  play(): void {
    this.stop();
    this.anchorTime = this.ctx.currentTime + 0.05; this.anchorBeat = 0; this.scheduledTo = 0;
    this.timer = setInterval(() => this.schedule(), EVERY);
    this.schedule();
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
      if (ch.block) for (const e of loopEvents(ch.block, from, until)) events.push({ ...e, on: true });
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
