// The space on the sequencer's master (docs/notes/sequencer.md, Space; rules/airAbsorption.ts): where the music is heard from.
// - Distance: the inverse square law's level, no floor, and air absorption as treble shelves (rules/airAbsorption.ts).
// - Distance reverb: what the land round about sends back, more of it the further off (rules/airAbsorption.ts, reverbGain): fed
//   after the air's filtering, and mixed back in before the binaural panner (the composer, 2026-12-05: "the reverb applied by the
//   'distance' control should enter the mix before the binaural panning"), so it's placed with the music.
// - Binaural: the browser's HRTF panner, the music (summed to mono, as a distant source is) placed round the listener's head, mixed
//   with the music as it is. The composer, 2026-12-05: "a binaural panner on the master fader, also with a mix control. The idea
//   being that when the source of the music is offscreen, we hear it through the panner, and when it comes onscreen the mix fades
//   from 100% to 0% so we hear the punchiest, fullest sound."
import { airShelves, directionXZ, distanceDb, DISTANCE_REVERB, reverbGain, SPACE } from "../../rules/airAbsorption";
import { fitGains, type EqBand } from "../../rules/biquadFit";
import { hallImpulse } from "./hallImpulse";

/** The panner's levelling EQ: a peak an octave, 63 Hz to 16 kHz, fitted at third-octaves (measurePanner). */
const EQ_AT = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000], EQ_Q = 1.41;
const THIRDS = Array.from({ length: 25 }, (_, i) => 50 * Math.pow(2, i / 3)).filter(f => f <= 16000);

export interface SpaceSettings { distance: number; direction: number; binaural: number }
export const SPACE_DEFAULTS: SpaceSettings = { distance: SPACE.refDistance, direction: 0, binaural: 0 };

/** How quickly the knobs move there (s): smooth enough for a slider dragged, or a walk. */
const K = 0.03;

export class SpaceStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private level: GainNode;
  private shelves: BiquadFilterNode[];
  private dry: GainNode; private wet: GainNode;
  private panner: PannerNode;
  private delay: DelayNode;
  private makeup: GainNode;
  private eq: BiquadFilterNode[];
  private mix = 0;
  private air: AudioNode;
  private verbSend: GainNode;
  private verbOn = false;
  /** the music after the air, before the reverb joins it: turned down to hear the reverb alone */
  private direct: GainNode;
  private onlyReverb = false;
  private last: SpaceSettings = SPACE_DEFAULTS;

  constructor(private ctx: BaseAudioContext) {
    this.input = ctx.createGain(); this.output = ctx.createGain(); this.level = ctx.createGain();
    this.shelves = airShelves(SPACE.refDistance).map(s => new BiquadFilterNode(ctx, { type: "highshelf", frequency: s.frequency, gain: 0 }));
    this.input.connect(this.level);
    let last: AudioNode = this.level;
    for (const f of this.shelves) { last.connect(f); last = f; }
    this.dry = ctx.createGain(); this.wet = new GainNode(ctx, { gain: 0 });
    this.delay = new DelayNode(ctx, { maxDelayTime: 0.1, delayTime: 0 });
    // (the music after the air, with the reverb added: what both the dry path and the panner take)
    const placed = ctx.createGain();
    this.direct = ctx.createGain();
    last.connect(this.direct); this.direct.connect(placed); placed.connect(this.delay); this.delay.connect(this.dry); this.dry.connect(this.output);
    this.air = last;
    // (the reverb: a darker, shorter cousin of the hall's impulse, a different seed so it doesn't match the hall's)
    this.verbSend = new GainNode(ctx, { gain: 0 });
    const [l, r] = hallImpulse(DISTANCE_REVERB.decay, ctx.sampleRate, 7), ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.copyToChannel(l, 0); ir.copyToChannel(r, 1);
    const verb = new ConvolverNode(ctx, { disableNormalization: true, buffer: ir });
    this.verbSend.connect(verb); verb.connect(placed); // (air joins verbSend while there's any reverb: none costs nothing)
    const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers" });
    this.panner = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "linear", rolloffFactor: 0, refDistance: 1, maxDistance: 10000 });
    this.makeup = ctx.createGain();
    this.eq = EQ_AT.map(f => new BiquadFilterNode(ctx, { type: "peaking", frequency: f, Q: EQ_Q, gain: 0 }));
    placed.connect(mono); mono.connect(this.panner);
    let e: AudioNode = this.panner;
    for (const f of this.eq) { e.connect(f); e = f; }
    e.connect(this.makeup); this.wet.connect(this.output); // (makeup joins wet when the mix leaves 0)
  }

  /** The panner matched to the dry path (`measurePanner`): the dry held back by its delay, so mixing the two doesn't
   *  comb-filter; the panner's sound levelled so a source straight ahead sounds as the dry does (same loudness, same tone),
   *  sources elsewhere keeping their difference from it (the cues that place them). */
  calibrate(m: PannerFit): void {
    this.delay.delayTime.value = m.latency;
    m.eq.forEach((b, i) => { this.eq[i].gain.value = b.gain; });
  }

  /** Only the distance reverb heard, the music's direct sound faded out over `ease` (a time constant, s), or back (the game's
   *  sleeping elders: docs/notes/sequencer.md, In the game). The reverb kept at least at its level at twice the reference
   *  distance, so there's always some to hear. */
  reverbOnly(on: boolean, ease: number): void {
    if (on === this.onlyReverb) return;
    this.onlyReverb = on;
    this.direct.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, ease);
    this.set(this.last, ease);
  }

  set(s: SpaceSettings, k = K): void {
    this.last = s;
    const t = this.ctx.currentTime, d = Math.min(SPACE.maxDistance, Math.max(SPACE.minDistance, s.distance));
    this.level.gain.setTargetAtTime(Math.pow(10, distanceDb(d) / 20), t, k);
    // (air counted from the reference distance on, as the level is: at 10 m the music sounds exactly as mixed)
    // (exaggerated: the air of SPACE.airScale times the distance)
    airShelves((d - SPACE.refDistance) * SPACE.airScale, this.ctx.sampleRate).forEach((sh, i) => this.shelves[i].gain.setTargetAtTime(sh.gain, t, k));
    const verb = this.onlyReverb ? Math.max(reverbGain(d), reverbGain(2 * SPACE.refDistance)) : reverbGain(d);
    this.verbSend.gain.setTargetAtTime(verb, t, k);
    if (verb > 0 && !this.verbOn) { this.air.connect(this.verbSend); this.verbOn = true; }
    else if (verb <= 0 && this.verbOn) { this.verbOn = false; setTimeout(() => { if (!this.verbOn) this.air.disconnect(this.verbSend); }, 300); }
    const p = directionXZ(s.direction);
    this.panner.positionX.setTargetAtTime(p.x, t, k); this.panner.positionZ.setTargetAtTime(p.z, t, k); this.panner.positionY.setValueAtTime(0, t);
    const mix = Math.min(1, Math.max(0, s.binaural));
    this.wet.gain.setTargetAtTime(mix, t, k); this.dry.gain.setTargetAtTime(1 - mix, t, k);
    // (the panner only joined in while it's heard: at 0% it costs nothing)
    if (mix > 0 && this.mix <= 0) this.makeup.connect(this.wet);
    else if (mix <= 0 && this.mix > 0) setTimeout(() => { if (this.mix <= 0) this.makeup.disconnect(); }, 300);
    this.mix = mix;
  }
}

