// One voice of the synth (platform/audio/monosynth.ts): the two oscillators (the worklet), drive, the filter, distortion and the
// amp, with their envelopes; the LFOs are the synth's, shared. One voice plays mono; poly plays five, made only while poly is
// on (a voice taken away stops its worklet, so it costs nothing).
import { WAVES, type SynthPatch } from "./monosynthPatch";
import { attack, clamp, hold, release, resonanceDb, Shaper, type Lfo } from "./monosynthParts";

/** The retrigger fade (s): long enough not to click, short enough not to be heard as a gap. */
const FADE = 0.004;
const FADE_CURVE = Float32Array.from({ length: 33 }, (_, i) => 0.5 + 0.5 * Math.cos((Math.PI * i) / 32));

export class Voice {
  /** the note sounding or releasing (null: never played or stolen-free), when it started and when it was let go */
  note: number | null = null;
  startedAt = 0;
  releasedAt = -1;
  private osc: AudioWorkletNode;
  private drive: Shaper; private dist: Shaper;
  private f1: BiquadFilterNode; private f2: BiquadFilterNode; private dc: BiquadFilterNode;
  private amp: GainNode;
  /** after the amp: 1, except for a retrigger's fade (its own gain, so the fade's shape is exact whatever the amp is doing) */
  private gate: GainNode;
  private gateFree = 0;
  private patch!: SynthPatch;
  private playedYet = false;
  private ampTouched = false;

  constructor(private ctx: BaseAudioContext, out: AudioNode, private lfos: Lfo[]) {
    this.osc = new AudioWorkletNode(ctx, "witch-monosynth-osc", { numberOfInputs: 0, outputChannelCount: [1] });
    this.drive = new Shaper(ctx); this.dist = new Shaper(ctx);
    this.f1 = ctx.createBiquadFilter(); this.f2 = ctx.createBiquadFilter();
    for (const f of [this.f1, this.f2]) f.type = "lowpass";
    this.dc = ctx.createBiquadFilter(); this.dc.type = "highpass"; this.dc.frequency.value = 12; this.dc.Q.value = -3; // (the distortion's lopsided curve leaves an offset: taken out)
    this.amp = ctx.createGain(); this.amp.gain.value = 0;
    this.osc.connect(this.drive.input);
    this.dist.output.connect(this.dc); this.dc.connect(this.amp);
    this.gate = ctx.createGain(); this.amp.connect(this.gate); this.gate.connect(out);
    for (const l of lfos) {
      l.pitch.connect(this.param("detune")); l.spread.connect(this.param("spread"));
      l.width.connect(this.param("width1")); l.width.connect(this.param("width2"));
      l.cut.connect(this.f1.detune); l.cut.connect(this.f2.detune);
    }
  }

  private param(name: string): AudioParam { return this.osc.parameters.get(name)!; }

  /** k: how quickly the knobs move there (seconds; a new voice is set at once) */
  setPatch(p: SynthPatch, bend: number, k: number): void {
    const fresh = !this.patch;
    this.patch = p;
    const t = this.ctx.currentTime;
    if (fresh) k = 0.0005;
    this.param("wave1").setValueAtTime(WAVES.indexOf(p.wave), t); this.param("wave2").setValueAtTime(WAVES.indexOf(p.wave2), t);
    this.param("width1").setTargetAtTime(clamp(p.width, 0.05, 0.95), t, k); this.param("width2").setTargetAtTime(clamp(p.width2, 0.05, 0.95), t, k);
    this.param("level1").setTargetAtTime(clamp(p.level1, 0, 1), t, k); this.param("level2").setTargetAtTime(clamp(p.level2, 0, 1), t, k);
    this.param("semi2").setValueAtTime(clamp(Math.round(p.semi2), -24, 24), t);
    this.param("spread").setTargetAtTime(clamp(p.detune, -100, 100), t, k);
    this.setBend(bend);
    this.drive.set(p.drive > 0 ? 1 + clamp(p.drive, 0, 1) * 9 : 0, 0, t);
    // distortion: steeper than the drive, and lopsided (even harmonics: grit rather than warmth)
    const d = clamp(p.distortion, 0, 1);
    this.dist.set(d > 0 ? 1 + d * 39 : 0, d * 0.25, t);
    // the filter: 24 dB two in a row, the resonance on the second; 12 dB the first passing straight through
    this.f1.Q.setTargetAtTime(p.slope === 24 ? -3 : resonanceDb(p.resonance), t, k);
    this.f2.Q.setTargetAtTime(resonanceDb(p.resonance), t, k);
    this.drive.output.disconnect(); this.f1.disconnect(); this.f2.disconnect();
    this.drive.output.connect(this.f1);
    if (p.slope === 24) { this.f1.connect(this.f2); this.f2.connect(this.dist.input); } else this.f1.connect(this.dist.input);
    this.setCutoff(t);
  }

