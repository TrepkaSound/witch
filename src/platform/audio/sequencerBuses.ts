// The sequencer's two buses (docs/notes/sequencer.md; rules/mixer.ts):
// - the sidechain bus: every non-drum channel (and the reverb, unless taken out) through a compressor keyed by the kicks, slots A
//   and B, heard before the drum channel's fader. The composer, 2026-12-04: "route all non-drum buses through a 'sidechain' bus
//   and add a sidechain compressor to that bus which responds to the kick drum in the drum bus."
// - the hall reverb: fed by each channel's post-fader send. "a 5s decay time, should be wide and smooth and diffused, should have
//   frequencies below 200Hz filtered off, and have some mild pitch modulation applied to the signal going into it."
import { REVERB, SIDECHAIN } from "../../rules/mixer";
import { hallImpulse } from "./hallImpulse";
import { CRUSHER_OFF, crusherMask, type CrusherSettings } from "../../rules/crusher";
import { CRUSHER_WORKLET } from "./crusherWorklet";
import { SIDECHAIN_WORKLET } from "./sidechainWorklet";
import { dbGain } from "./sequencerChannel";
import { loadWorklet } from "./worklets";

export interface SidechainSettings { amount: number; release: number; threshold: number }
export interface ReverbSettings { volume: number; mute: boolean; solo: boolean; decay: number; pump: boolean }
export const SIDECHAIN_DEFAULTS: SidechainSettings = { amount: SIDECHAIN.amount, release: SIDECHAIN.release, threshold: SIDECHAIN.threshold };
export const REVERB_DEFAULTS: ReverbSettings = { volume: 0, mute: false, solo: false, decay: REVERB.decay, pump: true };

export class SidechainBus {
  /** the music to be pumped, and the key (the kicks) */
  readonly input: GainNode; readonly key: GainNode;
  /** the most it turned down lately (dB), for the meter */
  reduction = 0;
  private node: AudioWorkletNode | null = null;

  constructor(private ctx: BaseAudioContext, private out: AudioNode) {
    this.input = ctx.createGain(); this.key = ctx.createGain();
    this.input.connect(out); // (straight through until the compressor is loaded)
  }

  async start(): Promise<void> {
    await loadWorklet(this.ctx, SIDECHAIN_WORKLET);
    const node = new AudioWorkletNode(this.ctx, "witch-sidechain", {
      numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit",
    });
    node.port.onmessage = (e: MessageEvent<number>) => { this.reduction = e.data; };
    this.input.disconnect(); this.input.connect(node, 0, 0); this.key.connect(node, 0, 1); node.connect(this.out);
    this.node = node;
  }

  set(s: SidechainSettings): void {
    if (!this.node) return;
    const t = this.ctx.currentTime, p = (n: string) => this.node!.parameters.get(n)!;
    p("amount").setValueAtTime(Math.min(1, Math.max(0, s.amount)), t);
    p("threshold").setValueAtTime(Math.min(SIDECHAIN.thresholdMax, Math.max(SIDECHAIN.thresholdMin, s.threshold ?? SIDECHAIN.threshold)), t);
    p("release").setValueAtTime(Math.min(SIDECHAIN.releaseMax, Math.max(SIDECHAIN.releaseMin, s.release)), t);
  }
}

/** The pitch wobble on what goes in: a slow sine on each side's delay, a few cents up and down (each side its own speed, so they
 *  never line up). A delay moving by ±d seconds at f Hz bends the pitch by up to 2πfd. */
const WOBBLE = { cents: 4, rates: [0.31, 0.23] } as const;

export class ReverbBus {
  /** what the channels send (summed to mono: a hall spreads whatever comes in across both sides) */
  readonly input: GainNode; readonly meter: AnalyserNode;
  decay = 0;
  private wet: GainNode; private fader: GainNode; private muter: GainNode;
  private conv: ConvolverNode | null = null;
  private sides: DelayNode[] = [];
  private merger: ChannelMergerNode;

