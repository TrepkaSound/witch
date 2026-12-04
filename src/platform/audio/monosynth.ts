// A simple "analog" synth (the synth lab, synth-lab.html; docs/notes/synth-lab.md; the composer, 2026-12-03): two oscillators
// (sine, saw, square, pulse or white noise; band-limited, on the audio thread) with their own levels, osc 2 tuned in semitones
// and a detune pulling them apart, drive, a resonant low-pass filter (12 or 24 dB an octave), distortion, ADSR envelopes for the
// volume and the cutoff, glide, two LFOs to the pitch, the detune, the cutoff and the pulse width, a chorus, and the volume.
// Mono (one voice, the last note held wins, back to an earlier held note on release) or poly (five voices). No limiter or
// compressor: the volume's top is a gain of 0.3, for headroom (the composer, 2026-12-03: "I want headroom without using limiting
// or compression").
import { SYNTH_OSC_WORKLET } from "./monosynthWorklet";
import { INIT_PATCH, type SynthPatch } from "./monosynthPatch";
import { clamp, Lfo } from "./monosynthParts";
import { Voice } from "./monosynthVoice";
import { Chorus } from "./monosynthChorus";

export { INIT_PATCH, WAVES, type LfoShape, type SynthPatch, type Wave } from "./monosynthPatch";

/** The volume knob's top, as a gain ("Make what currently reads as 0.30 to be the new maximum volume (1.00)"). */
export const VOLUME_TOP = 0.3;
/** Voices when poly. */
export const POLY_VOICES = 5;

/** The oscillators' code on a context's audio thread, loaded once however many synths it plays (a sequencer has several). */
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
function loadWorklet(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([SYNTH_OSC_WORKLET], { type: "application/javascript" }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    loaded.set(ctx, p);
  }
  return p;
}

export class Monosynth {
  patch: SynthPatch = { ...INIT_PATCH };
  private voices: Voice[] = [];
  private lfo1: Lfo; private lfo2: Lfo;
  /** the voices' sum, into the chorus (when on) or straight to the volume */
  private bus: GainNode;
  private chorus: Chorus | null = null;
  private out: GainNode;
  /** a tap after the volume, for a scope */
  readonly analyser: AnalyserNode;
  /** notes held (mono: the last the one sounding) */
  private held: number[] = [];
  private bend = 0;
  private modWheel = 0;
  private ready = false;
  private applied = false;

  constructor(readonly ctx: BaseAudioContext, destination: AudioNode = ctx.destination) {
    this.bus = ctx.createGain(); this.out = ctx.createGain();
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 2048;
    this.lfo1 = new Lfo(ctx); this.lfo2 = new Lfo(ctx);
    this.bus.connect(this.out); this.out.connect(this.analyser); this.analyser.connect(destination);
  }

  /** The oscillators' code loaded on the audio thread; call (and await) once before playing. */
  async start(): Promise<void> {
    if (this.ready) return;
    await loadWorklet(this.ctx);
    this.ready = true;
    this.setPatch(this.patch);
  }

  /** Voices sounding now (for a check: 1 mono, 5 poly). */
  get voiceCount(): number { return this.voices.length; }
  /** Whether the chorus is made (for a check: only while on). */
  get chorusOn(): boolean { return this.chorus !== null; }

  /** A patch on (all of it, at once: knobs moving while a note plays are heard). */
  setPatch(p: SynthPatch): void {
    const wasPoly = this.patch.poly;
    this.patch = { ...p };
    if (!this.ready) return;
    // (the knobs glide to a change over 10 ms, so it doesn't click; the first patch is on at once, or a note played straight
    // away would start loud, the volume still on its way down from 1)
    const t = this.ctx.currentTime, k = this.applied ? 0.01 : 0.0005;
    this.applied = true;
    if (wasPoly !== p.poly) this.allOff();
    const want = p.poly ? POLY_VOICES : 1;
    while (this.voices.length > want) this.voices.pop()!.dispose();
    while (this.voices.length < want) this.voices.push(new Voice(this.ctx, this.bus, [this.lfo1, this.lfo2]));
    for (const v of this.voices) v.setPatch(this.patch, this.bend, k);
    this.lfo1.set(p.lfoShape, p.lfoRate, p.lfoPitch + this.modWheel * 50, p.lfoCoarse, p.lfoDetune, p.lfoCutoff, p.lfoWidth, t, k);
    this.lfo2.set(p.lfo2Shape, p.lfo2Rate, p.lfo2Pitch, p.lfo2Coarse, p.lfo2Detune, p.lfo2Cutoff, p.lfo2Width, t, k);
    this.setChorus(p, t);
    this.out.gain.setTargetAtTime(clamp(p.volume, 0, 1) * VOLUME_TOP, t, k);
  }

