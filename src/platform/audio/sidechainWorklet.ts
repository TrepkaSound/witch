// The sidechain compressor (platform/audio/sequencerBuses.ts; docs/notes/sequencer.md), run on the audio thread: an AudioWorklet,
// its code a string as the synth's oscillators' are (monosynthWorklet.ts). Input 0 is the music (stereo), input 1 the key (the
// kicks); the music comes out turned down as rules/mixer.ts says (sidechainReduction): the key's peak level, followed fast; over
// the threshold, the reduction reaching the amount's depth in about a millisecond, and easing off over the release once the kick
// falls under it. Params: amount (0-1; 0 passes the music straight through), threshold (dBFS) and release (seconds). It tells the page the most it turned down every 1024 samples (dB, for the
// meter). A message on its port ends it.
import { SIDECHAIN } from "../../rules/mixer";

export const SIDECHAIN_WORKLET = `
const DEPTH = ${SIDECHAIN.depth};
const ATTACK = ${SIDECHAIN.attack}, PEAK_RELEASE = ${SIDECHAIN.peakRelease};
registerProcessor("witch-sidechain", class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "amount", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "threshold", defaultValue: ${SIDECHAIN.threshold}, minValue: ${SIDECHAIN.thresholdMin}, maxValue: ${SIDECHAIN.thresholdMax}, automationRate: "k-rate" },
      { name: "release", defaultValue: ${SIDECHAIN.release}, minValue: 0.005, maxValue: 2, automationRate: "k-rate" },
    ];
  }
  constructor() {
    super(); this.peak = 0; this.gr = 0; this.most = 0; this.count = 0; this.alive = true;
    this.port.onmessage = () => { this.alive = false; };
  }
  process(inputs, outputs, params) {
    const music = inputs[0], key = inputs[1] || [], out = outputs[0], n = out[0].length;
    const amount = Math.min(1, Math.max(0, params.amount[0])), threshold = params.threshold[0];
    const pk = Math.exp(-1 / (PEAK_RELEASE * sampleRate)), att = Math.exp(-1 / (ATTACK * sampleRate));
    const rel = Math.exp(-1 / (Math.max(0.005, params.release[0]) * sampleRate));
    for (let i = 0; i < n; i++) {
      let k = 0;
      for (let c = 0; c < key.length; c++) { const v = Math.abs(key[c][i]); if (v > k) k = v; }
      this.peak = k > this.peak ? k : this.peak * pk;
      const db = 20 * Math.log10(this.peak + 1e-9);
      const target = amount > 0 && db > threshold ? amount * DEPTH : 0;
      this.gr = target + (this.gr - target) * (target > this.gr ? att : rel);
      if (this.gr > this.most) this.most = this.gr;
      const g = Math.pow(10, -this.gr / 20);
      for (let c = 0; c < out.length; c++) { const m = music[c] || music[0]; out[c][i] = m ? m[i] * g : 0; }
    }
    if (++this.count >= 8) { this.port.postMessage(this.most); this.most = 0; this.count = 0; }
    return this.alive;
  }
});
`;