  constructor(private ctx: BaseAudioContext, out: AudioNode) {
    this.input = new GainNode(ctx, { channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers" });
    const cut = [0, 1].map(() => new BiquadFilterNode(ctx, { type: "highpass", frequency: REVERB.lowCut, Q: -3.01 })); // (24 dB an octave; Web Audio reads this Q in dB: -3.01 is flat, no bump)
    this.input.connect(cut[0]); cut[0].connect(cut[1]);
    this.merger = ctx.createChannelMerger(2);
    WOBBLE.rates.forEach((rate, side) => {
      const depth = (Math.pow(2, WOBBLE.cents / 1200) - 1) / (2 * Math.PI * rate);
      const d = new DelayNode(ctx, { maxDelayTime: 0.1, delayTime: REVERB.preDelay + depth }); // (the pre-delay, wobbling round it)
      const lfo = new OscillatorNode(ctx, { frequency: rate }), amt = new GainNode(ctx, { gain: depth });
      lfo.connect(amt); amt.connect(d.delayTime); lfo.start();
      cut[1].connect(d); d.connect(this.merger, 0, side);
      this.sides.push(d);
    });
    this.wet = ctx.createGain(); this.fader = ctx.createGain(); this.muter = ctx.createGain();
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024;
    this.wet.connect(this.fader); this.fader.connect(this.muter); this.muter.connect(this.meter); this.meter.connect(out);
  }

  /** Where the return goes (the sidechain bus, or straight to the master). */
  route(out: AudioNode): void { this.meter.disconnect(); this.meter.connect(out); }

  /** A new hall for the decay; the old one rings on to its end, so changing it doesn't cut the tail off. */
  setDecay(seconds: number): void {
    const decay = Math.min(REVERB.decayMax, Math.max(REVERB.decayMin, seconds));
    if (decay === this.decay && this.conv) return;
    this.decay = decay;
    const [l, r] = hallImpulse(decay, this.ctx.sampleRate), buf = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate);
    buf.copyToChannel(l, 0); buf.copyToChannel(r, 1);
    const conv = new ConvolverNode(this.ctx, { disableNormalization: true, buffer: buf });
    const old = this.conv;
    this.merger.connect(conv); conv.connect(this.wet); this.conv = conv;
    if (old) {
      this.merger.disconnect(old);
      const ringOut = old.buffer ? old.buffer.duration : 0;
      setTimeout(() => old.disconnect(), ringOut * 1000 + 500);
    }
  }

  set(s: ReverbSettings, audible: boolean): void {
    const t = this.ctx.currentTime;
    this.fader.gain.setTargetAtTime(dbGain(s.volume), t, 0.01);
    this.muter.gain.setTargetAtTime(audible ? 1 : 0, t, 0.01);
    this.setDecay(s.decay);
  }
}

/** Damage (docs/notes/sequencer.md, Damage): the bitcrusher (rules/crusher.ts) on the whole mix, after the master fader and before
 *  the space, so a damaged soundsystem's crunch is placed and carried as the music is. Straight through until its code is loaded,
 *  and while every bit is on. */
export class DamageBus {
  readonly input: GainNode;
  settings: CrusherSettings = { ...CRUSHER_OFF };
  private node: AudioWorkletNode | null = null;

  constructor(private ctx: BaseAudioContext, private out: AudioNode) {
    this.input = ctx.createGain();
    this.input.connect(out);
  }

  async start(): Promise<void> {
    await loadWorklet(this.ctx, CRUSHER_WORKLET);
    const node = new AudioWorkletNode(this.ctx, "witch-crusher", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
    this.input.disconnect(); this.input.connect(node); node.connect(this.out);
    this.node = node;
    this.set(this.settings);
  }

  set(s: CrusherSettings): void {
    this.settings = { mask: crusherMask(s) };
    this.node?.parameters.get("mask")!.setValueAtTime(this.settings.mask, this.ctx.currentTime);
  }
}