  private setChorus(p: SynthPatch, t: number): void {
    if (p.chorus && !this.chorus) { this.bus.disconnect(); this.chorus = new Chorus(this.ctx, this.out); this.bus.connect(this.chorus.input); }
    else if (!p.chorus && this.chorus) { this.bus.disconnect(); this.chorus.dispose(); this.chorus = null; this.bus.connect(this.out); }
    this.chorus?.set(p.chorusMix, p.chorusWidth, t);
  }

  /** A note on, now or at `at` (the audio clock's seconds: the sequencer's, ahead of time). Notes given times must come in time
   *  order, offs among them. */
  noteOn(note: number, velocity = 1, at = this.ctx.currentTime): void {
    if (!this.ready) return;
    const t = Math.max(at, this.ctx.currentTime), legato = this.held.length > 0;
    this.held = this.held.filter(n => n !== note); this.held.push(note);
    if (!this.patch.poly) { this.voices[0].play(note, velocity, legato, legato && this.patch.legato, t); return; }
    this.pickVoice(note, t).play(note, velocity, legato, false, t);
  }

  /** Poly: the voice already on this note, else a free one (the longest let go), else the oldest playing (stolen); at `t`. */
  private pickVoice(note: number, t: number): Voice {
    const same = this.voices.find(v => v.note === note);
    if (same) return same;
    const free = this.voices.filter(v => (v.releasedAt >= 0 && v.releasedAt <= t) || v.note === null).sort((a, b) => (a.note === null ? -1 : a.releasedAt) - (b.note === null ? -1 : b.releasedAt));
    if (free.length) return free[0];
    return [...this.voices].sort((a, b) => a.startedAt - b.startedAt)[0];
  }

  /** A note off, now or at `at` (as `noteOn`). */
  noteOff(note: number, at = this.ctx.currentTime): void {
    if (!this.ready) return;
    const t = Math.max(at, this.ctx.currentTime), was = this.held[this.held.length - 1];
    this.held = this.held.filter(n => n !== note);
    if (this.patch.poly) { const v = this.voices.find(x => x.note === note && x.releasedAt < 0); v?.release(t); return; }
    if (note !== was) return;
    const back = this.held[this.held.length - 1], v = this.voices[0];
    if (back !== undefined) { v.play(back, 1, true, this.patch.legato, t); return; } // (an earlier note still held: back to it)
    v.release(t);
  }

  /** Every note off at once (a panic), now: anything scheduled ahead is dropped too. */
  allOff(): void {
    this.held = [];
    const t = this.ctx.currentTime;
    for (const v of this.voices) if (v.note !== null) v.release(t);
  }

  /** Done with: its voices, LFOs and chorus stopped (nothing left running on the audio thread) and unhooked. */
  dispose(): void {
    for (const v of this.voices) v.dispose();
    this.voices = []; this.ready = false;
    this.chorus?.dispose(); this.chorus = null;
    this.lfo1.dispose(); this.lfo2.dispose();
    this.bus.disconnect(); this.out.disconnect(); this.analyser.disconnect();
  }

  /** Pitch bend (-1 to 1: two semitones each way) and the mod wheel (0-1: up to 50 cents' more vibrato from LFO 1). */
  setBend(x: number): void { this.bend = clamp(x, -1, 1); for (const v of this.voices) v.setBend(this.bend); }
  setModWheel(x: number): void {
    this.modWheel = clamp(x, 0, 1);
    const p = this.patch;
    this.lfo1.fine.gain.setTargetAtTime(p.lfoPitch + this.modWheel * 50, this.ctx.currentTime, 0.02);
  }
}
