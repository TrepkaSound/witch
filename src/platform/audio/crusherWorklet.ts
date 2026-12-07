// The bitcrusher on the audio thread (rules/crusher.ts; docs/notes/sequencer.md, Damage): an AudioWorklet, its code a string as the
// sidechain's is (sidechainWorklet.ts), running rules/crusher.ts crushSample's own text so the two can't differ. Param: mask, the
// 24 bits on (a float holds them exactly). With every bit on it passes the music straight through. A message on its port ends it.
import { crushSample } from "../../rules/crusher";

export const CRUSHER_WORKLET = `
const crushSample = ${crushSample.toString()};
registerProcessor("witch-crusher", class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "mask", defaultValue: 0xffffff, minValue: 0, maxValue: 0xffffff, automationRate: "k-rate" },
    ];
  }
  constructor() { super(); this.alive = true; this.port.onmessage = () => { this.alive = false; }; }
  process(inputs, outputs, params) {
    const input = inputs[0], out = outputs[0], mask = Math.round(params.mask[0]) & 0xffffff;
    for (let c = 0; c < out.length; c++) {
      const x = input[c] || input[0], y = out[c];
      if (!x) { y.fill(0); continue; }
      if (mask === 0xffffff) { y.set(x); continue; }
      for (let i = 0; i < y.length; i++) y[i] = crushSample(x[i], mask);
    }
    return this.alive;
  }
});
`;