  setBend(bend: number): void { this.param("detune").setTargetAtTime(this.patch.tune + bend * 200, this.ctx.currentTime, 0.005); }

  /** The cutoff for this voice's note (its key tracking from middle C). */
  private setCutoff(t: number): void {
    const note = (this.note ?? 60 - this.patch.octave * 12) + this.patch.octave * 12;
    const hz = clamp(this.patch.cutoff * Math.pow(2, (this.patch.keyTrack * (note - 60)) / 12), 20, this.ctx.sampleRate * 0.45);
    for (const f of [this.f1, this.f2]) f.frequency.setTargetAtTime(hz, t, 0.005);
  }

  /** A note at `t` (the audio clock's seconds): the pitch there (glided if the patch glides here), and the envelopes started
   *  unless `keepEnvelopes` (legato). */
  play(note: number, velocity: number, legato: boolean, keepEnvelopes: boolean, t: number): void {
    const p = this.patch;
    // a retrigger while it still sounds: faded out first, quickly, so the waveform doesn't stop mid-cycle (the composer,
    // 2026-12-05: "clicking sounds when the same note is retriggered before it has gone silent ... Perhaps a very short fade").
    const sounding = !keepEnvelopes && this.ampTouched && (this.releasedAt < 0 || t < this.releasedAt + 2 * p.ampR);
    if (sounding) t = this.fadeOut(t);
    this.note = note; this.startedAt = t; this.releasedAt = -1;
    const pitch = this.param("pitch"), target = note + p.octave * 12 + ((Math.random() * 2 - 1) * p.drift) / 100;
    const glide = p.glide > 0 && this.playedYet && (p.glideMode === "always" || legato);
    hold(pitch, t);
    if (glide) pitch.setTargetAtTime(target, t, p.glide / 3); else pitch.setValueAtTime(target, t);
    this.playedYet = true;
    this.setCutoff(t);
    if (keepEnvelopes) return;
    const peak = 1 - p.velocity * (1 - clamp(velocity, 0, 1));
    // (always from silence: faded out just now, or already quiet. Not "from wherever it is", as before: Chrome starts a ramp
    // held mid-release from the release's target, 0, not from where it was, which clicked; measured 2026-12-05,
    // docs/notes/synth-lab.md)
    attack(this.amp.gain, t, 0, peak, peak * p.ampS, p.ampA, p.ampD);
    this.ampTouched = true;
    const reach = p.filterEnv * 1200;
    for (const f of [this.f1, this.f2]) attack(f.detune, t, 0, reach, reach * p.fltS, p.fltA, p.fltD);
  }

  /** The voice faded to silence just before `t` (or from `t`, if that's already too soon): returns when the note can start,
   *  the amp set to 0 there and the gate back at 1. The fade is half a cosine, on the gate. */
  private fadeOut(t: number): number {
    const from = Math.max(this.gateFree, t - FADE >= this.ctx.currentTime ? t - FADE : t), end = from + FADE;
    this.gate.gain.cancelScheduledValues(from);
    this.gate.gain.setValueCurveAtTime(FADE_CURVE, from, FADE);
    this.gate.gain.setValueAtTime(1, end);
    hold(this.amp.gain, end); this.amp.gain.setValueAtTime(0, end);
    this.gateFree = end;
    return end;
  }

  /** Let go at `t`: the envelopes' release. */
  release(t: number): void {
    this.releasedAt = t;
    release(this.amp.gain, t, 0, this.patch.ampR);
    for (const f of [this.f1, this.f2]) release(f.detune, t, 0, this.patch.fltR);
  }

  /** Taken away: unhooked from the LFOs and the output, its worklet told to stop. */
  dispose(): void {
    for (const l of this.lfos) {
      l.pitch.disconnect(this.param("detune")); l.spread.disconnect(this.param("spread"));
      l.width.disconnect(this.param("width1")); l.width.disconnect(this.param("width2"));
      l.cut.disconnect(this.f1.detune); l.cut.disconnect(this.f2.detune);
    }
    this.osc.port.postMessage("end"); this.osc.disconnect();
    this.drive.dispose(); this.dist.dispose();
    for (const n of [this.f1, this.f2, this.dc, this.amp, this.gate]) n.disconnect();
  }
}