export interface PannerFit { latency: number; eq: EqBand[]; ahead: { f: number; db: number }[] }

/** This browser's HRTF panner, measured offline once (a few milliseconds): how late its sound comes out (s; Chrome's about 6 ms),
 *  its response straight ahead (dB at third-octaves, each smoothed over a third-octave), and the EQ that cancels it. */
export async function measurePanner(sampleRate: number): Promise<PannerFit> {
  const ctx = new OfflineAudioContext(2, Math.round(sampleRate * 0.25), sampleRate);
  const p = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "linear", rolloffFactor: 0, positionZ: -1 });
  const b = ctx.createBuffer(1, 1, sampleRate); b.getChannelData(0)[0] = 1;
  const src = new AudioBufferSourceNode(ctx, { buffer: b }); src.connect(p); p.connect(ctx.destination); src.start(0);
  const x = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, at = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) { peak = v; at = i; } }
  const respDb = (f: number) => { // (its power at f, the window from just before the peak: the whole response, little else)
    let re = 0, im = 0; const w = (2 * Math.PI * f) / sampleRate;
    for (let i = Math.max(0, at - 512); i < Math.min(x.length, at + 2048); i++) { re += x[i] * Math.cos(w * i); im -= x[i] * Math.sin(w * i); }
    return re * re + im * im;
  };
  const ahead = THIRDS.map(f => {
    let p = 0; for (let k = -2; k <= 2; k++) p += respDb(f * Math.pow(2, k / 15)); // (smoothed over a third-octave)
    return { f, db: 10 * Math.log10(p / 5 + 1e-12) };
  });
  const bank = EQ_AT.map(f => ({ kind: "peaking" as const, frequency: f, Q: EQ_Q, gain: 0 }));
  const eq = fitGains(bank, ahead.map(a => a.f), ahead.map(a => -a.db), sampleRate, 24);
  return { latency: at / sampleRate, eq, ahead };
}
