// The synth lab's starting patches (synth-lab.html; docs/notes/synth-lab.md): a few classic monosynth sounds to begin from.
import { INIT_PATCH, type SynthPatch } from "../platform/audio/monosynth";

const p = (over: Partial<SynthPatch>): SynthPatch => ({ ...INIT_PATCH, ...over });

export const PRESETS: SynthPatch[] = [
  INIT_PATCH,
  p({ name: "Acid bass", wave: "saw", octave: -1, cutoff: 260, resonance: 0.78, keyTrack: 0.3, filterEnv: 3.2, fltA: 0.002, fltD: 0.22, fltS: 0, fltR: 0.12,
    ampA: 0.002, ampD: 0.25, ampS: 0.8, ampR: 0.08, glide: 0.07, glideMode: "legato", legato: true, drive: 0.35 }),
  p({ name: "Sub bass", wave: "sine", octave: -2, cutoff: 900, resonance: 0, filterEnv: 0, ampA: 0.004, ampD: 0.2, ampS: 1, ampR: 0.12, drive: 0.15, drift: 1 }),
  p({ name: "Fat saw bass", wave: "saw", octave: -1, cutoff: 500, resonance: 0.35, filterEnv: 2.2, fltD: 0.35, fltS: 0.2, ampS: 0.9, ampR: 0.15, drive: 0.25 }),
  p({ name: "PWM lead", wave: "pulse", width: 0.3, cutoff: 3200, resonance: 0.15, filterEnv: 1, lfoShape: "triangle", lfoRate: 0.7, lfoWidth: 0.2,
    glide: 0.06, glideMode: "legato", legato: true, ampA: 0.01, ampS: 0.85, ampR: 0.3 }),
  p({ name: "Vibrato lead", wave: "square", cutoff: 2800, resonance: 0.25, filterEnv: 1.2, lfoRate: 5.5, lfoPitch: 18, glide: 0.08, glideMode: "legato", legato: true, ampA: 0.02, ampR: 0.35 }),
  p({ name: "Wobble", wave: "saw", octave: -1, cutoff: 350, resonance: 0.6, filterEnv: 0, lfoShape: "sine", lfoRate: 3, lfoCutoff: 2.5, ampS: 1, ampR: 0.15, drive: 0.4 }),
  p({ name: "Pluck", wave: "saw", cutoff: 400, resonance: 0.3, filterEnv: 4, fltA: 0.001, fltD: 0.18, fltS: 0, ampA: 0.001, ampD: 0.45, ampS: 0, ampR: 0.3 }),
  p({ name: "Slow sweep", wave: "saw", cutoff: 180, resonance: 0.55, filterEnv: 4.5, fltA: 1.8, fltD: 2, fltS: 0.6, fltR: 1.5, ampA: 0.6, ampS: 1, ampR: 1.5 }),
  p({ name: "Noise sweep", wave: "noise", cutoff: 300, resonance: 0.7, keyTrack: 1, filterEnv: 5, fltA: 0.8, fltD: 1.5, fltS: 0.1, ampA: 0.3, ampD: 1, ampS: 0.5, ampR: 0.8 }),
  p({ name: "Spooky sine", wave: "sine", octave: 1, cutoff: 5000, filterEnv: 0, lfoShape: "sine", lfoRate: 6.5, lfoPitch: 30, glide: 0.25, glideMode: "always", ampA: 0.15, ampS: 0.9, ampR: 0.8, drift: 8 }),
  p({ name: "Detuned saws", wave: "saw", wave2: "saw", level2: 1, detune: 9, octave: -1, cutoff: 1400, resonance: 0.2, filterEnv: 2, fltD: 0.5, fltS: 0.35, ampS: 0.85, ampR: 0.3 }),
  p({ name: "Fifths lead", wave: "saw", wave2: "square", semi2: 7, level2: 0.7, detune: 4, cutoff: 2600, resonance: 0.3, filterEnv: 1.5, glide: 0.08, legato: true, lfoPitch: 10, lfoRate: 5.5 }),
  p({ name: "Shimmer pad", poly: true, chorus: true, chorusMix: 0.5, wave: "saw", wave2: "pulse", width2: 0.35, semi2: 12, level2: 0.6, detune: 5, lfoDetune: 12, lfoRate: 0.4, lfo2Width: 0.25, lfo2Rate: 0.15,
    cutoff: 1800, resonance: 0.15, filterEnv: 1, fltA: 1.2, fltD: 2, fltS: 0.5, fltR: 1.5, ampA: 0.8, ampS: 1, ampR: 1.8 }),
  p({ name: "Gritty wobble", wave: "saw", wave2: "square", semi2: -12, level2: 0.8, detune: 6, octave: -1, cutoff: 300, resonance: 0.55, filterEnv: 0,
    lfoShape: "sine", lfoRate: 2, lfoCutoff: 2.5, lfo2Shape: "square", lfo2Rate: 0.25, lfo2Detune: 20, distortion: 0.45, ampS: 1, ampR: 0.15 }),
];
