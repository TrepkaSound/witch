// The synth lab's knobs (synth-lab.html; docs/notes/synth-lab.md): each patch setting as a slider, a choice or a switch, by group.
import { WAVES, type SynthPatch } from "../platform/audio/monosynth";

type Key = Exclude<keyof SynthPatch, "name">;
/** enabledBy: a switch this knob only works with (greyed out while it's off) */
export type Control =
  | { key: Key; label: string; kind: "range"; min: number; max: number; step?: number; curve?: "log" | "square"; unit?: string; digits?: number; enabledBy?: Key }
  | { key: Key; label: string; kind: "choice"; options: (string | number)[] }
  | { key: Key; label: string; kind: "toggle" };

const sec = (key: Key, label: string, max = 5): Control => ({ key, label, kind: "range", min: 0.001, max, curve: "log", unit: "s", digits: 3 });

/** An LFO's knobs (LFO 1 and LFO 2 alike). */
function lfo(title: string, shape: Key, rate: Key, pitch: Key, coarse: Key, detune: Key, cutoff: Key, width: Key): { title: string; controls: Control[] } {
  return { title, controls: [
    { key: shape, label: "Shape", kind: "choice", options: ["sine", "triangle", "square", "sawtooth"] },
    { key: rate, label: "Rate", kind: "range", min: 0.05, max: 30, curve: "log", unit: "Hz", digits: 2 },
    { key: pitch, label: "→ Pitch fine", kind: "range", min: 0, max: 100, step: 1, unit: "ct", digits: 0 },
    { key: coarse, label: "→ Pitch coarse", kind: "range", min: -24, max: 24, step: 1, unit: "st", digits: 0 },
    { key: detune, label: "→ Detune", kind: "range", min: 0, max: 100, step: 1, unit: "ct", digits: 0 },
    { key: cutoff, label: "→ Cutoff", kind: "range", min: 0, max: 4, step: 0.05, unit: "oct", digits: 2 },
    { key: width, label: "→ Pulse width", kind: "range", min: 0, max: 0.45, digits: 2 },
  ] };
}

export const GROUPS: { title: string; controls: Control[] }[] = [
  // (first, top left; the composer, 2026-12-03: "polyphonic toggle, legato toggle, glide toggle, glide time")
  { title: "Voices", controls: [
    { key: "poly", label: "Polyphonic (5 voices)", kind: "toggle" },
    { key: "legato", label: "Legato (mono: no retrigger)", kind: "toggle" },
    { key: "glideMode", label: "Glide", kind: "choice", options: ["always", "legato"] },
    { key: "glide", label: "Glide time", kind: "range", min: 0, max: 1.5, curve: "square", unit: "s", digits: 3 },
  ] },
  { title: "Osc 1", controls: [
    { key: "wave", label: "Wave", kind: "choice", options: WAVES },
    { key: "width", label: "Pulse width", kind: "range", min: 0.05, max: 0.95, digits: 2 },
    { key: "level1", label: "Level", kind: "range", min: 0, max: 1, digits: 2 },
  ] },
  { title: "Osc 2", controls: [
    { key: "wave2", label: "Wave", kind: "choice", options: WAVES },
    { key: "width2", label: "Pulse width", kind: "range", min: 0.05, max: 0.95, digits: 2 },
    { key: "semi2", label: "Tune", kind: "range", min: -24, max: 24, step: 1, unit: "st", digits: 0 },
    { key: "level2", label: "Level", kind: "range", min: 0, max: 1, digits: 2 },
  ] },
  { title: "Oscillators", controls: [
    { key: "octave", label: "Octave", kind: "range", min: -3, max: 3, step: 1, digits: 0 },
    { key: "tune", label: "Fine tune", kind: "range", min: -100, max: 100, step: 1, unit: "ct", digits: 0 },
    { key: "detune", label: "Detune (1 up, 2 down)", kind: "range", min: -100, max: 100, step: 1, unit: "ct", digits: 0 },
    { key: "drift", label: "Drift", kind: "range", min: 0, max: 20, step: 0.5, unit: "ct", digits: 1 },
    { key: "drive", label: "Drive", kind: "range", min: 0, max: 1, digits: 2 },
  ] },
  { title: "Filter", controls: [
    { key: "cutoff", label: "Cutoff", kind: "range", min: 20, max: 18000, curve: "log", unit: "Hz", digits: 0 },
    { key: "resonance", label: "Resonance", kind: "range", min: 0, max: 1, digits: 2 },
    { key: "slope", label: "Slope (dB/oct)", kind: "choice", options: [12, 24] },
    { key: "keyTrack", label: "Key tracking", kind: "range", min: 0, max: 1, digits: 2 },
    { key: "filterEnv", label: "Envelope amount", kind: "range", min: -4, max: 6, step: 0.1, unit: "oct", digits: 1 },
  ] },
  { title: "Filter envelope", controls: [sec("fltA", "Attack"), sec("fltD", "Decay"), { key: "fltS", label: "Sustain", kind: "range", min: 0, max: 1, digits: 2 }, sec("fltR", "Release")] },
  { title: "Amp envelope", controls: [
    sec("ampA", "Attack"), sec("ampD", "Decay"), { key: "ampS", label: "Sustain", kind: "range", min: 0, max: 1, digits: 2 }, sec("ampR", "Release"),
    { key: "velocity", label: "Velocity", kind: "range", min: 0, max: 1, digits: 2 },
  ] },
  lfo("LFO 1", "lfoShape", "lfoRate", "lfoPitch", "lfoCoarse", "lfoDetune", "lfoCutoff", "lfoWidth"),
  lfo("LFO 2", "lfo2Shape", "lfo2Rate", "lfo2Pitch", "lfo2Coarse", "lfo2Detune", "lfo2Cutoff", "lfo2Width"),
  { title: "Output", controls: [
    { key: "distortion", label: "Distortion", kind: "range", min: 0, max: 1, digits: 2 },
    { key: "chorus", label: "Chorus", kind: "toggle" },
    { key: "chorusMix", label: "Chorus mix", kind: "range", min: 0, max: 1, digits: 2, enabledBy: "chorus" },
    { key: "chorusWidth", label: "Chorus width", kind: "range", min: 0, max: 1, digits: 2, enabledBy: "chorus" },
    { key: "volume", label: "Volume", kind: "range", min: 0, max: 1, digits: 2 },
  ] },
];

/** A slider's 0-1000 position and the value it stands for, by its curve. */
export function toValue(c: Extract<Control, { kind: "range" }>, pos: number): number {
  const x = Math.min(1, Math.max(0, pos / 1000));
  const v = c.curve === "log" ? c.min * Math.pow(c.max / c.min, x) : c.curve === "square" ? c.min + (c.max - c.min) * x * x : c.min + (c.max - c.min) * x;
  return c.step ? Math.round(v / c.step) * c.step : v;
}
export function toPos(c: Extract<Control, { kind: "range" }>, v: number): number {
  const x = c.curve === "log" ? Math.log(Math.max(c.min, v) / c.min) / Math.log(c.max / c.min) : c.curve === "square" ? Math.sqrt(Math.max(0, (v - c.min) / (c.max - c.min))) : (v - c.min) / (c.max - c.min);
  return Math.round(Math.min(1, Math.max(0, x)) * 1000);
}
