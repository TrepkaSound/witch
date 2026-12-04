// A sequencer channel (platform/audio/sequencer.ts; docs/notes/sequencer.md): a sound source (a drum kit, or the synth with a
// patch) playing a MIDI block, through its own strip of the mixer: volume, pan, mute and a meter. No limiter or compressor
// anywhere (the composer, 2026-12-03, on the synth: "I want headroom without using limiting or compression").
import type { MidiBlock } from "../../rules/midiBlocks";
import { Monosynth, type SynthPatch } from "./monosynth";
import { DrumPlayer } from "./drumPlayer";
import type { DrumKitSamples } from "./drumKits";

export type Source = { kind: "drums"; kit: number } | { kind: "synth"; patch: SynthPatch };

/** A channel's settings: its name, source, block (by name, null: none), volume (dB), pan (-1 left to 1 right), mute and solo. */
export interface ChannelSettings { name: string; source: Source; block: string | null; volume: number; pan: number; mute: boolean; solo: boolean }

/** The volume fader's range (dB); its bottom is silence. */
export const FADER_MIN = -60, FADER_MAX = 6;
export const dbGain = (db: number) => (db <= FADER_MIN ? 0 : Math.pow(10, db / 20));

export class Channel {
  settings: ChannelSettings;
  block: MidiBlock | null = null;
  /** the strip: in (the source's output) to the fader, the mute (and solo), the pan, a meter tap, out */
  readonly input: GainNode; private fader: GainNode; private muter: GainNode; private panner: StereoPannerNode;
  readonly meter: AnalyserNode;
  drums: DrumPlayer | null = null;
  synth: Monosynth | null = null;
  /** synth notes on, waiting for their offs (beats from the song's start) */
  pendingOffs: { beat: number; note: number }[] = [];

  constructor(private ctx: BaseAudioContext, private kits: DrumKitSamples, out: AudioNode, settings: ChannelSettings) {
    this.settings = settings;
    this.input = ctx.createGain(); this.fader = ctx.createGain(); this.muter = ctx.createGain(); this.panner = ctx.createStereoPanner();
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024;
    this.input.connect(this.fader); this.fader.connect(this.muter); this.muter.connect(this.panner); this.panner.connect(this.meter); this.meter.connect(out);
  }

  /** The source made (a synth's oscillators loaded) for the settings; call again when the source's kind changes. */
  async makeSource(): Promise<void> {
    const s = this.settings.source;
    if (s.kind === "drums") {
      if (this.synth) { this.synth.dispose(); this.synth = null; }
      this.drums ??= new DrumPlayer(this.ctx, this.kits, this.input);
      this.drums.kit = s.kit;
    } else {
      if (this.drums) { this.drums.stopAll(); this.drums = null; }
      if (!this.synth) { const m = new Monosynth(this.ctx, this.input); m.patch = s.patch; await m.start(); this.synth = m; }
      else this.synth.setPatch(s.patch);
    }
  }

  /** The strip's levels for the settings; `soloed`: some channel is soloed (so this one is heard only if it is too). */
  setLevels(soloed: boolean): void {
    const s = this.settings, t = this.ctx.currentTime, audible = !s.mute && (!soloed || s.solo);
    this.fader.gain.setTargetAtTime(dbGain(s.volume), t, 0.01);
    this.muter.gain.setTargetAtTime(audible ? 1 : 0, t, 0.01);
    this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, s.pan)), t, 0.01);
  }

  /** Everything sounding stopped now. */
  silence(): void { this.synth?.allOff(); this.drums?.stopAll(); this.pendingOffs = []; }

  /** Taken out of the mixer. */
  dispose(): void { this.silence(); this.synth?.dispose(); this.meter.disconnect(); }
}

/** A meter's peak just now (0-1 or more: over 1 clips). */
export function peakOf(a: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  a.getFloatTimeDomainData(buf);
  let p = 0;
  for (const v of buf) p = Math.max(p, Math.abs(v));
  return p;
}
